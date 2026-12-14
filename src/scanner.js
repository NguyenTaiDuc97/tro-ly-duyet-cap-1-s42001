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
import { unwrapDetail } from './dump-sample.js';
import { isPendingLevel1, normalizeWcRecord, normalizeWtRecord, pickFirst } from './normalize.js';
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
} from './ops-control.js';
import { discoverPartsApi, evaluatePartOrders } from './parts-control.js';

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
