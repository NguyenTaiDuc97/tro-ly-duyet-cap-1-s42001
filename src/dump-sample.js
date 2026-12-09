/**
 * BƯỚC 0 – KHÁM PHÁ DỮ LIỆU DMS (dumpSample)
 *
 * Chức năng:
 * 1. Lấy 3 WC và 3 WT (mỗi loại cố gắng chọn đủ: 1 đã duyệt, 1 chờ cấp 1, 1 bị trả về).
 * 2. Lấy thêm 1 mẫu dữ liệu liên kết: WO, Báo cáo kỹ thuật, Asset (theo VIN), Bảng kê WCS.
 * 3. Sinh cây key / kiểu dữ liệu (schema tree) đã ẩn toàn bộ thông tin cá nhân (SĐT, CCCD, email, tên KH, địa chỉ, URL có token).
 * 4. Thống kê các giá trị enum trạng thái / loại hình / cấp duyệt thực tế để lập bảng mapping chính xác.
 *
 * Tuyệt đối CHỈ ĐỌC (GET), không tải file/ảnh.
 */

import { createDmsClient, extractList } from './api.js';

const PII_KEY_PATTERNS = [
  /phone/i,
  /mobile/i,
  /\btel\b/i,
  /telephone/i,
  /\bsdt\b/i,
  /hotline/i,
  /fax/i,
  /cccd/i,
  /cmnd/i,
  /idcard/i,
  /id_card/i,
  /identity/i,
  /citizen/i,
  /passport/i,
  /email/i,
  /address/i,
  /diachi/i,
  /dia_chi/i,
  /street/i,
  /bank/i,
  /accountnumber/i,
  /account_number/i,
  /taxcode/i,
  /tax_code/i,
  /\bmst\b/i,
  /customername/i,
  /customer_name/i,
  /ownername/i,
  /owner_name/i,
  /drivername/i,
  /driver_name/i,
  /contactname/i,
  /contact_name/i,
  /callername/i,
  /caller_name/i,
  /receivername/i,
  /receiver_name/i,
  /buyername/i,
  /buyer_name/i,
  /fullname/i,
  /full_name/i,
  /token/i,
  /secret/i,
  /password/i,
  /signature/i,
];

const PERSON_OR_NOTE_KEY_PATTERNS = [
  /advisorname/i,
  /advisor_name/i,
  /approvername/i,
  /approver_name/i,
  /createdby/i,
  /created_by/i,
  /updatedby/i,
  /updated_by/i,
  /username/i,
  /user_name/i,
  /technicianname/i,
  /technician_name/i,
  /comment/i,
  /note/i,
  /remark/i,
  /reason/i,
  /description/i,
  /customerrequest/i,
  /customer_request/i,
  /location/i,
  /pickup/i,
  /dropoff/i,
];

const SAFE_ENUM_KEY_PATTERNS = [
  /status$/i,
  /^status/i,
  /state$/i,
  /^state/i,
  /type$/i,
  /^type/i,
  /level$/i,
  /step$/i,
  /stage$/i,
  /action$/i,
  /role$/i,
  /category$/i,
  /currency$/i,
  /unit$/i,
  /method$/i,
  /source$/i,
  /mimetype/i,
  /contenttype/i,
  /filetype/i,
  /documenttype/i,
  /approval/i,
];

const VIN_KEY_PATTERN = /(^|_)vin$/i;
const PLATE_KEY_PATTERN = /(license_?plate|plate_?number|plateNo|bien_?so)/i;
const URL_KEY_PATTERN = /(url|link|href|path|src|fileUrl|attachmentUrl|downloadUrl)/i;

const VN_PHONE_REGEX = /(?:\+?84|0)(?:3|5|7|8|9)\d{7,8}\b/;
const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const ID_NUMBER_REGEX = /\b\d{9}\b|\b\d{12}\b/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DMY_DATE_REGEX = /^\d{1,2}\/\d{1,2}\/\d{4}/;
const URL_VALUE_REGEX = /^https?:\/\//i;
const VIN_VALUE_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/i;

export function isPiiKey(key) {
  if (!key) return false;
  return PII_KEY_PATTERNS.some((re) => re.test(String(key)));
}

