/**
 * Module Giai đoạn 2: Kiểm soát Đặt hàng Phụ tùng (Đơn thường – VOR – Urgent VOR – Tồn kho)
 * & Bộ dò API Phụ tùng (CHỈ ĐỌC – GET ONLY, không chỉnh sửa request DMS).
 *
 * Rules:
 * - PT-01: Sai loại đơn VOR / Urgent VOR (thiếu WO đang mở, thiếu VIN, hoặc đặt hàng bảo dưỡng thường bằng VOR/Urgent VOR).
 * - PT-02: Đặt trùng mã phụ tùng trên cùng 1 VIN / WO trong 14 ngày.
 * - PT-03: Kho S42001 đang còn tồn kho nhưng vẫn đặt đơn khẩn VOR / Urgent VOR.
 * - PT-04: Đơn Nháp / Chờ duyệt sắp chạm hoặc quá giờ cut-off đặt hàng trong ngày.
 * - PT-05: Đơn VOR / Urgent VOR quá ETA hoặc Backorder treo lâu → gom danh sách hối kho VinFast & báo khách.
 * - PT-06: Hàng đã về kho XDV quá 2–4 ngày nhưng WO chưa xuất lắp / chưa hẹn khách → nhắc đích danh CVDV.
 */

import { MISSING_DATA_LABEL, SEVERITY } from './config.js';
import { extractList } from './api.js';
import { pickFirst, toDateOrNull, toNumberOrNull } from './normalize.js';
import { buildSchemaTree, collectDistinctEnums, unwrapDetail } from './dump-sample.js';

const PARTS_MS_PER_DAY = 24 * 60 * 60 * 1000;

function partsStartOfDay(dt) {
  const d = new Date(dt);
  d.setHours(0, 0, 0, 0);
  return d;
}

function partsDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  return Math.floor((partsStartOfDay(toDt).getTime() - partsStartOfDay(fromDt).getTime()) / PARTS_MS_PER_DAY);
}

function partsFmtDateShort(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function parseCutoffMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Đọc thụ động (100% read-only) các đường dẫn API DMS mà trình duyệt đã tải
 * thông qua Performance Resource Timing API — không can thiệp fetch/XHR của DMS.
 */
export function collectObservedDmsApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return { allPaths: [], partOrderCandidates: [], inventoryCandidates: [] };
  }

  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  const seen = new Set();
  const entries = performance.getEntriesByType('resource') || [];
  for (const e of entries) {
    const name = String(e?.name || '');
    if (!name.startsWith(baseOrigin)) continue;
    try {
      const u = new URL(name);
      if (!u.pathname.startsWith(basePathPrefix)) continue;
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) continue;
      // Bỏ qua các endpoint chi tiết có UUID để giữ endpoint danh sách
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) seen.add(cleanRel);
    } catch (_) {
      // bỏ qua URL lỗi
    }
  }

  const allPaths = [...seen].sort();
  const partOrderCandidates = allPaths.filter(
    (p) => /(part|spare|purchase|order|po\b|vor|requisition|procurement)/i.test(p) && !/(work-order|warranty\/claim|towing|files\/)/i.test(p)
  );
  const inventoryCandidates = allPaths.filter(
    (p) => /(inventory|stock|warehouse|on-?hand)/i.test(p) && !/(work-order|warranty\/claim|towing|files\/)/i.test(p)
  );

  return { allPaths, partOrderCandidates, inventoryCandidates };
}

/**
 * Bước 0 cho Phụ tùng: tự dò endpoint Đặt hàng phụ tùng & Tồn kho trên DMS (CHỈ ĐỌC GET).
 * Dừng ngay khi gặp HTTP 401 để bảo vệ phiên đăng nhập DMS.
 */
