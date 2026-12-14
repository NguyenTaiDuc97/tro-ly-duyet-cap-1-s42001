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
import { buildSchemaTree } from './dump-sample.js';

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
      orderSampleSchema: orderRawSample ? buildSchemaTree(orderRawSample) : null,
      inventorySampleSchema: inventoryRawSample ? buildSchemaTree(inventoryRawSample) : null,
    },
  };
}

/**
 * Chuẩn hóa loại đơn đặt hàng phụ tùng: URGENT_VOR | VOR | STOCK | OTHER.
 */
export function classifyPartOrderType(rawTypeText) {
  const s = String(rawTypeText || '').trim().toUpperCase();
  if (!s) return { code: 'OTHER', label: 'Khác / Chưa rõ' };
  if (/(URGENT[\s_-]*VOR|UREN[\s_-]*VOR|U-?VOR|EMERGENCY|KHẨN|URGENT)/i.test(s)) {
    return { code: 'URGENT_VOR', label: 'Urgent VOR' };
  }
  if (/\bVOR\b|VEHICLE[\s_-]*OFF[\s_-]*ROAD/i.test(s)) {
    return { code: 'VOR', label: 'VOR' };
  }
  if (/(STOCK|NORMAL|STANDARD|REGULAR|ROUTINE|THƯỜNG|DỰ TRỮ|TỒN KHO|REPLENISH)/i.test(s)) {
    return { code: 'STOCK', label: 'Đơn thường' };
  }
  return { code: 'OTHER', label: String(rawTypeText).trim() };
}

/**
 * Chuẩn hóa trạng thái đơn đặt hàng phụ tùng.
 */
export function classifyPartOrderStatus(rawStatus) {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (/(CANCEL|VOID|REJECT|DELETED|HỦY|TỪ CHỐI)/i.test(s)) return 'CANCELLED';
  if (/(RECEIVED|DELIVERED|COMPLETED|GRN|IN_STOCK|ARRIVED|CLOSED|ĐÃ NHẬN|ĐÃ NHẬP|HOÀN THÀNH)/i.test(s)) return 'RECEIVED';
  if (/(BACKORDER|BACK_ORDER|\bBO\b|OUT_OF_STOCK|SHORTAGE|CHỜ HÀNG|THIẾU HÀNG)/i.test(s)) return 'BACKORDER';
  if (/(DRAFT|NEW|CREATED|NHÁP)/i.test(s)) return 'DRAFT';
  if (/(PENDING|WAIT.*APPROV|SUBMITTED|CHỜ DUYỆT)/i.test(s)) return 'PENDING_APPROVAL';
  return 'ORDERED';
}

/**
 * Chuẩn hóa 1 bản ghi đơn đặt hàng phụ tùng từ JSON thô của DMS.
 */
