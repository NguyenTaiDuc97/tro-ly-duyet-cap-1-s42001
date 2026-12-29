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

export function vehFmtVndShort(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  const abs = Math.abs(v);
  if (abs >= 1e9) {
    const ty = v / 1e9;
    return `${ty.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} tỷ`;
  }
  if (abs >= 1e6) {
    const tr = v / 1e6;
    return `${tr.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 1 })} tr`;
  }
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
const VEH_OBS_SAFE_PARAMS = new Map();
const VEH_OBS_OTHER_HOSTS = new Set();
let VEH_OBSERVER_STARTED = false;

// Chỉ cho phép ghi nhận GIÁ TRỊ của các tham số lọc kỹ thuật/enum (tuyệt đối KHÔNG chứa PII như SĐT/tên/VIN/search)
const VEH_SAFE_PARAM_KEYS = new Set([
  'division',
  'divisions',
  'assettype',
  'vehicletype',
  'ordertype',
  'ordertypes',
  'purchaseordertype',
  'purchaseordercategory',
  'salesordertype',
  'producttype',
  'type',
  'category',
  'status',
  'statuses',
  'stockstatus',
  'inventorystatus',
  'tab',
  'scope',
  'source',
  'companycode',
  'dataset',
  'iscar',
  'isnew',
  'module',
  'businessline',
  'line',
  'channel',
]);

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

          // Lưu riêng các tham số lọc enum an toàn (để gọi lại đúng bộ lọc xe ô tô của DMS)
          const safeObj = {};
          for (const [k, v] of u.searchParams.entries()) {
            const lk = String(k || '').toLowerCase();
            const val = String(v || '').trim();
            if (VEH_SAFE_PARAM_KEYS.has(lk) && val && val.length <= 40 && /^[A-Za-z0-9_.,-]+$/.test(val)) {
              safeObj[k] = val;
            }
          }
          if (Object.keys(safeObj).length > 0) {
            VEH_OBS_SAFE_PARAMS.set(cleanRel, safeObj);
          }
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
  VEH_OBS_SAFE_PARAMS.clear();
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

  const curPagePath = typeof window !== 'undefined' && window.location ? String(window.location.pathname || '') : '';
  const isOnSalesPage = /\/sales(\/|$)/i.test(curPagePath);
  const isOnCarPoPage = /\/sales\/purchase-orders/i.test(curPagePath);
  const isOnSalesStockPage = /\/sales\/(stock|inventory|vehicle|car-stock|warehouse|showroom)/i.test(curPagePath);

  // Chặn tuyệt đối các API không phải xe mới (phiếu điều chỉnh kho phụ tùng, lịch sử xuất file exports, hậu mãi...)
  const ignorePattern =
    /(work-orders|warranty\/|detail-technician-reports|files\/|auth\/|user-preferences|user-reports|notifications|announcements|feature-ui-config|feature-config|pending-count|vehicle-model-codes|address-units|survey\/|navigation\/|users\/profile|knowledge-base|support-tickets|workshop-holding|back-order-reports|kpi\b|^dealers(\/|$)|^exports(\/|$)|^inventory\/adjustments(\/|$))/i;

  const allPaths = [...VEH_OBS_PATHS].sort();
  const eligible = allPaths.filter((p) => {
    if (ignorePattern.test(p)) return false;
    // Chỉ cho phép purchase-orders / assets làm ứng viên Kinh doanh khi đang đứng ở phân hệ Bán hàng hoặc có tham số lọc xe
    if (p === 'purchase-orders') {
      const sp = VEH_OBS_SAFE_PARAMS.get(p) || {};
      const hasCarFilter = Object.values(sp).some((v) => /car|veh|auto|10|01/i.test(String(v)));
      return isOnSalesPage || isOnCarPoPage || hasCarFilter;
    }
    if (p === 'assets') {
      const sp = VEH_OBS_SAFE_PARAMS.get(p) || {};
      return isOnSalesStockPage || (isOnSalesPage && Object.keys(sp).length > 0);
    }
    return true;
  });

  const receivableCandidates = eligible.filter((p) => /(receivable|reconcil|cong-?no)/i.test(p) && !/options$/i.test(p));
  const vehicleSoldCandidates = eligible.filter(
    (p) =>
      /(invoice|deliver|handover|retail|contract|sold|billing|xuat-?ban|hoa-?don)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  const vehicleOrderCandidates = eligible.filter(
    (p) =>
      /(order|wholesale|allocation|booking|preorder|quota|po\b)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  const vehicleInventoryCandidates = eligible.filter(
    (p) =>
      /(vehicle|inv|stock|car|showroom|warehouse|fleet|unit|vin|^assets$)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  // Bắt luôn mọi đường dẫn mới không thuộc danh sách hậu mãi (kể cả khi DMS KHÔNG dùng tiền tố sales/)
  const otherSalesCandidates = eligible.filter(
    (p) =>
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !vehicleInventoryCandidates.includes(p) &&
      !/options$|config$|summary$|count$|metadata$/i.test(p)
  );

  // Ghi nhận query keys & safe params của cả purchase-orders, assets và toàn bộ API không bị ignore
  const observedQueryKeys = {};
  for (const [k, setVal] of VEH_OBS_QUERY_KEYS.entries()) {
    if (!ignorePattern.test(k) || k === 'purchase-orders' || k === 'assets') {
      observedQueryKeys[k] = [...setVal].sort();
    }
  }

  const observedSafeParams = {};
  for (const [k, obj] of VEH_OBS_SAFE_PARAMS.entries()) {
    if (!ignorePattern.test(k) || k === 'purchase-orders' || k === 'assets') {
      observedSafeParams[k] = { ...obj };
    }
  }

  return {
    allPaths,
    receivableCandidates,
    vehicleSoldCandidates,
    vehicleInventoryCandidates,
    vehicleOrderCandidates,
    otherSalesCandidates,
    observedOtherHosts: [...VEH_OBS_OTHER_HOSTS].sort(),
    observedQueryKeys,
    observedSafeParams,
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
 * - EXCLUDED: Đã giao khách / Đã xuất hóa đơn / Đã bán (subBucket: SOLD_DELIVERED | INVOICED) hoặc Đã hủy (CANCELLED)
 */
export function vehClassifyStatus(rawStatus, sourceType = 'inventory') {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|REJECT|HỦY|HUỶ|TU CHOI|TỪ CHỐI)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (/(DELIVERED|HANDED_OVER|HANDOVER_DONE|SOLD|COMPLETED|FINISHED|CLOSED|ĐÃ GIAO|ĐÃ BÁN|XUẤT BÁN|HOÀN TẤT)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'SOLD_DELIVERED', label: st || 'Đã giao / Xuất bán' };
  }
  if (/(INVOICED|VAT_INVOICED|BILLED|ISSUED|XUẤT HÓA ĐƠN|XUẤT HOÁ ĐƠN|ĐÃ XUẤT HĐ|HÓA ĐƠN)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'INVOICED', label: st || 'Đã xuất hóa đơn' };
  }
  if (/(RESERVED|BOOKED|DEPOSIT|HOLD|MATCHED|CONTRACT|WAIT_HANDOVER|ALLOCATED_TO_CUSTOMER|GIỮ CHỖ|ĐẶT CỌC|CHỜ GIAO|GHÉP XE)/i.test(upper)) {
    return { bucket: 'RESERVED', subBucket: 'RESERVED', label: st || 'Đã giữ chỗ / Chờ giao' };
  }
  if (
    /(ON_ORDER|ORDERED|IN_TRANSIT|TRANSIT|SHIPPING|DISPATCHED|ALLOCATED|PENDING|CONFIRMED|SUBMITTED|APPROVED|PROCESSING|PRODUCING|MANUFACTURING|DRAFT|WAIT_DELIVERY|WAIT_ALLOCATION|WAIT_APPROVAL|PURCHASED|ĐANG ĐẶT|CHỜ VỀ|ĐANG VẬN CHUYỂN|ĐÃ ĐẶT|CHỜ PHÂN BỔ|CHỜ DUYỆT|NHÁP)/i.test(
      upper
    )
  ) {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đang đặt / Chờ về' };
  }
  if (/(IN_STOCK|AVAILABLE|READY|ON_HAND|AT_DEALER|SHOWROOM|RECEIVED|ARRIVED|STORED|STOCK|WAREHOUSE|TỒN KHO|SẴN|TẠI KHO)/i.test(upper)) {
    return { bucket: 'IN_STOCK', subBucket: 'IN_STOCK', label: st || 'Sẵn tại kho' };
  }

  if (sourceType === 'sales_invoice') {
    return { bucket: 'EXCLUDED', subBucket: 'INVOICED', label: st || 'Đã xuất HĐ / Xuất bán' };
  }
  if (sourceType === 'order') {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đang đặt' };
  }
  if (sourceType === 'receivable') {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đối chiếu / Chờ xử lý' };
  }
  return { bucket: 'IN_STOCK', subBucket: 'IN_STOCK', label: st || 'Tồn kho' };
}

/**
 * Chặn nhận nhầm API không phải xe mới (phiếu điều chỉnh kho phụ tùng, lịch sử xuất file exports, đơn phụ tùng thuần, hóa đơn sửa chữa hậu mãi...).
 */
export function vehIsNonVehiclePayload(items, role = 'inventory', usedParams = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const sample = items.slice(0, 5).filter((x) => x && typeof x === 'object');
  if (sample.length === 0) return null;

  // 1. Lịch sử xuất file (/api/exports)
  const looksExportJob = sample.every(
    (x) =>
      ('progressPercent' in x || 'fileSizeBytes' in x || 'rowsProcessed' in x) &&
      ('dataset' in x || 'format' in x || 'expiresAt' in x)
  );
  if (looksExportJob) return 'Bỏ qua: dữ liệu lịch sử xuất file (exports), không phải xe mới';

  // 2. Phiếu điều chỉnh kho phụ tùng (/api/inventory/adjustments)
  const looksPartAdj = sample.every(
    (x) => ('partSource' in x || 'adjustedBy' in x || 'batchStatus' in x) && ('failedCount' in x || 'totalRecords' in x)
  );
  if (looksPartAdj) return 'Bỏ qua: phiếu điều chỉnh kho phụ tùng (inventory/adjustments), không phải xe mới';

  // 3. Chặn hóa đơn sửa chữa dịch vụ hậu mãi (có workOrderNumber / workOrderId / laborAmount) khi dò Xuất bán xe mới
  if (role === 'sales_invoice') {
    const looksServiceInvoice = sample.every(
      (x) =>
        ('workOrderNumber' in x || 'workOrderId' in x || 'repairOrderNumber' in x) &&
        !x.salesContractNumber &&
        !x.retailOrderNumber
    );
    if (looksServiceInvoice) return 'Bỏ qua: hóa đơn dịch vụ sửa chữa (WO hậu mãi), không phải xuất bán xe mới';
  }

  // 4. Nếu gọi purchase-orders mà KHÔNG có tham số lọc xe ô tô và 100% là đơn phụ tùng (ZVOR/ZVOP)
  const hasCarFilter = Object.values(usedParams || {}).some((v) => /car|veh|auto|10|01/i.test(String(v)));
  if (role === 'order' && !hasCarFilter) {
    const allPartsPo = sample.every(
      (x) =>
        typeof x.salesOrderType === 'string' &&
        /^(ZVOR|ZVOP)$/i.test(x.salesOrderType) &&
        !x.vin &&
        !x.vehicleModelName &&
        !x.modelName &&
        !x.carModelName
    );
    if (allPartsPo) return 'Bỏ qua: đơn đặt hàng phụ tùng (ZVOR/ZVOP), không phải đơn đặt xe mới';
  }

  return null;
}

function vehPickPriceValue(raw, quantity) {
  const totalFields = [
    'totalAmountInclTax',
    'totalAmount',
    'totalPriceInclTax',
    'totalPrice',
    'receivableAmount',
    'estimatedWholesalesAmount',
    'totalWholesalesAmount',
    'totalWholesalePrice',
    'totalRetailBasePrice',
    'totalRetailPrice',
    'amountInclTax',
    'amountAfterDiscount',
    'lineTotal',
    'subTotal',
    'subtotal',
    'grandTotal',
    'netAmount',
  ];
  const unitFields = [
    'unitPriceInclTax',
    'unitPrice',
    'unitWholesalesPrice',
    'unitWholesalePrice',
    'unitRetailPrice',
    'wholesalePrice',
    'dealerPrice',
    'importPrice',
    'retailBasePrice',
    'retailPrice',
    'listPrice',
    'sellingPrice',
    'price',
    'amount',
  ];

  const totalRaw = toNumberOrNull(pickFirst(raw, totalFields));
  const unitRaw = toNumberOrNull(pickFirst(raw, unitFields));

  const wholesaleTotalRaw = toNumberOrNull(
    pickFirst(raw, ['estimatedWholesalesAmount', 'totalWholesalesAmount', 'totalWholesalePrice', 'wholesaleAmount'])
  );
  const wholesaleUnitRaw = toNumberOrNull(
    pickFirst(raw, ['unitWholesalesPrice', 'unitWholesalePrice', 'wholesalePrice', 'dealerPrice', 'importPrice'])
  );
  const wholesaleAmount =
    wholesaleTotalRaw !== null && wholesaleTotalRaw > 0
      ? wholesaleTotalRaw
      : wholesaleUnitRaw !== null && wholesaleUnitRaw > 0
        ? wholesaleUnitRaw * quantity
        : 0;

  const retailTotalRaw = toNumberOrNull(pickFirst(raw, ['totalRetailBasePrice', 'totalRetailPrice', 'retailAmount']));
  const retailUnitRaw = toNumberOrNull(
    pickFirst(raw, ['unitRetailPrice', 'retailBasePrice', 'retailPrice', 'listPrice', 'sellingPrice'])
  );
  const retailAmount =
    retailTotalRaw !== null && retailTotalRaw > 0
      ? retailTotalRaw
      : retailUnitRaw !== null && retailUnitRaw > 0
        ? retailUnitRaw * quantity
        : 0;

  let amount = 0;
  let unitPrice = 0;
  if (totalRaw !== null && totalRaw > 0) {
    amount = totalRaw;
    unitPrice = quantity > 0 ? Math.round(totalRaw / quantity) : totalRaw;
  } else if (unitRaw !== null && unitRaw > 0) {
    unitPrice = unitRaw;
    amount = unitRaw * quantity;
  } else if (wholesaleAmount > 0) {
    amount = wholesaleAmount;
    unitPrice = quantity > 0 ? Math.round(wholesaleAmount / quantity) : wholesaleAmount;
  } else if (retailAmount > 0) {
    amount = retailAmount;
    unitPrice = quantity > 0 ? Math.round(retailAmount / quantity) : retailAmount;
  }

  return { amount, unitPrice, wholesaleAmount, retailAmount };
}

function vehExtractRow(raw, sourceType, now, parentMeta = null) {
  if (!raw || typeof raw !== 'object') return null;

  const merged = parentMeta ? { ...parentMeta, ...raw } : raw;

  const rawStatus = pickFirst(merged, [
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
    'vehicleModel.name',
    'vehicle.modelName',
    'vehicle.vehicleModelName',
    'model.name',
    'carModel.name',
    'product.name',
    'productName',
    'materialName',
    'vehicleName',
    'carModel',
    'model',
    'modelCode',
    'vehicleModelCode',
    'seriesName',
    'lineName',
    'skuName',
    'skuDescription',
    'itemName',
  ]);
  const rawVariant = pickFirst(raw, [
    'variantName',
    'trimName',
    'gradeName',
    'versionName',
    'vehicleVersion',
    'variant.name',
    'grade.name',
    'trim.name',
    'variant',
    'grade',
    'trim',
  ]);
  const model = vehNormalizeModelName(rawModel, rawVariant);

  const color = String(
    pickFirst(raw, [
      'exteriorColorName',
      'exteriorColor.name',
      'exteriorColor',
      'colorName',
      'color.name',
      'vehicleColor',
      'color',
      'paintColor',
      'extColor',
    ]) || ''
  ).trim();
  const interiorColor = String(
    pickFirst(raw, ['interiorColorName', 'interiorColor.name', 'interiorColor', 'intColor']) || ''
  ).trim();

  const vin = String(pickFirst(merged, ['vin', 'chassisNumber', 'vehicleVin', 'vehicle.vin']) || '').trim().toUpperCase();
  const orderNumber = String(
    pickFirst(merged, [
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
    pickFirst(merged, [
      'warehouseName',
      'storageLocation',
      'slocName',
      'sloc',
      'vfSloc',
      'locationName',
      'location',
      'branchName',
      'dealerName',
      'plantName',
      'vfPlant',
    ]) || ''
  ).trim();

  const rawQty = toNumberOrNull(
    pickFirst(raw, [
      'remainingQuantity',
      'pendingQuantity',
      'orderQuantity',
      'requestedQuantity',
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
    pickFirst(merged, [
      'expectedDeliveryDate',
      'estimatedDeliveryDate',
      'requestDeliveryDate',
      'etaDate',
      'eta',
      'plannedDeliveryDate',
      'deliveryDate',
    ])
  );
  const orderDt = toDateOrNull(
    pickFirst(merged, ['orderDate', 'orderedAt', 'receivedDate', 'arrivalDate', 'inStockDate', 'createdAt'])
  );

  const pricing = vehPickPriceValue(raw, quantity);
  const paidAmount =
    toNumberOrNull(pickFirst(merged, ['paymentAmount', 'paidAmount', 'settledAmount', 'receivedAmount', 'depositAmount'])) || 0;
  const outstandingAmount =
    toNumberOrNull(pickFirst(merged, ['remainingAmount', 'outstandingAmount', 'unpaidAmount', 'balanceAmount', 'debtAmount'])) ??
    (pricing.amount > paidAmount && paidAmount > 0 ? pricing.amount - paidAmount : 0);

  const daysInStock = cls.bucket === 'IN_STOCK' && orderDt ? vehDiffDays(orderDt, now) : null;
  const note = String(pickFirst(merged, ['note', 'remark', 'remarks', 'description', 'reason']) || '').trim();

  const invoiceNumber = String(
    pickFirst(merged, [
      'invoiceNumber',
      'vatInvoiceNumber',
      'eInvoiceNumber',
      'invoiceCode',
      'invoiceNo',
      'taxInvoiceNumber',
      'billNumber',
      'receiptNumber',
    ]) || ''
  ).trim();
  const contractNumber = String(
    pickFirst(merged, ['contractNumber', 'salesContractNumber', 'retailOrderNumber', 'bookingNumber']) || ''
  ).trim();
  const invoiceDt = toDateOrNull(
    pickFirst(merged, [
      'invoiceDate',
      'invoicedDate',
      'invoicedAt',
      'vatInvoiceDate',
      'eInvoiceDate',
      'billingDate',
      'issueDate',
      'issuedAt',
    ])
  );
  const deliveryDt = toDateOrNull(
    pickFirst(merged, [
      'actualDeliveryDate',
      'deliveredAt',
      'deliveredDate',
      'handoverDate',
      'handedOverAt',
      'handoverAt',
      'soldDate',
      'soldAt',
      'completedAt',
    ])
  );
  const salesStaffFullName = String(
    pickFirst(merged, [
      'salesConsultantName',
      'salesmanName',
      'sellerName',
      'salesAdvisorName',
      'consultantName',
      'assignedSalesName',
      'salesPersonName',
      'staffName',
      'salesConsultant.fullName',
      'salesConsultant.name',
      'createdByName',
    ]) || ''
  ).trim();

  const isCancelled = cls.subBucket === 'CANCELLED';
  const rawStatusStr = String(rawStatus || '');
  const isInvoiced =
    !isCancelled &&
    (Boolean(invoiceNumber || invoiceDt) ||
      cls.subBucket === 'INVOICED' ||
      /(INVOIC|BILL|ISSUED|HÓA ĐƠN|HOÁ ĐƠN|HOA DON|XUẤT HĐ)/i.test(rawStatusStr) ||
      sourceType === 'sales_invoice');
  const isDelivered =
    !isCancelled &&
    (Boolean(deliveryDt) ||
      cls.subBucket === 'SOLD_DELIVERED' ||
      /(DELIVER|HANDOVER|HANDED_OVER|SOLD|ĐÃ GIAO|ĐÃ BÁN|XUẤT BÁN|COMPLETED)/i.test(rawStatusStr));
  const saleEventDt = invoiceDt || deliveryDt || (isInvoiced || isDelivered ? orderDt : null);

  // Nhận biết bản ghi có thông tin xe cụ thể hay chỉ là dòng đối chiếu tài chính thuần
  const hasVehicleIdentity = Boolean(vin || rawModel || color);

  return {
    id: String(raw.id || raw._id || vin || invoiceNumber || orderNumber || ''),
    sourceType,
    bucket: cls.bucket,
    subBucket: cls.subBucket || cls.bucket,
    statusRaw: rawStatusStr,
    statusLabel: cls.label,
    model,
    rawModel: String(rawModel || ''),
    variant: String(rawVariant || ''),
    color: color || '--',
    interiorColor,
    vin,
    orderNumber,
    invoiceNumber,
    contractNumber,
    warehouse,
    quantity,
    etaDate: etaDt ? etaDt.toISOString() : null,
    orderDate: orderDt ? orderDt.toISOString() : null,
    invoiceDate: invoiceDt ? invoiceDt.toISOString() : null,
    deliveryDate: deliveryDt ? deliveryDt.toISOString() : null,
    saleEventDate: saleEventDt ? saleEventDt.toISOString() : null,
    salesStaffFullName,
    isCancelled,
    isInvoiced,
    isDelivered,
    daysInStock,
    amount: pricing.amount,
    unitPrice: pricing.unitPrice,
    wholesaleAmount: pricing.wholesaleAmount,
    retailAmount: pricing.retailAmount,
    paidAmount,
    outstandingAmount,
    note,
    hasVehicleIdentity,
  };
}

/**
 * Mở rộng 1 đơn đặt xe nhiều dòng (raw.items[]) thành từng dòng xe chi tiết kèm giá tiền tương ứng.
 */
function vehExpandRawRecord(raw, sourceType, now) {
  if (!raw || typeof raw !== 'object') return [];
  const lineArr = Array.isArray(raw.items) && raw.items.length > 0
    ? raw.items
    : Array.isArray(raw.orderItems) && raw.orderItems.length > 0
      ? raw.orderItems
      : Array.isArray(raw.vehicles) && raw.vehicles.length > 0
        ? raw.vehicles
        : null;

  if (!lineArr) {
    const single = vehExtractRow(raw, sourceType, now);
    return single ? [single] : [];
  }

  const parentMeta = {
    orderNumber: pickFirst(raw, ['orderNumber', 'salesOrderNumber', 'dealerOrderNumber', 'purchaseNumber', 'poNumber', 'code']),
    invoiceNumber: pickFirst(raw, ['invoiceNumber', 'vatInvoiceNumber', 'eInvoiceNumber', 'invoiceCode', 'invoiceNo']),
    contractNumber: pickFirst(raw, ['contractNumber', 'salesContractNumber', 'retailOrderNumber']),
    invoiceDate: pickFirst(raw, ['invoiceDate', 'invoicedDate', 'invoicedAt', 'vatInvoiceDate', 'issueDate']),
    actualDeliveryDate: pickFirst(raw, ['actualDeliveryDate', 'deliveredAt', 'handoverDate', 'soldDate', 'completedAt']),
    salesConsultantName: pickFirst(raw, ['salesConsultantName', 'salesmanName', 'sellerName', 'salesAdvisorName', 'createdByName']),
    status: pickFirst(raw, ['orderStatus', 'statusLabel', 'statusName', 'status']),
    expectedDeliveryDate: pickFirst(raw, ['expectedDeliveryDate', 'estimatedDeliveryDate', 'requestDeliveryDate', 'etaDate']),
    orderDate: pickFirst(raw, ['orderDate', 'orderedAt', 'createdAt']),
    warehouseName: pickFirst(raw, ['warehouseName', 'slocName', 'vfSloc', 'dealerName', 'vfPlant']),
    note: pickFirst(raw, ['note', 'description', 'remark']),
  };

  const rows = [];
  for (const line of lineArr) {
    const r = vehExtractRow(line, sourceType, now, parentMeta);
    if (r) rows.push(r);
  }
  if (rows.length === 0) {
    const single = vehExtractRow(raw, sourceType, now);
    return single ? [single] : [];
  }

  // Nếu các dòng con không có tiền riêng nhưng đơn cha có tổng tiền -> phân bổ theo tỷ lệ số lượng
  const sumChildAmt = rows.reduce((s, x) => s + (x.amount || 0), 0);
  const parentPricing = vehPickPriceValue(raw, rows.reduce((s, x) => s + x.quantity, 0) || 1);
  if (sumChildAmt === 0 && parentPricing.amount > 0) {
    const totalQty = rows.reduce((s, x) => s + x.quantity, 0) || 1;
    for (const r of rows) {
      r.amount = Math.round((parentPricing.amount * r.quantity) / totalQty);
      r.unitPrice = r.quantity > 0 ? Math.round(r.amount / r.quantity) : r.amount;
      if (parentPricing.wholesaleAmount > 0) {
        r.wholesaleAmount = Math.round((parentPricing.wholesaleAmount * r.quantity) / totalQty);
      }
      if (parentPricing.retailAmount > 0) {
        r.retailAmount = Math.round((parentPricing.retailAmount * r.quantity) / totalQty);
      }
    }
  }
  return rows;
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
  customSalesInvoiceEndpoint = '',
  onProgress = () => {},
} = {}) {
  const isRealBrowser = typeof window !== 'undefined' && typeof performance !== 'undefined';
  const probeDelayMs = isRealBrowser ? 220 : 0;
  const vehCfg = config?.vehicleStock || {};
  const observed = collectObservedSalesApiPaths(config?.api?.baseUrl);

  const badCachedPattern = /^(exports|inventory\/adjustments)(\/|$)/i;
  const cleanList = (arr) =>
    [
      ...new Set(
        arr
          .map((p) => String(p || '').trim().replace(/^\/+|\/+$/g, ''))
          .filter((p) => Boolean(p) && !badCachedPattern.test(p))
      ),
    ];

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

  const salesInvoicePool = cleanList([
    customSalesInvoiceEndpoint,
    vehCfg.customSalesInvoiceEndpoint,
    ...observed.vehicleSoldCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateSalesInvoiceEndpoints || []),
  ]);

  let sessionExpired = false;
  let rateLimited = false;
  const alreadySucceeded = new Map();

  async function probePool(pool, role, label, triedLog) {
    let winningEndpoint = null;
    let winningParams = {};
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
      const safeParams = observed.observedSafeParams?.[ep] ? { ...observed.observedSafeParams[ep] } : {};
      onProgress(`Đang dò API ${label}: GET ${ep}...`);
      try {
        const payload = await client.get(ep, { ...safeParams, page: 1, limit: 30 }, { retry429Max: 1 });
        const parsed = extractList(payload);
        const rejectedReason = vehIsNonVehiclePayload(parsed.items, role, safeParams);
        if (rejectedReason) {
          triedLog.push({
            endpoint: ep,
            status: 200,
            itemCount: parsed.items.length,
            shape: parsed.shape,
            usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
            rejected: rejectedReason,
          });
          continue;
        }
        triedLog.push({
          endpoint: ep,
          status: 200,
          itemCount: parsed.items.length,
          shape: parsed.shape,
          usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
        });
        if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
          winningEndpoint = ep;
          winningParams = safeParams;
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

    return { winningEndpoint, winningParams, items, sample };
  }

  const triedReceivables = [];
  const triedInventory = [];
  const triedOrders = [];
  const triedSalesInvoices = [];

  // Ưu tiên dò đúng receivable-reconciliations trước nếu user đang ở trang đó
  const recRes = await probePool(receivablePool, 'receivable', 'Đối chiếu công nợ', triedReceivables);
  const invRes = await probePool(inventoryPool, 'inventory', 'Tồn kho xe mới', triedInventory);
  const ordRes = await probePool(orderPool, 'order', 'Xe đang đặt', triedOrders);
  const soldRes = await probePool(salesInvoicePool, 'sales_invoice', 'Xuất HĐ & Xuất bán xe', triedSalesInvoices);

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'vehicleStockDiscovery',
    currentPagePath: typeof window !== 'undefined' && window.location ? window.location.pathname : '',
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningReceivableEndpoint: recRes.winningEndpoint,
    winningSalesInvoiceEndpoint: soldRes.winningEndpoint,
    sessionExpired,
    rateLimited,
    observedDmsApiPaths: observed.allPaths,
    observedOtherHosts: observed.observedOtherHosts,
    observedQueryKeys: observed.observedQueryKeys,
    observedSafeParams: observed.observedSafeParams,
    observedSalesCandidates: {
      receivable: observed.receivableCandidates,
      soldInvoice: observed.vehicleSoldCandidates,
      inventory: observed.vehicleInventoryCandidates,
      order: observed.vehicleOrderCandidates,
      otherSales: observed.otherSalesCandidates,
    },
    triedReceivables,
    triedInventory,
    triedOrders,
    triedSalesInvoices,
    inventorySampleSchema: invRes.sample && invRes.sample.length > 0 ? buildSchemaTree(invRes.sample) : null,
    orderSampleSchema: ordRes.sample && ordRes.sample.length > 0 ? buildSchemaTree(ordRes.sample) : null,
    orderDetailSampleSchema: null,
    salesInvoiceSampleSchema: soldRes.sample && soldRes.sample.length > 0 ? buildSchemaTree(soldRes.sample) : null,
    receivableSampleSchema: recRes.sample && recRes.sample.length > 0 ? buildSchemaTree(recRes.sample) : null,
    distinctEnums: {
      inventory: invRes.items.length > 0 ? collectDistinctEnums(invRes.items) : null,
      order: ordRes.items.length > 0 ? collectDistinctEnums(ordRes.items) : null,
      salesInvoice: soldRes.items.length > 0 ? collectDistinctEnums(soldRes.items) : null,
      receivable: recRes.items.length > 0 ? collectDistinctEnums(recRes.items) : null,
    },
  };

  return {
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningInventoryParams: invRes.winningParams,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningOrderParams: ordRes.winningParams,
    winningReceivableEndpoint: recRes.winningEndpoint,
    winningReceivableParams: recRes.winningParams,
    winningSalesInvoiceEndpoint: soldRes.winningEndpoint,
    winningSalesInvoiceParams: soldRes.winningParams,
    inventoryItems: invRes.items,
    orderItems: ordRes.items,
    receivableItems: recRes.items,
    salesInvoiceItems: soldRes.items,
    observedPaths: observed.allPaths,
    sessionExpired,
    rateLimited,
    diagnosticJson,
  };
}

function vehMonthKeyFromDate(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function vehDateKeyFromDate(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function vehFormatMonthLabel(monthKey) {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey || 'Tháng hiện tại';
  return `Tháng ${Number(m[2])}/${m[1]}`;
}

/**
 * Tổng hợp Tổng tồn kho xe mới, phân theo Dòng xe (số lượng + số tiền + màu sắc),
 * Danh sách Xe đang đặt, Đối chiếu công nợ (receivable-reconciliations),
 * VÀ Báo cáo Xuất hóa đơn / Xuất bán xe trong tháng (monthlySales).
 */
export function analyzeVehicleStock(
  { inventoryItems = [], orderItems = [], receivableItems = [], salesInvoiceItems = [] } = {},
  config = {},
  nowInput = new Date(),
  options = {}
) {
  const now = toDateOrNull(nowInput) || new Date();
  const targetMonthKey =
    typeof options.salesMonth === 'string' && /^\d{4}-\d{2}$/.test(options.salesMonth.trim())
      ? options.salesMonth.trim()
      : vehMonthKeyFromDate(now);
  const todayKey = vehDateKeyFromDate(now);

  const seenVins = new Set();
  const inStockList = [];
  const onOrderList = [];
  const reservedList = [];
  const excludedCount = { count: 0 };

  // Kho gom toàn bộ xe đã xuất hóa đơn / xuất bán (không trùng VIN) từ tất cả các nguồn
  const soldByKey = new Map();
  let soldAnonSeq = 0;

  const registerSoldOrInvoiced = (item) => {
    if (!item || item.isCancelled) return;
    if (!item.isInvoiced && !item.isDelivered) return;
    const dedupKey = item.vin
      ? `VIN:${item.vin}`
      : item.invoiceNumber
        ? `INV:${item.invoiceNumber.toUpperCase()}`
        : item.contractNumber
          ? `CTR:${item.contractNumber.toUpperCase()}`
          : item.id
            ? `ID:${item.id}`
            : `ANON:${(soldAnonSeq += 1)}`;

    const existing = soldByKey.get(dedupKey);
    if (!existing) {
      soldByKey.set(dedupKey, { ...item });
      return;
    }
    // Gộp bổ sung thông tin (ví dụ: kho có VIN + màu, còn hóa đơn có số HĐ + ngày xuất HĐ + số tiền)
    existing.isInvoiced = existing.isInvoiced || item.isInvoiced;
    existing.isDelivered = existing.isDelivered || item.isDelivered;
    if (!existing.invoiceNumber && item.invoiceNumber) existing.invoiceNumber = item.invoiceNumber;
    if (!existing.contractNumber && item.contractNumber) existing.contractNumber = item.contractNumber;
    if (!existing.invoiceDate && item.invoiceDate) existing.invoiceDate = item.invoiceDate;
    if (!existing.deliveryDate && item.deliveryDate) existing.deliveryDate = item.deliveryDate;
    if (!existing.saleEventDate && item.saleEventDate) existing.saleEventDate = item.saleEventDate;
    if ((!existing.model || existing.model === 'Chưa rõ dòng xe') && item.model && item.model !== 'Chưa rõ dòng xe') {
      existing.model = item.model;
    }
    if ((!existing.color || existing.color === '--') && item.color && item.color !== '--') existing.color = item.color;
    if (!existing.salesStaffFullName && item.salesStaffFullName) existing.salesStaffFullName = item.salesStaffFullName;
    if ((!existing.amount || existing.amount === 0) && item.amount > 0) {
      existing.amount = item.amount;
      existing.unitPrice = item.unitPrice;
    }
    if ((!existing.wholesaleAmount || existing.wholesaleAmount === 0) && item.wholesaleAmount > 0) {
      existing.wholesaleAmount = item.wholesaleAmount;
    }
    if ((!existing.retailAmount || existing.retailAmount === 0) && item.retailAmount > 0) {
      existing.retailAmount = item.retailAmount;
    }
    if (existing.isInvoiced && existing.isDelivered) {
      existing.statusLabel = 'Đã xuất HĐ & Giao xe';
    }
  };

  const pushNormalized = (item) => {
    if (!item) return;
    if (!item.isCancelled && (item.isInvoiced || item.isDelivered)) {
      registerSoldOrInvoiced(item);
    }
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
    for (const row of vehExpandRawRecord(raw, 'inventory', now)) {
      pushNormalized(row);
    }
  }

  for (const raw of orderItems || []) {
    for (const row of vehExpandRawRecord(raw, 'order', now)) {
      pushNormalized(row);
    }
  }

  // Nguồn chuyên biệt Xuất hóa đơn / Giao xe / Hợp đồng bán lẻ
  for (const raw of salesInvoiceItems || []) {
    for (const row of vehExpandRawRecord(raw, 'sales_invoice', now)) {
      if (!row.isCancelled) {
        registerSoldOrInvoiced(row);
      }
    }
  }

  // Xử lý dữ liệu Đối chiếu công nợ (receivable-reconciliations)
  const receivableList = [];
  let totalReceivableVnd = 0;
  let totalPaidVnd = 0;
  let totalOutstandingVnd = 0;

  for (const raw of receivableItems || []) {
    for (const row of vehExpandRawRecord(raw, 'receivable', now)) {
      receivableList.push(row);
      totalReceivableVnd += row.amount || 0;
      totalPaidVnd += row.paidAmount || 0;
      totalOutstandingVnd += row.outstandingAmount || 0;

      if (!row.isCancelled && (row.isInvoiced || row.isDelivered)) {
        registerSoldOrInvoiced(row);
      }
      // Nếu bản ghi đối chiếu có thông tin xe (VIN hoặc dòng xe) và chưa xuất hiện trong inventory/order -> đưa vào bảng tồn/đặt xe luôn!
      if (row.hasVehicleIdentity && row.bucket !== 'EXCLUDED') {
        pushNormalized(row);
      }
    }
  }

  // === Tổng hợp Xuất hóa đơn & Xuất bán trong tháng đang chọn (targetMonthKey) ===
  const allSoldList = [...soldByKey.values()];
  const monthSoldList = allSoldList.filter((item) => {
    const invM = vehMonthKeyFromDate(item.invoiceDate);
    const delM = vehMonthKeyFromDate(item.deliveryDate);
    const evM = vehMonthKeyFromDate(item.saleEventDate);
    return invM === targetMonthKey || delM === targetMonthKey || evM === targetMonthKey;
  });

  monthSoldList.sort((a, b) => {
    const da = a.invoiceDate || a.deliveryDate || a.saleEventDate || '';
    const db = b.invoiceDate || b.deliveryDate || b.saleEventDate || '';
    return db.localeCompare(da) || (b.amount || 0) - (a.amount || 0);
  });

  const soldModelMap = new Map();
  const soldStaffMap = new Map();
  let soldTotalCount = 0;
  let invoicedCount = 0;
  let deliveredCount = 0;
  let soldTodayCount = 0;
  let monthRevenueVnd = 0;
  let invoicedRevenueVnd = 0;
  let deliveredRevenueVnd = 0;
  let monthPricedCount = 0;

  for (const item of monthSoldList) {
    const qty = item.quantity || 1;
    const amt = item.amount || 0;
    const invInMonth = item.isInvoiced && (!item.invoiceDate || vehMonthKeyFromDate(item.invoiceDate) === targetMonthKey);
    const delInMonth = item.isDelivered && (!item.deliveryDate || vehMonthKeyFromDate(item.deliveryDate) === targetMonthKey);
    const isToday =
      vehDateKeyFromDate(item.invoiceDate) === todayKey ||
      vehDateKeyFromDate(item.deliveryDate) === todayKey ||
      vehDateKeyFromDate(item.saleEventDate) === todayKey;

    soldTotalCount += qty;
    if (invInMonth) {
      invoicedCount += qty;
      invoicedRevenueVnd += amt;
    }
    if (delInMonth) {
      deliveredCount += qty;
      deliveredRevenueVnd += amt;
    }
    if (isToday) soldTodayCount += qty;
    if (amt > 0) {
      monthRevenueVnd += amt;
      monthPricedCount += qty;
    }

    const mKey = item.model || 'Chưa rõ dòng xe';
    if (!soldModelMap.has(mKey)) {
      soldModelMap.set(mKey, {
        model: mKey,
        soldCount: 0,
        invoicedCount: 0,
        deliveredCount: 0,
        revenueVnd: 0,
        pricedCount: 0,
        colorCounts: new Map(),
      });
    }
    const sm = soldModelMap.get(mKey);
    sm.soldCount += qty;
    if (invInMonth) sm.invoicedCount += qty;
    if (delInMonth) sm.deliveredCount += qty;
    if (amt > 0) {
      sm.revenueVnd += amt;
      sm.pricedCount += qty;
    }
    if (item.color && item.color !== '--') {
      sm.colorCounts.set(item.color, (sm.colorCounts.get(item.color) || 0) + qty);
    }

    if (item.salesStaffFullName) {
      const sKey = item.salesStaffFullName;
      if (!soldStaffMap.has(sKey)) {
        soldStaffMap.set(sKey, {
          staffFullName: sKey,
          soldCount: 0,
          invoicedCount: 0,
          deliveredCount: 0,
          revenueVnd: 0,
        });
      }
      const st = soldStaffMap.get(sKey);
      st.soldCount += qty;
      if (invInMonth) st.invoicedCount += qty;
      if (delInMonth) st.deliveredCount += qty;
      st.revenueVnd += amt;
    }
  }

  const soldByModel = [...soldModelMap.values()]
    .map((m) => ({
      model: m.model,
      soldCount: m.soldCount,
      invoicedCount: m.invoicedCount,
      deliveredCount: m.deliveredCount,
      revenueVnd: m.revenueVnd,
      avgPriceVnd: m.pricedCount > 0 ? Math.round(m.revenueVnd / m.pricedCount) : 0,
      colorsText:
        [...m.colorCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([c, cnt]) => `${c} (${cnt})`)
          .join(', ') || '--',
    }))
    .sort((a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd || a.model.localeCompare(b.model));

  const soldByStaff = [...soldStaffMap.values()].sort(
    (a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd || a.staffFullName.localeCompare(b.staffFullName)
  );

  const monthLabel = vehFormatMonthLabel(targetMonthKey);
  const dealerName = config?.dealer?.name || 'XDV VinFast S42001';
  const dateStr = vehFmtDateShort(now);

  const soldZaloLines = [
    `BÁO CÁO XUẤT HÓA ĐƠN & XUẤT BÁN XE MỚI — ${monthLabel.toUpperCase()} (${dealerName} - ${dateStr})`,
    `• Tổng xe xuất HĐ / xuất bán tháng: ${soldTotalCount} xe (Xuất HĐ: ${invoicedCount} xe | Đã giao/xuất bán: ${deliveredCount} xe | Hôm nay: ${soldTodayCount} xe)`,
  ];
  if (monthRevenueVnd > 0) {
    soldZaloLines.push(`• Tổng doanh thu tháng: ${vehFmtVndShort(monthRevenueVnd)} (${vehFmtVnd(monthRevenueVnd)})`);
  }
  if (soldByModel.length > 0) {
    soldZaloLines.push('', '1. Theo từng dòng xe:');
    soldByModel.forEach((m, idx) => {
      const moneyTxt = m.revenueVnd > 0 ? ` — ${vehFmtVndShort(m.revenueVnd)}` : '';
      const colorTxt = m.colorsText && m.colorsText !== '--' ? ` [${m.colorsText}]` : '';
      soldZaloLines.push(
        `${idx + 1}. ${m.model}: ${m.soldCount} xe (HĐ: ${m.invoicedCount}, Giao: ${m.deliveredCount})${moneyTxt}${colorTxt}`
      );
    });
  } else {
    soldZaloLines.push('', `Chưa có dữ liệu xe xuất hóa đơn / xuất bán trong ${monthLabel}.`);
  }
  if (soldByStaff.length > 0) {
    soldZaloLines.push('', '2. Theo TVBH / Nhân sự:');
    soldByStaff.forEach((st, idx) => {
      const moneyTxt = st.revenueVnd > 0 ? ` — ${vehFmtVndShort(st.revenueVnd)}` : '';
      soldZaloLines.push(`${idx + 1}. ${st.staffFullName}: ${st.soldCount} xe (HĐ: ${st.invoicedCount}, Giao: ${st.deliveredCount})${moneyTxt}`);
    });
  }

  const soldTsvRows = [
    ['Dòng xe', 'Xuất hóa đơn', 'Đã giao / Xuất bán', 'Tổng xe tháng', 'Tổng doanh thu (VNĐ)', 'Đơn giá TB (VNĐ)', 'Màu sắc'].join('\t'),
    ...soldByModel.map((m) =>
      [
        m.model,
        m.invoicedCount,
        m.deliveredCount,
        m.soldCount,
        m.revenueVnd > 0 ? Math.round(m.revenueVnd) : '',
        m.avgPriceVnd > 0 ? Math.round(m.avgPriceVnd) : '',
        m.colorsText,
      ].join('\t')
    ),
    ['TỔNG CỘNG', invoicedCount, deliveredCount, soldTotalCount, monthRevenueVnd > 0 ? Math.round(monthRevenueVnd) : '', '', ''].join('\t'),
  ];

  const monthlySales = {
    monthKey: targetMonthKey,
    monthLabel,
    soldTotalCount,
    invoicedCount,
    deliveredCount,
    soldTodayCount,
    allMonthsSoldCount: allSoldList.reduce((s, x) => s + (x.quantity || 1), 0),
    totalRevenueVnd: monthRevenueVnd,
    invoicedRevenueVnd,
    deliveredRevenueVnd,
    avgPriceVnd: monthPricedCount > 0 ? Math.round(monthRevenueVnd / monthPricedCount) : 0,
    byModel: soldByModel,
    bySalesStaff: soldByStaff,
    list: monthSoldList,
    zaloMessage: soldZaloLines.join('\n'),
    tsvText: soldTsvRows.join('\n'),
  };

  // Tổng hợp theo từng dòng xe tồn kho / đang đặt (kèm đầy đủ số tiền & đơn giá trung bình)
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
        inStockValueVnd: 0,
        onOrderValueVnd: 0,
        reservedValueVnd: 0,
        totalValueVnd: 0,
        wholesaleValueVnd: 0,
        retailValueVnd: 0,
        paidValueVnd: 0,
        outstandingValueVnd: 0,
        pricedCount: 0,
        colorCounts: new Map(),
        sampleVins: [],
      });
    }
    return modelMap.get(key);
  };

  const addToModel = (item, field, valueField) => {
    const m = ensureModel(item.model);
    m[field] += item.quantity;
    m.total += item.quantity;
    const amt = item.amount || 0;
    if (amt > 0) {
      m[valueField] += amt;
      m.totalValueVnd += amt;
      m.pricedCount += item.quantity;
    }
    if (item.wholesaleAmount > 0) m.wholesaleValueVnd += item.wholesaleAmount;
    if (item.retailAmount > 0) m.retailValueVnd += item.retailAmount;
    if (item.paidAmount > 0) m.paidValueVnd += item.paidAmount;
    if (item.outstandingAmount > 0) m.outstandingValueVnd += item.outstandingAmount;

    if (item.color && item.color !== '--') {
      m.colorCounts.set(item.color, (m.colorCounts.get(item.color) || 0) + item.quantity);
    }
    if (item.vin && m.sampleVins.length < 5) {
      m.sampleVins.push(item.vin);
    }
  };

  for (const x of inStockList) addToModel(x, 'inStock', 'inStockValueVnd');
  for (const x of onOrderList) addToModel(x, 'onOrder', 'onOrderValueVnd');
  for (const x of reservedList) addToModel(x, 'reserved', 'reservedValueVnd');

  const byModel = [...modelMap.values()]
    .map((m) => {
      const colorsArr = [...m.colorCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([c, cnt]) => `${c} (${cnt})`);
      const avgUnitPriceVnd = m.pricedCount > 0 ? Math.round(m.totalValueVnd / m.pricedCount) : 0;
      return {
        model: m.model,
        inStock: m.inStock,
        onOrder: m.onOrder,
        reserved: m.reserved,
        total: m.total,
        inStockValueVnd: m.inStockValueVnd,
        onOrderValueVnd: m.onOrderValueVnd,
        reservedValueVnd: m.reservedValueVnd,
        totalValueVnd: m.totalValueVnd,
        wholesaleValueVnd: m.wholesaleValueVnd,
        retailValueVnd: m.retailValueVnd,
        paidValueVnd: m.paidValueVnd,
        outstandingValueVnd: m.outstandingValueVnd,
        pricedCount: m.pricedCount,
        avgUnitPriceVnd,
        colorsText: colorsArr.join(', ') || '--',
        sampleVins: m.sampleVins,
      };
    })
    .sort((a, b) => b.total - a.total || b.totalValueVnd - a.totalValueVnd || a.model.localeCompare(b.model));

  const inStockCount = inStockList.reduce((s, x) => s + x.quantity, 0);
  const onOrderCount = onOrderList.reduce((s, x) => s + x.quantity, 0);
  const reservedCount = reservedList.reduce((s, x) => s + x.quantity, 0);
  const totalAll = inStockCount + onOrderCount + reservedCount;

  const inStockValueVnd = inStockList.reduce((s, x) => s + (x.amount || 0), 0);
  const onOrderValueVnd = onOrderList.reduce((s, x) => s + (x.amount || 0), 0);
  const reservedValueVnd = reservedList.reduce((s, x) => s + (x.amount || 0), 0);
  const totalValueVnd = inStockValueVnd + onOrderValueVnd + reservedValueVnd;
  const totalWholesaleVnd = [...inStockList, ...onOrderList, ...reservedList].reduce((s, x) => s + (x.wholesaleAmount || 0), 0);
  const totalRetailVnd = [...inStockList, ...onOrderList, ...reservedList].reduce((s, x) => s + (x.retailAmount || 0), 0);
  const pricedVehicleCount = [...inStockList, ...onOrderList, ...reservedList].reduce(
    (s, x) => s + ((x.amount || 0) > 0 ? x.quantity : 0),
    0
  );

  // Sắp xếp danh sách xe đang đặt theo ETA gần nhất trước
  onOrderList.sort((a, b) => {
    if (a.etaDate && b.etaDate) return a.etaDate.localeCompare(b.etaDate);
    if (a.etaDate) return -1;
    if (b.etaDate) return 1;
    return (b.amount || 0) - (a.amount || 0) || a.model.localeCompare(b.model);
  });

  // Sắp xếp xe sẵn kho theo số ngày tồn kho giảm dần (xe tồn lâu nổi lên trên)
  inStockList.sort((a, b) => (b.daysInStock ?? -1) - (a.daysInStock ?? -1) || a.model.localeCompare(b.model));

  const totalMoneyTag = totalValueVnd > 0 ? ` | Tổng giá trị: ${vehFmtVndShort(totalValueVnd)} (${vehFmtVnd(totalValueVnd)})` : '';
  const zaloLines = [
    `BÁO CÁO TỒN KHO XE MỚI (${dealerName} - ${dateStr})`,
    `Tổng xe đang quản lý: ${totalAll} xe (Sẵn kho: ${inStockCount} | Đang đặt/chờ về: ${onOrderCount} | Giữ chỗ: ${reservedCount})${totalMoneyTag}`,
  ];
  if (soldTotalCount > 0) {
    const revTag = monthRevenueVnd > 0 ? ` — Doanh thu: ${vehFmtVndShort(monthRevenueVnd)}` : '';
    zaloLines.push(
      `Xuất bán ${monthLabel}: ${soldTotalCount} xe (Xuất HĐ: ${invoicedCount} | Đã giao: ${deliveredCount} | Hôm nay: ${soldTodayCount})${revTag}`
    );
  }
  zaloLines.push('', '1. Chi tiết theo từng dòng xe & số tiền:');
  if (byModel.length === 0) {
    zaloLines.push('Chưa đọc được dữ liệu xe mới từ DMS.');
  } else {
    byModel.forEach((m, idx) => {
      const parts = [];
      if (m.inStock > 0) parts.push(`sẵn kho ${m.inStock}`);
      if (m.onOrder > 0) parts.push(`đang đặt ${m.onOrder}`);
      if (m.reserved > 0) parts.push(`giữ chỗ ${m.reserved}`);
      const moneyNote = m.totalValueVnd > 0 ? ` — ${vehFmtVndShort(m.totalValueVnd)}` : '';
      const colorNote = m.colorsText && m.colorsText !== '--' ? ` [${m.colorsText}]` : '';
      zaloLines.push(`${idx + 1}. ${m.model}: ${m.total} xe (${parts.join(', ')})${moneyNote}${colorNote}`);
    });
  }

  if (onOrderList.length > 0) {
    const ordMoney = onOrderValueVnd > 0 ? ` — Tổng tiền: ${vehFmtVndShort(onOrderValueVnd)}` : '';
    zaloLines.push('', `2. Xe đang đặt / chờ về (${onOrderCount} xe${ordMoney}):`);
    onOrderList.slice(0, 12).forEach((o, idx) => {
      const code = o.orderNumber || o.vin || MISSING_DATA_LABEL;
      const eta = o.etaDate ? `, dự kiến về ${vehFmtDateShort(o.etaDate)}` : '';
      const qtyTxt = o.quantity > 1 ? ` x${o.quantity}` : '';
      const amtTxt = o.amount > 0 ? ` | ${vehFmtVndShort(o.amount)}` : '';
      zaloLines.push(`${idx + 1}. ${o.model}${qtyTxt} (${o.color}) - ${code}: ${o.statusLabel}${eta}${amtTxt}`);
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
    ['Dòng xe', 'Sẵn tại kho', 'Đang đặt / Chờ về', 'Đã giữ chỗ', 'Tổng cộng', 'Tổng giá trị (VNĐ)', 'Đơn giá TB (VNĐ)', 'Phân bổ màu sắc'].join('\t'),
    ...byModel.map((m) =>
      [
        m.model,
        m.inStock,
        m.onOrder,
        m.reserved,
        m.total,
        m.totalValueVnd > 0 ? Math.round(m.totalValueVnd) : '',
        m.avgUnitPriceVnd > 0 ? Math.round(m.avgUnitPriceVnd) : '',
        m.colorsText,
      ].join('\t')
    ),
    ['TỔNG CỘNG', inStockCount, onOrderCount, reservedCount, totalAll, totalValueVnd > 0 ? Math.round(totalValueVnd) : '', '', ''].join('\t'),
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
      totalValueVnd,
      inStockValueVnd,
      onOrderValueVnd,
      reservedValueVnd,
      totalWholesaleVnd,
      totalRetailVnd,
      pricedVehicleCount,
      receivableCount: receivableList.length,
      totalReceivableVnd,
      totalPaidVnd,
      totalOutstandingVnd,
      monthSoldCount: soldTotalCount,
      monthInvoicedCount: invoicedCount,
      monthDeliveredCount: deliveredCount,
      monthSoldTodayCount: soldTodayCount,
      monthSalesRevenueVnd: monthRevenueVnd,
    },
    monthlySales,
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
 * Chuẩn bị dữ liệu sheet Excel (SheetJS) gồm Tồn kho + Đặt xe + Công nợ + Xuất hóa đơn / Xuất bán trong tháng.
 */
export function buildVehicleStockExcelSheets(analysis) {
  if (!analysis) return [];
  const sheets = [];
  const s = analysis.summary || {};

  const modelRows = (analysis.byModel || []).map((m, idx) => ({
    STT: idx + 1,
    'Dòng xe': m.model,
    'Sẵn tại kho': m.inStock,
    'Đang đặt / Chờ về': m.onOrder,
    'Đã giữ chỗ': m.reserved,
    'Tổng cộng': m.total,
    'Tổng giá trị (VNĐ)': m.totalValueVnd ? Math.round(m.totalValueVnd) : '',
    'Đơn giá TB (VNĐ)': m.avgUnitPriceVnd ? Math.round(m.avgUnitPriceVnd) : '',
    'Giá nhập (VNĐ)': m.wholesaleValueVnd ? Math.round(m.wholesaleValueVnd) : '',
    'Giá niêm yết (VNĐ)': m.retailValueVnd ? Math.round(m.retailValueVnd) : '',
    'Màu sắc': m.colorsText,
  }));
  if (modelRows.length > 0) {
    modelRows.push({
      STT: '',
      'Dòng xe': 'TỔNG CỘNG',
      'Sẵn tại kho': s.inStockCount || 0,
      'Đang đặt / Chờ về': s.onOrderCount || 0,
      'Đã giữ chỗ': s.reservedCount || 0,
      'Tổng cộng': s.totalAll || 0,
      'Tổng giá trị (VNĐ)': s.totalValueVnd ? Math.round(s.totalValueVnd) : '',
      'Đơn giá TB (VNĐ)': '',
      'Giá nhập (VNĐ)': s.totalWholesaleVnd ? Math.round(s.totalWholesaleVnd) : '',
      'Giá niêm yết (VNĐ)': s.totalRetailVnd ? Math.round(s.totalRetailVnd) : '',
      'Màu sắc': '',
    });
  }
  sheets.push({ name: 'TongHop_DongXe', rows: modelRows });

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
        'Đơn giá (VNĐ)': o.unitPrice ? Math.round(o.unitPrice) : '',
        'Tổng tiền (VNĐ)': o.amount ? Math.round(o.amount) : '',
        'Giá nhập (VNĐ)': o.wholesaleAmount ? Math.round(o.wholesaleAmount) : '',
        'Giá niêm yết (VNĐ)': o.retailAmount ? Math.round(o.retailAmount) : '',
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
        'Tổng tiền (VNĐ)': v.amount ? Math.round(v.amount) : '',
        'Giá nhập (VNĐ)': v.wholesaleAmount ? Math.round(v.wholesaleAmount) : '',
        'Giá niêm yết (VNĐ)': v.retailAmount ? Math.round(v.retailAmount) : '',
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

  const ms = analysis.monthlySales;
  if (ms && (ms.list || []).length > 0) {
    const msModelRows = (ms.byModel || []).map((m, idx) => ({
      STT: idx + 1,
      'Dòng xe': m.model,
      'Xuất hóa đơn': m.invoicedCount,
      'Đã giao / Xuất bán': m.deliveredCount,
      'Tổng xe tháng': m.soldCount,
      'Tổng doanh thu (VNĐ)': m.revenueVnd ? Math.round(m.revenueVnd) : '',
      'Đơn giá TB (VNĐ)': m.avgPriceVnd ? Math.round(m.avgPriceVnd) : '',
      'Màu sắc': m.colorsText,
    }));
    msModelRows.push({
      STT: '',
      'Dòng xe': `TỔNG CỘNG (${ms.monthLabel})`,
      'Xuất hóa đơn': ms.invoicedCount,
      'Đã giao / Xuất bán': ms.deliveredCount,
      'Tổng xe tháng': ms.soldTotalCount,
      'Tổng doanh thu (VNĐ)': ms.totalRevenueVnd ? Math.round(ms.totalRevenueVnd) : '',
      'Đơn giá TB (VNĐ)': '',
      'Màu sắc': '',
    });
    sheets.push({ name: 'XuatBan_Thang_DongXe', rows: msModelRows });

    sheets.push({
      name: 'ChiTiet_XuatBan_Thang',
      rows: ms.list.map((x, idx) => ({
        STT: idx + 1,
        'Ngày xuất HĐ': vehFmtDateShort(x.invoiceDate) || '--',
        'Ngày giao / bán': vehFmtDateShort(x.deliveryDate) || '--',
        'Số hóa đơn': x.invoiceNumber || '--',
        'Số HĐ / Đơn hàng': x.contractNumber || x.orderNumber || '--',
        VIN: x.vin || '--',
        'Dòng xe': x.model,
        'Màu ngoại thất': x.color,
        'Số lượng': x.quantity,
        'Trạng thái': x.statusLabel,
        'TVBH / Nhân sự': x.salesStaffFullName || '--',
        'Doanh thu (VNĐ)': x.amount ? Math.round(x.amount) : '',
      })),
    });
  }

  return sheets;
}
