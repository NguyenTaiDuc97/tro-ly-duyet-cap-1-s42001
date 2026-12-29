/**
 * Module Rà soát Hồ sơ Cứu hộ (RSA) chưa úp Đề xuất cứu hộ (WT)
 * hoặc WT còn ở trạng thái Mở / Nháp / Bị trả về chưa nộp lại — XDV VinFast S42001.
 *
 * Nguyên tắc bắt buộc:
 * - 100% CHỈ ĐỌC (GET-only), dùng phiên DMS đang đăng nhập, không lưu mật khẩu.
 * - Không bịa dữ liệu: nếu API RSA dùng đường dẫn/tên trường khác, xuất JSON chẩn đoán đã ẩn PII
 *   để ánh xạ chuẩn xác 100%.
 * - Giữ nguyên HỌ TÊN ĐẦY ĐỦ nhân sự / CVDV (không bao giờ viết tắt).
 * - Tất cả helper đều có tiền tố rsa* để an toàn tuyệt đối khi bundle thành userscript đơn file.
 */

import { MISSING_DATA_LABEL, SEVERITY } from './config.js';
import { extractList } from './api.js';
import { pickFirst, toDateOrNull, toNumberOrNull } from './normalize.js';
import { buildSchemaTree, collectDistinctEnums } from './dump-sample.js';

const RSA_MS_PER_DAY = 24 * 60 * 60 * 1000;

function rsaSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rsaFmtDateShort(dt) {
  if (!dt) return '--';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '--';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function rsaFmtVnd(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}

function rsaDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  const a = new Date(fromDt);
  const b = new Date(toDt);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.floor((b.getTime() - a.getTime()) / RSA_MS_PER_DAY);
}

function rsaNormCode(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const RSA_OBS_PATHS = new Set();
const RSA_OBS_QUERY_KEYS = new Map();
const RSA_OBS_SAFE_PARAMS = new Map();
const RSA_OBS_OTHER_HOSTS = new Set();
let RSA_OBSERVER_STARTED = false;

// Chỉ lưu giá trị các tham số lọc enum/preset kỹ thuật (tuyệt đối KHÔNG chứa PII như SĐT/tên/VIN/search)
const RSA_SAFE_PARAM_KEYS = new Set([
  'createddatepreset',
  'rsacreateddatepreset',
  'datepreset',
  'rsadatepreset',
  'status',
  'statuses',
  'rsastatus',
  'type',
  'rsatype',
  'rescuetype',
  'category',
  'tab',
  'scope',
  'source',
  'assettype',
  'vehicletype',
  'stage',
  'iscompleted',
  'haswt',
  'hasclaim',
  'sort',
  'sortby',
  'sortorder',
  'orderby',
]);

function rsaRecordResourceUrl(rawName, baseOrigin, basePathPrefix) {
  const name = String(rawName || '');
  if (!name || !/^https?:\/\//i.test(name)) return;
  try {
    const u = new URL(name);
    if (/\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|map)(\?|$)/i.test(u.pathname)) return;
    if (!/vinfast/i.test(u.hostname)) return;

    if (u.origin === baseOrigin && u.pathname.startsWith(basePathPrefix)) {
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) return;
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) {
        RSA_OBS_PATHS.add(cleanRel);
        const keys = [...u.searchParams.keys()].sort();
        if (keys.length > 0) {
          const prev = RSA_OBS_QUERY_KEYS.get(cleanRel) || new Set();
          keys.forEach((k) => prev.add(k));
          RSA_OBS_QUERY_KEYS.set(cleanRel, prev);

          const safeObj = {};
          for (const [k, v] of u.searchParams.entries()) {
            const lk = String(k || '').toLowerCase();
            const val = String(v || '').trim();
            if (RSA_SAFE_PARAM_KEYS.has(lk) && val && val.length <= 40 && /^[A-Za-z0-9_.,-]+$/.test(val)) {
              safeObj[k] = val;
            }
          }
          if (Object.keys(safeObj).length > 0) {
            RSA_OBS_SAFE_PARAMS.set(cleanRel, safeObj);
          }
        }
      }
    } else if (
      u.origin !== (typeof window !== 'undefined' && window.location ? window.location.origin : '') ||
      /\/api\//i.test(u.pathname)
    ) {
      const cleanPath = u.pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (/rsa|roadside|rescue|towing|aftersales|api/i.test(`${u.hostname}${cleanPath}`)) {
        RSA_OBS_OTHER_HOSTS.add(`${u.origin}${cleanPath}`);
      }
    }
  } catch (_) {
    // bỏ qua URL không hợp lệ
  }
}

export function rsaResetObservedApiCacheForTest() {
  RSA_OBS_PATHS.clear();
  RSA_OBS_QUERY_KEYS.clear();
  RSA_OBS_SAFE_PARAMS.clear();
  RSA_OBS_OTHER_HOSTS.clear();
  RSA_OBSERVER_STARTED = false;
}

/**
 * Mở bộ quan sát thụ động PerformanceObserver (100% read-only) cho trang /dealer/aftersales/rsa.
 */
export function initPassiveRsaApiObserver(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (RSA_OBSERVER_STARTED) return;
  RSA_OBSERVER_STARTED = true;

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
    // bỏ qua
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const e of performance.getEntriesByType('resource') || []) {
        rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
      }
    }
  } catch (_) {
    // bỏ qua
  }

  try {
    if (typeof PerformanceObserver === 'function') {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries() || []) {
          rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
        }
      });
      obs.observe({ entryTypes: ['resource'] });
    }
  } catch (_) {
    // bỏ qua
  }
}

