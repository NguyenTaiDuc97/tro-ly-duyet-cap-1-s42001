/**
 * DMS Read-Only API Client (CHỈ ĐỌC – GET ONLY).
 *
 * Ràng buộc bắt buộc:
 * 1. Chỉ cho phép phương thức GET. Mọi phương thức ghi (POST/PUT/PATCH/DELETE) đều bị chặn và ném lỗi.
 * 2. Không lưu, không nhập mật khẩu. Sử dụng cookie phiên đăng nhập qua fetch(..., { credentials: 'include' }).
 * 3. Đọc danh sách linh hoạt (data / data.items / items / rows / content).
 * 4. Phân trang đến hết (không dừng sớm ở 600 dòng), có chống lặp vô hạn nếu API bỏ qua tham số page.
 * 5. Giới hạn 5–6 request song song để tránh quá tải DMS.
 */

import { DEFAULT_API_CONFIG, normalizeBaseUrl } from './config.js';

const FORBIDDEN_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * Xây dựng URL đầy đủ kèm query string.
 */
export function buildApiUrl(baseUrl, endpoint, query = {}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const cleanPath = String(endpoint || '').replace(/^\/+/, '');
  const url = new URL(cleanPath, cleanBase);

  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }

  return url.toString();
}

/**
 * Trích xuất mảng items và thông tin phân trang từ nhiều cấu trúc JSON khác nhau của DMS.
 */
export function extractList(payload) {
  if (!payload) {
    return { items: [], total: null, totalPages: null, page: null, limit: null, shape: 'empty' };
  }

  if (Array.isArray(payload)) {
    return {
      items: payload,
      total: payload.length,
      totalPages: 1,
      page: 1,
      limit: payload.length,
      shape: 'root_array',
    };
  }

  const metaCandidates = [
    payload.meta,
    payload.pagination,
    payload.pageInfo,
    payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data.meta : null,
    payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data.pagination : null,
    payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data : null,
    payload,
  ].filter(Boolean);

  const pickNumber = (keys) => {
    for (const src of metaCandidates) {
      for (const k of keys) {
        const val = src[k];
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim());
      }
    }
    return null;
  };

  let items = null;
  let shape = 'unknown';

  if (Array.isArray(payload.data)) {
    items = payload.data;
    shape = 'data';
  } else if (payload.data && typeof payload.data === 'object') {
    if (Array.isArray(payload.data.items)) {
      items = payload.data.items;
      shape = 'data.items';
    } else if (Array.isArray(payload.data.rows)) {
      items = payload.data.rows;
      shape = 'data.rows';
    } else if (Array.isArray(payload.data.content)) {
      items = payload.data.content;
      shape = 'data.content';
    } else if (Array.isArray(payload.data.results)) {
      items = payload.data.results;
      shape = 'data.results';
    } else if (Array.isArray(payload.data.data)) {
      items = payload.data.data;
      shape = 'data.data';
    }
  }

  if (!items) {
    if (Array.isArray(payload.items)) {
      items = payload.items;
      shape = 'items';
    } else if (Array.isArray(payload.rows)) {
      items = payload.rows;
      shape = 'rows';
    } else if (Array.isArray(payload.content)) {
      items = payload.content;
      shape = 'content';
    } else if (Array.isArray(payload.results)) {
      items = payload.results;
      shape = 'results';
    }
  }

  const total = pickNumber(['total', 'totalItems', 'totalElements', 'totalCount', 'count']);
  const totalPages = pickNumber(['totalPages', 'pageCount', 'lastPage']);
  const page = pickNumber(['page', 'currentPage', 'pageNumber']);
  const limit = pickNumber(['limit', 'pageSize', 'perPage', 'size']);

  return {
    items: items || [],
    total,
    totalPages,
    page,
    limit,
    shape,
  };
}

/**
 * Chạy các tác vụ bất đồng bộ với giới hạn song song (mặc định 5, tối đa 6).
 */
