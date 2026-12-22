/**
 * Module Quản lý Tổng tồn kho xe mới, Phân loại theo dòng xe, Xe đang đặt
 * & Đối chiếu công nợ bán hàng (receivable-reconciliations) — XDV VinFast S42001.
 *
 * Nguyên tắc bắt buộc:
 * - 100% CHỈ ĐỌC (GET-only), dùng phiên DMS đang đăng nhập, không lưu mật khẩu.
 * - Không bịa dữ liệu: nếu API DMS dùng đường dẫn/tên trường khác, xuất JSON chẩn đoán đã ẩn PII
 *   để ánh xạ chuẩn xác 100%.
 * - Tự đọc thụ động các đường dẫn API DMS đang chạy qua Performance Resource Timing API.
 */

import { MISSING_DATA_LABEL } from './config.js';
import { extractList } from './api.js';
import { pickFirst, toDateOrNull, toNumberOrNull } from './normalize.js';
import { buildSchemaTree, collectDistinctEnums } from './dump-sample.js';

const VEH_MS_PER_DAY = 24 * 60 * 60 * 1000;

function vehSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function vehFmtDateShort(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function vehFmtVnd(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}

function vehDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  const a = new Date(fromDt);
  const b = new Date(toDt);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.floor((b.getTime() - a.getTime()) / VEH_MS_PER_DAY);
}

const VEH_OBS_PATHS = new Set();
const VEH_OBS_QUERY_KEYS = new Map();
const VEH_OBS_OTHER_HOSTS = new Set();
let VEH_OBSERVER_STARTED = false;

function vehRecordResourceUrl(rawName, baseOrigin, basePathPrefix) {
  const name = String(rawName || '');
  if (!name || !/^https?:\/\//i.test(name)) return;
  try {
    const u = new URL(name);
    // Bỏ qua file tĩnh JS/CSS/ảnh/font
    if (/\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|map)(\?|$)/i.test(u.pathname)) return;
    if (!/vinfast/i.test(u.hostname)) return;

    if (u.origin === baseOrigin && u.pathname.startsWith(basePathPrefix)) {
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) return;
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) {
        VEH_OBS_PATHS.add(cleanRel);
        const keys = [...u.searchParams.keys()].sort();
        if (keys.length > 0) {
          const prev = VEH_OBS_QUERY_KEYS.get(cleanRel) || new Set();
          keys.forEach((k) => prev.add(k));
          VEH_OBS_QUERY_KEYS.set(cleanRel, prev);
        }
      }
    } else if (
      u.origin !== (typeof window !== 'undefined' && window.location ? window.location.origin : '') ||
      /\/api\//i.test(u.pathname)
    ) {
      // Ghi nhận thêm nếu mảng Bán hàng gọi sang 1 subdomain API VinFast khác (chỉ origin + pathname, ẩn query value)
      const cleanPath = u.pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (/api|sales|vehicle|stock|inventory|order|dms/i.test(`${u.hostname}${cleanPath}`)) {
        VEH_OBS_OTHER_HOSTS.add(`${u.origin}${cleanPath}`);
      }
    }
  } catch (_) {
    // bỏ qua URL lỗi
  }
}

export function vehResetObservedApiCacheForTest() {
  VEH_OBS_PATHS.clear();
  VEH_OBS_QUERY_KEYS.clear();
  VEH_OBS_OTHER_HOSTS.clear();
  VEH_OBSERVER_STARTED = false;
}

/**
 * Mở bộ quan sát thụ động PerformanceObserver (100% read-only, không can thiệp fetch/XHR)
 * và nới bộ đệm lên 1500 mục để Safari không bị đầy 250 mục khi chuyển từ Hậu mãi sang Kinh doanh.
 */
export function initPassiveSalesApiObserver(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (VEH_OBSERVER_STARTED) return;
  VEH_OBSERVER_STARTED = true;

  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(1500);
    }
  } catch (_) {
    // bỏ qua nếu trình duyệt không hỗ trợ
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const e of performance.getEntriesByType('resource') || []) {
        vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
      }
    }
  } catch (_) {
    // bỏ qua
  }

  try {
    if (typeof PerformanceObserver === 'function') {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries() || []) {
          vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
        }
      });
      obs.observe({ entryTypes: ['resource'] });
    }
  } catch (_) {
    // bỏ qua nếu trình duyệt hạn chế
  }
}