/**
 * Đọc thụ động các đường dẫn API RSA mà DMS SPA vừa gọi khi mở trang /dealer/aftersales/rsa.
 */
export function collectObservedRsaApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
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
    for (const e of performance.getEntriesByType('resource') || []) {
      rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
    }
  }

  const ignorePattern =
    /(work-orders|warranty\/claims|warranty\/claim-submissions|warranty\/towings|detail-technician-reports|files\/|auth\/|user-preferences|user-reports|notifications|announcements|feature-ui-config|feature-config|pending-count|vehicle-model-codes|address-units|survey\/|navigation\/|users\/profile|knowledge-base|support-tickets|workshop-holding|back-order-reports|kpi\b|^dealers(\/|$)|^exports(\/|$)|^inventory\/adjustments(\/|$)|^purchase-orders(\/|$)|^assets(\/|$)|^receivable-reconciliations(\/|$))/i;

  const allPaths = [...RSA_OBS_PATHS].sort();
  const eligible = allPaths.filter((p) => !ignorePattern.test(p) && !/(options|metadata|config|summary|count|export)$/i.test(p));

  const rsaCandidates = eligible.filter((p) => /(rsa|roadside|rescue|sos|incident|dispatch|towing)/i.test(p));
  const otherCandidates = eligible.filter((p) => !rsaCandidates.includes(p));

  const observedQueryKeys = {};
  for (const [k, setVal] of RSA_OBS_QUERY_KEYS.entries()) {
    if (!ignorePattern.test(k)) {
      observedQueryKeys[k] = [...setVal].sort();
    }
  }

  const observedSafeParams = {};
  for (const [k, obj] of RSA_OBS_SAFE_PARAMS.entries()) {
    if (!ignorePattern.test(k)) {
      observedSafeParams[k] = { ...obj };
    }
  }

  return {
    allPaths,
    rsaCandidates,
    otherCandidates,
    observedOtherHosts: [...RSA_OBS_OTHER_HOSTS].sort(),
    observedQueryKeys,
    observedSafeParams,
  };
}

/**
 * Chặn nhận nhầm API không phải hồ sơ RSA (exports, điều chỉnh kho phụ tùng, WC, WT, WO...).
 */
export function rsaIsNonRsaPayload(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const sample = items.slice(0, 5).filter((x) => x && typeof x === 'object');
  if (sample.length === 0) return null;

  if (
    sample.every(
      (x) =>
        ('progressPercent' in x || 'fileSizeBytes' in x || 'rowsProcessed' in x) &&
        ('dataset' in x || 'format' in x || 'expiresAt' in x)
    )
  ) {
    return 'Bỏ qua: dữ liệu lịch sử xuất file (exports), không phải RSA';
  }

  if (
    sample.every(
      (x) => ('partSource' in x || 'adjustedBy' in x || 'batchStatus' in x) && ('failedCount' in x || 'totalRecords' in x)
    )
  ) {
    return 'Bỏ qua: phiếu điều chỉnh kho phụ tùng, không phải RSA';
  }

  if (sample.every((x) => 'wtCode' in x || 'warrantyClaimNumber' in x || 'workOrderNumber' in x)) {
    return 'Bỏ qua: đây là danh sách WT/WC/WO, không phải danh sách sự vụ RSA';
  }

  return null;
}

/**
 * Phân loại trạng thái hồ sơ RSA:
 * - COMPLETED: Đã cứu hộ xong / Đã hoàn thành / Đã giao xe về xưởng
 * - IN_PROGRESS: Đang mở / Đang điều phối / Đang xử lý
 * - CANCELLED: Đã hủy / Từ chối / Trùng
 */
