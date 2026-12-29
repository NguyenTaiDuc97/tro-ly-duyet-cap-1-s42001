/**
 * Bộ quét tự động dữ liệu DMS (CHỈ ĐỌC – GET ONLY).
 *
 * Chức năng:
 * 1. Quét toàn bộ danh sách WC (warranty/claims) và WT (warranty/towings) có phân trang đầy đủ.
 * 2. Lọc các đề xuất đang CHỜ DUYỆT CẤP 1 (hoặc chế độ thử nghiệm 5 WC + 5 WT gần nhất theo mục 7).
 * 3. Làm giàu thông tin chi tiết: detail WC/WT, WO liên kết, Asset theo VIN, BCKT, và kiểm tra WCS (WC-15)
 *    với giới hạn tối đa 5 request song song + cache theo phiên để tránh gọi lặp.
 * 4. Chạy Rule Engine (WC-01..15, WT-01..12) và trả ra kết quả chuẩn để render UI / sinh tin nhắn Zalo.
 */

import { createDmsClient, extractList } from './api.js';
import { buildSchemaTree, unwrapDetail } from './dump-sample.js';
import { isPendingLevel1, normalizeWcRecord, normalizeWtRecord, pickFirst, toDateOrNull } from './normalize.js';
import { evaluateWcClaim } from './rules_wc.js';
import { evaluateWtClaim } from './rules_wt.js';
import { analyzeTier2Lessons } from './report.js';
import { applyManualMediaDefects, extractMediaItems } from './media.js';
import {
  applyTier2MemoryReminders,
  extractTier2ReturnEvents,
  isWcTier2Candidate,
  isWtTier2Candidate,
  learnMemoriesFromTier2Events,
} from './tier2-memory.js';
import {
  analyzeRetentionParts,
  analyzeReturnedWatchlist,
  analyzeUnbilledApproved,
  analyzeWorkOrdersOps,
  buildCvdvKpiBoard,
  buildMorningBriefing,
  hasWoLineItemDetails,
  isWoSettled,
} from './ops-control.js';
import { discoverPartsApi, evaluatePartOrders } from './parts-control.js';
import { buildDailyRevenueReport } from './revenue-report.js';
import { analyzeVehicleStock, discoverVehicleStockApi } from './vehicle-stock.js';
import { analyzeRsaMissingWt, discoverRsaApi } from './rsa-control.js';

function getRecordId(raw) {
  return pickFirst(raw, ['id', '_id', 'claimId', 'towingId', 'workOrderId', 'submissionId']);
}

/**
 * Quét & đánh giá tự động toàn bộ WC + WT đang chờ duyệt cấp 1 trên DMS.
 */