/**
 * Đọc thụ động (100% read-only) các đường dẫn API Bán hàng / Kho xe mới / Công nợ
 * mà DMS SPA vừa gọi, qua Performance Resource Timing API + PerformanceObserver.
 */
export function collectObservedSalesApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const entries = performance.getEntriesByType('resource') || [];
    for (const e of entries) {
      vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
    }
  }

  const ignorePattern =
    /(work-orders|warranty\/|detail-technician-reports|files\/|auth\/|user-preferences|user-reports|notifications|announcements|feature-ui-config|feature-config|pending-count|vehicle-model-codes|address-units|survey\/|navigation\/|users\/profile|knowledge-base|support-tickets|workshop-holding|back-order-reports|kpi\b|^dealers(\/|$)|^assets$|^purchase-orders$)/i;

  const allPaths = [...VEH_OBS_PATHS].sort();
  const eligible = allPaths.filter((p) => !ignorePattern.test(p));

  const receivableCandidates = eligible.filter((p) => /(receivable|reconcil|cong-?no)/i.test(p) && !/options$/i.test(p));
  const vehicleOrderCandidates = eligible.filter(
    (p) =>
      /(order|wholesale|allocation|booking|preorder|quota|po\b)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !/options$/i.test(p)
  );
  const vehicleInventoryCandidates = eligible.filter(
    (p) =>
      /(vehicle|inv|stock|car|showroom|warehouse|fleet|unit|vin)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !/options$/i.test(p)
  );
  // Bắt luôn mọi đường dẫn mới không thuộc danh sách hậu mãi (kể cả khi DMS KHÔNG dùng tiền tố sales/)
  const otherSalesCandidates = eligible.filter(
    (p) =>
      !receivableCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !vehicleInventoryCandidates.includes(p) &&
      !/options$|config$|summary$|count$/i.test(p)
  );

  const observedQueryKeys = {};
  for (const [k, setVal] of VEH_OBS_QUERY_KEYS.entries()) {
    if (!ignorePattern.test(k)) {
      observedQueryKeys[k] = [...setVal].sort();
    }
  }

  return {
    allPaths,
    receivableCandidates,
    vehicleInventoryCandidates,
    vehicleOrderCandidates,
    otherSalesCandidates,
    observedOtherHosts: [...VEH_OBS_OTHER_HOSTS].sort(),
    observedQueryKeys,
  };
}

/**
 * Chuẩn hóa tên dòng xe VinFast dễ đọc (giữ nguyên phiên bản Eco / Plus nếu có).
 */
export function vehNormalizeModelName(rawModel, rawVariant = '') {
  const m = String(rawModel || '').trim();
  const v = String(rawVariant || '').trim();
  if (!m) return v || 'Chưa rõ dòng xe';

  let normalized = m
    .replace(/\s+/g, ' ')
    .replace(/^VF[\s\-_]?(\d+)\b/i, (_, num) => `VF ${num}`)
    .replace(/^VF[\s\-_]?e34\b/i, 'VF e34')
    .replace(/^MINIO[\s\-_]?GREEN\b/i, 'Minio Green')
    .replace(/^HERIO[\s\-_]?GREEN\b/i, 'Herio Green')
    .replace(/^NERIO[\s\-_]?GREEN\b/i, 'Nerio Green')
    .replace(/^LIMO[\s\-_]?GREEN\b/i, 'Limo Green')
    .replace(/^EC[\s\-_]?VAN\b/i, 'EC Van');

  if (v && !normalized.toLowerCase().includes(v.toLowerCase())) {
    normalized = `${normalized} ${v}`.trim();
  }
  return normalized;
}