export function rsaClassifyRsaStatus(rawStatus) {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|REJECT|DUPLICATE|ABORT|NO_SHOW|HỦY|HUỶ|TỪ CHỐI|TRÙNG)/i.test(upper)) {
    return { bucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (
    /(COMPLET|DONE|FINISH|CLOSED|RESCUED|DELIVERED|HANDED_OVER|ARRIVED_DEALER|AT_DEALER|SUCCESS|HOÀN THÀNH|HOÀN TẤT|ĐÃ CỨU HỘ|ĐÃ KÉO|ĐÃ GIAO|ĐÓNG)/i.test(
      upper
    )
  ) {
    return { bucket: 'COMPLETED', label: st || 'Đã cứu hộ xong' };
  }
  return { bucket: 'IN_PROGRESS', label: st || 'Đang xử lý / Mở' };
}

/**
 * Phân loại trạng thái Đề xuất cứu hộ (WT):
 * - CANCELLED: Đã hủy / Xóa
 * - DRAFT_OPEN: Nháp / Mở / Mới tạo / Chưa nộp duyệt
 * - RETURNED: Bị trả về cấp 1 / cấp 2 chưa nộp lại
 * - SUBMITTED_OR_APPROVED: Đã nộp chờ duyệt cấp 1/2 hoặc đã duyệt
 */
export function rsaClassifyWtStatus(rawStatus) {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|HỦY|HUỶ)/i.test(upper)) {
    return { bucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (/(RETURN|REJECT|REVISE|NEED_EDIT|TRẢ VỀ|TỪ CHỐI|YÊU CẦU SỬA)/i.test(upper)) {
    return { bucket: 'RETURNED', label: st || 'Bị trả về' };
  }
  if (
    /(PENDING_LEVEL|WAITING_APPROVAL|WAIT_APPROVAL|SUBMITTED|APPROVED|PAID|SETTLED|COMPLETED|CLOSED|LOCKED|CHỜ DUYỆT|ĐÃ DUYỆT|ĐÃ NỘP)/i.test(
      upper
    )
  ) {
    return { bucket: 'SUBMITTED_OR_APPROVED', label: st || 'Đã nộp / Đã duyệt' };
  }
  if (/(DRAFT|OPEN|NEW|CREATED|INIT|SAVED|NOT_SUBMIT|IN_PROGRESS|PENDING_SUBMIT|NHÁP|MỞ|MỚI TẠO|CHƯA NỘP)/i.test(upper) || !upper) {
    return { bucket: 'DRAFT_OPEN', label: st || 'Mở / Nháp' };
  }
  return { bucket: 'DRAFT_OPEN', label: st };
}

/**
 * Chuẩn hóa 1 bản ghi RSA từ API DMS.
 */
export function rsaExtractRsaRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = String(pickFirst(raw, ['id', '_id', 'rsaId', 'requestId', 'caseId']) || '').trim();
  const rsaCode = String(
    pickFirst(raw, [
      'rsaNumber',
      'rsaCode',
      'caseNumber',
      'caseCode',
      'requestNumber',
      'requestCode',
      'incidentNumber',
      'incidentCode',
      'ticketNumber',
      'code',
      'number',
    ]) || ''
  ).trim();

  const vin = String(pickFirst(raw, ['vin', 'vehicleVin', 'chassisNumber', 'vehicle.vin', 'asset.vin']) || '')
    .trim()
    .toUpperCase();
  const licensePlate = String(
    pickFirst(raw, ['plateNumber', 'licensePlate', 'vehiclePlate', 'vehicle.licensePlate', 'asset.licensePlate']) || ''
  )
    .trim()
    .toUpperCase();

  const rawStatus = pickFirst(raw, [
    'rsaStatusLabel',
    'statusLabels.labelVi',
    'statusLabel',
    'rsaStatus',
    'rescueStatus',
    'caseStatus',
    'requestStatus',
    'statusName',
    'status',
  ]);
  const statusCls = rsaClassifyRsaStatus(rawStatus);

  // Giữ nguyên HỌ TÊN ĐẦY ĐỦ người phụ trách / CVDV / cứu hộ viên
  const staffFullName = String(
    pickFirst(raw, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'advisorName',
      'assignedToName',
      'assigneeName',
      'handlerName',
      'rescuerName',
      'technicianName',
      'driverName',
      'coordinatorName',
      'picName',
      'createdByName',
      'updatedByName',
      'assignedTo.fullName',
      'assignedTo.name',
      'rescuer.name',
    ]) || ''
  ).trim();

  const createdAt = toDateOrNull(
    pickFirst(raw, ['rsaCreatedDate', 'rsaCreatedAt', 'rsaDate', 'incidentTime', 'requestTime', 'createdAt', 'createdDate'])
  );
  const completedAt = toDateOrNull(
    pickFirst(raw, [
      'completedAt',
      'completedDate',
      'finishedAt',
      'closedAt',
      'handoverTime',
      'deliveredAt',
      'arrivedDealerAt',
      'rescuerArrivalTime',
      'updatedAt',
    ])
  );
  const eventDate = completedAt || createdAt;

  const rescueType = String(
    pickFirst(raw, [
      'rescueTypeLabels.labelVi',
      'rescueTypeName',
      'rescueType',
      'serviceTypeName',
      'serviceType',
      'towingType',
      'typeLabel',
      'type',
    ]) || ''
  ).trim();

  const issueText = String(
    pickFirst(raw, [
      'causeOfRescue',
      'rescueReason',
      'issueDescription',
      'problemDescription',
      'customerRequest',
      'symptom',
      'description',
      'reason',
      'note',
    ]) || ''
  ).trim();

  const location = String(
    pickFirst(raw, [
      'pickupAddress',
      'incidentAddress',
      'rescueAddress',
      'locationAddress',
      'customerAddress',
      'pickupLocation',
      'location',
      'address',
    ]) || ''
  ).trim();

  const kmApp = toNumberOrNull(pickFirst(raw, ['distanceTraveled', 'kmApp', 'appKm', 'rsaDistance', 'distance', 'km']));
  const linkedWtCode = String(
    pickFirst(raw, ['wtCode', 'towingCode', 'towingNumber', 'warrantyTowingCode', 'towingClaimNumber', 'towing.wtCode']) || ''
  ).trim();
  const linkedWtStatus = String(
    pickFirst(raw, ['wtStatus', 'towingStatus', 'warrantyTowingStatus', 'towing.status']) || ''
  ).trim();
  const workOrderNumber = String(pickFirst(raw, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) || '').trim();

  return {
    id,
    rsaCode: rsaCode || id || MISSING_DATA_LABEL,
    rsaCodeNorm: rsaNormCode(rsaCode),
    vin: vin || MISSING_DATA_LABEL,
    vinNorm: rsaNormCode(vin),
    licensePlate: licensePlate || MISSING_DATA_LABEL,
    staffFullName: staffFullName || MISSING_DATA_LABEL,
    rsaStatusRaw: String(rawStatus || ''),
    rsaStatusBucket: statusCls.bucket,
    rsaStatusLabel: statusCls.label,
    createdAt: createdAt ? createdAt.toISOString() : null,
    completedAt: completedAt ? completedAt.toISOString() : null,
    eventDate: eventDate ? eventDate.toISOString() : null,
    rescueType,
    issueText,
    location,
    kmApp,
    linkedWtCode,
    linkedWtStatus,
    workOrderNumber,
  };
}