export async function scanLevel1Queue(options = {}) {
  const config = options.config || {};
  const client = options.client || createDmsClient({
    baseUrl: config?.api?.baseUrl,
    pageLimit: config?.api?.pageLimit || 50,
    maxConcurrency: config?.api?.maxConcurrency || 5,
    fetchFn: options.fetchFn,
  });

  const mode = options.mode || 'pending_l1'; // 'pending_l1' | 'recent_5'
  const userInputs = options.userInputs || {}; // { gmapsKmByCode: {}, checkedPhotosByCode: {}, a1: number|null }
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  const errors = [];
  const woCache = new Map();
  const assetCache = new Map();
  const techReportCache = new Map();

  // 1. Lấy toàn bộ danh sách WC & WT (phân trang đến hết)
  onProgress('Đang tải danh sách Đề xuất bảo hành (WC)...');
  let rawWcList = [];
  try {
    const wcPages = await client.getAllWarrantyClaims({}, {
      maxPages: mode === 'recent_5' ? 2 : Infinity,
      onProgress: ({ page, totalCollected }) => onProgress(`WC: đã đọc trang ${page} (${totalCollected} bản ghi)...`),
    });
    rawWcList = wcPages.items || [];
  } catch (err) {
    errors.push({ scope: 'WC_LIST', message: err.message, status: err.status || null });
  }

  onProgress('Đang tải danh sách Đề xuất cứu hộ (WT)...');
  let rawWtList = [];
  try {
    const wtPages = await client.getAllTowings({}, {
      maxPages: mode === 'recent_5' ? 2 : Infinity,
      onProgress: ({ page, totalCollected }) => onProgress(`WT: đã đọc trang ${page} (${totalCollected} bản ghi)...`),
    });
    rawWtList = wtPages.items || [];
  } catch (err) {
    errors.push({ scope: 'WT_LIST', message: err.message, status: err.status || null });
  }

  // 2. Lấy bảng kê WCS gần đây để kiểm tra WC-15
  const wcToWcsMap = new Map();
  try {
    onProgress('Đang kiểm tra bảng kê WCS (WC-15)...');
    const wcsPage = await client.getClaimSubmissionsPage({ page: 1, limit: 30 });
    const wcsList = extractList(wcsPage).items || [];
    const activeWcs = wcsList.slice(0, 10);
    await client.mapWithConcurrency(activeWcs, async (wcs) => {
      const wcsId = getRecordId(wcs);
      const wcsNumber = pickFirst(wcs, ['submissionNumber', 'code', 'number', 'wcsNumber']) || String(wcsId || '');
      if (!wcsId) return;
      try {
        const rawDetail = await client.getClaimSubmissionDetail(wcsId);
        const detail = unwrapDetail(rawDetail).record || {};
        const claims = pickFirst(detail, ['lines', 'warrantyClaims', 'claims', 'claimItems', 'items', 'claimIds']) || [];
        if (Array.isArray(claims)) {
          for (const c of claims) {
            const cId = typeof c === 'object' ? (c.warrantyClaimId || getRecordId(c)) : c;
            const cCode = typeof c === 'object' ? pickFirst(c, ['warrantyClaimNumber', 'claimNumber', 'code', 'number']) : null;
            if (cId) wcToWcsMap.set(String(cId), wcsNumber);
            if (cCode) wcToWcsMap.set(String(cCode), wcsNumber);
          }
        }
      } catch (_) {
        // Bỏ qua nếu không đọc được detail của 1 WCS
      }
    });
  } catch (err) {
    errors.push({ scope: 'WCS_LIST', message: err.message, status: err.status || null });
  }

  // 3. Lọc mục tiêu cần check (Chờ duyệt cấp 1 hoặc 5 mẫu gần nhất)
  const targetWcs = mode === 'recent_5' ? rawWcList.slice(0, 5) : rawWcList.filter(isPendingLevel1);
  const targetWts = mode === 'recent_5' ? rawWtList.slice(0, 5) : rawWtList.filter(isPendingLevel1);

  // Chuẩn hóa sơ bộ danh sách lịch sử WC để check trùng lặp 90 ngày (WC-12)
  const historicalWcs = rawWcList.map((r) => normalizeWcRecord(r));

  async function fetchWoSafe(woId, woNumber) {
    const cacheKey = woId ? `id:${woId}` : woNumber ? `no:${woNumber}` : null;
    if (!cacheKey) return null;
    if (woCache.has(cacheKey)) return woCache.get(cacheKey);
    try {
      let wo = null;
      if (woId) {
        wo = unwrapDetail(await client.getWorkOrderDetail(woId)).record;
      } else if (woNumber) {
        const list = extractList(await client.getWorkOrders({ search: woNumber, limit: 5 })).items;
        wo = list.find((x) => x.workOrderNumber === woNumber) || list[0] || null;
      }
      woCache.set(cacheKey, wo);
      return wo;
    } catch (_) {
      woCache.set(cacheKey, null);
      return null;
    }
  }

  async function fetchAssetSafe(vin) {
    if (!vin || vin.length < 10) return null;
    const key = String(vin).toUpperCase();
    if (assetCache.has(key)) return assetCache.get(key);
    try {
      const res = await client.getAssetsByVin(key);
      const list = extractList(res).items;
      const asset = list.find((a) => String(a.vinNumber || a.vin || '').toUpperCase() === key) || list[0] || null;
      assetCache.set(key, asset);
      return asset;
    } catch (_) {
      assetCache.set(key, null);
      return null;
    }
  }

  async function fetchTechReportSafe(reportId) {
    if (!reportId) return null;
    const key = String(reportId);
    if (techReportCache.has(key)) return techReportCache.get(key);
    try {
      const tr = unwrapDetail(await client.getTechnicianReportDetail(key)).record;
      techReportCache.set(key, tr);
      return tr;
    } catch (_) {
      techReportCache.set(key, null);
      return null;
    }
  }

  // 3b. Tự động học ngầm từ các ca bị Cấp 2 trả về gần đây (tận dụng luôn danh sách WC/WT vừa tải, không phải quét lại từ đầu)
  let activeMemories = Array.isArray(userInputs.tier2Memories) ? userInputs.tier2Memories : [];
  let tier2AutoScan = null;
  if (mode === 'pending_l1' && userInputs.shouldAutoRefreshTier2) {
    try {
      const cutoff = new Date();
      cutoff.setMonth(cutoff.getMonth() - Number(config?.tier2Lessons?.defaultScanMonths || 6));
      const t2WcCands = rawWcList.filter((r) => isWcTier2Candidate(r, cutoff)).slice(0, 15);
      const t2WtCands = rawWtList.filter((r) => isWtTier2Candidate(r, cutoff)).slice(0, 15);
      if (t2WcCands.length > 0 || t2WtCands.length > 0) {
        onProgress(`Đang tự cập nhật kinh nghiệm Cấp 2 trả về (${t2WcCands.length} WC, ${t2WtCands.length} WT)...`);
        const [t2WcDetails, t2WtDetails] = await Promise.all([
          client.mapWithConcurrency(t2WcCands, async (item) => {
            const id = getRecordId(item);
            try {
              const raw = id ? unwrapDetail(await client.getWarrantyClaimDetail(id)).record || item : item;
              return normalizeWcRecord(raw);
            } catch (_) {
              return normalizeWcRecord(item);
            }
          }),
          client.mapWithConcurrency(t2WtCands, async (item) => {
            const id = getRecordId(item);
            try {
              const raw = id ? unwrapDetail(await client.getTowingDetail(id)).record || item : item;
              return normalizeWtRecord(raw, { listItem: item });
            } catch (_) {
              return normalizeWtRecord(item, { listItem: item });
            }
          }),
        ]);
        tier2AutoScan = extractTier2ReturnEvents([...t2WcDetails, ...t2WtDetails], config);
        tier2AutoScan.months = Number(config?.tier2Lessons?.defaultScanMonths || 6);
        const learned = learnMemoriesFromTier2Events(tier2AutoScan.events || [], activeMemories, config);
        activeMemories = learned.memories;
      }
    } catch (_) {
      // Không để lỗi phụ cản trở việc quét chờ duyệt cấp 1
    }
  }

  // 4. Tải chi tiết & chấm điểm WC
  onProgress(`Đang kiểm tra ${targetWcs.length} đề xuất WC...`);
  const wcResults = await client.mapWithConcurrency(targetWcs, async (item, idx) => {
    const id = getRecordId(item);
    let rawDetail = item;
    if (id) {
      try {
        rawDetail = unwrapDetail(await client.getWarrantyClaimDetail(id)).record || item;
      } catch (err) {
        errors.push({ scope: `WC_DETAIL:${id}`, message: err.message, status: err.status || null });
      }
    }

    const woId = pickFirst(rawDetail, ['workOrderId', 'woId', 'workOrder.id', 'work_order_id']);
    const woNumber = pickFirst(rawDetail, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']);
    // Key thật từ Bước 0: dealerTechnicianReportId & detailTechnicalReport.id
    const techReportId = pickFirst(rawDetail, [
      'dealerTechnicianReportId',
      'detailTechnicalReport.id',
      'detailTechnicianReportId',
      'technicianReportId',
      'techReportId',
      'bcktId',
    ]);
    const rawVin = pickFirst(rawDetail, ['vin', 'vehicleVin', 'asset.vin', 'vehicle.vin']);

    const [wo, techReport] = await Promise.all([
      fetchWoSafe(woId, woNumber),
      fetchTechReportSafe(techReportId),
    ]);
    const vin = rawVin || pickFirst(wo, ['vin']);
    const asset = await fetchAssetSafe(vin);

    const code = pickFirst(rawDetail, ['warrantyClaimNumber', 'claimNumber', 'code', 'number']);
    const wcsCode =
      pickFirst(rawDetail, ['linkedWcsNumber']) ||
      (id && wcToWcsMap.get(String(id))) ||
      (code && wcToWcsMap.get(String(code))) ||
      null;

    const normalized = normalizeWcRecord(rawDetail, { workOrder: wo, asset, technicianReport: techReport, wcsCode });
    // Bổ sung ảnh/video quét sâu từ cả WC & DTR để WC-07/WC-08 không bỏ sót ô upload riêng
    const deepMedia = [
      ...extractMediaItems(techReport, 'DTR'),
      ...extractMediaItems(rawDetail, 'WC'),
    ];
    if (deepMedia.length > normalized.attachments.length) {
      normalized.attachments = deepMedia.map((m) => ({
        name: m.name,
        docType: m.docType || '',
        category: `${m.source} ${m.section}`,
        mimeType: m.mimeType,
        fileId: m.fileId || null,
        url: m.url,
      }));
    }

    onProgress(`WC (${idx + 1}/${targetWcs.length}): đã chấm ${normalized.code}`);
    const evaluated = evaluateWcClaim(normalized, { historicalWcs, now: options.now || new Date() }, config);
    const manualMedia = userInputs.mediaDefectsByCode ? userInputs.mediaDefectsByCode[normalized.code] : null;
    const withMedia = manualMedia ? applyManualMediaDefects(evaluated, manualMedia) : evaluated;
    return activeMemories.length > 0
      ? applyTier2MemoryReminders(withMedia, activeMemories)
      : withMedia;
  });

  // 5. Tải chi tiết & chấm điểm WT
  onProgress(`Đang kiểm tra ${targetWts.length} đề xuất WT...`);
  const wtResults = await client.mapWithConcurrency(targetWts, async (item, idx) => {
    const id = getRecordId(item);
    let rawDetail = item;
    if (id) {
      try {
        rawDetail = unwrapDetail(await client.getTowingDetail(id)).record || item;
      } catch (err) {
        errors.push({ scope: `WT_DETAIL:${id}`, message: err.message, status: err.status || null });
      }
    }

    const woId = pickFirst(rawDetail, ['workOrderId', 'woId', 'workOrder.id', 'work_order_id']);
    const woNumber = pickFirst(rawDetail, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']);
    const rawVin = pickFirst(rawDetail, ['vin', 'vehicleVin', 'asset.vin', 'vehicle.vin']);

    const wo = await fetchWoSafe(woId, woNumber);
    const vin = rawVin || pickFirst(wo, ['vin']);
    const asset = await fetchAssetSafe(vin);

    const normalized = normalizeWtRecord(rawDetail, { workOrder: wo, asset, listItem: item });
    const deepMedia = extractMediaItems(rawDetail, 'WT');
    if (deepMedia.length > normalized.attachments.length) {
      normalized.attachments = deepMedia.map((m) => ({
        name: m.name,
        docType: m.docType || '',
        category: m.section,
        mimeType: m.mimeType,
        fileId: m.fileId || null,
        url: m.url,
      }));
    }

    const gmapsKm = userInputs.gmapsKmByCode ? userInputs.gmapsKmByCode[normalized.code] : null;
    const checkedPhotoIds = userInputs.checkedPhotosByCode ? userInputs.checkedPhotosByCode[normalized.code] : [];

    onProgress(`WT (${idx + 1}/${targetWts.length}): đã chấm ${normalized.code}`);
    const evaluated = evaluateWtClaim(
      normalized,
      {
        gmapsKm,
        checkedPhotoIds,
        a1: userInputs.a1,
      },
      config
    );
    const manualMedia = userInputs.mediaDefectsByCode ? userInputs.mediaDefectsByCode[normalized.code] : null;
    const withMedia = manualMedia ? applyManualMediaDefects(evaluated, manualMedia) : evaluated;
    return activeMemories.length > 0
      ? applyTier2MemoryReminders(withMedia, activeMemories)
      : withMedia;
  });

  // 5. Quét thêm danh sách WO gần đây & chạy bộ kiểm soát vận hành DMS (Giai đoạn 1 & 3)
  let rawWoList = [];
  if (mode === 'pending_l1' && typeof client.getAllWorkOrders === 'function') {
    try {
      const woMaxPages = Number(config?.opsControl?.woScanMaxPages || 4);
      onProgress(`Đang quét lệnh sửa chữa (WO) để săn sót WC & xe nằm xưởng...`);
      const woPages = await client.getAllWorkOrders({}, { maxPages: woMaxPages });
      rawWoList = woPages.items || [];
    } catch (err) {
      errors.push({ scope: 'WO_LIST', message: err.message, status: err.status || null });
    }
  }

  const returnedWatch = analyzeReturnedWatchlist(rawWcList, rawWtList, config);
  const woOps = analyzeWorkOrdersOps(rawWoList, rawWcList, config);
  const unbilled = analyzeUnbilledApproved(rawWcList, rawWtList);
  const retentionParts = analyzeRetentionParts(rawWcList, config);
  const cvdvKpi = buildCvdvKpiBoard({
    rawWcList,
    rawWtList,
    wcResults,
    wtResults,
    tier2Events: tier2AutoScan?.events || userInputs.tier2Events || [],
    missingWcAlerts: woOps.missingWcAlerts,
    config,
  });
  const morningBriefing = buildMorningBriefing({
    wcResults,
    wtResults,
    returnedWatch,
    woOps,
    unbilled,
    partsAudit: userInputs.partsAudit || null,
  });

  onProgress(`Hoàn tất! Tìm thấy ${wcResults.length} WC và ${wtResults.length} WT.`);

  return {
    scannedAt: new Date().toISOString(),
    mode,
    totalRawWc: rawWcList.length,
    totalRawWt: rawWtList.length,
    totalRawWo: rawWoList.length,
    rawWcList,
    rawWoList,
    wcResults,
    wtResults,
    opsControl: {
      returnedWatch,
      woOps,
      unbilled,
      retentionParts,
      cvdvKpi,
      morningBriefing,
    },
    tier2AutoScan,
    updatedTier2Memories: tier2AutoScan ? activeMemories : null,
    errors,
  };
}

/**
 * Giai đoạn 2: Dò API & Quét kiểm soát Đặt hàng Phụ tùng (Đơn thường – VOR – Urgent VOR – Tồn kho).
 */
export async function scanPartsOrders(options = {}) {
  const config = options.config || {};
  const client = options.client || createDmsClient({
    baseUrl: config?.api?.baseUrl,
    pageLimit: config?.api?.pageLimit || 50,
    maxConcurrency: config?.api?.maxConcurrency || 5,
    fetchFn: options.fetchFn,
  });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  const discovery = await discoverPartsApi({
    client,
    config,
    customOrderEndpoint: options.customOrderEndpoint,
    customInventoryEndpoint: options.customInventoryEndpoint,
    onProgress,
  });

  let allOrders = discovery.orderItems || [];
  if (discovery.winningOrderEndpoint && !discovery.sessionExpired) {
    try {
      onProgress(`Đang tải đơn đặt hàng phụ tùng từ ${discovery.winningOrderEndpoint}...`);
      const pages = await client.getAllPages(discovery.winningOrderEndpoint, {}, { maxPages: 4, limit: 50 });
      if ((pages.items || []).length > 0) allOrders = pages.items;
    } catch (_) {
      // Giữ lại danh sách trang đầu từ bước dò
    }
  }

  let allInventory = discovery.inventoryItems || [];
  if (discovery.winningInventoryEndpoint && !discovery.sessionExpired) {
    try {
      onProgress(`Đang đọc tồn kho phụ tùng từ ${discovery.winningInventoryEndpoint}...`);
      const invPages = await client.getAllPages(discovery.winningInventoryEndpoint, {}, { maxPages: 4, limit: 50 });
      if ((invPages.items || []).length > 0) allInventory = invPages.items;
    } catch (_) {
      // Giữ lại danh sách trang đầu từ bước dò
    }
  }

  let rawWoList = Array.isArray(options.rawWoList) ? options.rawWoList : [];
  if (rawWoList.length === 0 && typeof client.getAllWorkOrders === 'function' && !discovery.sessionExpired) {
    try {
      const woPages = await client.getAllWorkOrders({}, { maxPages: 3 });
      rawWoList = woPages.items || [];
    } catch (_) {
      rawWoList = [];
    }
  }

  const audit =
    allOrders.length > 0
      ? evaluatePartOrders(allOrders, { rawWoList, rawInventoryList: allInventory }, config)
      : null;

  return {
    discovery,
    audit,
    rawOrderCount: allOrders.length,
    rawInventoryCount: allInventory.length,
  };
}

/**
 * Báo cáo Doanh thu Dịch vụ Phụ tùng Hàng ngày (CHỈ ĐỌC GET-only từ work-orders).
 * Tự phân trang toàn bộ WO trong tháng, làm giàu chi tiết (work-orders/{id}) khi danh sách chưa tách dòng PT/CLĐ,
 * và trả ra cả danh sách WO đã làm giàu để đổi ngày / bật tắt VAT tức thì không cần tải lại.
 */
export async function scanDailyRevenueData(options = {}) {
  const config = options.config || {};
  const pageLimit = Number(config?.api?.pageLimit || 50);
  const isMockFetch = typeof options.fetchFn === 'function' || Boolean(options.client);
  const client = options.client || createDmsClient({
    baseUrl: config?.api?.baseUrl,
    pageLimit,
    maxConcurrency: 2,
    fetchFn: options.fetchFn,
  });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const reportDate = options.reportDate || new Date().toISOString().slice(0, 10);
  const mMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  const monthStart = mMatch
    ? new Date(Number(mMatch[1]), Number(mMatch[2]) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  // Lùi thêm 5 ngày phòng trường hợp WO mở cuối tháng trước nhưng quyết toán trong tháng này
  const safeCutoff = new Date(monthStart.getTime() - 5 * 24 * 60 * 60 * 1000);
  const maxPages = Number(options.maxPages || config?.revenueReport?.woScanMaxPages || 16);

  // Tận dụng lại danh sách WO đã tải ở lần Quét toàn xưởng để tránh gọi trùng trang 1..4 gây HTTP 429
  const cachedWos = Array.isArray(options.cachedWoList) ? options.cachedWoList : [];
  const rawWoList = [...cachedWos];
  const seenWoIds = new Set(rawWoList.map((w) => String(getRecordId(w) || w.workOrderNumber || '')).filter(Boolean));
  const startPage = cachedWos.length >= pageLimit ? Math.floor(cachedWos.length / pageLimit) + 1 : 1;

  // Kiểm tra xem cache đã đủ phủ qua đầu tháng chưa
  let cacheAlreadyCoversMonth = false;
  if (cachedWos.length >= pageLimit) {
    const tail = cachedWos.slice(-pageLimit);
    const tailHasRecent = tail.some((wo) => {
      const dt = toDateOrNull(pickFirst(wo, ['invoicedDate', 'serviceEndTime', 'updatedAt', 'createdAt']));
      return !dt || dt >= safeCutoff;
    });
    if (!tailHasRecent) cacheAlreadyCoversMonth = true;
  }

  let consecutiveOldPages = 0;
  let sessionExpired = false;
  let rateLimited = false;

  if (!cacheAlreadyCoversMonth && startPage <= maxPages) {
    onProgress(
      cachedWos.length > 0
        ? `Dùng sẵn ${cachedWos.length} WO từ bộ nhớ, tải tiếp từ trang ${startPage}...`
        : 'Đang tải danh sách Lệnh sửa chữa (WO) trong tháng từ DMS...'
    );
    try {
      const woPages = await client.getAllWorkOrders(
        {},
        {
          startPage,
          maxPages: Math.max(1, maxPages - startPage + 1),
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 500),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429), tự chờ ${Math.ceil(waitMs / 1000)}s rồi tải tiếp (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`Doanh thu: đã đọc trang ${page} (${cachedWos.length + totalCollected} WO)...`),
          shouldStop: ({ lastPageItems }) => {
            if (!Array.isArray(lastPageItems) || lastPageItems.length === 0) return true;
            let hasRecent = false;
            for (const wo of lastPageItems) {
              const dt = toDateOrNull(
                pickFirst(wo, ['invoicedDate', 'serviceEndTime', 'updatedAt', 'createdAt'])
              );
              if (!dt || dt >= safeCutoff) {
                hasRecent = true;
                break;
              }
            }
            if (!hasRecent) consecutiveOldPages += 1;
            else consecutiveOldPages = 0;
            return consecutiveOldPages >= 2;
          },
        }
      );
      if (woPages.rateLimited) rateLimited = true;
      for (const item of woPages.items || []) {
        const key = String(getRecordId(item) || item.workOrderNumber || '');
        if (key && seenWoIds.has(key)) continue;
        if (key) seenWoIds.add(key);
        rawWoList.push(item);
      }
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
      else if (rawWoList.length === 0) throw err;
    }
  }

  // Lọc các WO có khả năng thuộc tháng báo cáo để làm giàu chi tiết (tách PT vs CLĐ, BH/SC/ĐS)
  const monthPrefix = reportDate.slice(0, 7); // YYYY-MM
  const monthCandidates = rawWoList.filter((wo) => {
    const st = String(wo?.status || wo?.workOrderStatus || '').toUpperCase();
    if (/CANCEL|VOID|DELETED|HỦY/i.test(st)) return false;
    const invDt = toDateOrNull(pickFirst(wo, ['invoicedDate', 'invoiceDate', 'serviceEndTime', 'completedAt', 'closedAt', 'updatedAt']));
    if (!invDt) return false;
    const ym = `${invDt.getFullYear()}-${String(invDt.getMonth() + 1).padStart(2, '0')}`;
    return ym === monthPrefix;
  });

  // Ưu tiên làm giàu chi tiết các WO của ĐÚNG NGÀY BÁO CÁO trước, sau đó mới tới các ngày khác trong tháng
  const needDetail = monthCandidates
    .filter((wo) => {
      const hasLabor = Array.isArray(wo.lineItems) && wo.lineItems.length > 0;
      const hasWorkLabor = Array.isArray(wo.workOrderLineItems) && wo.workOrderLineItems.length > 0;
      const hasParts = Array.isArray(wo.partLineItems) && wo.partLineItems.length > 0;
      return !hasLabor && !hasWorkLabor && !hasParts && Boolean(getRecordId(wo));
    })
    .sort((a, b) => {
      const da = toDateOrNull(pickFirst(a, ['invoicedDate', 'serviceEndTime', 'updatedAt']));
      const db = toDateOrNull(pickFirst(b, ['invoicedDate', 'serviceEndTime', 'updatedAt']));
      const ya = da ? `${da.getFullYear()}-${String(da.getMonth() + 1).padStart(2, '0')}-${String(da.getDate()).padStart(2, '0')}` : '';
      const yb = db ? `${db.getFullYear()}-${String(db.getMonth() + 1).padStart(2, '0')}-${String(db.getDate()).padStart(2, '0')}` : '';
      if (ya === reportDate && yb !== reportDate) return -1;
      if (yb === reportDate && ya !== reportDate) return 1;
      return yb.localeCompare(ya);
    });

  const detailById = new Map();
  let sampleDetailRec = null;
  if (needDetail.length > 0 && !sessionExpired && !rateLimited && options.hydrateDetails !== false) {
    const hydrateList = needDetail.slice(0, 120);
    onProgress(`Đang tách chi tiết PT / CLĐ cho ${hydrateList.length} WO (chế độ êm chống 429)...`);
    await client.mapWithConcurrency(
      hydrateList,
      async (wo, idx) => {
        if (sessionExpired || rateLimited) return;
        const id = getRecordId(wo);
        if (!id) return;
        if ((idx + 1) % 5 === 0 || idx === hydrateList.length - 1) {
          onProgress(`Đang tách doanh thu chi tiết WO (${idx + 1}/${hydrateList.length})...`);
        }
        try {
          const det = unwrapDetail(await client.getWorkOrderDetail(id)).record;
          if (det) {
            detailById.set(String(id), det);
            if (!sampleDetailRec) sampleDetailRec = det;
          }
        } catch (err) {
          if (err?.status === 401) sessionExpired = true;
          else if (err?.status === 429) rateLimited = true;
        }
      },
      2,
      isMockFetch ? 0 : 350
    );
  }

  const enrichedWos = monthCandidates.map((wo) => {
    const id = getRecordId(wo);
    const det = id ? detailById.get(String(id)) : null;
    return det ? { ...wo, ...det } : wo;
  });

  const report = buildDailyRevenueReport(
    enrichedWos,
    {
      reportDate,
      vatMode: options.vatMode,
      dateMode: options.dateMode,
      monthlyTargetsOverride: options.monthlyTargetsOverride,
      ytdOpeningOverride: options.ytdOpeningOverride,
      cvdvPresetsOverride: options.cvdvPresetsOverride,
    },
    config
  );

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    reportDate,
    totalScannedWos: rawWoList.length,
    reusedCachedWos: cachedWos.length,
    monthCandidateCount: monthCandidates.length,
    hydratedDetailCount: detailById.size,
    sessionExpired,
    rateLimited,
    woListSampleSchema: monthCandidates.length > 0 ? buildSchemaTree(monthCandidates.slice(0, 3)) : null,
    woDetailSampleSchema: sampleDetailRec ? buildSchemaTree([sampleDetailRec]) : null,
  };

  return {
    scannedAt: new Date().toISOString(),
    sessionExpired,
    rateLimited,
    enrichedWos,
    report,
    diagnosticJson,
  };
}