/**
 * Phân loại trạng thái 1 xe / 1 đơn đặt xe vào 4 nhóm:
 * - IN_STOCK: Sẵn tại kho / Showroom sẵn giao
 * - ON_ORDER: Đang đặt nhà máy / Chờ phân bổ / Đang vận chuyển
 * - RESERVED: Đã giữ chỗ / Đặt cọc / Đã ghép hợp đồng chờ giao
 * - EXCLUDED: Đã giao khách / Đã bán / Đã hủy
 */
export function vehClassifyStatus(rawStatus, sourceType = 'inventory') {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|REJECT|HỦY|TU CHOI|TỪ CHỐI)/i.test(upper)) {
    return { bucket: 'EXCLUDED', label: st || 'Đã hủy' };
  }
  if (/(DELIVERED|HANDED_OVER|HANDOVER_DONE|SOLD|COMPLETED|FINISHED|CLOSED|ĐÃ GIAO|ĐÃ BÁN|HOÀN TẤT)/i.test(upper)) {
    return { bucket: 'EXCLUDED', label: st || 'Đã giao' };
  }
  if (/(RESERVED|BOOKED|DEPOSIT|HOLD|MATCHED|CONTRACT|WAIT_HANDOVER|ALLOCATED_TO_CUSTOMER|GIỮ CHỖ|ĐẶT CỌC|CHỜ GIAO|GHÉP XE)/i.test(upper)) {
    return { bucket: 'RESERVED', label: st || 'Đã giữ chỗ / Chờ giao' };
  }
  if (
    /(ON_ORDER|ORDERED|IN_TRANSIT|TRANSIT|SHIPPING|DISPATCHED|ALLOCATED|PENDING|CONFIRMED|SUBMITTED|APPROVED|PROCESSING|PRODUCING|MANUFACTURING|DRAFT|WAIT_DELIVERY|WAIT_ALLOCATION|WAIT_APPROVAL|PURCHASED|ĐANG ĐẶT|CHỜ VỀ|ĐANG VẬN CHUYỂN|ĐÃ ĐẶT|CHỜ PHÂN BỔ|CHỜ DUYỆT|NHÁP)/i.test(
      upper
    )
  ) {
    return { bucket: 'ON_ORDER', label: st || 'Đang đặt / Chờ về' };
  }
  if (/(IN_STOCK|AVAILABLE|READY|ON_HAND|AT_DEALER|SHOWROOM|RECEIVED|ARRIVED|STORED|STOCK|WAREHOUSE|TỒN KHO|SẴN|TẠI KHO)/i.test(upper)) {
    return { bucket: 'IN_STOCK', label: st || 'Sẵn tại kho' };
  }

  if (sourceType === 'order') {
    return { bucket: 'ON_ORDER', label: st || 'Đang đặt' };
  }
  if (sourceType === 'receivable') {
    return { bucket: 'ON_ORDER', label: st || 'Đối chiếu / Chờ xử lý' };
  }
  return { bucket: 'IN_STOCK', label: st || 'Tồn kho' };
}