export function isSafeEnumKey(key) {
  if (!key) return false;
  if (isPiiKey(key)) return false;
  if (/name$|comment|note|reason|description|date|time|at$|id$|url|path/i.test(String(key))) {
    return false;
  }
  return SAFE_ENUM_KEY_PATTERNS.some((re) => re.test(String(key)));
}

export function containsSensitivePattern(text) {
  const s = String(text || '');
  return VN_PHONE_REGEX.test(s) || EMAIL_REGEX.test(s) || ID_NUMBER_REGEX.test(s);
}

/**
 * Ẩn dữ liệu cá nhân, chỉ giữ kiểu / khuôn dạng để lập mapping.
 */
export function describeSafeValue(key, value) {
  if (value === null) return { type: 'null', sample: null };
  if (value === undefined) return { type: 'undefined', sample: undefined };

  const jsType = typeof value;
  if (jsType === 'boolean') return { type: 'boolean', sample: value };

  if (jsType === 'number') {
    if (isPiiKey(key)) return { type: 'number', sample: '[REDACTED_NUMBER]' };
    if (value > 1e12 && value < 2e13) return { type: 'number(epoch_ms)', sample: '<EPOCH_MS>' };
    if (isSafeEnumKey(key) && Number.isInteger(value) && value >= -10 && value <= 100) {
      return { type: 'number', sample: value, isEnum: true };
    }
    return { type: 'number', sample: Number.isInteger(value) ? '<int>' : '<float>' };
  }

  if (jsType !== 'string') {
    return { type: jsType, sample: `<${jsType}>` };
  }

  const trimmed = value.trim();
  if (trimmed === '') return { type: 'string', sample: '<empty>' };

  if (isPiiKey(key)) {
    return { type: 'string', sample: '[REDACTED_PII]' };
  }

  if (VIN_KEY_PATTERN.test(key) || VIN_VALUE_REGEX.test(trimmed)) {
    return { type: 'string(vin)', sample: `<VIN:${trimmed.length}>` };
  }

  if (PLATE_KEY_PATTERN.test(key)) {
    return { type: 'string(plate)', sample: `<PLATE:${trimmed.length}>` };
  }

  if (URL_KEY_PATTERN.test(key) || URL_VALUE_REGEX.test(trimmed)) {
    const extMatch = trimmed.split('?')[0].match(/(\.[a-z0-9]{2,5})$/i);
    return { type: 'string(url)', sample: extMatch ? `<URL ext=${extMatch[1].toLowerCase()}>` : '<URL>' };
  }

  if (ISO_DATETIME_REGEX.test(trimmed)) {
    return { type: 'string(iso_datetime)', sample: '<ISO_DATETIME>' };
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    return { type: 'string(date_ymd)', sample: '<YYYY-MM-DD>' };
  }

  if (DMY_DATE_REGEX.test(trimmed)) {
    return { type: 'string(date_dmy)', sample: '<DD/MM/YYYY>' };
  }

  if (containsSensitivePattern(trimmed)) {
    return { type: 'string', sample: '[REDACTED_PATTERN]' };
  }

  if (PERSON_OR_NOTE_KEY_PATTERNS.some((re) => re.test(String(key)))) {
    return { type: 'string', sample: `<TEXT len=${trimmed.length}>` };
  }

  if (isSafeEnumKey(key) && trimmed.length <= 60) {
    return { type: 'string', sample: trimmed, isEnum: true };
  }

  // Mã nghiệp vụ (WC-, WT-, WO-, RSA, FAM, CCC, mã phụ tùng) -> chỉ giữ pattern, không giữ số cụ thể nhạy cảm
  if (/^(WC|WT|WCS|WO|S42001)/i.test(trimmed)) {
    const prefix = trimmed.split('-').slice(0, 2).join('-');
    return { type: 'string(code)', sample: `${prefix}-*** (len=${trimmed.length})` };
  }

  return { type: 'string', sample: `<STRING len=${trimmed.length}>` };
}

/**
 * Hợp nhất schema từ nhiều mẫu JSON thành 1 cây key/kiểu dữ liệu duy nhất.
 */