/**
 * Mục 3: Quét lịch sử trả về / từ chối / hậu kiểm / khóa ở Cấp 2 (mặc định 6 tháng)
 * để tổng hợp Tab "🧠 Cấp 2 trả về" & tự rút kinh nghiệm vào Sổ tay ghi nhớ.
 */
export async function scanTier2History(options = {}) {
  const config = options.config || {};
  const months = Number(options.months || config?.tier2Lessons?.defaultScanMonths || 6);
  const client = options.client || createDmsClient({
    baseUrl: config?.api?.baseUrl,
    pageLimit: config?.api?.pageLimit || 50,
    maxConcurrency: config?.api?.maxConcurrency || 5,
    fetchFn: options.fetchFn,
  });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);

  onProgress(`Đang quét danh sách WC & WT trong ${months} tháng gần nhất...`);
  const [wcPages, wtPages] = await Promise.all([
    client.getAllWarrantyClaims({}, { maxPages: 30 }),
    client.getAllTowings({}, { maxPages: 30 }),
  ]);

  const wcCandidates = (wcPages.items || []).filter((r) => isWcTier2Candidate(r, cutoff));
  const wtCandidates = (wtPages.items || []).filter((r) => isWtTier2Candidate(r, cutoff));

  onProgress(`Tìm thấy ${wcCandidates.length} WC & ${wtCandidates.length} WT có dấu hiệu cấp 2 trả về/khóa. Đang đọc chi tiết lịch sử duyệt...`);

  const wcDetails = await client.mapWithConcurrency(wcCandidates, async (item, idx) => {
    const id = getRecordId(item);
    if ((idx + 1) % 5 === 0 || idx === wcCandidates.length - 1) {
      onProgress(`Đang đọc lịch sử WC cấp 2 (${idx + 1}/${wcCandidates.length})...`);
    }
    try {
      const raw = id ? unwrapDetail(await client.getWarrantyClaimDetail(id)).record || item : item;
      return normalizeWcRecord(raw);
    } catch (_) {
      return normalizeWcRecord(item);
    }
  });

  const wtDetails = await client.mapWithConcurrency(wtCandidates, async (item, idx) => {
    const id = getRecordId(item);
    if ((idx + 1) % 5 === 0 || idx === wtCandidates.length - 1) {
      onProgress(`Đang đọc lịch sử WT cấp 2 (${idx + 1}/${wtCandidates.length})...`);
    }
    try {
      const raw = id ? unwrapDetail(await client.getTowingDetail(id)).record || item : item;
      return normalizeWtRecord(raw, { listItem: item });
    } catch (_) {
      return normalizeWtRecord(item, { listItem: item });
    }
  });

  const result = extractTier2ReturnEvents([...wcDetails, ...wtDetails], config);
  return {
    ...result,
    months,
    scannedWcCandidates: wcCandidates.length,
    scannedWtCandidates: wtCandidates.length,
  };
}