function vehExtractRow(raw, sourceType, now) {
  if (!raw || typeof raw !== 'object') return null;

  const rawStatus = pickFirst(raw, [
    'stockStatus',
    'inventoryStatus',
    'vehicleStatus',
    'orderStatus',
    'allocationStatus',
    'deliveryStatus',
    'reconciliationStatus',
    'statusLabel',
    'statusLabels.labelVi',
    'statusName',
    'status',
  ]);
  const cls = vehClassifyStatus(rawStatus, sourceType);

  const rawModel = pickFirst(raw, [
    'vehicleModelName',
    'modelName',
    'carModelName',
    'vehicle.modelName',
    'model.name',
    'productName',
    'vehicleName',
    'carModel',
    'model',
    'modelCode',
    'vehicleModelCode',
    'seriesName',
    'lineName',
    'skuName',
  ]);
  const rawVariant = pickFirst(raw, [
    'variantName',
    'trimName',
    'gradeName',
    'versionName',
    'vehicleVersion',
    'variant',
    'grade',
    'trim',
  ]);
  const model = vehNormalizeModelName(rawModel, rawVariant);

  const color = String(
    pickFirst(raw, [
      'exteriorColorName',
      'exteriorColor',
      'colorName',
      'vehicleColor',
      'color',
      'paintColor',
      'extColor',
    ]) || ''
  ).trim();
  const interiorColor = String(
    pickFirst(raw, ['interiorColorName', 'interiorColor', 'intColor']) || ''
  ).trim();

  const vin = String(pickFirst(raw, ['vin', 'chassisNumber', 'vehicleVin', 'vehicle.vin']) || '').trim().toUpperCase();
  const orderNumber = String(
    pickFirst(raw, [
      'orderNumber',
      'salesOrderNumber',
      'dealerOrderNumber',
      'purchaseNumber',
      'poNumber',
      'reconciliationNumber',
      'reconciliationCode',
      'documentNumber',
      'code',
      'contractNumber',
    ]) || ''
  ).trim();

  const warehouse = String(
    pickFirst(raw, [
      'warehouseName',
      'storageLocation',
      'slocName',
      'sloc',
      'locationName',
      'location',
      'branchName',
      'dealerName',
      'plantName',
    ]) || ''
  ).trim();

  const rawQty = toNumberOrNull(
    pickFirst(raw, [
      'remainingQuantity',
      'pendingQuantity',
      'orderQuantity',
      'totalOrderQuantity',
      'totalQuantity',
      'quantity',
      'qty',
      'vehicleCount',
      'unitCount',
    ])
  );
  const quantity = !vin && rawQty !== null && rawQty > 0 ? Math.round(rawQty) : 1;

  const etaDt = toDateOrNull(
    pickFirst(raw, [
      'expectedDeliveryDate',
      'estimatedDeliveryDate',
      'etaDate',
      'eta',
      'plannedDeliveryDate',
      'deliveryDate',
    ])
  );
  const orderDt = toDateOrNull(
    pickFirst(raw, ['orderDate', 'orderedAt', 'receivedDate', 'arrivalDate', 'inStockDate', 'createdAt'])
  );

  const amount =
    toNumberOrNull(
      pickFirst(raw, [
        'totalAmountInclTax',
        'totalAmount',
        'receivableAmount',
        'wholesalePrice',
        'dealerPrice',
        'retailPrice',
        'unitPrice',
        'price',
        'amount',
      ])
    ) || 0;

  const paidAmount =
    toNumberOrNull(pickFirst(raw, ['paidAmount', 'settledAmount', 'receivedAmount', 'depositAmount'])) || 0;
  const outstandingAmount =
    toNumberOrNull(pickFirst(raw, ['remainingAmount', 'outstandingAmount', 'unpaidAmount', 'balanceAmount', 'debtAmount'])) ??
    (amount > paidAmount ? amount - paidAmount : 0);

  const daysInStock = cls.bucket === 'IN_STOCK' && orderDt ? vehDiffDays(orderDt, now) : null;
  const note = String(pickFirst(raw, ['note', 'remark', 'remarks', 'description', 'reason']) || '').trim();

  // Nhận biết bản ghi có thông tin xe cụ thể hay chỉ là dòng đối chiếu tài chính thuần
  const hasVehicleIdentity = Boolean(vin || rawModel || color);

  return {
    id: String(raw.id || raw._id || vin || orderNumber || ''),
    sourceType,
    bucket: cls.bucket,
    statusRaw: String(rawStatus || ''),
    statusLabel: cls.label,
    model,
    rawModel: String(rawModel || ''),
    variant: String(rawVariant || ''),
    color: color || '--',
    interiorColor,
    vin,
    orderNumber,
    warehouse,
    quantity,
    etaDate: etaDt ? etaDt.toISOString() : null,
    orderDate: orderDt ? orderDt.toISOString() : null,
    daysInStock,
    amount,
    paidAmount,
    outstandingAmount,
    note,
    hasVehicleIdentity,
  };
}

/**
 * Bước 0 + Quét dò endpoint Bán hàng / Kho xe mới / Xe đang đặt / Đối chiếu công nợ (CHỈ ĐỌC GET).
 */