export async function discoverPartsApi({
  client,
  config = {},
  customOrderEndpoint = '',
  customInventoryEndpoint = '',
  onProgress = () => {},
} = {}) {
  const observed = collectObservedDmsApiPaths(config?.api?.baseUrl);

  const orderPool = [
    String(customOrderEndpoint || '').trim(),
    String(config?.parts?.customOrderEndpoint || '').trim(),
    ...observed.partOrderCandidates,
    ...(config?.parts?.candidateOrderEndpoints || []),
  ]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);

  const invPool = [
    String(customInventoryEndpoint || '').trim(),
    String(config?.parts?.customInventoryEndpoint || '').trim(),
    ...observed.inventoryCandidates,
    ...(config?.parts?.candidateInventoryEndpoints || []),
  ]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);

  const uniqueOrderPool = [...new Set(orderPool)];
  const uniqueInvPool = [...new Set(invPool)];

  const triedOrders = [];
  let winningOrderEndpoint = null;
  let orderItems = [];
  let orderRawSample = null;
  let sessionExpired = false;

  for (const ep of uniqueOrderPool) {
    if (sessionExpired) break;
    onProgress(`Đang dò API đơn phụ tùng: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { page: 1, limit: 30 });
      const parsed = extractList(payload);
      triedOrders.push({ endpoint: ep, status: 200, itemCount: parsed.items.length, shape: parsed.shape });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningOrderEndpoint = ep;
        orderItems = parsed.items;
        orderRawSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedOrders.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
      if (st === 401) {
        sessionExpired = true;
        break;
      }
    }
  }

  const triedInventory = [];
  let winningInventoryEndpoint = null;
  let inventoryItems = [];
  let inventoryRawSample = null;

  for (const ep of uniqueInvPool) {
    if (sessionExpired) break;
    onProgress(`Đang dò API tồn kho: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { page: 1, limit: 50 });
      const parsed = extractList(payload);
      triedInventory.push({ endpoint: ep, status: 200, itemCount: parsed.items.length, shape: parsed.shape });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningInventoryEndpoint = ep;
        inventoryItems = parsed.items;
        inventoryRawSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedInventory.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
      if (st === 401) {
        sessionExpired = true;
        break;
      }
    }
  }

  // Đọc thử 1 đơn chi tiết (CHỈ ĐỌC GET) để lấy schema mục items[] bên trong đơn PO
  let orderDetailSampleSchema = null;
  if (winningOrderEndpoint && !sessionExpired && orderItems.length > 0 && orderItems[0]?.id) {
    try {
      const detailPayload = await client.get(`${winningOrderEndpoint}/${encodeURIComponent(orderItems[0].id)}`);
      const detailRec = unwrapDetail(detailPayload).record;
      if (detailRec) orderDetailSampleSchema = buildSchemaTree([detailRec]);
    } catch (_) {
      // Không bắt buộc nếu endpoint không hỗ trợ detail
    }
  }

  return {
    discoveredAt: new Date().toISOString(),
    sessionExpired,
    winningOrderEndpoint,
    winningInventoryEndpoint,
    observedDmsApiPaths: observed.allPaths,
    triedOrders,
    triedInventory,
    orderItems,
    inventoryItems,
    diagnosticJson: {
      dealerCode: config?.dealer?.code || 'S42001',
      winningOrderEndpoint,
      winningInventoryEndpoint,
      observedDmsApiPaths: observed.allPaths,
      triedOrders,
      triedInventory,
      orderDistinctEnums: orderItems.length > 0 ? collectDistinctEnums(orderItems) : {},
      orderSampleSchema: orderRawSample ? buildSchemaTree(orderRawSample) : null,
      orderDetailSampleSchema,
      inventorySampleSchema: inventoryRawSample ? buildSchemaTree(inventoryRawSample) : null,
    },
  };
}

/**
 * Chuẩn hóa loại đơn đặt hàng phụ tùng: URGENT_VOR | VOR | STOCK | OTHER.
 * Hỗ trợ đầy đủ mã SAP/VinFast DMS thật: ZVOR (VOR), ZVOP (Đơn thường), ZVOU/ZUVO/ZVUR (Urgent VOR) & purchaseOrderCategory (STOCK / CUSTOMER).
 */
export function classifyPartOrderType(rawTypeText, categoryText = '', deliveryPriority = '') {
  const s = String(rawTypeText || '').trim().toUpperCase();
  const cat = String(categoryText || '').trim().toUpperCase();
  const prio = String(deliveryPriority || '').trim().toUpperCase();

  if (/(ZVOU|ZUVO|ZUVR|ZVUR|URGENT[\s_-]*VOR|UREN[\s_-]*VOR|U-?VOR|EMERGENCY|KHẨN|URGENT)/i.test(`${s} ${prio}`)) {
    return { code: 'URGENT_VOR', label: s ? `Urgent VOR (${s})` : 'Urgent VOR' };
  }
  if (/(^ZVOR$|\bVOR\b|VEHICLE[\s_-]*OFF[\s_-]*ROAD)/i.test(s)) {
    return { code: 'VOR', label: s === 'ZVOR' ? 'VOR (ZVOR)' : 'VOR' };
  }
  if (/(^ZVOP$|^ZSTO$|^ZSTD$|^ZNOR$|STOCK|NORMAL|STANDARD|REGULAR|ROUTINE|THƯỜNG|DỰ TRỮ|TỒN KHO|REPLENISH)/i.test(s)) {
    return { code: 'STOCK', label: s === 'ZVOP' ? 'Đơn thường (ZVOP)' : 'Đơn thường' };
  }
  if (cat === 'CUSTOMER') {
    return { code: 'VOR', label: s ? `Đơn theo xe (${s})` : 'VOR (Theo xe)' };
  }
  if (cat === 'STOCK') {
    return { code: 'STOCK', label: s ? `Đơn thường (${s})` : 'Đơn thường' };
  }
  if (!s) return { code: 'OTHER', label: 'Chưa rõ loại đơn' };
  return { code: 'OTHER', label: String(rawTypeText).trim() };
}