/**
 * Dò sâu các Lệnh sửa chữa (WO) trạng thái ĐÃ QUYẾT TOÁN có hạng mục W (Bảo hành / Chiến dịch)
 * nhưng CHƯA úp hồ sơ bảo hành lên WC (hoặc mới để bản nháp DRAFT chưa nộp).
 *
 * CHỈ ĐỌC (GET-only), tái sử dụng cache WC/WO đã quét + tự giãn nhịp chống HTTP 429,
 * và chỉ gọi GET work-orders/{id} cho các WO đã quyết toán chưa có WC nộp thật.
 */
export async function scanSettledWoMissingWc(options = {}) {
  const config = options.config || {};
  const pageLimit = Number(config?.api?.pageLimit || 50);
  const isMockFetch = typeof options.fetchFn === 'function' || Boolean(options.client);
  const client =
    options.client ||
    createDmsClient({
      baseUrl: config?.api?.baseUrl,
      pageLimit,
      maxConcurrency: 2,
      fetchFn: options.fetchFn,
    });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const now = toDateOrNull(options.now) || new Date();
  const lookbackDays = Math.max(1, Number(options.lookbackDays ?? config?.opsControl?.woMissingWcLookbackDays ?? 30));
  const maxWoPages = Number(options.maxWoPages || 16);
  const maxWcPages = Number(options.maxWcPages || 12);
  const maxHydrate = Math.max(1, Number(options.maxHydrate ?? config?.opsControl?.woMissingWcMaxHydrate ?? 100));
  const settledOnly = Boolean(options.settledOnly);

  const safeCutoff = new Date(now.getTime() - (lookbackDays + 5) * 24 * 60 * 60 * 1000);
  const exactCutoff = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000);

  let sessionExpired = false;
  let rateLimited = false;

  // 1. Tải hoặc tái sử dụng danh sách WC để đối chiếu chính xác WO nào đã nộp WC
  let rawWcList = Array.isArray(options.cachedWcList) ? [...options.cachedWcList] : [];
  if (rawWcList.length === 0) {
    onProgress('Đang tải danh sách hồ sơ bảo hành (WC) để đối chiếu...');
    try {
      const wcPages = await client.getAllWarrantyClaims(
        {},
        {
          maxPages: maxWcPages,
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 400),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429) khi đọc WC, tự chờ ${Math.ceil(waitMs / 1000)}s (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`Đối chiếu WC: đã đọc trang ${page} (${totalCollected} hồ sơ WC)...`),
        }
      );
      if (wcPages.rateLimited) rateLimited = true;
      rawWcList = wcPages.items || [];
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
      else throw err;
    }
  }

  // 2. Gom sẵn WO đã biết (ưu tiên bản đã có chi tiết dòng hạng mục từ Doanh thu / lần dò trước)
  const woByKey = new Map();
  const putWo = (wo) => {
    if (!wo || typeof wo !== 'object') return;
    const id = getRecordId(wo);
    const woNo = String(pickFirst(wo, ['workOrderNumber', 'woNumber', 'code']) || '').trim().toUpperCase();
    const key = id ? `id:${id}` : woNo ? `no:${woNo}` : '';
    if (!key) return;
    const prev = woByKey.get(key);
    if (!prev) {
      woByKey.set(key, wo);
    } else if (!hasWoLineItemDetails(prev) && hasWoLineItemDetails(wo)) {
      woByKey.set(key, { ...prev, ...wo });
    }
  };

  const cachedWos = Array.isArray(options.cachedWoList) ? options.cachedWoList : [];
  const cachedHydrated = Array.isArray(options.cachedHydratedWos) ? options.cachedHydratedWos : [];
  for (const w of cachedWos) putWo(w);
  for (const w of cachedHydrated) putWo(w);

  // Kiểm tra cache WO hiện tại đã phủ tới mốc lookbackDays chưa
  let cacheCoversWindow = false;
  if (cachedWos.length >= pageLimit) {
    const tail = cachedWos.slice(-pageLimit);
    const tailHasRecent = tail.some((wo) => {
      const dt = toDateOrNull(pickFirst(wo, ['invoicedDate', 'serviceEndTime', 'updatedAt', 'createdAt']));
      return !dt || dt >= safeCutoff;
    });
    if (!tailHasRecent) cacheCoversWindow = true;
  }

  const startPage = cachedWos.length >= pageLimit ? Math.floor(cachedWos.length / pageLimit) + 1 : 1;
  let consecutiveOldPages = 0;

  if (!sessionExpired && !cacheCoversWindow && startPage <= maxWoPages) {
    onProgress(
      cachedWos.length > 0
        ? `Dùng sẵn ${cachedWos.length} WO từ bộ nhớ, tải thêm từ trang ${startPage} (${lookbackDays} ngày)...`
        : `Đang tải danh sách lệnh WO trong ${lookbackDays} ngày gần nhất...`
    );
    try {
      const woPages = await client.getAllWorkOrders(
        {},
        {
          startPage,
          maxPages: Math.max(1, maxWoPages - startPage + 1),
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 500),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429) khi đọc WO, tự chờ ${Math.ceil(waitMs / 1000)}s (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`Dò WO: đã đọc trang ${page} (${woByKey.size + totalCollected} WO)...`),
          shouldStop: ({ lastPageItems }) => {
            if (!Array.isArray(lastPageItems) || lastPageItems.length === 0) return true;
            let hasRecent = false;
            for (const wo of lastPageItems) {
              const dt = toDateOrNull(pickFirst(wo, ['invoicedDate', 'serviceEndTime', 'updatedAt', 'createdAt']));
              if (!dt || dt >= safeCutoff) {
                hasRecent = true;
                break;
              }
            }
            if (!hasRecent) consecutiveOldPages += 1;
            else consecutiveOldPages = 0;
            return consecutiveOldPages >= 2;
          },
        }
      );
      if (woPages.rateLimited) rateLimited = true;
      for (const item of woPages.items || []) putWo(item);
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
      else if (woByKey.size === 0) throw err;
    }
  }

  // 3. Lập tập WO đã nộp WC thật (bỏ CANCELLED và bỏ DRAFT để bắt luôn các WC mới tạo nháp chưa nộp)
  const submittedWoNumbers = new Set();
  const submittedWoIds = new Set();
  for (const wc of rawWcList) {
    const st = String(wc?.status || '').toUpperCase();
    if (/CANCELLED|VOID|DELETED|^DRAFT$|NHÁP/i.test(st)) continue;
    const woNo = pickFirst(wc, ['workOrderNumber', 'woNumber']);
    const woId = pickFirst(wc, ['workOrderId', 'woId']);
    if (woNo) submittedWoNumbers.add(String(woNo).trim().toUpperCase());
    if (woId) submittedWoIds.add(String(woId).trim());
  }

  // 4. Lọc CHỈ những WO đã quyết toán trong khoảng lookbackDays mà CHƯA có WC nộp thật
  const allWos = Array.from(woByKey.values());
  const candidateSettled = [];
  let reusedHydratedCount = 0;

  for (const wo of allWos) {
    const settled = isWoSettled(wo);
    if (settled.cancelled) continue;
    const eligible = settledOnly ? settled.isStrictlyInvoiced : settled.isSettled;
    if (!eligible) continue;
    const settledDt = settled.settledAt || toDateOrNull(wo.updatedAt);
    if (!settledDt || settledDt < exactCutoff) continue;

    const woNo = String(pickFirst(wo, ['workOrderNumber', 'woNumber', 'code']) || '').trim().toUpperCase();
    const woId = getRecordId(wo) ? String(getRecordId(wo)).trim() : '';
    const hasSubmitted = (woNo && submittedWoNumbers.has(woNo)) || (woId && submittedWoIds.has(woId));
    if (hasSubmitted) continue;

    if (hasWoLineItemDetails(wo)) {
      reusedHydratedCount += 1;
      continue;
    }
    if (woId) {
      candidateSettled.push({ wo, woId, settledDt });
    }
  }

  // Ưu tiên kiểm tra các WO quyết toán gần nhất trước
  candidateSettled.sort((a, b) => b.settledDt.getTime() - a.settledDt.getTime());

  // 5. Tải chi tiết work-orders/{id} (chế độ êm concurrency=2, giãn nhịp 350ms) để đọc chính xác từng dòng hạng mục W
  const detailById = new Map();
  let sampleDetailRec = null;
  const hydrateTargets = candidateSettled.slice(0, maxHydrate);

  if (hydrateTargets.length > 0 && !sessionExpired && !rateLimited && options.hydrateDetails !== false) {
    onProgress(`Đang soi chi tiết hạng mục W cho ${hydrateTargets.length} WO đã quyết toán chưa có WC...`);
    await client.mapWithConcurrency(
      hydrateTargets,
      async (entry, idx) => {
        if (sessionExpired || rateLimited) return;
        if ((idx + 1) % 5 === 0 || idx === hydrateTargets.length - 1) {
          onProgress(`Đang soi hạng mục W trên WO (${idx + 1}/${hydrateTargets.length})...`);
        }
        try {
          const det = unwrapDetail(await client.getWorkOrderDetail(entry.woId)).record;
          if (det) {
            detailById.set(String(entry.woId), det);
            if (!sampleDetailRec) sampleDetailRec = det;
          }
        } catch (err) {
          if (err?.status === 401) sessionExpired = true;
          else if (err?.status === 429) rateLimited = true;
        }
      },
      2,
      options.detailDelayMs ?? (isMockFetch ? 0 : 350)
    );
  }

  const enrichedWos = allWos.map((wo) => {
    const id = getRecordId(wo);
    const det = id ? detailById.get(String(id)) : null;
    return det ? { ...wo, ...det } : wo;
  });

  const woOps = analyzeWorkOrdersOps(enrichedWos, rawWcList, config, now, {
    lookbackDays,
    minDays: 0,
    settledOnly,
  });

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'scanSettledWoMissingWc',
    lookbackDays,
    settledOnly,
    totalWosScanned: enrichedWos.length,
    totalWcsChecked: rawWcList.length,
    candidateSettledCount: candidateSettled.length,
    hydratedCount: detailById.size,
    reusedHydratedCount,
    missingWcFound: woOps.missingWcAlerts.length,
    noWcCount: woOps.noWcCount,
    draftOnlyWcCount: woOps.draftOnlyWcCount,
    sessionExpired,
    rateLimited,
    woListSampleSchema: allWos.length > 0 ? buildSchemaTree(allWos.slice(0, 2)) : null,
    woDetailSampleSchema: sampleDetailRec ? buildSchemaTree([sampleDetailRec]) : null,
  };

  onProgress(
    `Dò xong ${enrichedWos.length} WO (soi chi tiết ${detailById.size + reusedHydratedCount} WO đã quyết toán): phát hiện ${woOps.missingWcAlerts.length} WO có hạng mục W chưa úp WC.`
  );

  return {
    scannedAt: new Date().toISOString(),
    lookbackDays,
    settledOnly,
    totalWosScanned: enrichedWos.length,
    totalWcsChecked: rawWcList.length,
    candidateSettledCount: candidateSettled.length,
    hydratedCount: detailById.size,
    reusedHydratedCount,
    sessionExpired,
    rateLimited,
    woOps,
    enrichedWos,
    rawWcList,
    diagnosticJson,
  };
}