export async function discoverVehicleStockApi({
  client,
  config = {},
  customInventoryEndpoint = '',
  customOrderEndpoint = '',
  customReceivableEndpoint = '',
  onProgress = () => {},
} = {}) {
  const isRealBrowser = typeof window !== 'undefined' && typeof performance !== 'undefined';
  const probeDelayMs = isRealBrowser ? 220 : 0;
  const vehCfg = config?.vehicleStock || {};
  const observed = collectObservedSalesApiPaths(config?.api?.baseUrl);

  const cleanList = (arr) =>
    [...new Set(arr.map((p) => String(p || '').trim().replace(/^\/+|\/+$/g, '')).filter(Boolean))];

  const receivablePool = cleanList([
    customReceivableEndpoint,
    vehCfg.customReceivableEndpoint,
    ...observed.receivableCandidates,
    ...(vehCfg.candidateReceivableEndpoints || []),
  ]);

  const inventoryPool = cleanList([
    customInventoryEndpoint,
    vehCfg.customInventoryEndpoint,
    ...observed.vehicleInventoryCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateInventoryEndpoints || []),
  ]);

  const orderPool = cleanList([
    customOrderEndpoint,
    vehCfg.customOrderEndpoint,
    ...observed.vehicleOrderCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateOrderEndpoints || []),
  ]);

  let sessionExpired = false;
  let rateLimited = false;
  const alreadySucceeded = new Map();

  async function probePool(pool, label, triedLog) {
    let winningEndpoint = null;
    let items = [];
    let sample = null;

    for (const ep of pool) {
      if (sessionExpired || rateLimited) break;
      if (alreadySucceeded.has(ep)) {
        const cached = alreadySucceeded.get(ep);
        triedLog.push({ endpoint: ep, status: 200, itemCount: cached.items.length, shape: cached.shape, reused: true });
        continue;
      }
      if (triedLog.length > 0 && probeDelayMs > 0) await vehSleep(probeDelayMs);
      onProgress(`Đang dò API ${label}: GET ${ep}...`);
      try {
        const payload = await client.get(ep, { page: 1, limit: 30 }, { retry429Max: 1 });
        const parsed = extractList(payload);
        triedLog.push({ endpoint: ep, status: 200, itemCount: parsed.items.length, shape: parsed.shape });
        if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
          winningEndpoint = ep;
          items = parsed.items;
          sample = parsed.items.slice(0, 3);
          alreadySucceeded.set(ep, { items, shape: parsed.shape });
          break;
        }
      } catch (err) {
        const st = err?.status || 'ERR';
        triedLog.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
        if (st === 401) {
          sessionExpired = true;
          break;
        }
        if (st === 429) {
          rateLimited = true;
          break;
        }
      }
    }

    return { winningEndpoint, items, sample };
  }

  const triedReceivables = [];
  const triedInventory = [];
  const triedOrders = [];

  // Ưu tiên dò đúng receivable-reconciliations trước nếu user đang ở trang đó
  const recRes = await probePool(receivablePool, 'Đối chiếu công nợ', triedReceivables);
  const invRes = await probePool(inventoryPool, 'Tồn kho xe mới', triedInventory);
  const ordRes = await probePool(orderPool, 'Xe đang đặt', triedOrders);

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'vehicleStockDiscovery',
    currentPagePath: typeof window !== 'undefined' && window.location ? window.location.pathname : '',
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningReceivableEndpoint: recRes.winningEndpoint,
    sessionExpired,
    rateLimited,
    observedDmsApiPaths: observed.allPaths,
    observedOtherHosts: observed.observedOtherHosts,
    observedQueryKeys: observed.observedQueryKeys,
    observedSalesCandidates: {
      receivable: observed.receivableCandidates,
      inventory: observed.vehicleInventoryCandidates,
      order: observed.vehicleOrderCandidates,
      otherSales: observed.otherSalesCandidates,
    },
    triedReceivables,
    triedInventory,
    triedOrders,
    inventorySampleSchema: invRes.sample && invRes.sample.length > 0 ? buildSchemaTree(invRes.sample) : null,
    orderSampleSchema: ordRes.sample && ordRes.sample.length > 0 ? buildSchemaTree(ordRes.sample) : null,
    receivableSampleSchema: recRes.sample && recRes.sample.length > 0 ? buildSchemaTree(recRes.sample) : null,
    distinctEnums: {
      inventory: invRes.items.length > 0 ? collectDistinctEnums(invRes.items) : null,
      order: ordRes.items.length > 0 ? collectDistinctEnums(ordRes.items) : null,
      receivable: recRes.items.length > 0 ? collectDistinctEnums(recRes.items) : null,
    },
  };

  return {
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningReceivableEndpoint: recRes.winningEndpoint,
    inventoryItems: invRes.items,
    orderItems: ordRes.items,
    receivableItems: recRes.items,
    observedPaths: observed.allPaths,
    sessionExpired,
    rateLimited,
    diagnosticJson,
  };
}

