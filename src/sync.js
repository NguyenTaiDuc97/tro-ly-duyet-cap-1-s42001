/**
 * Đồng bộ kết quả kiểm tra cấp 1 từ máy tính ở xưởng (đang mở DMS) sang App Điện thoại (PWA)
 * thông qua Private GitHub Gist (chỉ đọc/ghi lên Gist riêng của người dùng, TUYỆT ĐỐI không ghi lên DMS).
 *
 * Nguyên tắc bảo mật:
 * - Gist tạo ở chế độ public: false (Secret Gist).
 * - Không bao giờ đồng bộ mật khẩu, cookie, SĐT, CCCD hay tên khách hàng.
 * - Chỉ đồng bộ kết quả check cấp 1: mã WC/WT, WO, biển số, họ tên đầy đủ CVDV, kết luận, lỗi cần sửa,
 *   Comment trả về DMS và bản tin nhắn Zalo soạn sẵn để người duyệt copy gửi trên điện thoại.
 */

import { SEVERITY, VERDICT } from './config.js';
import { buildDmsReturnComment, buildOverviewStats, groupMessagesByCvdv } from './report.js';

export const SYNC_FILENAME = 's42001-duyet-cap-1-live.json';

function stripRawFindings(findings) {
  return (findings || [])
    .filter((f) => f.severity === SEVERITY.RED || f.severity === SEVERITY.YELLOW)
    .map((f) => ({
      ruleId: f.ruleId,
      severity: f.severity,
      message: f.message,
      action: f.action || '',
    }));
}

/**
 * Tạo gói snapshot gọn nhẹ, không chứa PII khách hàng để hiển thị tức thì trên điện thoại.
 */
export function buildMobileSyncPayload(scanResult, options = {}) {
  const wcResults = scanResult?.wcResults || [];
  const wtResults = scanResult?.wtResults || [];
  const all = [...wcResults, ...wtResults];
  const includeNeedPhoto = Boolean(options.includeNeedPhoto);

  const stats = buildOverviewStats(wcResults, wtResults);
  const zaloGroups = groupMessagesByCvdv(all, { includeNeedPhoto }).map((g) => ({
    cvdvFullName: g.cvdvFullName,
    count: g.count,
    redCount: g.redCount,
    yellowCount: g.yellowCount,
    zaloMessage: g.zaloMessage,
  }));

  const mapItem = (r) => ({
    entityType: r.entityType,
    code: r.code,
    workOrderNumber: r.workOrderNumber,
    licensePlate: r.licensePlate,
    vin: r.vin,
    cvdvFullName: r.cvdvFullName,
    proposedAmount: r.proposedAmount,
    expectedAmount: r.expectedAmount,
    authorityLabel: r.authority?.label || null,
    remainingDays: r.deadline?.remainingDays ?? null,
    gmapsUrl: r.gmapsUrl || null,
    kmDms: r.record?.kmDms ?? null,
    manualGmapsKm: r.manualGmapsKm ?? null,
    rsaCode: r.record?.rsaCode || null,
    verdict: r.verdict,
    issues: stripRawFindings(r.findings),
    returnComment: buildDmsReturnComment(r),
    attachmentCount: (r.record?.attachments || []).length,
  });

  const effectiveWoOps = options.woOps || scanResult?.opsControl?.woOps || null;
  const effectiveReturned = options.returnedWatch || scanResult?.opsControl?.returnedWatch || null;
  const effectiveParts = options.partsAudit || null;
  const effectiveRev = options.dailyRevenue || null;
  const effectiveVeh = options.vehicleStock || null;
  const effectiveRsa = options.rsaMissingWt || null;

  const woMissingWc = (effectiveWoOps?.missingWcAlerts || []).map((m) => ({
    workOrderNumber: m.workOrderNumber,
    licensePlate: m.licensePlate,
    vin: m.vin,
    cvdvFullName: m.cvdvFullName,
    settledLabel: m.settledLabel || 'Đã quyết toán',
    settledAt: m.settledAt || m.completedAt || null,
    daysSinceCompleted: m.daysSinceCompleted ?? 0,
    remainingDays: m.remainingDays ?? 0,
    wCount: m.wCount || 0,
    wSummary: m.wSummary || m.warrantyLabel || '',
    wTotalAmount: m.wTotalAmount || 0,
    wcUploadStatus: m.wcUploadStatus || 'NO_WC',
    draftWcNumber: m.draftWcNumber || null,
    isOverdue: Boolean(m.isOverdue || (m.remainingDays != null && m.remainingDays < 0)),
  }));

  const returnedWatch = (effectiveReturned?.items || []).map((x) => ({
    entityType: x.entityType,
    code: x.code,
    workOrderNumber: x.workOrderNumber || '',
    licensePlate: x.licensePlate || '',
    cvdvFullName: x.cvdvFullName,
    remainingDays: x.remainingDays ?? null,
    returnCount: x.returnCount || 1,
    isLocked: Boolean(x.isLocked),
    reason: x.reason || '',
  }));

  const partsItems = (effectiveParts?.items || []).slice(0, 100).map((p) => ({
    orderNumber: p.orderNumber || '',
    orderType: p.orderType || 'STOCK',
    plate: p.licensePlate || '—',
    workOrderNumber: p.workOrderNumber || '—',
    cvdvFullName: p.cvdvFullName || '—',
    partSummary: p.summary || p.partSummary || '',
    statusLabel: p.statusLabel || '',
    etaDate: p.etaDate || null,
    severity: p.severity || 'GREEN',
  }));

  let dailyRevenue = null;
  if (effectiveRev) {
    const cvdvMap = {};
    for (const c of effectiveRev.cvdvRows || []) {
      if (c.key) cvdvMap[c.key] = { day: c.day || 0, mtd: c.mtd || 0 };
    }
    dailyRevenue = {
      reportDate: effectiveRev.reportDate || new Date().toISOString().slice(0, 10),
      day: effectiveRev.day || {},
      mtd: effectiveRev.mtd || {},
      cvdv: cvdvMap,
    };
  }

  const vehicleStock = effectiveVeh
    ? {
        summary: effectiveVeh.summary || null,
        monthlySales: effectiveVeh.monthlySales
          ? {
              monthKey: effectiveVeh.monthlySales.monthKey,
              monthLabel: effectiveVeh.monthlySales.monthLabel,
              soldTotalCount: effectiveVeh.monthlySales.soldTotalCount,
              invoicedCount: effectiveVeh.monthlySales.invoicedCount,
              deliveredCount: effectiveVeh.monthlySales.deliveredCount,
              soldTodayCount: effectiveVeh.monthlySales.soldTodayCount,
              totalRevenueVnd: effectiveVeh.monthlySales.totalRevenueVnd,
              byModel: effectiveVeh.monthlySales.byModel || [],
              bySalesStaff: effectiveVeh.monthlySales.bySalesStaff || [],
              list: (effectiveVeh.monthlySales.list || []).slice(0, 150),
            }
          : null,
        byModel: effectiveVeh.byModel || [],
        inStockList: (effectiveVeh.inStockList || []).slice(0, 200),
        onOrderList: (effectiveVeh.onOrderList || []).slice(0, 200),
        reservedList: (effectiveVeh.reservedList || []).slice(0, 100),
        receivableList: (effectiveVeh.receivableList || []).slice(0, 100),
      }
    : null;

  const rsaMissingWt = (effectiveRsa?.alerts || []).slice(0, 150).map((a) => ({
    alertType: a.alertType,
    severity: a.severity,
    rsaCode: a.rsaCode,
    wtCode: a.wtCode || null,
    licensePlate: a.licensePlate,
    vin: a.vin,
    cvdvFullName: a.cvdvFullName,
    rsaStatusLabel: a.rsaStatusLabel,
    wtStatusLabel: a.wtStatusLabel,
    rsaDate: a.rsaDate || null,
    daysSinceRsa: a.daysSinceRsa ?? null,
    proposedAmount: a.proposedAmount || 0,
    actionText: a.actionText || '',
  }));

  return {
    schemaVersion: 2,
    dealerCode: 'S42001',
    syncedAt: new Date().toISOString(),
    scannedAt: scanResult?.scannedAt || new Date().toISOString(),
    mode: scanResult?.mode || 'pending_l1',
    stats: {
      wc: stats.wc,
      wt: stats.wt,
      urgentCount: stats.urgentCount,
      topRules: stats.topRules.slice(0, 5),
      topCvdvs: stats.topCvdvs.slice(0, 5),
    },
    zaloGroups,
    wcItems: wcResults.map(mapItem),
    wtItems: wtResults.map(mapItem),
    woMissingWc,
    rsaMissingWt,
    returnedWatch,
    partsItems,
    dailyRevenue,
    vehicleStock,
  };
}