/**
 * Quét Tổng tồn kho xe mới, Phân loại dòng xe, Xe đang đặt & Đối chiếu công nợ bán hàng
 * (CHỈ ĐỌC GET-only, tự dò endpoint từ phiên DMS hiện tại + phân trang êm chống HTTP 429).
 */
export async function scanVehicleStock(options = {}) {
  const config = options.config || {};
  const pageLimit = Number(config?.api?.pageLimit || 50);
  const maxPages = Number(options.maxPages || config?.vehicleStock?.maxPages || 10);
  const isMockFetch = typeof options.fetchFn === 'function' || Boolean(options.client);
  const client =
    options.client ||
    createDmsClient({
      baseUrl: config?.api?.baseUrl,
      pageLimit,
      maxConcurrency: 2,
      fetchFn: options.fetchFn,
    });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  const discovery = await discoverVehicleStockApi({
    client,
    config,
    customInventoryEndpoint: options.customInventoryEndpoint,
    customOrderEndpoint: options.customOrderEndpoint,
    customReceivableEndpoint: options.customReceivableEndpoint,
    customSalesInvoiceEndpoint: options.customSalesInvoiceEndpoint,
    onProgress,
  });

  let sessionExpired = Boolean(discovery.sessionExpired);
  let rateLimited = Boolean(discovery.rateLimited);

  const paginateEndpoint = async (endpoint, initialItems, label, extraParams = {}) => {
    if (!endpoint || sessionExpired || rateLimited) return initialItems || [];
    try {
      onProgress(`Đang tải đầy đủ dữ liệu ${label} từ ${endpoint}...`);
      const pages = await client.getAllPages(
        endpoint,
        extraParams || {},
        {
          maxPages,
          limit: pageLimit,
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 400),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429) khi đọc ${label}, tự chờ ${Math.ceil(waitMs / 1000)}s (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`${label}: đã đọc trang ${page} (${totalCollected} dòng)...`),
        }
      );
      if (pages.rateLimited) rateLimited = true;
      return (pages.items || []).length > 0 ? pages.items : initialItems || [];
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
      return initialItems || [];
    }
  };

  const inventoryItems = await paginateEndpoint(
    discovery.winningInventoryEndpoint,
    discovery.inventoryItems,
    'Tồn kho xe mới',
    discovery.winningInventoryParams
  );
  let orderItems = await paginateEndpoint(
    discovery.winningOrderEndpoint,
    discovery.orderItems,
    'Xe đang đặt',
    discovery.winningOrderParams
  );
  const receivableItems = await paginateEndpoint(
    discovery.winningReceivableEndpoint,
    discovery.receivableItems,
    'Đối chiếu công nợ',
    discovery.winningReceivableParams
  );
  const salesInvoiceItems = await paginateEndpoint(
    discovery.winningSalesInvoiceEndpoint,
    discovery.salesInvoiceItems,
    'Xuất hóa đơn & Xuất bán xe',
    discovery.winningSalesInvoiceParams
  );

  // Nếu đơn đặt xe (VD: purchase-orders) trả về danh sách có items: [] rỗng chưa có dòng xe chi tiết -> đọc nhẹ detail từng đơn (CHỈ ĐỌC GET)
  if (
    discovery.winningOrderEndpoint &&
    orderItems.length > 0 &&
    !sessionExpired &&
    !rateLimited
  ) {
    const needsDetailIdx = [];
    for (let i = 0; i < orderItems.length; i += 1) {
      const rec = orderItems[i];
      const hasLineItems =
        (Array.isArray(rec?.items) && rec.items.length > 0) ||
        (Array.isArray(rec?.orderItems) && rec.orderItems.length > 0) ||
        (Array.isArray(rec?.vehicles) && rec.vehicles.length > 0);
      const hasModelOrVin = Boolean(
        rec?.vin || rec?.vehicleModelName || rec?.modelName || rec?.carModelName || rec?.model?.name
      );
      const isCancelled = /(CANCEL|VOID|REJECT|DELETED)/i.test(String(rec?.status || ''));
      if (rec?.id && !hasLineItems && !hasModelOrVin && !isCancelled) {
        needsDetailIdx.push(i);
      }
    }

    const maxHydrate = Math.min(needsDetailIdx.length, Number(options.maxOrderDetails || 25));
    if (maxHydrate > 0) {
      const hydratedCopy = [...orderItems];
      const detailSamples = [];
      const detailDelayMs = isMockFetch ? 0 : 280;

      for (let k = 0; k < maxHydrate; k += 1) {
        if (sessionExpired || rateLimited) break;
        const idx = needsDetailIdx[k];
        const rec = hydratedCopy[idx];
        if (k > 0 && detailDelayMs > 0) {
          await new Promise((r) => setTimeout(r, detailDelayMs));
        }
        onProgress(`Đang đọc chi tiết dòng xe & số tiền đơn ${k + 1}/${maxHydrate}...`);
        try {
          const detailRaw = await client.get(
            `${discovery.winningOrderEndpoint}/${encodeURIComponent(rec.id)}`,
            {},
            { retry429Max: 1 }
          );
          const unwrapped = unwrapDetail(detailRaw)?.record || detailRaw;
          if (unwrapped && typeof unwrapped === 'object') {
            hydratedCopy[idx] = { ...rec, ...unwrapped };
            if (detailSamples.length < 2) detailSamples.push(unwrapped);
          }
        } catch (err) {
          if (err?.status === 401) {
            sessionExpired = true;
            break;
          }
          if (err?.status === 429) {
            rateLimited = true;
            break;
          }
        }
      }

      orderItems = hydratedCopy;
      if (detailSamples.length > 0 && discovery.diagnosticJson) {
        discovery.diagnosticJson.orderDetailSampleSchema = buildSchemaTree(detailSamples);
      }
    }
  }

  const hasAnyData =
    inventoryItems.length > 0 || orderItems.length > 0 || receivableItems.length > 0 || salesInvoiceItems.length > 0;
  const analysis = hasAnyData
    ? analyzeVehicleStock(
        { inventoryItems, orderItems, receivableItems, salesInvoiceItems },
        config,
        options.now,
        { salesMonth: options.salesMonth }
      )
    : null;

  onProgress(
    analysis
      ? `Kho xe mới: tổng ${analysis.summary.totalAll} xe (Sẵn kho ${analysis.summary.inStockCount} • Đang đặt ${analysis.summary.onOrderCount}) • Xuất bán ${analysis.monthlySales.monthLabel}: ${analysis.monthlySales.soldTotalCount} xe (HĐ ${analysis.monthlySales.invoicedCount}).`
      : 'Chưa thấy API Kho xe mới / Xuất bán xe — mở trang Kho xe / Xuất hóa đơn / Đơn đặt xe trên DMS rồi bấm Quét lại.'
  );

  return {
    scannedAt: new Date().toISOString(),
    discovery,
    analysis,
    rawData: { inventoryItems, orderItems, receivableItems, salesInvoiceItems },
    rawInventoryCount: inventoryItems.length,
    rawOrderCount: orderItems.length,
    rawReceivableCount: receivableItems.length,
    rawSalesInvoiceCount: salesInvoiceItems.length,
    sessionExpired,
    rateLimited,
  };
}