export async function mapWithConcurrency(items, worker, concurrency = DEFAULT_API_CONFIG.maxConcurrency) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];

  const safeLimit = Math.max(1, Math.min(6, Number(concurrency) || 5));
  const results = new Array(list.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < list.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(list[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(safeLimit, list.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

/**
 * Tạo chữ ký ngắn của 1 trang để chống lặp vô hạn nếu API không hỗ trợ tham số page.
 */
function pageFingerprint(items) {
  if (!Array.isArray(items) || items.length === 0) return 'empty';
  const getId = (item) => {
    if (!item || typeof item !== 'object') return String(item);
    return String(
      item.id ??
      item._id ??
      item.claimNumber ??
      item.towingNumber ??
      item.workOrderNumber ??
      item.code ??
      item.number ??
      JSON.stringify(Object.keys(item).slice(0, 4))
    );
  };
  return `${items.length}:${getId(items[0])}:${getId(items[items.length - 1])}`;
}

/**
 * Tạo DMS API client chỉ đọc (GET-only).
 */
export function createDmsClient(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl || DEFAULT_API_CONFIG.baseUrl);
  const defaultLimit = Number(options.pageLimit) || DEFAULT_API_CONFIG.pageLimit;
  const maxConcurrency = Math.max(1, Math.min(6, Number(options.maxConcurrency) || DEFAULT_API_CONFIG.maxConcurrency));
  const fetchFn = options.fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  if (!fetchFn) {
    throw new Error('Không tìm thấy hàm fetch(). Hãy chạy trong trình duyệt hoặc truyền fetchFn khi test.');
  }

  async function get(endpoint, query = {}, reqOptions = {}) {
    const requestedMethod = String(reqOptions.method || 'GET').toUpperCase();
    if (requestedMethod !== 'GET' || FORBIDDEN_METHODS.has(requestedMethod)) {
      throw new Error(`VI PHẠM RÀNG BUỘC CHỈ ĐỌC: Không được phép gọi phương thức ${requestedMethod} lên DMS.`);
    }

    const url = buildApiUrl(baseUrl, endpoint, query);
    const response = await fetchFn(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(reqOptions.headers || {}),
      },
      signal: reqOptions.signal,
    });

    if (!response.ok) {
      let bodyHint = '';
      try {
        const text = await response.text();
        bodyHint = text ? text.slice(0, 180).replace(/\s+/g, ' ') : '';
      } catch (_) {
        bodyHint = '';
      }
      const err = new Error(`DMS GET ${endpoint} thất bại (HTTP ${response.status})${bodyHint ? `: ${bodyHint}` : ''}`);
      err.status = response.status;
      err.endpoint = endpoint;
      err.url = url;
      throw err;
    }

    const contentType = response.headers && typeof response.headers.get === 'function'
      ? (response.headers.get('content-type') || '')
      : 'application/json';

    if (contentType.includes('application/json') || typeof response.json === 'function') {
      return response.json();
    }
    return response.text();
  }

  /**
   * Phân trang toàn bộ danh sách cho tới khi hết dữ liệu.
   * Có callback `shouldStop({ items, page, lastPageItems })` để Bước 0 dừng sớm khi đã gom đủ mẫu.
   */
  async function getAllPages(endpoint, query = {}, opts = {}) {
    const limit = Number(opts.limit || query.limit || defaultLimit);
    const startPage = Number(opts.startPage || 1);
    const maxPages = opts.maxPages === undefined ? Infinity : Number(opts.maxPages);
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const shouldStop = typeof opts.shouldStop === 'function' ? opts.shouldStop : null;

    const allItems = [];
    let page = startPage;
    let prevFingerprint = null;
    let lastMeta = null;
    let firstRawPayload = null;

    while (page - startPage < maxPages) {
      const payload = await get(endpoint, { ...query, page, limit }, opts);
      if (page === startPage) firstRawPayload = payload;

      const parsed = extractList(payload);
      lastMeta = parsed;

      if (parsed.items.length === 0) break;

      const fp = pageFingerprint(parsed.items);
      if (prevFingerprint && fp === prevFingerprint) {
        break;
      }
      prevFingerprint = fp;

      allItems.push(...parsed.items);

      if (onProgress) {
        onProgress({ endpoint, page, fetchedPageCount: parsed.items.length, totalCollected: allItems.length, meta: parsed });
      }

      if (shouldStop && shouldStop({ items: allItems, page, lastPageItems: parsed.items, meta: parsed })) {
        break;
      }

      if (parsed.totalPages !== null && page >= parsed.totalPages) break;
      if (parsed.total !== null && allItems.length >= parsed.total) break;
      if (parsed.items.length < limit) break;

      page += 1;
    }

    return {
      items: allItems,
      pagesFetched: page - startPage + (allItems.length > 0 ? 1 : 0),
      lastMeta,
      firstRawPayload,
    };
  }

  return {
    baseUrl,
    maxConcurrency,
    get,
    getAllPages,
    mapWithConcurrency: (items, worker, limit = maxConcurrency) => mapWithConcurrency(items, worker, limit),

    // Endpoints DMS đã xác nhận
    getWarrantyClaimsPage: (query = {}) => get('warranty/claims', { limit: defaultLimit, ...query }),
    getAllWarrantyClaims: (query = {}, opts = {}) => getAllPages('warranty/claims', query, opts),
    getWarrantyClaimDetail: (id) => get(`warranty/claims/${encodeURIComponent(id)}`),

    getTechnicianReportDetail: (id) => get(`detail-technician-reports/${encodeURIComponent(id)}`),

    getClaimSubmissionsPage: (query = {}) => get('warranty/claim-submissions', { limit: defaultLimit, ...query }),
    getAllClaimSubmissions: (query = {}, opts = {}) => getAllPages('warranty/claim-submissions', query, opts),
    getClaimSubmissionDetail: (id) => get(`warranty/claim-submissions/${encodeURIComponent(id)}`),

    getTowingsPage: (query = {}) => get('warranty/towings', { limit: defaultLimit, ...query }),
    getAllTowings: (query = {}, opts = {}) => getAllPages('warranty/towings', query, opts),
    getTowingDetail: (id) => get(`warranty/towings/${encodeURIComponent(id)}`),

    getWorkOrders: (query = {}) => get('work-orders', { limit: defaultLimit, ...query }),
    getAllWorkOrders: (query = {}, opts = {}) => getAllPages('work-orders', query, opts),
    getWorkOrderDetail: (id) => get(`work-orders/${encodeURIComponent(id)}`),

    getAssetsByVin: (vin) => get('assets', { search: vin }),
  };
}