/**
 * Chuẩn hóa trạng thái đơn đặt hàng phụ tùng.
 * Hỗ trợ cả chữ (DRAFT/ORDERED/RECEIVED...) và bảng map mã số status của DMS (`config.parts.statusCodeMap`).
 */
export function classifyPartOrderStatus(rawStatus, raw = {}, config = {}) {
  if (raw?.cancelledDate || raw?.cancelledReason) return 'CANCELLED';

  const rawStr = String(rawStatus ?? '').trim();
  const customMap = config?.parts?.statusCodeMap || {};
  const mapped = customMap[rawStr] || customMap[rawStr.toUpperCase()];
  const s = String(mapped || rawStr).trim().toUpperCase();

  if (/(CANCEL|VOID|REJECT|DELETED|HỦY|TỪ CHỐI)/i.test(s)) return 'CANCELLED';
  if (/(RECEIVED|DELIVERED|COMPLETED|GRN|IN_STOCK|ARRIVED|CLOSED|ĐÃ NHẬN|ĐÃ NHẬP|HOÀN THÀNH)/i.test(s)) return 'RECEIVED';
  if (/(BACKORDER|BACK_ORDER|\bBO\b|OUT_OF_STOCK|SHORTAGE|CHỜ HÀNG|THIẾU HÀNG)/i.test(s)) return 'BACKORDER';
  if (/(DRAFT|NEW|CREATED|NHÁP)/i.test(s)) return 'DRAFT';
  if (/(PENDING|WAIT.*APPROV|SUBMITTED|CHỜ DUYỆT)/i.test(s)) return 'PENDING_APPROVAL';
  return 'ORDERED';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chuẩn hóa 1 bản ghi đơn đặt hàng phụ tùng từ JSON thô của DMS (`purchase-orders`).
 */
export function normalizePartOrderRecord(raw, config = {}) {
  if (!raw || typeof raw !== 'object') return null;

  // Ưu tiên `purchaseNumber` (VD: S42001PO26121210) — tránh rơi xuống UUID dài `id`
  const orderNumber = String(
    pickFirst(raw, [
      'purchaseNumber',
      'orderNumber',
      'poNumber',
      'purchaseOrderNumber',
      'partOrderNumber',
      'code',
      'number',
      'id',
    ]) || MISSING_DATA_LABEL
  ).trim();
  const isUuidFallback = UUID_RE.test(orderNumber);

  const rawType = pickFirst(raw, [
    'salesOrderType',
    'orderType',
    'purchaseOrderType',
    'partOrderType',
    'type',
    'priority',
    'orderTypeLabel',
  ]);
  const orderCategory = String(pickFirst(raw, ['purchaseOrderCategory', 'orderCategory']) || '').trim().toUpperCase();
  const deliveryPriority = String(pickFirst(raw, ['deliveryPriority']) || '').trim();
  const typeInfo = classifyPartOrderType(rawType, orderCategory, deliveryPriority);

  const rawStatus = String(
    pickFirst(raw, ['status', 'orderStatus', 'poStatus', 'deliveryStatus', 'approvalStatus']) ?? ''
  ).trim();
  const statusIsNumericCode = /^\d+$/.test(rawStatus) && !config?.parts?.statusCodeMap?.[rawStatus];
  const statusGroup = classifyPartOrderStatus(rawStatus, raw, config);

  const workOrderNumber = String(
    pickFirst(raw, [
      'referenceWorkOrderNumber',
      'workOrderNumber',
      'woNumber',
      'repairOrderNumber',
      'workOrder.workOrderNumber',
    ]) || ''
  ).trim();
  const vin = String(pickFirst(raw, ['vin', 'vehicleVin', 'asset.vin', 'workOrder.vin']) || '').trim().toUpperCase();
  const licensePlate = String(
    pickFirst(raw, ['licensePlate', 'plateNumber', 'vehiclePlate', 'workOrder.licensePlate']) || ''
  ).trim();

  // Tách rạch ròi Người tạo đơn PO (Phụ tùng) vs CVDV phụ trách xe
  const orderCreatorName = String(pickFirst(raw, ['createdByName', 'updatedByName', 'requestedByName']) || '').trim();
  const explicitCvdv = String(
    pickFirst(raw, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'workOrder.assignedServiceAdvisorName',
      'advisorName',
    ]) || ''
  ).trim();

  const createdAt = toDateOrNull(pickFirst(raw, ['createdAt', 'orderDate', 'orderedAt', 'submittedAt']));
  const etaDate = toDateOrNull(
    pickFirst(raw, ['expectedDeliveryDate', 'requestDeliveryDate', 'etaDate', 'estimatedDeliveryDate', 'eta', 'promisedDate'])
  );
  const receivedAt = toDateOrNull(
    pickFirst(raw, ['receivedAt', 'deliveredAt', 'grnDate', 'goodsReceivedDate', 'actualDeliveryDate'])
  );

  const rawLines =
    pickFirst(raw, ['items', 'orderItems', 'lineItems', 'partOrderItems', 'parts', 'details']) || [];
  const items = Array.isArray(rawLines) && rawLines.length > 0
    ? rawLines.map((li) => ({
        partCode: String(pickFirst(li, ['partCode', 'partNumber', 'sku', 'productCode', 'code']) || '').trim().toUpperCase(),
        partName: String(pickFirst(li, ['partName', 'productName', 'name', 'description']) || '').trim(),
        orderedQty: toNumberOrNull(pickFirst(li, ['orderedQty', 'quantity', 'qty', 'requestedQuantity'])) || 1,
        receivedQty: toNumberOrNull(pickFirst(li, ['receivedQty', 'deliveredQty', 'grnQty'])) || 0,
        backorderQty: toNumberOrNull(pickFirst(li, ['backorderQty', 'boQty', 'remainingQty'])) || 0,
        etaDate: toDateOrNull(pickFirst(li, ['etaDate', 'expectedDeliveryDate', 'eta'])) || etaDate,
        lineStatus: String(pickFirst(li, ['status', 'deliveryStatus']) || '').toUpperCase(),
      }))
    : pickFirst(raw, ['partCode', 'partNumber', 'sku'])
    ? [
        {
          partCode: String(pickFirst(raw, ['partCode', 'partNumber', 'sku'])).trim().toUpperCase(),
          partName: String(pickFirst(raw, ['partName', 'productName', 'name']) || '').trim(),
          orderedQty: toNumberOrNull(pickFirst(raw, ['orderedQty', 'quantity', 'qty'])) || 1,
          receivedQty: toNumberOrNull(pickFirst(raw, ['receivedQty', 'deliveredQty'])) || 0,
          backorderQty: toNumberOrNull(pickFirst(raw, ['backorderQty', 'boQty'])) || 0,
          etaDate,
          lineStatus: rawStatus.toUpperCase(),
        },
      ]
    : [];

  return {
    id: raw.id || orderNumber,
    orderNumber,
    isUuidFallback,
    orderType: typeInfo.code,
    orderTypeLabel: typeInfo.label,
    salesOrderType: String(rawType || '').trim().toUpperCase(),
    orderCategory,
    deliveryPriority,
    rawStatus,
    statusIsNumericCode,
    statusGroup,
    workOrderNumber,
    vin,
    licensePlate,
    orderCreatorName: orderCreatorName || MISSING_DATA_LABEL,
    cvdvFullName: explicitCvdv || '',
    createdAt,
    etaDate,
    receivedAt,
    items,
    totalOrderQuantity: toNumberOrNull(pickFirst(raw, ['totalOrderQuantity', 'totalQuantity'])),
    totalAmount: toNumberOrNull(
      pickFirst(raw, ['estimatedWholesalesAmount', 'totalRetailBasePrice', 'totalAmount', 'totalPrice', 'grandTotal'])
    ),
    note: String(pickFirst(raw, ['description', 'note', 'remarks', 'dealerNote']) || '').trim(),
    raw,
  };
}