/**
 * Chuẩn hóa thông tin tóm tắt của 1 Đề xuất cứu hộ (WT) để đối chiếu với RSA.
 */
export function rsaExtractWtSummary(rawWt) {
  if (!rawWt || typeof rawWt !== 'object') return null;
  const id = String(pickFirst(rawWt, ['id', '_id', 'towingId']) || '').trim();
  const wtCode = String(pickFirst(rawWt, ['wtCode', 'towingNumber', 'claimNumber', 'code', 'number']) || id || MISSING_DATA_LABEL).trim();
  const rsaCode = String(pickFirst(rawWt, ['rsaNumber', 'rsaCode', 'rsaCaseNumber', 'caseCode', 'rsa.rsaNumber']) || '').trim();
  const rsaId = String(pickFirst(rawWt, ['rsaId', 'rsaRequestId', 'rsaCaseId', 'rsa.id']) || '').trim();
  const vin = String(pickFirst(rawWt, ['vin', 'vehicleVin', 'workOrder.vin']) || '').trim().toUpperCase();
  const licensePlate = String(pickFirst(rawWt, ['plateNumber', 'licensePlate', 'workOrder.licensePlate']) || '').trim().toUpperCase();
  const rawStatus = pickFirst(rawWt, ['statusLabels.labelVi', 'statusLabel', 'status']);
  const statusCls = rsaClassifyWtStatus(rawStatus);

  const cvdvFullName = String(
    pickFirst(rawWt, [
      'assignedServiceAdvisorName',
      'submittedBy',
      'createdByName',
      'userName',
      'updatedByName',
      'workOrder.assignedServiceAdvisorName',
    ]) || MISSING_DATA_LABEL
  ).trim();

  const proposedAmount =
    toNumberOrNull(pickFirst(rawWt, ['totalProposedAmount', 'totalAmountBeforeTax', 'totalAmount', 'amount'])) || 0;
  const rsaDate = toDateOrNull(pickFirst(rawWt, ['rsaCreatedDate', 'rsaCreatedAt', 'rescuerArrivalTime']));
  const createdAt = toDateOrNull(pickFirst(rawWt, ['createdAt', 'submitAt', 'submittedAt']));
  const returnedAt = toDateOrNull(pickFirst(rawWt, ['returnedAt', 'updatedAt']));
  const workOrderNumber = String(pickFirst(rawWt, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) || '').trim();

  return {
    id,
    wtCode,
    rsaCode,
    rsaCodeNorm: rsaNormCode(rsaCode),
    rsaId,
    vin: vin || MISSING_DATA_LABEL,
    vinNorm: rsaNormCode(vin),
    licensePlate: licensePlate || MISSING_DATA_LABEL,
    statusRaw: String(rawStatus || ''),
    statusBucket: statusCls.bucket,
    statusLabel: statusCls.label,
    cvdvFullName,
    proposedAmount,
    rsaDate: rsaDate ? rsaDate.toISOString() : null,
    createdAt: createdAt ? createdAt.toISOString() : null,
    returnedAt: returnedAt ? returnedAt.toISOString() : null,
    workOrderNumber,
  };
}

/**
 * Dò endpoint RSA (CHỈ ĐỌC GET) từ bộ quan sát thụ động + danh sách ứng viên.
 */