export function buildSchemaTree(samples, options = {}) {
  const maxDepth = Number(options.maxDepth || 8);
  const maxArrayScan = Number(options.maxArrayScan || 10);

  function mergeNode(target, key, value, depth) {
    if (!target) {
      target = { types: new Set(), count: 0 };
    }
    target.count += 1;

    if (value === null) {
      target.types.add('null');
      return target;
    }

    if (Array.isArray(value)) {
      target.types.add('array');
      target.minLen = target.minLen === undefined ? value.length : Math.min(target.minLen, value.length);
      target.maxLen = target.maxLen === undefined ? value.length : Math.max(target.maxLen, value.length);

      if (depth < maxDepth && value.length > 0) {
        const slice = value.slice(0, maxArrayScan);
        for (const item of slice) {
          target.items = mergeNode(target.items, `${key}[]`, item, depth + 1);
        }
      }
      return target;
    }

    if (typeof value === 'object') {
      target.types.add('object');
      if (depth < maxDepth) {
        if (!target.properties) target.properties = {};
        for (const [childKey, childVal] of Object.entries(value)) {
          target.properties[childKey] = mergeNode(target.properties[childKey], childKey, childVal, depth + 1);
        }
      }
      return target;
    }

    const desc = describeSafeValue(key, value);
    target.types.add(desc.type);
    if (desc.isEnum) {
      if (!target.enumSamples) target.enumSamples = new Set();
      if (target.enumSamples.size < 25) target.enumSamples.add(desc.sample);
    } else if (desc.sample !== undefined && desc.sample !== null) {
      if (!target.formats) target.formats = new Set();
      if (target.formats.size < 4) target.formats.add(String(desc.sample));
    }
    return target;
  }

  function finalizeNode(node, parentCount) {
    if (!node) return null;
    const types = Array.from(node.types).sort();
    const out = {
      type: types.length === 1 ? types[0] : types,
    };

    if (parentCount && node.count < parentCount) {
      out.presentIn = `${node.count}/${parentCount}`;
    }

    if (node.enumSamples && node.enumSamples.size > 0) {
      out.enumSamples = Array.from(node.enumSamples);
    } else if (node.formats && node.formats.size > 0) {
      const arr = Array.from(node.formats);
      out.format = arr.length === 1 ? arr[0] : arr;
    }

    if (node.types.has('array')) {
      out.arrayLength = { min: node.minLen ?? 0, max: node.maxLen ?? 0 };
      if (node.items) {
        out.items = finalizeNode(node.items, null);
      }
    }

    if (node.properties) {
      out.properties = {};
      const sortedKeys = Object.keys(node.properties).sort();
      for (const k of sortedKeys) {
        out.properties[k] = finalizeNode(node.properties[k], node.count);
      }
    }

    return out;
  }

  const validSamples = (samples || []).filter((s) => s !== undefined && s !== null);
  if (validSamples.length === 0) return null;

  let root = null;
  for (const sample of validSamples) {
    root = mergeNode(root, 'root', sample, 0);
  }
  return finalizeNode(root, validSamples.length);
}

/**
 * Gỡ wrapper { data: ... } của API detail nếu có, đồng thời ghi lại top-level keys.
 */
export function unwrapDetail(payload) {
  if (!payload || typeof payload !== 'object') {
    return { topLevelKeys: [], record: payload };
  }
  const topLevelKeys = Object.keys(payload);
  if (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) {
    return { topLevelKeys, record: payload.data };
  }
  if (payload.item && typeof payload.item === 'object' && !Array.isArray(payload.item)) {
    return { topLevelKeys, record: payload.item };
  }
  return { topLevelKeys, record: payload };
}

/**
 * Trích xuất các chuỗi trạng thái / cấp duyệt trên 1 bản ghi để phân loại bucket.
 */