/**
 * Tổng hợp Tổng tồn kho xe mới, phân theo Dòng xe (số lượng + màu sắc),
 * Danh sách Xe đang đặt, và tóm tắt Đối chiếu công nợ (receivable-reconciliations).
 */
export function analyzeVehicleStock(
  { inventoryItems = [], orderItems = [], receivableItems = [] } = {},
  config = {},
  nowInput = new Date()
) {
  const now = toDateOrNull(nowInput) || new Date();
  const seenVins = new Set();

  const inStockList = [];
  const onOrderList = [];
  const reservedList = [];
  const excludedCount = { count: 0 };

  const pushNormalized = (item) => {
    if (!item) return;
    if (item.bucket === 'EXCLUDED') {
      excludedCount.count += item.quantity;
      return;
    }
    if (item.vin) {
      if (seenVins.has(item.vin)) return;
      seenVins.add(item.vin);
    }
    if (item.bucket === 'IN_STOCK') inStockList.push(item);
    else if (item.bucket === 'RESERVED') reservedList.push(item);
    else onOrderList.push(item);
  };

  for (const raw of inventoryItems || []) {
    const row = vehExtractRow(raw, 'inventory', now);
    if (row) pushNormalized(row);
  }

  for (const raw of orderItems || []) {
    const row = vehExtractRow(raw, 'order', now);
    if (row) pushNormalized(row);
  }

  // Xử lý dữ liệu Đối chiếu công nợ (receivable-reconciliations)
  const receivableList = [];
  let totalReceivableVnd = 0;
  let totalPaidVnd = 0;
  let totalOutstandingVnd = 0;

  for (const raw of receivableItems || []) {
    const row = vehExtractRow(raw, 'receivable', now);
    if (!row) continue;
    receivableList.push(row);
    totalReceivableVnd += row.amount || 0;
    totalPaidVnd += row.paidAmount || 0;
    totalOutstandingVnd += row.outstandingAmount || 0;

    // Nếu bản ghi đối chiếu có thông tin xe (VIN hoặc dòng xe) và chưa xuất hiện trong inventory/order -> đưa vào bảng tồn/đặt xe luôn!
    if (row.hasVehicleIdentity && row.bucket !== 'EXCLUDED') {
      pushNormalized(row);
    }
  }

  // Tổng hợp theo từng dòng xe
  const modelMap = new Map();
  const ensureModel = (modelName) => {
    const key = modelName || 'Chưa rõ dòng xe';
    if (!modelMap.has(key)) {
      modelMap.set(key, {
        model: key,
        inStock: 0,
        onOrder: 0,
        reserved: 0,
        total: 0,
        colorCounts: new Map(),
        sampleVins: [],
      });
    }
    return modelMap.get(key);
  };

  const addToModel = (item, field) => {
    const m = ensureModel(item.model);
    m[field] += item.quantity;
    m.total += item.quantity;
    if (item.color && item.color !== '--') {
      m.colorCounts.set(item.color, (m.colorCounts.get(item.color) || 0) + item.quantity);
    }
    if (item.vin && m.sampleVins.length < 5) {
      m.sampleVins.push(item.vin);
    }
  };

  for (const x of inStockList) addToModel(x, 'inStock');
  for (const x of onOrderList) addToModel(x, 'onOrder');
  for (const x of reservedList) addToModel(x, 'reserved');

  const byModel = [...modelMap.values()]
    .map((m) => {
      const colorsArr = [...m.colorCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([c, cnt]) => `${c} (${cnt})`);
      return {
        model: m.model,
        inStock: m.inStock,
        onOrder: m.onOrder,
        reserved: m.reserved,
        total: m.total,
        colorsText: colorsArr.join(', ') || '--',
        sampleVins: m.sampleVins,
      };
    })
    .sort((a, b) => b.total - a.total || a.model.localeCompare(b.model));

  const inStockCount = inStockList.reduce((s, x) => s + x.quantity, 0);
  const onOrderCount = onOrderList.reduce((s, x) => s + x.quantity, 0);
  const reservedCount = reservedList.reduce((s, x) => s + x.quantity, 0);
  const totalAll = inStockCount + onOrderCount + reservedCount;

  // Sắp xếp danh sách xe đang đặt theo ETA gần nhất trước
  onOrderList.sort((a, b) => {
    if (a.etaDate && b.etaDate) return a.etaDate.localeCompare(b.etaDate);
    if (a.etaDate) return -1;
    if (b.etaDate) return 1;
    return a.model.localeCompare(b.model);
  });

  // Sắp xếp xe sẵn kho theo số ngày tồn kho giảm dần (xe tồn lâu nổi lên trên)
  inStockList.sort((a, b) => (b.daysInStock ?? -1) - (a.daysInStock ?? -1) || a.model.localeCompare(b.model));

  const dealerName = config?.dealer?.name || 'XDV VinFast S42001';
  const dateStr = vehFmtDateShort(now);
  const zaloLines = [
    `BÁO CÁO TỒN KHO XE MỚI (${dealerName} - ${dateStr})`,
    `Tổng xe đang quản lý: ${totalAll} xe (Sẵn kho: ${inStockCount} | Đang đặt/chờ về: ${onOrderCount} | Giữ chỗ: ${reservedCount})`,
    '',
    '1. Chi tiết theo dòng xe:',
  ];
  if (byModel.length === 0) {
    zaloLines.push('Chưa đọc được dữ liệu xe mới từ DMS.');
  } else {
    byModel.forEach((m, idx) => {
      const parts = [];
      if (m.inStock > 0) parts.push(`sẵn kho ${m.inStock}`);
      if (m.onOrder > 0) parts.push(`đang đặt ${m.onOrder}`);
      if (m.reserved > 0) parts.push(`giữ chỗ ${m.reserved}`);
      const colorNote = m.colorsText && m.colorsText !== '--' ? ` [${m.colorsText}]` : '';
      zaloLines.push(`${idx + 1}. ${m.model}: ${m.total} xe (${parts.join(', ')})${colorNote}`);
    });
  }

  if (onOrderList.length > 0) {
    zaloLines.push('', `2. Xe đang đặt / chờ về (${onOrderCount} xe):`);
    onOrderList.slice(0, 12).forEach((o, idx) => {
      const code = o.orderNumber || o.vin || MISSING_DATA_LABEL;
      const eta = o.etaDate ? `, dự kiến về ${vehFmtDateShort(o.etaDate)}` : '';
      const qtyTxt = o.quantity > 1 ? ` x${o.quantity}` : '';
      zaloLines.push(`${idx + 1}. ${o.model}${qtyTxt} (${o.color}) - ${code}: ${o.statusLabel}${eta}`);
    });
    if (onOrderList.length > 12) {
      zaloLines.push(`... và ${onOrderList.length - 12} đơn/xe khác.`);
    }
  }

  if (receivableList.length > 0) {
    zaloLines.push(
      '',
      `3. Đối chiếu công nợ bán hàng: ${receivableList.length} dòng | Tổng công nợ: ${vehFmtVnd(totalReceivableVnd)} | Còn lại: ${vehFmtVnd(totalOutstandingVnd)}`
    );
  }

  const tsvRows = [
    ['Dòng xe', 'Sẵn tại kho', 'Đang đặt / Chờ về', 'Đã giữ chỗ', 'Tổng cộng', 'Phân bổ màu sắc'].join('\t'),
    ...byModel.map((m) => [m.model, m.inStock, m.onOrder, m.reserved, m.total, m.colorsText].join('\t')),
    ['TỔNG CỘNG', inStockCount, onOrderCount, reservedCount, totalAll, ''].join('\t'),
  ];

  return {
    analyzedAt: now.toISOString(),
    summary: {
      totalAll,
      inStockCount,
      onOrderCount,
      reservedCount,
      excludedCount: excludedCount.count,
      modelCount: byModel.length,
      receivableCount: receivableList.length,
      totalReceivableVnd,
      totalPaidVnd,
      totalOutstandingVnd,
    },
    byModel,
    inStockList,
    onOrderList,
    reservedList,
    receivableList,
    zaloMessage: zaloLines.join('\n'),
    tsvText: tsvRows.join('\n'),
  };
}