/**
 * Quét & đối chiếu Hồ sơ cứu hộ RSA với Đề xuất cứu hộ (WT) (100% CHỈ ĐỌC GET-only):
 * - Tự dò API RSA đang chạy trên /dealer/aftersales/rsa (hoặc ứng viên cấu hình) + phân trang êm chống HTTP 429.
 * - Luôn đọc danh sách warranty/towings (WT) để đối chiếu 1-1 theo mã RSA / ID / VIN+ngày VÀ bắt sạch mọi WT đang Mở / Nháp / Bị trả về.
 */
export async function scanRsaMissingWt(options = {}) {
  const config = options.config || {};
  const rsaCfg = config?.rsaControl || {};
  const pageLimit = Number(config?.api?.pageLimit || 50);
  const rsaMaxPages = Number(options.maxPages || rsaCfg.maxPages || 12);
  const wtMaxPages = Number(options.wtMaxPages || rsaCfg.wtMaxPages || 15);
  const onlyCompletedRsa =
    options.onlyCompletedRsa !== undefined ? Boolean(options.onlyCompletedRsa) : rsaCfg.onlyCompletedRsa !== false;
  const lookbackDays =
    options.lookbackDays !== undefined ? Number(options.lookbackDays) : Number(rsaCfg.lookbackDays ?? 60);
  const isMockFetch = typeof options.fetchFn === 'function' || Boolean(options.client);
  const client =
    options.client ||
    createDmsClient({
      baseUrl: config?.api?.baseUrl,
      pageLimit,
      maxConcurrency: 2,
      fetchFn: options.fetchFn,
    });
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  const discovery = await discoverRsaApi({
    client,
    config,
    customRsaEndpoint: options.customRsaEndpoint,
    onProgress,
  });

  let sessionExpired = Boolean(discovery.sessionExpired);
  let rateLimited = Boolean(discovery.rateLimited);

  // 1. Phân trang đầy đủ danh sách RSA nếu tìm thấy API RSA
  let rsaItems = discovery.rsaItems || [];
  if (discovery.winningRsaEndpoint && !sessionExpired && !rateLimited) {
    try {
      onProgress(`Đang tải đầy đủ hồ sơ cứu hộ RSA từ ${discovery.winningRsaEndpoint}...`);
      const rsaPages = await client.getAllPages(
        discovery.winningRsaEndpoint,
        discovery.winningRsaParams || {},
        {
          maxPages: rsaMaxPages,
          limit: pageLimit,
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 380),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429) khi đọc RSA, tự chờ ${Math.ceil(waitMs / 1000)}s (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`Hồ sơ RSA: đã đọc trang ${page} (${totalCollected} hồ sơ)...`),
        }
      );
      if (rsaPages.rateLimited) rateLimited = true;
      if ((rsaPages.items || []).length > 0) rsaItems = rsaPages.items;
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
    }
  }

  // 2. Luôn đọc danh sách WT (warranty/towings) để đối chiếu & bắt tất cả WT đang Mở / Nháp / Bị trả về
  let wtItems = Array.isArray(options.existingWtList) ? options.existingWtList : [];
  if (wtItems.length === 0 && !sessionExpired && !rateLimited) {
    try {
      onProgress('Đang tải danh sách Đề xuất cứu hộ (WT) để đối chiếu...');
      const wtPages = await client.getAllPages(
        'warranty/towings',
        {},
        {
          maxPages: wtMaxPages,
          limit: pageLimit,
          pageDelayMs: options.pageDelayMs ?? (isMockFetch ? 0 : 380),
          stopOnRateLimit: true,
          onRateLimitWait: ({ attempt, maxAttempts, waitMs }) =>
            onProgress(`DMS giới hạn tốc độ (429) khi đọc WT, tự chờ ${Math.ceil(waitMs / 1000)}s (${attempt}/${maxAttempts})...`),
          onProgress: ({ page, totalCollected }) =>
            onProgress(`Đề xuất WT: đã đọc trang ${page} (${totalCollected} đề xuất)...`),
        }
      );
      if (wtPages.rateLimited) rateLimited = true;
      wtItems = wtPages.items || [];
    } catch (err) {
      if (err?.status === 401) sessionExpired = true;
      else if (err?.status === 429) rateLimited = true;
    }
  }

  const analysis = analyzeRsaMissingWt({
    rsaItems,
    wtItems,
    config,
    now: options.now,
    onlyCompletedRsa,
    lookbackDays,
  });

  if (discovery.diagnosticJson) {
    discovery.diagnosticJson.rawRsaCount = rsaItems.length;
    discovery.diagnosticJson.rawWtCount = wtItems.length;
    discovery.diagnosticJson.missingTotal = analysis.summary.missingTotal;
    discovery.diagnosticJson.noWtCount = analysis.summary.noWtCount;
    discovery.diagnosticJson.draftOpenWtCount = analysis.summary.draftOpenWtCount;
    discovery.diagnosticJson.returnedWtCount = analysis.summary.returnedWtCount;
  }

  onProgress(
    `Đối chiếu xong ${rsaItems.length} RSA & ${wtItems.length} WT: có ${analysis.summary.missingTotal} hồ sơ cần xử lý (Chưa tạo WT: ${analysis.summary.noWtCount} • WT Mở/Nháp: ${analysis.summary.draftOpenWtCount} • Trả về: ${analysis.summary.returnedWtCount}).`
  );

  return {
    scannedAt: new Date().toISOString(),
    onlyCompletedRsa,
    lookbackDays,
    discovery,
    analysis,
    rawRsaCount: rsaItems.length,
    rawWtCount: wtItems.length,
    sessionExpired,
    rateLimited,
  };
}