function collectStatusText(record) {
  if (!record || typeof record !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(record)) {
    if (v === null || v === undefined) continue;
    if (/status|state|level|step|stage|approval/i.test(k)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        parts.push(`${k}:${v}`);
      } else if (typeof v === 'object' && !Array.isArray(v)) {
        for (const [ck, cv] of Object.entries(v)) {
          if (typeof cv === 'string' || typeof cv === 'number') parts.push(`${k}.${ck}:${cv}`);
        }
      }
    }
  }
  if (Array.isArray(record.approvalHistory)) {
    for (const h of record.approvalHistory) {
      if (h && typeof h === 'object') {
        for (const [hk, hv] of Object.entries(h)) {
          if (/status|action|decision|level|step/i.test(hk) && (typeof hv === 'string' || typeof hv === 'number')) {
            parts.push(`hist.${hk}:${hv}`);
          }
        }
      }
    }
  }
  return parts.join(' | ').toLowerCase();
}

/**
 * Phân loại 1 bản ghi vào 1 trong 3 nhóm Bước 0:
 * - approved (đã duyệt)
 * - pendingLevel1 (chờ duyệt cấp 1)
 * - rejected (bị trả về / từ chối / khóa)
 */
export function classifyRecordBucket(record) {
  const text = collectStatusText(record);
  if (!text) return 'other';

  const isRejected =
    /(reject|return|declin|rework|revision|locked|cancel|trả về|tra_ve|từ chối|tu_choi|khóa|khoa)/i.test(text);
  if (isRejected) return 'rejected';

  const isPendingL1 =
    /(pending.*(1|l1|tier1|level_?1|dealer|cap_?1)|waiting.*(1|l1|dealer|approval)|level_?1|tier_?1|cap_?1|cấp 1|chờ duyệt cấp 1|dealer_review|dealer_pending|submitted|in_review|pending_approval|waiting_approval)/i.test(
      text
    );
  if (isPendingL1) return 'pendingLevel1';

  const isApproved =
    /(approved|completed|settled|paid|closed|accepted|đã duyệt|da_duyet|hoàn thành|hoan_thanh)/i.test(text);
  if (isApproved) return 'approved';

  if (/pending|waiting|open|new|draft|chờ/i.test(text)) {
    return 'pendingLevel1';
  }

  return 'other';
}

/**
 * Chọn 3 mẫu tiêu biểu: 1 approved, 1 pendingLevel1, 1 rejected.
 * Nếu thiếu bucket nào, bù bằng các bản ghi có status khác biệt để luôn lấy đủ tối đa 3 mẫu đa dạng.
 */
export function selectThreeSamples(items) {
  const buckets = {
    approved: null,
    pendingLevel1: null,
    rejected: null,
  };

  for (const item of items || []) {
    const bucket = classifyRecordBucket(item);
    if (bucket in buckets && !buckets[bucket]) {
      buckets[bucket] = item;
    }
    if (buckets.approved && buckets.pendingLevel1 && buckets.rejected) break;
  }

  const selected = [];
  const usedIds = new Set();
  const seenStatusTexts = new Set();

  const getKeyId = (item) => item?.id ?? item?._id ?? item?.claimNumber ?? item?.towingNumber ?? item?.code ?? JSON.stringify(item).slice(0, 80);

  for (const bucketName of ['approved', 'pendingLevel1', 'rejected']) {
    const rec = buckets[bucketName];
    if (rec) {
      const id = getKeyId(rec);
      if (!usedIds.has(id)) {
        usedIds.add(id);
        seenStatusTexts.add(collectStatusText(rec));
        selected.push({ bucket: bucketName, exactMatch: true, record: rec });
      }
    }
  }

  // Fallback: nếu thiếu bucket, lấy thêm mẫu có status khác nhau
  for (const item of items || []) {
    if (selected.length >= 3) break;
    const id = getKeyId(item);
    if (usedIds.has(id)) continue;
    const st = collectStatusText(item);
    if (!seenStatusTexts.has(st) || selected.length < 3) {
      usedIds.add(id);
      seenStatusTexts.add(st);
      selected.push({ bucket: 'fallback_diverse', exactMatch: false, record: item });
    }
  }

  return {
    selected,
    bucketCoverage: {
      approved: Boolean(buckets.approved),
      pendingLevel1: Boolean(buckets.pendingLevel1),
      rejected: Boolean(buckets.rejected),
    },
  };
}

/**
 * Thống kê toàn bộ giá trị enum của các trường status / type / level trên danh sách đã quét.
 */