/**
 * Đẩy snapshot kết quả lên Secret GitHub Gist của người dùng.
 * Nếu chưa có gistId thì tự tạo 1 Secret Gist mới và trả về gistId đó.
 */
export async function pushSnapshotToGist({
  token,
  gistId = '',
  payload,
  fetchFn = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null,
}) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('Chưa nhập GitHub Token (quyền gist).');
  if (!fetchFn) throw new Error('Thiếu hàm fetch().');

  const cleanId = String(gistId || '').trim();
  const isUpdate = Boolean(cleanId);
  const url = isUpdate
    ? `https://api.github.com/gists/${encodeURIComponent(cleanId)}`
    : 'https://api.github.com/gists';

  const body = {
    description: 'S42001 Trợ lý duyệt cấp 1 – Live sync (Private, no PII)',
    files: {
      [SYNC_FILENAME]: {
        content: JSON.stringify(payload, null, 2),
      },
    },
  };
  if (!isUpdate) body.public = false;

  const res = await fetchFn(url, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Đồng bộ Gist thất bại (HTTP ${res.status})${txt ? `: ${txt.slice(0, 140)}` : ''}`);
  }

  const data = await res.json();
  return {
    gistId: data.id,
    updatedAt: data.updated_at || new Date().toISOString(),
  };
}

/**
 * Đọc snapshot mới nhất từ Secret GitHub Gist về App Điện thoại.
 */
export async function pullSnapshotFromGist({
  token,
  gistId,
  fetchFn = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null,
}) {
  const cleanToken = String(token || '').trim();
  const cleanId = String(gistId || '').trim();
  if (!cleanToken || !cleanId) {
    throw new Error('Cần nhập đủ Gist ID và GitHub Token (quyền gist).');
  }
  if (!fetchFn) throw new Error('Thiếu hàm fetch().');

  const res = await fetchFn(`https://api.github.com/gists/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cleanToken}`,
    },
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Không tải được dữ liệu đồng bộ (HTTP ${res.status})${txt ? `: ${txt.slice(0, 140)}` : ''}`);
  }

  const data = await res.json();
  const file = data?.files?.[SYNC_FILENAME] || Object.values(data?.files || {})[0];
  if (!file || !file.content) {
    throw new Error('Gist không chứa file dữ liệu đồng bộ hợp lệ.');
  }

  return JSON.parse(file.content);
}