export function normalizePartOrderRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const orderNumber = String(
    pickFirst(raw, [
      'orderNumber',
      'poNumber',
      'purchaseOrderNumber',
      'partOrderNumber',
      'code',
      'number',
      'id',
    ]) || MISSING_DATA_LABEL
  ).trim();

  const rawType = pickFirst(raw, [
    'orderType',
    'purchaseOrderType',
    'partOrderType',
    'type',
    'priority',
    'orderCategory',
    'orderTypeLabel',
  ]);
  const typeInfo = classifyPartOrderType(rawType);

  const rawStatus = String(
    pickFirst(raw, ['status', 'orderStatus', 'poStatus', 'deliveryStatus', 'approvalStatus']) || ''
  ).trim();
  const statusGroup = classifyPartOrderStatus(rawStatus);

  const workOrderNumber = String(
    pickFirst(raw, ['workOrderNumber', 'woNumber', 'repairOrderNumber', 'workOrder.workOrderNumber']) || ''
  ).trim();
  const vin = String(pickFirst(raw, ['vin', 'vehicleVin', 'asset.vin', 'workOrder.vin']) || '').trim().toUpperCase();
  const licensePlate = String(
    pickFirst(raw, ['licensePlate', 'plateNumber', 'vehiclePlate', 'workOrder.licensePlate']) || ''
  ).trim();

  const cvdvFullName = String(
    pickFirst(raw, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'workOrder.assignedServiceAdvisorName',
      'advisorName',
      'requestedByName',
      'createdByName',
    ]) || MISSING_DATA_LABEL
  ).trim();

  const createdAt = toDateOrNull(pickFirst(raw, ['createdAt', 'orderDate', 'orderedAt', 'submittedAt']));
  const etaDate = toDateOrNull(
    pickFirst(raw, ['etaDate', 'expectedDeliveryDate', 'estimatedDeliveryDate', 'eta', 'promisedDate'])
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
    orderType: typeInfo.code,
    orderTypeLabel: typeInfo.label,
    rawStatus,
    statusGroup,
    workOrderNumber,
    vin,
    licensePlate,
    cvdvFullName,
    createdAt,
    etaDate,
    receivedAt,
    items,
    totalAmount: toNumberOrNull(pickFirst(raw, ['totalAmount', 'totalPrice', 'grandTotal'])),
    note: String(pickFirst(raw, ['note', 'remarks', 'dealerNote']) || '').trim(),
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

  const orders = (rawOrders || [])
    .map((r) => (r && r.statusGroup && r.orderTypeLabel && Array.isArray(r.items) ? r : normalizePartOrderRecord(r)))
    .filter(Boolean);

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

    // PT-01: Kiểm soát đúng loại đơn VOR / Urgent VOR
    if (isVorFamily) {
      if (!ord.workOrderNumber || !ord.vin) {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} nhưng thiếu ${!ord.workOrderNumber ? 'mã WO' : ''}${!ord.workOrderNumber && !ord.vin ? ' và ' : ''}${!ord.vin ? 'số VIN' : ''}.`,
          `Đơn ${ord.orderTypeLabel} bắt buộc gắn đúng WO xe đang nằm xưởng với VIN nha, không đúng là dễ bị hãng phạt đó.`
        );
      } else if (linkedWo && linkedWoClosed && ord.statusGroup !== 'RECEIVED') {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} gắn WO ${ord.workOrderNumber} nhưng WO này đã đóng (${linkedWoStatus || 'INVOICED'}).`,
          `WO ${ord.workOrderNumber} đã đóng rồi mà vẫn đang treo đơn ${ord.orderTypeLabel}, check lại kẻo đặt nhầm nha.`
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
          `Soát lại mấy mã bảo dưỡng thường trên đơn ${ord.orderTypeLabel} xem có thật sự xe nằm xưởng không nha, tránh bị cắt hỗ trợ VOR.`
        );
      }
    }

    // PT-02: Đặt trùng mã phụ tùng trên cùng VIN/WO trong 14 ngày
    const entityKey = ord.vin || (ord.workOrderNumber ? `WO:${ord.workOrderNumber.toUpperCase()}` : '');
    if (entityKey) {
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
            `Mã ${li.partCode} đang bị đặt trùng với đơn ${siblings[0].orderNumber}, check hủy bớt 1 đơn giúp a kẻo dư tồn kho nha.`
          );
          break;
        }
      }
    }

    // PT-03: Kho S42001 đang có tồn nhưng vẫn đặt VOR / Urgent VOR
    if (isVorFamily && ord.statusGroup !== 'RECEIVED' && stockMap.size > 0) {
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
          `Kho mình đang còn tồn ${desc}, check lấy hàng kho ra lắp trước chứ đừng đẩy ${ord.orderTypeLabel} nha.`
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

    // PT-05: Quá ETA hoặc Backorder treo lâu
    const waitDays = ord.createdAt ? partsDiffDays(ord.createdAt, now) : null;
    if (ord.statusGroup === 'ORDERED' || ord.statusGroup === 'BACKORDER') {
      const overdueEtaDays = ord.etaDate ? partsDiffDays(ord.etaDate, now) : null;
      const limitDays = maxWait[ord.orderType] ?? 4;
      const isBackorder =
        ord.statusGroup === 'BACKORDER' ||
        ord.items.some((li) => li.backorderQty > 0 || /BACKORDER|\bBO\b/i.test(li.lineStatus));

      if (overdueEtaDays !== null && overdueEtaDays > 0) {
        add(
          'PT-05',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} quá hạn ETA ${overdueEtaDays} ngày (ETA ${partsFmtDateShort(ord.etaDate)}).`,
          `Hối kho VinFast đơn ${ord.orderNumber} (quá ETA ${overdueEtaDays} ngày) và báo CVDV ${ord.cvdvFullName} gọi cập nhật khách nha.`,
          'BOTH'
        );
      } else if (isBackorder || (waitDays !== null && waitDays > limitDays)) {
        const reason = isBackorder
          ? `đang Backorder (chờ hàng hãng${waitDays !== null ? `, mở ${waitDays} ngày` : ''})`
          : `đã đặt ${waitDays} ngày (> ngưỡng ${limitDays} ngày của ${ord.orderTypeLabel}) chưa thấy hàng về`;
        add(
          'PT-05',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} ${reason}.`,
          `Check lại tiến độ giao hàng đơn ${ord.orderNumber} (${reason}) với kho hãng, nhớ báo trước cho khách khỏi gọi tổng đài khiếu nại nha.`,
          'BOTH'
        );
      }
    }

    // PT-06: Hàng đã về kho XDV nhưng quá 2–4 ngày chưa lắp / chưa đóng WO
    if (ord.statusGroup === 'RECEIVED' && ord.receivedAt && (!linkedWo || !linkedWoClosed)) {
      const daysInStock = partsDiffDays(ord.receivedAt, now);
      if (daysInStock !== null && daysInStock >= receivedWarnDays && (ord.workOrderNumber || ord.vin)) {
        const sev = daysInStock >= receivedRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
        add(
          'PT-06',
          sev,
          `Hàng đã về kho ${daysInStock} ngày (từ ${partsFmtDateShort(ord.receivedAt)}) nhưng WO ${ord.workOrderNumber || '--'} chưa đóng/chưa xuất lắp.`,
          `Phụ tùng xe ${ord.licensePlate || ord.vin} (${ord.orderNumber}) về kho ${daysInStock} ngày rồi, gọi hẹn khách vào lắp sớm kẻo tồn kho với kéo dài ngày lưu xưởng nha.`,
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
      severity,
      findings,
      topIssue: findings[0]?.message || 'Đang đúng tiến độ',
    });
  }

  results.sort((a, b) => {
    const rank = { RED: 0, YELLOW: 1, GREEN: 2 };
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
    const typeRank = { URGENT_VOR: 0, VOR: 1, STOCK: 2, OTHER: 3 };
    return (typeRank[a.orderType] ?? 9) - (typeRank[b.orderType] ?? 9);
  });

  // Gom tin nhắn Zalo cho Bộ phận Phụ tùng
  const partsTeamIssues = results.filter((r) =>
    r.findings.some((f) => (f.target === 'PARTS' || f.target === 'BOTH') && f.severity === SEVERITY.RED)
  );
  const partsLines = [];
  if (partsTeamIssues.length > 0) {
    partsLines.push(`Bộ phận Phụ tùng ơi, check xử lý gấp dùm a ${partsTeamIssues.length} đơn đặt hàng này nha:`);
    partsTeamIssues.slice(0, 10).forEach((ord, idx) => {
      const meta = [ord.orderTypeLabel, ord.licensePlate || ord.vin, ord.workOrderNumber ? `WO ${ord.workOrderNumber}` : '']
        .filter(Boolean)
        .join(' - ');
      const act = ord.findings.find((f) => f.severity === SEVERITY.RED)?.action || ord.topIssue;
      partsLines.push(`${idx + 1}. ${ord.orderNumber} (${meta}): ${act}`);
    });
    partsLines.push('Xử lý xong báo lại a để cập nhật cho CVDV với khách nha!');
  }

  // Gom tin nhắn Zalo cho từng CVDV (HỌ TÊN ĐẦY ĐỦ): hàng về chưa lắp (PT-06) + hàng trễ ETA cần báo khách (PT-05)
  const cvdvMap = new Map();
  for (const ord of results) {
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
      lines.push(`Có ${entries.length} đơn phụ tùng cần CVDV theo dõi khách (chưa rõ tên CVDV, anh em nhận giùm a):`);
    } else {
      lines.push(`${cvdvFullName} ơi, check phụ tùng mấy xe này để báo khách giúp a nha:`);
    }
    entries.forEach(({ ord, findings }, idx) => {
      const carTxt = ord.licensePlate || ord.vin || ord.workOrderNumber || ord.orderNumber;
      const partName = ord.items[0]?.partName || ord.items[0]?.partCode || 'phụ tùng';
      const f = findings[0];
      if (f.ruleId === 'PT-06') {
        lines.push(`${idx + 1}. Xe ${carTxt} (${ord.orderNumber} - ${partName}): hàng về kho mấy ngày rồi, gọi hẹn khách vô lắp sớm giúp a nha.`);
      } else {
        lines.push(`${idx + 1}. Xe ${carTxt} (${ord.orderNumber} - ${partName}): hàng đang chậm (${f.message}), gọi báo trước cho khách yên tâm kẻo khách gọi tổng đài nha.`);
      }
    });
    lines.push('Gọi khách xong nhắn lại a nắm nha!');
    zaloByCvdv.push({ cvdvFullName, count: entries.length, zaloMessage: lines.join('\n') });
  }

  return {
    scannedAt: now.toISOString(),
    total: results.length,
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