/**
 * Chuẩn bị dữ liệu 4 sheet để xuất Excel (SheetJS) khi người dùng bấm Xuất Excel.
 */
export function buildVehicleStockExcelSheets(analysis) {
  if (!analysis) return [];
  const sheets = [];

  sheets.push({
    name: 'TongHop_DongXe',
    rows: (analysis.byModel || []).map((m, idx) => ({
      STT: idx + 1,
      'Dòng xe': m.model,
      'Sẵn tại kho': m.inStock,
      'Đang đặt / Chờ về': m.onOrder,
      'Đã giữ chỗ': m.reserved,
      'Tổng cộng': m.total,
      'Màu sắc': m.colorsText,
    })),
  });

  if ((analysis.onOrderList || []).length > 0) {
    sheets.push({
      name: 'Xe_DangDat',
      rows: analysis.onOrderList.map((o, idx) => ({
        STT: idx + 1,
        'Mã đơn / Hợp đồng': o.orderNumber || '--',
        'Dòng xe': o.model,
        'Màu ngoại thất': o.color,
        'Số lượng': o.quantity,
        VIN: o.vin || '--',
        'Trạng thái': o.statusLabel,
        'Ngày đặt': vehFmtDateShort(o.orderDate) || '--',
        'Dự kiến về (ETA)': vehFmtDateShort(o.etaDate) || '--',
        'Kho / Chi nhánh': o.warehouse || '--',
        'Giá trị (VNĐ)': o.amount ? Math.round(o.amount) : '',
      })),
    });
  }

  if ((analysis.inStockList || []).length > 0) {
    sheets.push({
      name: 'TonKho_SanGiao',
      rows: analysis.inStockList.map((v, idx) => ({
        STT: idx + 1,
        VIN: v.vin || '--',
        'Dòng xe': v.model,
        'Màu ngoại thất': v.color,
        'Nội thất': v.interiorColor || '--',
        'Số lượng': v.quantity,
        'Trạng thái': v.statusLabel,
        'Kho / Showroom': v.warehouse || '--',
        'Tồn kho (ngày)': v.daysInStock ?? '',
        'Giá trị (VNĐ)': v.amount ? Math.round(v.amount) : '',
      })),
    });
  }

  if ((analysis.receivableList || []).length > 0) {
    sheets.push({
      name: 'CongNo_DoiChieu',
      rows: analysis.receivableList.map((r, idx) => ({
        STT: idx + 1,
        'Mã chứng từ': r.orderNumber || r.id || '--',
        'Dòng xe': r.model,
        VIN: r.vin || '--',
        'Trạng thái': r.statusLabel,
        'Tổng tiền': r.amount ? Math.round(r.amount) : 0,
        'Đã thanh toán': r.paidAmount ? Math.round(r.paidAmount) : 0,
        'Còn phải thu/trả': r.outstandingAmount ? Math.round(r.outstandingAmount) : 0,
        'Ghi chú': r.note || '',
      })),
    });
  }

  return sheets;
}