export function collectDistinctEnums(items) {
  const map = {};
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    for (const [key, value] of Object.entries(item)) {
      if (!isSafeEnumKey(key)) continue;
      if (value === null || value === undefined) continue;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
      if (typeof value === 'string' && (value.length > 60 || containsSensitivePattern(value))) continue;
      if (!map[key]) map[key] = new Set();
      if (map[key].size < 40) map[key].add(value);
    }
  }

  const out = {};
  for (const key of Object.keys(map).sort()) {
    out[key] = Array.from(map[key]);
  }
  return out;
}

/**
 * Tìm ID thực tế của một bản ghi WC/WT/WCS/WO để gọi endpoint detail.
 */
function pickRecordId(record) {
  if (!record || typeof record !== 'object') return null;
  for (const key of ['id', '_id', 'claimId', 'towingId', 'workOrderId', 'submissionId', 'uuid']) {
    if (record[key] !== undefined && record[key] !== null && String(record[key]).trim() !== '') {
      return record[key];
    }
  }
  return null;
}

/**
 * Tìm sâu 1 giá trị khớp danh sách tên key ưu tiên (dùng để lấy liên kết WO / BCKT / VIN).
 */
function findFirstField(obj, candidateKeys, maxDepth = 4) {
  const keySet = new Set(candidateKeys.map((k) => k.toLowerCase()));
  const queue = [{ node: obj, depth: 0 }];
  while (queue.length > 0) {
    const { node, depth } = queue.shift();
    if (!node || typeof node !== 'object' || depth > maxDepth) continue;
    if (Array.isArray(node)) {
      for (const el of node.slice(0, 5)) queue.push({ node: el, depth: depth + 1 });
      continue;
    }
    for (const [k, v] of Object.entries(node)) {
      if (keySet.has(k.toLowerCase()) && v !== null && v !== undefined && String(v).trim() !== '') {
        if (typeof v === 'string' || typeof v === 'number') return v;
      }
      if (v && typeof v === 'object') {
        queue.push({ node: v, depth: depth + 1 });
      }
    }
  }
  return null;
}

/**
 * Chạy Bước 0: dumpSample()
 *
 * @param {object} options
 * @param {object} [options.client] - DMS client tạo từ createDmsClient()
 * @param {string} [options.baseUrl] - Base URL API DMS
 * @param {Function} [options.fetchFn] - Fetch function (dùng cho unit test)
 * @param {number} [options.maxScanPages=5] - Số trang tối đa quét khi tìm đủ 3 bucket
 * @param {Function} [options.onLog] - Callback log tiến độ
 */