export async function discoverRsaApi({
  client,
  config = {},
  customRsaEndpoint = '',
  onProgress = () => {},
} = {}) {
  const isRealBrowser = typeof window !== 'undefined' && typeof performance !== 'undefined';
  const probeDelayMs = isRealBrowser ? 220 : 0;
  const rsaCfg = config?.rsaControl || {};
  const observed = collectObservedRsaApiPaths(config?.api?.baseUrl);

  const badCachedPattern = /^(exports|inventory\/adjustments|warranty\/towings|warranty\/claims|work-orders)(\/|$)/i;
  const pool = [
    ...new Set(
      [
        customRsaEndpoint,
        rsaCfg.customRsaEndpoint,
        ...observed.rsaCandidates,
        ...observed.otherCandidates,
        ...(rsaCfg.candidateRsaEndpoints || []),
      ]
        .map((p) => String(p || '').trim().replace(/^\/+|\/+$/g, ''))
        .filter((p) => Boolean(p) && !badCachedPattern.test(p))
    ),
  ];

  let winningRsaEndpoint = null;
  let winningRsaParams = {};
  let rsaItems = [];
  let rsaSample = null;
  let sessionExpired = false;
  let rateLimited = false;
  const triedRsa = [];

  for (const ep of pool) {
    if (sessionExpired || rateLimited) break;
    if (triedRsa.length > 0 && probeDelayMs > 0) await rsaSleep(probeDelayMs);
    const safeParams = observed.observedSafeParams?.[ep] ? { ...observed.observedSafeParams[ep] } : {};
    onProgress(`Đang dò API RSA: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { ...safeParams, page: 1, limit: 20 }, { retry429Max: 1 });
      const parsed = extractList(payload);
      const rejectedReason = rsaIsNonRsaPayload(parsed.items);
      if (rejectedReason) {
        triedRsa.push({
          endpoint: ep,
          status: 200,
          itemCount: parsed.items.length,
          shape: parsed.shape,
          usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
          rejected: rejectedReason,
        });
        continue;
      }
      triedRsa.push({
        endpoint: ep,
        status: 200,
        itemCount: parsed.items.length,
        shape: parsed.shape,
        usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
      });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningRsaEndpoint = ep;
        winningRsaParams = safeParams;
        rsaItems = parsed.items;
        rsaSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedRsa.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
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

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'rsaMissingWtDiscovery',
    currentPagePath: typeof window !== 'undefined' && window.location ? window.location.pathname : '',
    currentPageHash: typeof window !== 'undefined' && window.location ? window.location.hash : '',
    winningRsaEndpoint,
    sessionExpired,
    rateLimited,
    observedDmsApiPaths: observed.allPaths,
    observedOtherHosts: observed.observedOtherHosts,
    observedQueryKeys: observed.observedQueryKeys,
    observedSafeParams: observed.observedSafeParams,
    observedRsaCandidates: {
      rsa: observed.rsaCandidates,
      other: observed.otherCandidates,
    },
    triedRsa,
    rsaSampleSchema: rsaSample && rsaSample.length > 0 ? buildSchemaTree(rsaSample) : null,
    distinctEnums: rsaItems.length > 0 ? collectDistinctEnums(rsaItems) : null,
  };

  return {
    winningRsaEndpoint,
    winningRsaParams,
    rsaItems,
    sessionExpired,
    rateLimited,
    diagnosticJson,
  };
}

/**
 * Đối chiếu danh sách hồ sơ cứu hộ RSA với danh sách Đề xuất cứu hộ (WT) để tìm:
 * 1) RSA đã cứu hộ nhưng CHƯA tạo WT (NO_WT)
 * 2) RSA đã có WT nhưng WT còn ở trạng thái MỞ / NHÁP chưa nộp (WT_DRAFT_OPEN)
 * 3) RSA có WT bị TRẢ VỀ chưa nộp lại (WT_RETURNED)
 * 4) Các WT đang MỞ / NHÁP / BỊ TRẢ VỀ trên warranty/towings (ngay cả khi chưa tải được list RSA)
 */
export function analyzeRsaMissingWt({
  rsaItems = [],
  wtItems = [],
  config = {},
  now = new Date(),
  onlyCompletedRsa = true,
  lookbackDays = 60,
} = {}) {
  const nowDt = toDateOrNull(now) || new Date();
  const rsaCfg = config?.rsaControl || {};
  const agingRedDays = Number(rsaCfg.agingRedDays || 5);
  const draftRedDays = Number(rsaCfg.draftRedDays || 2);
  const maxLookback = Number(lookbackDays || 0);

  // 1. Lập chỉ mục WT (bỏ qua WT đã hủy)
  const wtList = (wtItems || [])
    .map((w) => rsaExtractWtSummary(w))
    .filter((w) => w && w.statusBucket !== 'CANCELLED');

  const wtByRsaCode = new Map();
  const wtByRsaId = new Map();
  const wtByVin = new Map();

  const statusRank = { SUBMITTED_OR_APPROVED: 3, RETURNED: 2, DRAFT_OPEN: 1 };
  const pickBetterWt = (existing, candidate) => {
    if (!existing) return candidate;
    return (statusRank[candidate.statusBucket] || 0) >= (statusRank[existing.statusBucket] || 0) ? candidate : existing;
  };

  for (const w of wtList) {
    if (w.rsaCodeNorm) {
      wtByRsaCode.set(w.rsaCodeNorm, pickBetterWt(wtByRsaCode.get(w.rsaCodeNorm), w));
    }
    if (w.rsaId) {
      wtByRsaId.set(w.rsaId, pickBetterWt(wtByRsaId.get(w.rsaId), w));
    }
    if (w.vinNorm && w.vinNorm.length >= 11) {
      if (!wtByVin.has(w.vinNorm)) wtByVin.set(w.vinNorm, []);
      wtByVin.get(w.vinNorm).push(w);
    }
  }

  const matchedWtIds = new Set();
  const alerts = [];
  let eligibleRsaCount = 0;
  let submittedOrApprovedCount = 0;
  let excludedCancelledRsa = 0;
  let excludedInProgressRsa = 0;

  // 2. So khớp từng hồ sơ RSA
  for (const rawRsa of rsaItems || []) {
    const rsa = rsaExtractRsaRecord(rawRsa);
    if (!rsa) continue;

    if (rsa.rsaStatusBucket === 'CANCELLED') {
      excludedCancelledRsa += 1;
      continue;
    }

    const rsaDt = toDateOrNull(rsa.eventDate || rsa.createdAt);
    const daysSinceRsa = rsaDt ? Math.max(0, rsaDiffDays(rsaDt, nowDt) ?? 0) : null;

    if (maxLookback > 0 && daysSinceRsa !== null && daysSinceRsa > maxLookback) {
      continue;
    }

    if (onlyCompletedRsa && rsa.rsaStatusBucket !== 'COMPLETED') {
      excludedInProgressRsa += 1;
      continue;
    }

    eligibleRsaCount += 1;

    // Tìm WT khớp theo thứ tự: rsaCode -> rsaId -> VIN + gần ngày
    let matchedWt = null;
    let matchType = 'NONE';
    if (rsa.rsaCodeNorm && wtByRsaCode.has(rsa.rsaCodeNorm)) {
      matchedWt = wtByRsaCode.get(rsa.rsaCodeNorm);
      matchType = 'RSA_CODE';
    } else if (rsa.id && wtByRsaId.has(rsa.id)) {
      matchedWt = wtByRsaId.get(rsa.id);
      matchType = 'RSA_ID';
    } else if (rsa.vinNorm && wtByVin.has(rsa.vinNorm)) {
      const candidates = wtByVin.get(rsa.vinNorm);
      for (const c of candidates) {
        const cDt = toDateOrNull(c.rsaDate || c.createdAt);
        if (rsaDt && cDt) {
          const diff = rsaDiffDays(rsaDt, cDt);
          if (diff !== null && diff >= -2 && diff <= 14) {
            matchedWt = pickBetterWt(matchedWt, c);
            matchType = 'VIN_DATE';
          }
        }
      }
    }

    if (matchedWt) {
      if (matchedWt.id) matchedWtIds.add(matchedWt.id);
      if (matchedWt.wtCode) matchedWtIds.add(matchedWt.wtCode);

      if (matchedWt.statusBucket === 'SUBMITTED_OR_APPROVED') {
        submittedOrApprovedCount += 1;
        continue;
      }

      const alertType = matchedWt.statusBucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
      const severity =
        alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
          ? SEVERITY.RED
          : SEVERITY.YELLOW;
      const cvdvFullName =
        matchedWt.cvdvFullName && matchedWt.cvdvFullName !== MISSING_DATA_LABEL
          ? matchedWt.cvdvFullName
          : rsa.staffFullName;

      alerts.push({
        alertType,
        severity,
        source: 'RSA_MATCHED_WT',
        matchType,
        rsaCode: rsa.rsaCode,
        wtCode: matchedWt.wtCode,
        workOrderNumber: matchedWt.workOrderNumber || rsa.workOrderNumber || '',
        licensePlate: rsa.licensePlate !== MISSING_DATA_LABEL ? rsa.licensePlate : matchedWt.licensePlate,
        vin: rsa.vin !== MISSING_DATA_LABEL ? rsa.vin : matchedWt.vin,
        cvdvFullName,
        rsaStatusLabel: rsa.rsaStatusLabel,
        wtStatusLabel: matchedWt.statusLabel,
        rsaDate: rsa.eventDate || rsa.createdAt,
        daysSinceRsa,
        location: rsa.location,
        issueText: rsa.issueText || rsa.rescueType,
        kmApp: rsa.kmApp,
        proposedAmount: matchedWt.proposedAmount || 0,
        actionText:
          alertType === 'WT_RETURNED'
            ? `WT ${matchedWt.wtCode} đang bị trả về (${matchedWt.statusLabel}) — sửa theo yêu cầu và nộp lại sớm kẻo khóa hồ sơ.`
            : `WT ${matchedWt.wtCode} đang ở trạng thái ${matchedWt.statusLabel} (chưa nộp) — hoàn thiện ảnh/chứng từ và bấm gửi duyệt cấp 1.`,
      });
    } else if (rsa.linkedWtCode && rsa.linkedWtStatus) {
      // Trường hợp bản ghi RSA có sẵn trường linkedWtCode + linkedWtStatus từ API
      const linkedCls = rsaClassifyWtStatus(rsa.linkedWtStatus);
      if (linkedCls.bucket === 'SUBMITTED_OR_APPROVED') {
        submittedOrApprovedCount += 1;
        continue;
      }
      if (linkedCls.bucket !== 'CANCELLED') {
        const alertType = linkedCls.bucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
        const severity =
          alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
            ? SEVERITY.RED
            : SEVERITY.YELLOW;
        alerts.push({
          alertType,
          severity,
          source: 'RSA_LINKED_FIELD',
          matchType: 'RSA_LINKED',
          rsaCode: rsa.rsaCode,
          wtCode: rsa.linkedWtCode,
          workOrderNumber: rsa.workOrderNumber || '',
          licensePlate: rsa.licensePlate,
          vin: rsa.vin,
          cvdvFullName: rsa.staffFullName,
          rsaStatusLabel: rsa.rsaStatusLabel,
          wtStatusLabel: linkedCls.label,
          rsaDate: rsa.eventDate || rsa.createdAt,
          daysSinceRsa,
          location: rsa.location,
          issueText: rsa.issueText || rsa.rescueType,
          kmApp: rsa.kmApp,
          proposedAmount: 0,
          actionText: `WT ${rsa.linkedWtCode} còn ở trạng thái ${linkedCls.label} — kiểm tra lại và gửi duyệt cấp 1.`,
        });
        continue;
      }
    } else {
      // Chưa có bất kỳ ĐX cứu hộ (WT) nào!
      const severity = daysSinceRsa !== null && daysSinceRsa >= agingRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
      alerts.push({
        alertType: 'NO_WT',
        severity,
        source: 'RSA_ONLY',
        matchType: 'NONE',
        rsaCode: rsa.rsaCode,
        wtCode: '',
        workOrderNumber: rsa.workOrderNumber || '',
        licensePlate: rsa.licensePlate,
        vin: rsa.vin,
        cvdvFullName: rsa.staffFullName,
        rsaStatusLabel: rsa.rsaStatusLabel,
        wtStatusLabel: 'Chưa tạo WT',
        rsaDate: rsa.eventDate || rsa.createdAt,
        daysSinceRsa,
        location: rsa.location,
        issueText: rsa.issueText || rsa.rescueType,
        kmApp: rsa.kmApp,
        proposedAmount: 0,
        actionText: `Xe đã cứu hộ (RSA ${rsa.rsaCode}) nhưng CHƯA tạo Đề xuất cứu hộ (WT) — lập WT kèm đủ 9 mục ảnh/biên bản và gửi duyệt cấp 1.`,
      });
    }
  }

  // 3. Quét thêm toàn bộ WT đang ở trạng thái MỞ / NHÁP / BỊ TRẢ VỀ từ warranty/towings chưa xuất hiện trong RSA đã khớp
  for (const w of wtList) {
    if (w.statusBucket !== 'DRAFT_OPEN' && w.statusBucket !== 'RETURNED') continue;
    if ((w.id && matchedWtIds.has(w.id)) || (w.wtCode && matchedWtIds.has(w.wtCode))) continue;

    const refDt = toDateOrNull(w.rsaDate || w.createdAt || w.returnedAt);
    const daysSinceRsa = refDt ? Math.max(0, rsaDiffDays(refDt, nowDt) ?? 0) : null;
    if (maxLookback > 0 && daysSinceRsa !== null && daysSinceRsa > maxLookback) continue;

    const alertType = w.statusBucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
    const severity =
      alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
        ? SEVERITY.RED
        : SEVERITY.YELLOW;

    alerts.push({
      alertType,
      severity,
      source: 'WT_ONLY',
      matchType: 'WT_SCAN',
      rsaCode: w.rsaCode || MISSING_DATA_LABEL,
      wtCode: w.wtCode,
      workOrderNumber: w.workOrderNumber || '',
      licensePlate: w.licensePlate,
      vin: w.vin,
      cvdvFullName: w.cvdvFullName,
      rsaStatusLabel: w.rsaCode ? 'Có mã RSA (từ WT)' : 'Chưa gắn mã RSA',
      wtStatusLabel: w.statusLabel,
      rsaDate: w.rsaDate || w.createdAt,
      daysSinceRsa,
      location: '',
      issueText: '',
      kmApp: null,
      proposedAmount: w.proposedAmount || 0,
      actionText:
        alertType === 'WT_RETURNED'
          ? `WT ${w.wtCode} đang bị trả về (${w.statusLabel}) — sửa theo yêu cầu và nộp lại sớm.`
          : `WT ${w.wtCode} đang để trạng thái ${w.statusLabel} (chưa úp lên duyệt) — hoàn thiện hồ sơ và bấm gửi duyệt cấp 1.`,
    });
  }

  // Sắp xếp ưu tiên: RED trước -> NO_WT -> WT_RETURNED -> WT_DRAFT_OPEN -> tồn lâu nhất lên đầu
  const typeOrder = { NO_WT: 0, WT_RETURNED: 1, WT_DRAFT_OPEN: 2 };
  alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === SEVERITY.RED ? -1 : 1;
    if (a.alertType !== b.alertType) return (typeOrder[a.alertType] ?? 9) - (typeOrder[b.alertType] ?? 9);
    return (b.daysSinceRsa ?? -1) - (a.daysSinceRsa ?? -1);
  });

  const noWtCount = alerts.filter((a) => a.alertType === 'NO_WT').length;
  const draftOpenWtCount = alerts.filter((a) => a.alertType === 'WT_DRAFT_OPEN').length;
  const returnedWtCount = alerts.filter((a) => a.alertType === 'WT_RETURNED').length;
  const redCount = alerts.filter((a) => a.severity === SEVERITY.RED).length;
  const yellowCount = alerts.filter((a) => a.severity === SEVERITY.YELLOW).length;
  const totalEstimatedOpenWtVnd = alerts.reduce((s, a) => s + (a.proposedAmount || 0), 0);

  // Gom tin nhắn Zalo tự nhiên theo HỌ TÊN ĐẦY ĐỦ nhân sự / CVDV
  const byStaff = new Map();
  for (const a of alerts) {
    const staff = a.cvdvFullName || MISSING_DATA_LABEL;
    if (!byStaff.has(staff)) byStaff.set(staff, []);
    byStaff.get(staff).push(a);
  }

  const zaloGroups = [...byStaff.entries()]
    .map(([cvdvFullName, items]) => {
      const lines = [
        `Anh/chị ${cvdvFullName} ơi, bên mình còn ${items.length} hồ sơ cứu hộ chưa úp xong ĐX cứu hộ (WT) nha:`,
      ];
      items.forEach((it, idx) => {
        const plateTxt = it.licensePlate && it.licensePlate !== MISSING_DATA_LABEL ? it.licensePlate : it.vin;
        const daysTxt = it.daysSinceRsa !== null ? ` (tồn ${it.daysSinceRsa} ngày)` : '';
        const stTxt =
          it.alertType === 'NO_WT'
            ? `RSA ${it.rsaCode} — chưa tạo WT`
            : it.alertType === 'WT_RETURNED'
              ? `WT ${it.wtCode}${it.rsaCode && it.rsaCode !== MISSING_DATA_LABEL ? ` / RSA ${it.rsaCode}` : ''} — đang bị trả về (${it.wtStatusLabel})`
              : `WT ${it.wtCode}${it.rsaCode && it.rsaCode !== MISSING_DATA_LABEL ? ` / RSA ${it.rsaCode}` : ''} — còn ${it.wtStatusLabel}`;
        lines.push(`${idx + 1}. Xe ${plateTxt}: ${stTxt}${daysTxt}.`);
      });
      lines.push('Nhờ anh/chị kiểm tra hoàn thiện ảnh/biên bản rồi bấm gửi duyệt cấp 1 sớm giúp em nhé!');
      return {
        cvdvFullName,
        count: items.length,
        redCount: items.filter((x) => x.severity === SEVERITY.RED).length,
        message: lines.join('\n'),
      };
    })
    .sort((a, b) => b.redCount - a.redCount || b.count - a.count || a.cvdvFullName.localeCompare(b.cvdvFullName));

  const dealerName = config?.dealer?.name || 'XDV VinFast S42001';
  const summaryHeader = [
    `BÁO CÁO HỒ SƠ CỨU HỘ CHƯA ÚP ĐX CỨU HỘ (WT) — ${dealerName} (${rsaFmtDateShort(nowDt)})`,
    `Tổng cần xử lý: ${alerts.length} hồ sơ (Chưa tạo WT: ${noWtCount} | WT Mở/Nháp: ${draftOpenWtCount} | WT Bị trả về: ${returnedWtCount})`,
    '',
  ];
  const zaloMessageAll =
    alerts.length === 0
      ? `${summaryHeader.join('\n')}Hiện tại không có hồ sơ RSA/WT tồn chưa úp duyệt.`
      : `${summaryHeader.join('\n')}${zaloGroups.map((g) => g.message).join('\n\n')}`;

  const tsvRows = [
    [
      'STT',
      'Phân loại',
      'Mức độ',
      'Mã RSA',
      'Mã WT',
      'Biển số',
      'VIN',
      'Nhân sự / CVDV (đầy đủ)',
      'Ngày cứu hộ',
      'Số ngày tồn',
      'Trạng thái RSA',
      'Trạng thái WT',
      'Số tiền WT (VNĐ)',
      'Cần xử lý',
    ].join('\t'),
    ...alerts.map((a, idx) =>
      [
        idx + 1,
        a.alertType === 'NO_WT' ? 'Chưa tạo WT' : a.alertType === 'WT_RETURNED' ? 'WT Bị trả về' : 'WT Mở / Nháp',
        a.severity === SEVERITY.RED ? 'Gấp (Đỏ)' : 'Nhắc sớm (Vàng)',
        a.rsaCode,
        a.wtCode || '--',
        a.licensePlate,
        a.vin,
        a.cvdvFullName,
        rsaFmtDateShort(a.rsaDate),
        a.daysSinceRsa ?? '--',
        a.rsaStatusLabel,
        a.wtStatusLabel,
        a.proposedAmount > 0 ? Math.round(a.proposedAmount) : '',
        a.actionText,
      ].join('\t')
    ),
  ];

  return {
    analyzedAt: nowDt.toISOString(),
    summary: {
      totalRsaScanned: (rsaItems || []).length,
      eligibleRsaCount,
      excludedCancelledRsa,
      excludedInProgressRsa,
      totalWtScanned: wtList.length,
      submittedOrApprovedCount,
      missingTotal: alerts.length,
      noWtCount,
      draftOpenWtCount,
      returnedWtCount,
      redCount,
      yellowCount,
      totalEstimatedOpenWtVnd,
    },
    alerts,
    zaloGroups,
    zaloMessageAll,
    tsvText: tsvRows.join('\n'),
  };
}

/**
 * Chuẩn bị 2 sheet Excel cho báo cáo RSA chưa úp WT.
 */
export function buildRsaMissingWtExcelSheets(analysis) {
  if (!analysis) return [];
  return [
    {
      name: 'RSA_ChuaUp_WT',
      rows: (analysis.alerts || []).map((a, idx) => ({
        STT: idx + 1,
        'Phân loại': a.alertType === 'NO_WT' ? 'Chưa tạo WT' : a.alertType === 'WT_RETURNED' ? 'WT Bị trả về' : 'WT Mở / Nháp',
        'Mức độ': a.severity === SEVERITY.RED ? 'Gấp' : 'Nhắc sớm',
        'Mã RSA': a.rsaCode,
        'Mã WT': a.wtCode || '--',
        'Biển số': a.licensePlate,
        VIN: a.vin,
        'Nhân sự / CVDV': a.cvdvFullName,
        'Ngày cứu hộ': rsaFmtDateShort(a.rsaDate),
        'Tồn (ngày)': a.daysSinceRsa ?? '',
        'Trạng thái RSA': a.rsaStatusLabel,
        'Trạng thái WT': a.wtStatusLabel,
        'Số tiền WT (VNĐ)': a.proposedAmount ? Math.round(a.proposedAmount) : '',
        'Vị trí / Nội dung': a.location || a.issueText || '--',
        'Hướng xử lý': a.actionText,
      })),
    },
    {
      name: 'TomTat_TheoNhanSu',
      rows: (analysis.zaloGroups || []).map((g, idx) => ({
        STT: idx + 1,
        'Nhân sự / CVDV (đầy đủ)': g.cvdvFullName,
        'Tổng hồ sơ chưa úp': g.count,
        'Mức gấp (Đỏ)': g.redCount,
        'Tin nhắn Zalo gợi ý': g.message,
      })),
    },
  ];
}