/**
 * Xây map tồn kho theo mã phụ tùng (partCode -> availableQty) từ danh sách tồn kho DMS.
 */
export function buildInventoryStockMap(rawInventoryList = []) {
  const map = new Map();
  for (const row of rawInventoryList || []) {
    if (!row || typeof row !== 'object') continue;
    const code = String(pickFirst(row, ['partCode', 'partNumber', 'sku', 'productCode', 'code']) || '')
      .trim()
      .toUpperCase();
    if (!code) continue;
    const qty =
      toNumberOrNull(
        pickFirst(row, ['availableQuantity', 'availableQty', 'onHandQty', 'stockQty', 'quantity', 'qty'])
      ) || 0;
    map.set(code, (map.get(code) || 0) + qty);
  }
  return map;
}

/**
 * Đánh giá toàn bộ danh sách đơn đặt hàng phụ tùng theo bộ rule PT-01..PT-06
 * & sinh tin nhắn Zalo tự nhiên cho Bộ phận Phụ tùng + từng CVDV.
 */
export function evaluatePartOrders(rawOrders = [], context = {}, config = {}, nowInput = new Date()) {
  const now = toDateOrNull(nowInput) || new Date();
  const partsCfg = config?.parts || {};
  const maxWait = {
    URGENT_VOR: Number(partsCfg?.maxWaitDays?.urgentVor ?? 2),
    VOR: Number(partsCfg?.maxWaitDays?.vor ?? 4),
    STOCK: Number(partsCfg?.maxWaitDays?.stock ?? 10),
    OTHER: Number(partsCfg?.maxWaitDays?.stock ?? 10),
  };
  const receivedWarnDays = Number(partsCfg?.receivedUninstalledWarnDays ?? 2);
  const receivedRedDays = Number(partsCfg?.receivedUninstalledRedDays ?? 4);
  const dupWindowDays = Number(partsCfg?.duplicateWindowDays ?? 14);
  const routineKeywords = (partsCfg?.routineMaintenanceKeywords || [
    'lọc gió', 'lọc điều hòa', 'gạt mưa', 'nước rửa kính', 'dầu phanh', 'nước làm mát',
  ]).map((k) => String(k).toLowerCase());

  const woByNumber = new Map();
  for (const wo of context.rawWoList || []) {
    const no = String(pickFirst(wo, ['workOrderNumber', 'woNumber', 'code']) || '').trim().toUpperCase();
    if (no) woByNumber.set(no, wo);
  }
  const stockMap =
    context.inventoryMap instanceof Map
      ? context.inventoryMap
      : buildInventoryStockMap(context.rawInventoryList || []);

  const activeEtaWindowDays = Number(partsCfg?.activeEtaWindowDays ?? 21);

  const orders = (rawOrders || [])
    .map((r) => (r && r.statusGroup && r.orderTypeLabel && Array.isArray(r.items) ? r : normalizePartOrderRecord(r, config)))
    .filter(Boolean)
    .map((ord) => {
      // Làm giàu biển số / VIN / họ tên đầy đủ CVDV thật từ lệnh sửa chữa liên kết (referenceWorkOrderNumber)
      const linkedWo = ord.workOrderNumber ? woByNumber.get(ord.workOrderNumber.toUpperCase()) : null;
      if (!linkedWo) return ord;
      const woPlate = String(pickFirst(linkedWo, ['licensePlate', 'plateNumber', 'vehiclePlate']) || '').trim();
      const woVin = String(pickFirst(linkedWo, ['vin', 'vehicleVin']) || '').trim().toUpperCase();
      const woCvdv = String(
        pickFirst(linkedWo, ['assignedServiceAdvisorName', 'serviceAdvisorName', 'advisorName']) || ''
      ).trim();
      return {
        ...ord,
        licensePlate: ord.licensePlate || woPlate,
        vin: ord.vin || woVin,
        cvdvFullName: ord.cvdvFullName || woCvdv,
      };
    });

  // Lập index phát hiện đặt trùng mã PT trên cùng VIN hoặc WO trong 14 ngày (PT-02)
  const dupGroups = new Map();
  for (const ord of orders) {
    if (ord.statusGroup === 'CANCELLED') continue;
    const entityKey = ord.vin || (ord.workOrderNumber ? `WO:${ord.workOrderNumber.toUpperCase()}` : '');
    if (!entityKey) continue;
    for (const li of ord.items) {
      if (!li.partCode) continue;
      const key = `${entityKey}::${li.partCode}`;
      if (!dupGroups.has(key)) dupGroups.set(key, []);
      dupGroups.get(key).push(ord);
    }
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const cutoffMins = {
    URGENT_VOR: parseCutoffMinutes(partsCfg?.cutoffTime?.urgentVor || '15:30'),
    VOR: parseCutoffMinutes(partsCfg?.cutoffTime?.vor || '14:30'),
    STOCK: parseCutoffMinutes(partsCfg?.cutoffTime?.stock || '16:30'),
  };

  const results = [];
  for (const ord of orders) {
    if (ord.statusGroup === 'CANCELLED') continue;
    const findings = [];
    const add = (ruleId, severity, message, action, target = 'PARTS') => {
      findings.push({ ruleId, severity, message, action, target });
    };

    const isVorFamily = ord.orderType === 'VOR' || ord.orderType === 'URGENT_VOR';
    const linkedWo = ord.workOrderNumber ? woByNumber.get(ord.workOrderNumber.toUpperCase()) : null;
    const linkedWoStatus = String(linkedWo?.status || linkedWo?.workOrderStatus || '').toUpperCase();
    const linkedWoClosed = Boolean(
      linkedWo && (/(CLOSED|COMPLETED|INVOICED|CANCEL|ĐÓNG|HOÀN THÀNH)/i.test(linkedWoStatus) || linkedWo.invoicedDate)
    );
    const waitDays = ord.createdAt ? partsDiffDays(ord.createdAt, now) : null;
    const overdueEtaDays = ord.etaDate ? partsDiffDays(ord.etaDate, now) : null;
    // Nếu status của DMS là mã số chưa ánh xạ ("2", "3"...) và WO đã đóng hoặc đơn cũ hơn activeEtaWindowDays → coi là đơn lịch sử đã xử lý để tránh báo đỏ oan
    const isLikelyHistoricalFulfilled =
      Boolean(ord.statusIsNumericCode) &&
      (linkedWoClosed ||
        (overdueEtaDays !== null && overdueEtaDays > activeEtaWindowDays) ||
        (waitDays !== null && waitDays > activeEtaWindowDays));

    // PT-01: Kiểm soát đúng loại đơn VOR / Urgent VOR
    if (isVorFamily && !isLikelyHistoricalFulfilled) {
      if (!ord.workOrderNumber) {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} nhưng thiếu mã lệnh sửa chữa (WO).`,
          `Đơn ${ord.orderNumber} (${ord.orderTypeLabel}) bắt buộc gắn đúng mã WO xe đang nằm xưởng nha, không gắn WO là dễ bị hãng phạt đó.`
        );
      } else if (linkedWo && linkedWoClosed && !ord.statusIsNumericCode && ord.statusGroup !== 'RECEIVED') {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} gắn WO ${ord.workOrderNumber} nhưng WO này đã đóng (${linkedWoStatus || 'INVOICED'}).`,
          `WO ${ord.workOrderNumber} đã đóng rồi mà vẫn đang treo đơn ${ord.orderNumber} (${ord.orderTypeLabel}), check lại kẻo đặt nhầm nha.`
        );
      }

      const routineHits = ord.items.filter((li) =>
        routineKeywords.some((kw) => `${li.partName} ${ord.note}`.toLowerCase().includes(kw))
      );
      if (routineHits.length > 0) {
        add(
          'PT-01',
          SEVERITY.YELLOW,
          `Đơn ${ord.orderTypeLabel} có mã nghi hàng bảo dưỡng thường (${routineHits.map((x) => x.partName || x.partCode).slice(0, 2).join(', ')}).`,
          `Soát lại mấy mã bảo dưỡng thường trên đơn ${ord.orderNumber} (${ord.orderTypeLabel}) xem có thật sự xe nằm xưởng không nha, tránh bị cắt hỗ trợ VOR.`
        );
      }
    }

    // PT-02: Đặt trùng mã phụ tùng trên cùng VIN/WO trong 14 ngày
    const entityKey = ord.vin || (ord.workOrderNumber ? `WO:${ord.workOrderNumber.toUpperCase()}` : '');
    if (entityKey && !isLikelyHistoricalFulfilled) {
      for (const li of ord.items) {
        if (!li.partCode) continue;
        const siblings = (dupGroups.get(`${entityKey}::${li.partCode}`) || []).filter((other) => {
          if (other.orderNumber === ord.orderNumber) return false;
          if (!ord.createdAt || !other.createdAt) return true;
          return Math.abs(partsDiffDays(ord.createdAt, other.createdAt) ?? 0) <= dupWindowDays;
        });
        if (siblings.length > 0) {
          add(
            'PT-02',
            SEVERITY.RED,
            `Đặt trùng mã ${li.partCode}${li.partName ? ` (${li.partName})` : ''} với đơn ${siblings[0].orderNumber} trên cùng xe.`,
            `Mã ${li.partCode} đang bị đặt trùng giữa đơn ${ord.orderNumber} với đơn ${siblings[0].orderNumber}, check hủy bớt 1 đơn giúp a kẻo dư tồn kho nha.`
          );
          break;
        }
      }
    }

    // PT-03: Kho S42001 đang có tồn nhưng vẫn đặt VOR / Urgent VOR
    if (isVorFamily && ord.statusGroup !== 'RECEIVED' && !isLikelyHistoricalFulfilled && stockMap.size > 0) {
      const inStockParts = ord.items.filter((li) => li.partCode && (stockMap.get(li.partCode) || 0) > 0);
      if (inStockParts.length > 0) {
        const desc = inStockParts
          .slice(0, 2)
          .map((p) => `${p.partCode} (tồn ${stockMap.get(p.partCode)})`)
          .join(', ');
        add(
          'PT-03',
          SEVERITY.RED,
          `Kho S42001 đang còn tồn ${desc} nhưng lại đặt đơn ${ord.orderTypeLabel}.`,
          `Kho mình đang còn tồn ${desc}, check lấy hàng kho ra lắp trước chứ đừng đẩy đơn ${ord.orderNumber} (${ord.orderTypeLabel}) nha.`
        );
      }
    }

    // PT-04: Sắp trễ / quá giờ cut-off trong ngày cho đơn Nháp / Chờ duyệt
    if (ord.statusGroup === 'DRAFT' || ord.statusGroup === 'PENDING_APPROVAL') {
      const cut = cutoffMins[ord.orderType] ?? cutoffMins.STOCK;
      if (cut !== null) {
        const minsLeft = cut - nowMinutes;
        if (minsLeft <= 60) {
          const cutText =
            ord.orderType === 'URGENT_VOR'
              ? partsCfg?.cutoffTime?.urgentVor || '15:30'
              : ord.orderType === 'VOR'
              ? partsCfg?.cutoffTime?.vor || '14:30'
              : partsCfg?.cutoffTime?.stock || '16:30';
          const sev = minsLeft <= 15 ? SEVERITY.RED : SEVERITY.YELLOW;
          const timeMsg = minsLeft < 0 ? `đã quá giờ cut-off ${cutText}` : `chỉ còn ${minsLeft} phút tới giờ cut-off ${cutText}`;
          add(
            'PT-04',
            sev,
            `Đơn ${ord.orderTypeLabel} vẫn đang ${ord.statusGroup === 'DRAFT' ? 'Nháp' : 'Chờ duyệt'} (${timeMsg}).`,
            `Duyệt đẩy đơn ${ord.orderNumber} (${ord.orderTypeLabel}) lên hãng liền kẻo trễ giờ cut-off ${cutText} bị dời giao thêm 1 ngày nha.`
          );
        }
      }
    }

    // PT-05: Quá ETA hoặc Backorder treo lâu (chỉ báo đơn đang hoạt động, bỏ qua đơn lịch sử đã đóng/quá cũ khi status là mã số)
    if ((ord.statusGroup === 'ORDERED' || ord.statusGroup === 'BACKORDER') && !isLikelyHistoricalFulfilled) {
      const limitDays = maxWait[ord.orderType] ?? 4;
      const isBackorder =
        ord.statusGroup === 'BACKORDER' ||
        ord.items.some((li) => li.backorderQty > 0 || /BACKORDER|\bBO\b/i.test(li.lineStatus));

      if (overdueEtaDays !== null && overdueEtaDays > 0) {
        const cvdvNote = ord.cvdvFullName ? ` và báo ${ord.cvdvFullName} gọi cập nhật khách` : '';
        add(
          'PT-05',
          SEVERITY.RED,
          `Quá hạn ETA ${overdueEtaDays} ngày (ETA ${partsFmtDateShort(ord.etaDate)}).`,
          `Check tiến độ đơn ${ord.orderNumber} (${ord.orderTypeLabel}, quá ETA ${overdueEtaDays} ngày) với kho hãng${cvdvNote} nha.`,
          isVorFamily || ord.workOrderNumber ? 'BOTH' : 'PARTS'
        );
      } else if (isBackorder || (!ord.statusIsNumericCode && waitDays !== null && waitDays > limitDays)) {
        const reason = isBackorder
          ? `đang Backorder (chờ hàng hãng${waitDays !== null ? `, mở ${waitDays} ngày` : ''})`
          : `đã đặt ${waitDays} ngày (> ngưỡng ${limitDays} ngày) chưa thấy hàng về`;
        add(
          'PT-05',
          SEVERITY.RED,
          `${reason}.`,
          `Check lại tiến độ đơn ${ord.orderNumber} (${ord.orderTypeLabel}, ${reason}) với kho hãng giúp a nha.`,
          isVorFamily || ord.workOrderNumber ? 'BOTH' : 'PARTS'
        );
      }
    }

    // PT-06: Hàng đã về kho XDV nhưng quá 2–4 ngày chưa lắp / chưa đóng WO
    if (ord.statusGroup === 'RECEIVED' && ord.receivedAt && (!linkedWo || !linkedWoClosed)) {
      const daysInStock = partsDiffDays(ord.receivedAt, now);
      if (daysInStock !== null && daysInStock >= receivedWarnDays && (ord.workOrderNumber || ord.vin)) {
        const sev = daysInStock >= receivedRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
        const carRef = ord.licensePlate || ord.workOrderNumber || ord.vin;
        add(
          'PT-06',
          sev,
          `Hàng đã về kho ${daysInStock} ngày (từ ${partsFmtDateShort(ord.receivedAt)}) nhưng WO ${ord.workOrderNumber || '--'} chưa đóng/chưa xuất lắp.`,
          `Đơn ${ord.orderNumber} (${carRef}) về kho ${daysInStock} ngày rồi, gọi hẹn khách vô lắp sớm kẻo tồn kho với kéo dài ngày lưu xưởng nha.`,
          'CVDV'
        );
      }
    }

    const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
    const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
    const severity = hasRed ? SEVERITY.RED : hasYellow ? SEVERITY.YELLOW : SEVERITY.GREEN;

    results.push({
      ...ord,
      waitDays,
      overdueEtaDays,
      isLikelyHistoricalFulfilled,
      severity,
      findings,
      topIssue: findings[0]?.message || (isLikelyHistoricalFulfilled ? 'Đơn cũ / WO đã đóng' : 'Đang đúng tiến độ'),
    });
  }

  results.sort((a, b) => {
    const rank = { RED: 0, YELLOW: 1, GREEN: 2 };
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
    const typeRank = { URGENT_VOR: 0, VOR: 1, STOCK: 2, OTHER: 3 };
    return (typeRank[a.orderType] ?? 9) - (typeRank[b.orderType] ?? 9);
  });

  // Gom tin nhắn Zalo cho Bộ phận Phụ tùng (dùng mã đơn hàng gọn đẹp như S42001PO26121210)
  const partsTeamIssues = results.filter((r) =>
    r.findings.some((f) => (f.target === 'PARTS' || f.target === 'BOTH') && f.severity === SEVERITY.RED)
  );
  const partsLines = [];
  if (partsTeamIssues.length > 0) {
    partsLines.push(`Bộ phận Phụ tùng ơi, check xử lý dùm a ${partsTeamIssues.length} đơn đặt hàng này nha:`);
    partsTeamIssues.slice(0, 12).forEach((ord, idx) => {
      const meta = [
        ord.orderTypeLabel,
        ord.licensePlate || (ord.workOrderNumber ? `WO ${ord.workOrderNumber}` : ''),
      ]
        .filter(Boolean)
        .join(' - ');
      const act = ord.findings.find((f) => f.severity === SEVERITY.RED)?.action || ord.topIssue;
      partsLines.push(`${idx + 1}. Đơn ${ord.orderNumber}${meta ? ` (${meta})` : ''}: ${act}`);
    });
    if (partsTeamIssues.length > 12) {
      partsLines.push(`(...và còn ${partsTeamIssues.length - 12} đơn nữa trong bảng Phụ tùng)`);
    }
    partsLines.push('Check xong báo lại a để cập nhật cho CVDV với khách nha!');
  }

  // Gom tin nhắn Zalo cho từng CVDV (CHỈ các đơn theo xe VOR/Urgent VOR/có WO có họ tên CVDV thật, KHÔNG gán nhầm đơn STOCK vào nhân viên Phụ tùng)
  const cvdvMap = new Map();
  for (const ord of results) {
    const isCustomerCarOrder = ord.orderType === 'VOR' || ord.orderType === 'URGENT_VOR' || Boolean(ord.workOrderNumber || ord.licensePlate || ord.vin);
    if (!isCustomerCarOrder) continue;
    const cvdvFindings = ord.findings.filter(
      (f) => (f.target === 'CVDV' || f.target === 'BOTH') && (f.severity === SEVERITY.RED || f.ruleId === 'PT-06')
    );
    if (cvdvFindings.length === 0) continue;
    const name = ord.cvdvFullName || MISSING_DATA_LABEL;
    if (!cvdvMap.has(name)) cvdvMap.set(name, []);
    cvdvMap.get(name).push({ ord, findings: cvdvFindings });
  }

  const zaloByCvdv = [];
  for (const [cvdvFullName, entries] of cvdvMap.entries()) {
    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`Mấy đơn phụ tùng theo xe này đang chậm / cần hẹn khách (anh em CVDV phụ trách nhận xử lý giúp a nha):`);
    } else {
      lines.push(`${cvdvFullName} ơi, check phụ tùng mấy đơn này để báo khách giúp a nha:`);
    }
    entries.slice(0, 10).forEach(({ ord, findings }, idx) => {
      const carMeta = [ord.licensePlate, ord.workOrderNumber ? `WO ${ord.workOrderNumber}` : ''].filter(Boolean).join(' - ');
      const partTxt = ord.items[0]?.partName || ord.items[0]?.partCode || (ord.totalOrderQuantity ? `${ord.totalOrderQuantity} món` : '');
      const header = `Đơn ${ord.orderNumber}${carMeta ? ` (${carMeta})` : ''}${partTxt ? ` - ${partTxt}` : ''}`;
      const f = findings[0];
      if (f.ruleId === 'PT-06') {
        lines.push(`${idx + 1}. ${header}: hàng về kho mấy ngày rồi, gọi hẹn khách vô lắp sớm giúp a nha.`);
      } else {
        const cleanMsg = String(f.message || '').replace(/\.$/, '');
        lines.push(`${idx + 1}. ${header}: ${ord.orderTypeLabel} đang ${cleanMsg.toLowerCase()}, gọi báo trước cho khách yên tâm kẻo khách gọi tổng đài nha.`);
      }
    });
    if (entries.length > 10) {
      lines.push(`(...và còn ${entries.length - 10} đơn nữa trong bảng Phụ tùng)`);
    }
    lines.push('Gọi khách xong nhắn lại a nắm nha!');
    zaloByCvdv.push({ cvdvFullName, count: entries.length, zaloMessage: lines.join('\n') });
  }

  return {
    scannedAt: now.toISOString(),
    total: results.length,
    hasUnmappedNumericStatus: results.some((r) => r.statusIsNumericCode),
    byType: {
      URGENT_VOR: results.filter((r) => r.orderType === 'URGENT_VOR').length,
      VOR: results.filter((r) => r.orderType === 'VOR').length,
      STOCK: results.filter((r) => r.orderType === 'STOCK').length,
      OTHER: results.filter((r) => r.orderType === 'OTHER').length,
    },
    counts: {
      red: results.filter((r) => r.severity === SEVERITY.RED).length,
      yellow: results.filter((r) => r.severity === SEVERITY.YELLOW).length,
      green: results.filter((r) => r.severity === SEVERITY.GREEN).length,
      backorderOrOverdue: results.filter((r) => r.findings.some((f) => f.ruleId === 'PT-05')).length,
      receivedUninstalled: results.filter((r) => r.findings.some((f) => f.ruleId === 'PT-06')).length,
      wrongTypeOrDup: results.filter((r) => r.findings.some((f) => ['PT-01', 'PT-02', 'PT-03'].includes(f.ruleId))).length,
    },
    items: results,
    zaloForPartsTeam: partsLines.join('\n'),
    zaloByCvdv,
  };
}