export async function dumpSample(options = {}) {
  const client = options.client || createDmsClient({
    baseUrl: options.baseUrl,
    fetchFn: options.fetchFn,
    maxConcurrency: options.maxConcurrency || 5,
  });
  const maxScanPages = Number(options.maxScanPages || 5);
  const log = typeof options.onLog === 'function' ? options.onLog : (msg) => console.log(`[Step0] ${msg}`);
  const errors = [];

  async function inspectEntity(label, listFetcher, detailFetcher) {
    log(`Đang quét danh sách ${label} (tối đa ${maxScanPages} trang để tìm đủ 3 nhóm trạng thái)...`);
    let listRes;
    try {
      listRes = await listFetcher({
        maxPages: maxScanPages,
        shouldStop: ({ items }) => {
          const { bucketCoverage } = selectThreeSamples(items);
          return bucketCoverage.approved && bucketCoverage.pendingLevel1 && bucketCoverage.rejected;
        },
        onProgress: ({ page, totalCollected }) => {
          log(`${label}: đã đọc trang ${page} (${totalCollected} bản ghi)`);
        },
      });
    } catch (err) {
      errors.push({ step: `${label}_list`, message: err.message, status: err.status || null });
      return { error: err.message, status: err.status || null };
    }

    const items = listRes.items || [];
    const { selected, bucketCoverage } = selectThreeSamples(items);
    const distinctEnums = collectDistinctEnums(items);

    log(
      `${label}: chọn ${selected.length} mẫu (approved=${bucketCoverage.approved}, pendingLevel1=${bucketCoverage.pendingLevel1}, rejected=${bucketCoverage.rejected}). Đang tải chi tiết...`
    );

    const detailResults = await client.mapWithConcurrency(selected, async (entry) => {
      const id = pickRecordId(entry.record);
      if (!id) {
        errors.push({ step: `${label}_detail`, message: 'Không tìm thấy trường id trên bản ghi danh sách.' });
        return { bucket: entry.bucket, exactMatch: entry.exactMatch, detail: null, topLevelKeys: [] };
      }
      try {
        const raw = await detailFetcher(id);
        const unwrapped = unwrapDetail(raw);
        return {
          bucket: entry.bucket,
          exactMatch: entry.exactMatch,
          topLevelKeys: unwrapped.topLevelKeys,
          detail: unwrapped.record,
        };
      } catch (err) {
        errors.push({ step: `${label}_detail`, message: err.message, status: err.status || null });
        return { bucket: entry.bucket, exactMatch: entry.exactMatch, detail: null, error: err.message };
      }
    });

    const detailRecords = detailResults.map((r) => r.detail).filter(Boolean);

    return {
      listMeta: {
        scannedCount: items.length,
        pagesFetched: listRes.pagesFetched,
        listPayloadShape: listRes.lastMeta?.shape || 'unknown',
        rawTopLevelKeys: listRes.firstRawPayload && typeof listRes.firstRawPayload === 'object'
          ? Object.keys(listRes.firstRawPayload)
          : [],
        paginationInfo: {
          total: listRes.lastMeta?.total ?? null,
          totalPages: listRes.lastMeta?.totalPages ?? null,
          limit: listRes.lastMeta?.limit ?? null,
        },
        distinctEnums,
      },
      selectedBuckets: bucketCoverage,
      sampleBucketsDetail: detailResults.map((r) => ({
        bucket: r.bucket,
        exactMatch: r.exactMatch,
        detailLoaded: Boolean(r.detail),
        detailWrapperKeys: r.topLevelKeys || [],
        error: r.error || null,
      })),
      listItemSchema: buildSchemaTree(selected.map((s) => s.record)),
      detailSchema: buildSchemaTree(detailRecords),
      _rawDetailsForLinking: detailRecords,
    };
  }

  const wc = await inspectEntity(
    'WC (warranty/claims)',
    (opts) => client.getAllWarrantyClaims({}, opts),
    (id) => client.getWarrantyClaimDetail(id)
  );

  const wt = await inspectEntity(
    'WT (warranty/towings)',
    (opts) => client.getAllTowings({}, opts),
    (id) => client.getTowingDetail(id)
  );

  // Khám phá 1 mẫu cho các endpoint liên kết (WO, BCKT, Asset, WCS)
  const linked = {
    workOrder: null,
    technicianReport: null,
    asset: null,
    claimSubmission: null,
  };

  const allDetails = [
    ...(wc._rawDetailsForLinking || []),
    ...(wt._rawDetailsForLinking || []),
  ];

  // 1. Work Order liên kết
  const sampleWoId = findFirstField(allDetails, ['workOrderId', 'woId', 'work_order_id']);
  const sampleWoNumber = findFirstField(allDetails, ['workOrderNumber', 'woNumber', 'work_order_number']);
  if (sampleWoId || sampleWoNumber) {
    try {
      log('Đang kiểm tra 1 mẫu Work Order liên kết...');
      if (sampleWoId) {
        const raw = await client.getWorkOrderDetail(sampleWoId);
        const unwrapped = unwrapDetail(raw);
        linked.workOrder = {
          source: 'work-orders/{id}',
          topLevelKeys: unwrapped.topLevelKeys,
          schema: buildSchemaTree([unwrapped.record]),
        };
      } else {
        const raw = await client.getWorkOrders({ search: sampleWoNumber, limit: 5 });
        const parsed = extractList(raw);
        linked.workOrder = {
          source: 'work-orders?search=',
          listShape: parsed.shape,
          schema: buildSchemaTree(parsed.items.slice(0, 1)),
        };
      }
    } catch (err) {
      errors.push({ step: 'linked_workOrder', message: err.message, status: err.status || null });
    }
  }

  // 2. Báo cáo kỹ thuật (DTR) liên kết
  let sampleTechReportId = findFirstField(wc._rawDetailsForLinking || [], [
    'dealerTechnicianReportId',
    'detailTechnicianReportId',
    'detailTechnicalReportId',
    'technicianReportId',
    'techReportId',
    'technicalReportId',
    'bcktId',
  ]);
  if (!sampleTechReportId) {
    for (const d of wc._rawDetailsForLinking || []) {
      if (d?.detailTechnicalReport?.id) {
        sampleTechReportId = d.detailTechnicalReport.id;
        break;
      }
    }
  }
  if (sampleTechReportId) {
    try {
      log(`Đang kiểm tra 1 mẫu Báo cáo kỹ thuật DTR (${sampleTechReportId})...`);
      const raw = await client.getTechnicianReportDetail(sampleTechReportId);
      const unwrapped = unwrapDetail(raw);
      linked.technicianReport = {
        source: 'detail-technician-reports/{id}',
        topLevelKeys: unwrapped.topLevelKeys,
        schema: buildSchemaTree([unwrapped.record]),
      };
    } catch (err) {
      errors.push({ step: 'linked_technicianReport', message: err.message, status: err.status || null });
    }
  } else {
    linked.technicianReport = { note: 'Chưa thấy key dealerTechnicianReportId trong 3 WC mẫu.' };
  }

  // 3. Asset theo VIN
  const sampleVin = findFirstField(allDetails, ['vin', 'vehicleVin', 'chassisNumber']);
  if (sampleVin && typeof sampleVin === 'string') {
    try {
      log('Đang kiểm tra 1 mẫu Asset theo VIN...');
      const raw = await client.getAssetsByVin(sampleVin);
      const parsed = extractList(raw);
      const unwrapped = parsed.items.length > 0 ? parsed.items.slice(0, 1) : [unwrapDetail(raw).record];
      linked.asset = {
        source: 'assets?search=VIN',
        listShape: parsed.shape,
        schema: buildSchemaTree(unwrapped),
      };
    } catch (err) {
      errors.push({ step: 'linked_asset', message: err.message, status: err.status || null });
    }
  }

  // 4. Bảng kê WCS
  try {
    log('Đang kiểm tra 1 mẫu Bảng kê WCS (warranty/claim-submissions)...');
    const rawList = await client.getClaimSubmissionsPage({ page: 1, limit: 5 });
    const parsed = extractList(rawList);
    const firstWcs = parsed.items[0] || null;
    let detailSchema = null;
    let detailTopKeys = [];
    if (firstWcs) {
      const wcsId = pickRecordId(firstWcs);
      if (wcsId) {
        const rawDetail = await client.getClaimSubmissionDetail(wcsId);
        const unwrapped = unwrapDetail(rawDetail);
        detailTopKeys = unwrapped.topLevelKeys;
        detailSchema = buildSchemaTree([unwrapped.record]);
      }
    }
    linked.claimSubmission = {
      source: 'warranty/claim-submissions',
      listShape: parsed.shape,
      scannedCount: parsed.items.length,
      distinctEnums: collectDistinctEnums(parsed.items),
      listItemSchema: buildSchemaTree(parsed.items.slice(0, 2)),
      detailTopLevelKeys: detailTopKeys,
      detailSchema,
    };
  } catch (err) {
    errors.push({ step: 'linked_claimSubmission', message: err.message, status: err.status || null });
  }

  // Xóa dữ liệu thô tạm trước khi trả ra báo cáo
  delete wc._rawDetailsForLinking;
  delete wt._rawDetailsForLinking;

  const report = {
    meta: {
      project: 'tro-ly-duyet-cap-1-s42001',
      dealerCode: 'S42001',
      step: 'Step 0 - Data Discovery (dumpSample)',
      generatedAt: new Date().toISOString(),
      apiBase: client.baseUrl,
      readOnlyGetOnly: true,
      piiRedacted: true,
    },
    wc,
    wt,
    linked,
    errors,
  };

  log('Hoàn tất dumpSample() Bước 0! Toàn bộ dữ liệu nhạy cảm đã được ẩn.');
  return report;
}
