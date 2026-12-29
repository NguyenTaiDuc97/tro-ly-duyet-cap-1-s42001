/**
 * Giao diện Panel nổi Tampermonkey chạy trực tiếp trên https://dealer-portal.vinfast.com/*
 *
 * Tính năng:
 * - Tự động quét lệnh chờ duyệt cấp 1 ngay khi mở DMS & tự động kiểm tra định kỳ (mặc định 5 phút).
 * - Nút nổi "🔍 Check cấp 1" hiển thị badge số lượng cần sửa / sắp quá hạn.
 * - Tab mặc định "💬 Nhắn CVDV (Zalo)": gom theo HỌ TÊN ĐẦY ĐỦ từng CVDV, bấm 1 nút Copy là dán Zalo gửi ngay.
 * - Tab WC, Tab WT (có link Google Maps + ô nhập km Google Maps tự tính lại + checklist 9 mục ảnh),
 *   xem nhanh ảnh/video của cả WC, DTR & WT ngay trong panel + Quick-Tick lỗi ảnh tự cộng vào Zalo/DMS,
 *   tùy chọn "🤖 AI soi ảnh (Gemini API)" (chỉ gợi ý 🟡, không tự kết luận ĐỦ),
 *   Copy TSV, Xuất Excel (SheetJS cdnjs chỉ tải khi bấm), Tab Tổng quan & Bài học cấp 2, Tab Cấu hình & Bước 0.
 */

import { SEVERITY, VERDICT } from './config.js';
import { evaluateWtClaim, formatDateTimeVi, formatDurationVi } from './rules_wt.js';
import {
  buildDmsReturnComment,
  buildOver5mTable,
  buildOverviewStats,
  buildReportRows,
  buildTsvTable,
  groupMessagesByCvdv,
} from './report.js';
import {
  scanDailyRevenueData,
  scanLevel1Queue,
  scanPartsOrders,
  scanRsaMissingWt,
  scanSettledWoMissingWc,
  scanTier2History,
  scanVehicleStock,
} from './scanner.js';
import { buildMissingWcTsv, buildMissingWcZaloGroups, buildMorningBriefing } from './ops-control.js';
import { buildDailyRevenueReport } from './revenue-report.js';
import {
  analyzeVehicleStock,
  buildVehicleStockExcelSheets,
  initPassiveSalesApiObserver,
  vehFmtVndShort,
} from './vehicle-stock.js';
import { buildRsaMissingWtExcelSheets, initPassiveRsaApiObserver } from './rsa-control.js';
import { dumpSample } from './dump-sample.js';
import {
  QUICK_PHOTO_DEFECTS,
  applyManualMediaDefects,
  collectClaimMedia,
  fetchMediaBlobSmart,
  runGeminiImageInspection,
} from './media.js';
import {
  applyTier2MemoryReminders,
  createDefaultSeededMemories,
  createMemoryFromEvent,
  learnMemoriesFromTier2Events,
} from './tier2-memory.js';
import { buildMobileSyncPayload, pushSnapshotToGist } from './sync.js';

const STORAGE_STATE_KEY = 's42001_l1_assistant_state_v1';
const SHEETJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

function safeLoadState() {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch (_) {
    return {};
  }
}

function safeSaveState(next) {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(next));
  } catch (_) {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtVnd(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
  return `${Math.round(Number(n)).toLocaleString('vi-VN')}đ`;
}

async function copyClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  }
}

function getXlsxGlobal() {
  if (typeof window !== 'undefined' && window.XLSX) return window.XLSX;
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow.XLSX) return unsafeWindow.XLSX;
  return null;
}

function loadSheetJsOnDemand() {
  return new Promise((resolve, reject) => {
    const existing = getXlsxGlobal();
    if (existing) return resolve(existing);
    const script = document.createElement('script');
    script.src = SHEETJS_CDN;
    script.onload = () => {
      const loaded = getXlsxGlobal();
      return loaded ? resolve(loaded) : reject(new Error('Không khởi tạo được SheetJS'));
    };
    script.onerror = () => reject(new Error('Không tải được SheetJS từ cdnjs'));
    document.head.appendChild(script);
  });
}

export function mountLevel1Assistant(CONFIG) {
  if (document.getElementById('s42001-l1-fab')) return;
  initPassiveSalesApiObserver(CONFIG?.api?.baseUrl);
  initPassiveRsaApiObserver(CONFIG?.api?.baseUrl);

  const saved = safeLoadState();
  const state = {
    activeTab: 'zalo',
    isScanning: false,
    includeNeedPhotoInZalo: Boolean(saved.includeNeedPhotoInZalo),
    autoPollEnabled: saved.autoPollEnabled !== undefined ? Boolean(saved.autoPollEnabled) : true,
    autoPollMinutes: Number(saved.autoPollMinutes || 5),
    a1: saved.a1 !== undefined && saved.a1 !== null && saved.a1 !== '' ? Number(saved.a1) : CONFIG?.wt?.pricing?.extraKmUnitPriceVnd ?? null,
    holidays: Array.isArray(saved.holidays) ? saved.holidays : CONFIG?.wt?.holidays || [],
    gmapsKmByCode: saved.gmapsKmByCode || {},
    checkedPhotosByCode: saved.checkedPhotosByCode || {},
    mediaDefectsByCode: saved.mediaDefectsByCode || {},
    geminiApiKey: String(saved.geminiApiKey || ''),
    geminiModel:
      !saved.geminiModel || saved.geminiModel === 'gemini-2.0-flash' || saved.geminiModel === 'gemini-2.5-flash' || saved.geminiModel === 'gemini-2.5-pro'
        ? 'gemini-3.5-flash-lite'
        : String(saved.geminiModel),
    syncEnabled: Boolean(saved.syncEnabled),
    githubGistToken: String(saved.githubGistToken || ''),
    githubGistId: String(saved.githubGistId || ''),
    lastSyncedAt: saved.lastSyncedAt || null,
    tier2Memories: (() => {
      const defaults = createDefaultSeededMemories();
      if (!Array.isArray(saved.tier2Memories) || saved.tier2Memories.length === 0) return defaults;
      const defaultById = new Map(defaults.map((m) => [m.id, m]));
      return saved.tier2Memories.map((m) => {
        if (m && m.source === 'seed' && defaultById.has(m.id)) {
          const fresh = defaultById.get(m.id);
          return {
            ...fresh,
            enabled: m.enabled !== undefined ? m.enabled : fresh.enabled,
            severity: m.severity || fresh.severity,
            hitCount: Math.max(Number(m.hitCount || 0), Number(fresh.hitCount || 0)),
            examples: Array.isArray(m.examples) && m.examples.length > 0 ? m.examples : fresh.examples,
            cvdvs: Array.isArray(m.cvdvs) ? m.cvdvs : fresh.cvdvs,
            sampleComments:
              Array.isArray(m.sampleComments) && m.sampleComments.length > 0
                ? m.sampleComments
                : fresh.sampleComments,
          };
        }
        return m;
      });
    })(),
    tier2Live: saved.tier2Live || null,
    tier2ScanMonths: Number(saved.tier2ScanMonths || 6),
    tier2FilterType: 'ALL',
    showAddMemoryForm: false,
    partsOrderEndpoint: String(saved.partsOrderEndpoint || CONFIG?.parts?.customOrderEndpoint || ''),
    partsInventoryEndpoint: String(saved.partsInventoryEndpoint || CONFIG?.parts?.customInventoryEndpoint || ''),
    partsCutoffVor: String(saved.partsCutoffVor || CONFIG?.parts?.cutoffTime?.vor || '14:30'),
    partsCutoffUrgentVor: String(saved.partsCutoffUrgentVor || CONFIG?.parts?.cutoffTime?.urgentVor || '15:30'),
    woAgingRedDays: Number(saved.woAgingRedDays || CONFIG?.opsControl?.woAgingRedDays || 5),
    woMissingLookbackDays: Number(saved.woMissingLookbackDays || CONFIG?.opsControl?.woMissingWcLookbackDays || 30),
    woMissingFilter: 'ALL',
    woMissingSettledOnly: Boolean(saved.woMissingSettledOnly || false),
    woDeepScan: null,
    isScanningWoMissing: false,
    lastWoMissingDiagJson: '',
    partsScan: null,
    partsFilterType: 'ALL',
    lastPartsDiagJson: '',
    vehInventoryEndpoint: /^(exports|inventory\/adjustments)(\/|$)/i.test(String(saved.vehInventoryEndpoint || '').trim())
      ? ''
      : String(saved.vehInventoryEndpoint || CONFIG?.vehicleStock?.customInventoryEndpoint || ''),
    vehOrderEndpoint: /^(exports|inventory\/adjustments)(\/|$)/i.test(String(saved.vehOrderEndpoint || '').trim())
      ? ''
      : String(saved.vehOrderEndpoint || CONFIG?.vehicleStock?.customOrderEndpoint || ''),
    vehReceivableEndpoint: String(saved.vehReceivableEndpoint || CONFIG?.vehicleStock?.customReceivableEndpoint || ''),
    vehSalesInvoiceEndpoint: /^(exports|inventory\/adjustments)(\/|$)/i.test(
      String(saved.vehSalesInvoiceEndpoint || '').trim()
    )
      ? ''
      : String(saved.vehSalesInvoiceEndpoint || CONFIG?.vehicleStock?.customSalesInvoiceEndpoint || ''),
    vehSalesMonth: (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    })(),
    vehSoldFilter: 'ALL',
    vehScan: null,
    vehSubTab: 'models',
    vehModelFilter: 'ALL',
    vehSearchQuery: '',
    isScanningVehicles: false,
    lastVehDiagJson: '',
    rsaEndpoint: /^(exports|inventory\/adjustments|warranty\/towings|warranty\/claims|work-orders)(\/|$)/i.test(
      String(saved.rsaEndpoint || '').trim()
    )
      ? ''
      : String(saved.rsaEndpoint || CONFIG?.rsaControl?.customRsaEndpoint || ''),
    rsaScan: null,
    rsaFilterType: 'ALL',
    rsaSearchQuery: '',
    rsaOnlyCompleted:
      saved.rsaOnlyCompleted !== undefined ? Boolean(saved.rsaOnlyCompleted) : CONFIG?.rsaControl?.onlyCompletedRsa !== false,
    rsaLookbackDays: Number(saved.rsaLookbackDays ?? CONFIG?.rsaControl?.lookbackDays ?? 60),
    isScanningRsa: false,
    lastRsaDiagJson: '',
    opsSubTab: 'wo',
    revDate: (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })(),
    revVatMode: String(saved.revVatMode || CONFIG?.revenueReport?.defaultVatMode || 'excl_tax'),
    revDateMode: String(saved.revDateMode || 'invoiced'),
    revTargetsOverride: saved.revTargetsOverride && typeof saved.revTargetsOverride === 'object' ? saved.revTargetsOverride : {},
    revOpeningOverride: saved.revOpeningOverride && typeof saved.revOpeningOverride === 'object' ? saved.revOpeningOverride : {},
    revCvdvOverrides: saved.revCvdvOverrides && typeof saved.revCvdvOverrides === 'object' ? saved.revCvdvOverrides : {},
    revEditTargets: false,
    revScan: null,
    lastRevDiagJson: '',
    aiReportsByCode: {},
    lastScan: null,
    lastDumpJson: '',
    pollTimerId: null,
    activeMediaCode: null,
    activeMediaType: null,
  };

  function getEffectiveConfig() {
    const cloned = JSON.parse(JSON.stringify(CONFIG));
    if (cloned.wt && cloned.wt.pricing && state.a1 !== null) {
      cloned.wt.pricing.extraKmUnitPriceVnd = Number(state.a1);
    }
    if (cloned.wt && Array.isArray(state.holidays) && state.holidays.length > 0) {
      cloned.wt.holidays = state.holidays;
    }
    if (cloned.opsControl && state.woAgingRedDays) {
      cloned.opsControl.woAgingRedDays = Number(state.woAgingRedDays);
    }
    if (cloned.opsControl && state.woMissingLookbackDays) {
      cloned.opsControl.woMissingWcLookbackDays = Number(state.woMissingLookbackDays);
    }
    if (cloned.parts) {
      if (state.partsOrderEndpoint) cloned.parts.customOrderEndpoint = state.partsOrderEndpoint;
      if (state.partsInventoryEndpoint) cloned.parts.customInventoryEndpoint = state.partsInventoryEndpoint;
      if (cloned.parts.cutoffTime) {
        if (state.partsCutoffVor) cloned.parts.cutoffTime.vor = state.partsCutoffVor;
        if (state.partsCutoffUrgentVor) cloned.parts.cutoffTime.urgentVor = state.partsCutoffUrgentVor;
      }
    }
    if (cloned.vehicleStock) {
      if (state.vehInventoryEndpoint) cloned.vehicleStock.customInventoryEndpoint = state.vehInventoryEndpoint;
      if (state.vehOrderEndpoint) cloned.vehicleStock.customOrderEndpoint = state.vehOrderEndpoint;
      if (state.vehReceivableEndpoint) cloned.vehicleStock.customReceivableEndpoint = state.vehReceivableEndpoint;
      if (state.vehSalesInvoiceEndpoint) cloned.vehicleStock.customSalesInvoiceEndpoint = state.vehSalesInvoiceEndpoint;
    }
    if (cloned.rsaControl) {
      if (state.rsaEndpoint) cloned.rsaControl.customRsaEndpoint = state.rsaEndpoint;
      cloned.rsaControl.onlyCompletedRsa = state.rsaOnlyCompleted;
      cloned.rsaControl.lookbackDays = state.rsaLookbackDays;
    }
    return cloned;
  }

  function persistState() {
    // Lưu tối đa 150 sự kiện cấp 2 gần nhất để tránh tràn dung lượng localStorage trên Safari iOS
    const compactTier2Live = state.tier2Live
      ? {
          ...state.tier2Live,
          events: Array.isArray(state.tier2Live.events) ? state.tier2Live.events.slice(0, 150) : [],
        }
      : null;

    safeSaveState({
      includeNeedPhotoInZalo: state.includeNeedPhotoInZalo,
      autoPollEnabled: state.autoPollEnabled,
      autoPollMinutes: state.autoPollMinutes,
      a1: state.a1,
      holidays: state.holidays,
      gmapsKmByCode: state.gmapsKmByCode,
      checkedPhotosByCode: state.checkedPhotosByCode,
      mediaDefectsByCode: state.mediaDefectsByCode,
      geminiApiKey: state.geminiApiKey,
      geminiModel: state.geminiModel,
      syncEnabled: state.syncEnabled,
      githubGistToken: state.githubGistToken,
      githubGistId: state.githubGistId,
      lastSyncedAt: state.lastSyncedAt,
      tier2Memories: state.tier2Memories,
      tier2Live: compactTier2Live,
      tier2ScanMonths: state.tier2ScanMonths,
      partsOrderEndpoint: state.partsOrderEndpoint,
      partsInventoryEndpoint: state.partsInventoryEndpoint,
      partsCutoffVor: state.partsCutoffVor,
      partsCutoffUrgentVor: state.partsCutoffUrgentVor,
      vehInventoryEndpoint: state.vehInventoryEndpoint,
      vehOrderEndpoint: state.vehOrderEndpoint,
      vehReceivableEndpoint: state.vehReceivableEndpoint,
      vehSalesInvoiceEndpoint: state.vehSalesInvoiceEndpoint,
      rsaEndpoint: state.rsaEndpoint,
      rsaOnlyCompleted: state.rsaOnlyCompleted,
      rsaLookbackDays: state.rsaLookbackDays,
      woAgingRedDays: state.woAgingRedDays,
      woMissingLookbackDays: state.woMissingLookbackDays,
      woMissingSettledOnly: state.woMissingSettledOnly,
      revVatMode: state.revVatMode,
      revDateMode: state.revDateMode,
      revTargetsOverride: state.revTargetsOverride,
      revOpeningOverride: state.revOpeningOverride,
      revCvdvOverrides: state.revCvdvOverrides,
    });
  }

  function findEvalResult(entityType, code) {
    if (!state.lastScan) return null;
    const list = entityType === 'WC' ? state.lastScan.wcResults : state.lastScan.wtResults;
    return list.find((r) => r.code === code) || null;
  }

  function replaceEvalResult(entityType, code, updated) {
    if (!state.lastScan) return;
    const list = entityType === 'WC' ? state.lastScan.wcResults : state.lastScan.wtResults;
    const idx = list.findIndex((r) => r.code === code);
    if (idx !== -1) list[idx] = updated;
  }

  function getManualMediaState(code) {
    if (!state.mediaDefectsByCode[code]) {
      state.mediaDefectsByCode[code] = { defectIds: [], customNotes: [], freeNote: '' };
    }
    return state.mediaDefectsByCode[code];
  }

  function reapplyManualMedia(entityType, code) {
    const current = findEvalResult(entityType, code);
    if (!current) return null;
    const withMedia = applyManualMediaDefects(current, getManualMediaState(code));
    const updated = applyTier2MemoryReminders(withMedia, state.tier2Memories);
    replaceEvalResult(entityType, code, updated);
    updateFabBadge();
    return updated;
  }

  function reapplyAllTier2Memories() {
    if (!state.lastScan) return;
    state.lastScan.wcResults = state.lastScan.wcResults.map((r) => applyTier2MemoryReminders(r, state.tier2Memories));
    state.lastScan.wtResults = state.lastScan.wtResults.map((r) => applyTier2MemoryReminders(r, state.tier2Memories));
    updateFabBadge();
  }

  // Inject scoped CSS
  const style = document.createElement('style');
  style.textContent = `
    #s42001-l1-fab {
      position: fixed; right: 20px; bottom: 20px; z-index: 999998;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 11px 16px; border-radius: 999px; border: none;
      background: #1464f4; color: #fff; font-family: system-ui, -apple-system, sans-serif;
      font-size: 13.5px; font-weight: 700; cursor: pointer;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
      transition: transform 0.12s ease, background 0.15s ease;
    }
    #s42001-l1-fab:hover { background: #0e4fd1; transform: translateY(-1px); }
    #s42001-l1-fab .s42-badge {
      padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 700;
      background: rgba(255,255,255,0.2); color: #fff;
    }
    #s42001-l1-fab .s42-badge.red { background: #dc2626; }
    #s42001-l1-fab .s42-badge.green { background: #059669; }
    #s42001-l1-overlay {
      display: none; position: fixed; inset: 0; z-index: 999999;
      background: rgba(15, 23, 42, 0.48); align-items: center; justify-content: center;
      padding: 16px; font-family: system-ui, -apple-system, sans-serif;
    }
    #s42001-l1-modal {
      width: min(1260px, 98vw); height: min(89vh, 880px);
      background: #f4f6fa; color: #0f1f33; border-radius: 14px;
      box-shadow: 0 22px 60px rgba(0, 0, 0, 0.35);
      display: flex; flex-direction: column; overflow: hidden;
      border: 1px solid #cbd5e1; position: relative;
    }
    .s42-head {
      background: #0d1f36; color: #fff; padding: 12px 18px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    }
    .s42-head-title { font-size: 15px; font-weight: 700; }
    .s42-head-sub { font-size: 12px; color: #a9bfd8; }
    .s42-toolbar {
      background: #fff; border-bottom: 1px solid #dce4ef; padding: 8px 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    }
    .s42-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
    .s42-tab {
      background: transparent; border: 1px solid transparent; padding: 7px 12px;
      border-radius: 8px; font-size: 13px; font-weight: 600; color: #475569; cursor: pointer;
    }
    .s42-tab.active { background: #eaf2ff; color: #1464f4; border-color: #c5dcff; }
    .s42-body { flex: 1; overflow: auto; padding: 14px 16px; }
    .s42-btn {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 6px 11px; border-radius: 7px; border: 1px solid #cbd5e1;
      background: #fff; color: #0f1f33; font-size: 12.5px; font-weight: 600; cursor: pointer;
      text-decoration: none;
    }
    .s42-btn:hover { background: #f1f5f9; }
    .s42-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .s42-btn.primary { background: #1464f4; border-color: #1464f4; color: #fff; }
    .s42-btn.primary:hover { background: #0e4fd1; }
    .s42-btn.ok { background: #0d8a55; border-color: #0d8a55; color: #fff; }
    .s42-btn.warn { background: #b46908; border-color: #b46908; color: #fff; }
    .s42-card {
      background: #fff; border: 1px solid #dce4ef; border-radius: 10px;
      padding: 14px 16px; margin-bottom: 12px;
    }
    .s42-table-wrap { overflow: auto; border: 1px solid #dce4ef; border-radius: 10px; background: #fff; }
    .s42-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .s42-table th, .s42-table td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; vertical-align: top; }
    .s42-table th { background: #f8fafc; font-weight: 700; color: #475569; white-space: nowrap; position: sticky; top: 0; }
    .s42-pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
    .s42-pill.red { background: #fdecec; color: #c62828; }
    .s42-pill.yellow { background: #fef5e7; color: #b46908; }
    .s42-pill.green { background: #e7f7ef; color: #0d8a55; }
    .s42-pill.blue { background: #eaf2ff; color: #1464f4; }
    .s42-pill.purple { background: #f3e8ff; color: #6b21a8; }
    .s42-zalo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr)); gap: 12px; }
    .s42-zalo-box {
      width: 100%; box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 12px; line-height: 1.5; padding: 10px; border-radius: 8px;
      border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; resize: vertical;
    }
    .s42-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .s42-kpi { background: #fff; border: 1px solid #dce4ef; border-radius: 10px; padding: 10px 12px; }
    .s42-kpi-label { font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; }
    .s42-kpi-val { font-size: 20px; font-weight: 700; margin-top: 3px; }
    .s42-status-bar {
      background: #fff; border-top: 1px solid #dce4ef; padding: 7px 16px;
      font-size: 12px; color: #475569; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
    }
    .s42-toast {
      position: fixed; right: 24px; bottom: 76px; z-index: 1000002;
      background: #0f172a; color: #fff; padding: 9px 14px; border-radius: 8px;
      font-size: 12.5px; font-weight: 600; display: none; box-shadow: 0 8px 20px rgba(0,0,0,0.3);
    }
    .s42-km-input {
      width: 78px; padding: 4px 6px; border: 1px solid #94a3b8; border-radius: 6px;
      font-size: 12.5px; font-weight: 600;
    }
    /* Inline Media & DTR Viewer Drawer */
    #s42-media-drawer {
      display: none; position: absolute; inset: 0; z-index: 30;
      background: #f4f6fa; flex-direction: column;
    }
    .s42-media-split {
      flex: 1; display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px;
      overflow: hidden; padding: 14px 16px;
    }
    .s42-media-col { overflow: auto; padding-right: 4px; }
    .s42-thumb-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(145px, 1fr)); gap: 10px;
    }
    .s42-thumb-card {
      background: #fff; border: 1px solid #dce4ef; border-radius: 10px; overflow: hidden;
      display: flex; flex-direction: column;
    }
    .s42-thumb-img {
      width: 100%; height: 135px; object-fit: cover; cursor: zoom-in; background: #0f172a;
    }
    .s42-thumb-video {
      width: 100%; height: 135px; background: #0f172a;
    }
    .s42-thumb-meta {
      padding: 6px 8px; font-size: 11px; color: #334155; display: flex; flex-direction: column; gap: 3px;
    }
    .s42-chk-row {
      display: flex; gap: 8px; align-items: flex-start; padding: 7px 9px;
      border-radius: 7px; border: 1px solid #e2e8f0; background: #f8fafc;
      margin-bottom: 6px; font-size: 12px; cursor: pointer;
    }
    .s42-chk-row input { margin-top: 2px; flex-shrink: 0; }
    #s42-lightbox {
      display: none; position: fixed; inset: 0; z-index: 1000001;
      background: rgba(2, 6, 23, 0.88); align-items: center; justify-content: center;
      flex-direction: column; padding: 20px; gap: 10px;
    }
    #s42-lightbox img {
      max-width: 94vw; max-height: 84vh; border-radius: 8px; box-shadow: 0 12px 40px rgba(0,0,0,0.5);
    }
    @media (max-width: 900px) {
      .s42-media-split { grid-template-columns: 1fr; overflow: auto; }
      .s42-media-col { overflow: visible; }
    }
    @media (max-width: 680px) {
      #s42001-l1-overlay { padding: 0; }
      #s42001-l1-modal { width: 100vw; height: 100dvh; border-radius: 0; border: none; }
      .s42-head { padding: 10px 12px; }
      .s42-head-title { font-size: 14px; }
      .s42-head-sub { display: none; }
      .s42-toolbar { padding: 6px 10px; }
      .s42-tabs { flex-wrap: nowrap; overflow-x: auto; width: 100%; padding-bottom: 2px; }
      .s42-tab { white-space: nowrap; font-size: 12px; padding: 6px 10px; }
      .s42-body { padding: 10px; }
      .s42-card { padding: 11px 12px; }
      #s42001-l1-fab { right: 12px; bottom: 14px; padding: 10px 13px; font-size: 12.5px; }
      .s42-toast { left: 12px; right: 12px; bottom: 70px; text-align: center; }
    }
  `;
  document.head.appendChild(style);

  // Create Floating Button
  const fab = document.createElement('button');
  fab.id = 's42001-l1-fab';
  fab.type = 'button';
  fab.innerHTML = '<span>🔍 Check cấp 1</span><span class="s42-badge" id="s42-fab-badge">Đang kiểm tra...</span>';
  document.body.appendChild(fab);

  const toastEl = document.createElement('div');
  toastEl.className = 's42-toast';
  document.body.appendChild(toastEl);

  const lightbox = document.createElement('div');
  lightbox.id = 's42-lightbox';
  lightbox.innerHTML = `
    <div style="color:#e2e8f0;font-size:13px;font-weight:600;text-align:center;" id="s42-lightbox-caption"></div>
    <img id="s42-lightbox-img" alt="Zoom ảnh kiểm tra" />
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
      <a class="s42-btn primary" id="s42-lightbox-open" href="#" target="_blank" rel="noopener">🔗 Mở tab mới</a>
      <button class="s42-btn" id="s42-lightbox-close" type="button">✕ Đóng ảnh (ESC)</button>
    </div>
  `;
  document.body.appendChild(lightbox);

  function closeLightbox() {
    lightbox.style.display = 'none';
  }
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox || e.target.id === 's42-lightbox-close') closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lightbox.style.display === 'flex') closeLightbox();
  });

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      toastEl.style.display = 'none';
    }, 2600);
  }

  // Create Overlay Modal
  const overlay = document.createElement('div');
  overlay.id = 's42001-l1-overlay';
  overlay.innerHTML = `
    <div id="s42001-l1-modal" role="dialog" aria-label="Trợ lý duyệt cấp 1 S42001">
      <div class="s42-head">
        <div>
          <div class="s42-head-title">Trợ lý Kiểm soát DMS &amp; Duyệt cấp 1 – S42001 <span style="font-size:11px;background:#1464f4;padding:2px 7px;border-radius:999px;margin-left:4px;">v1.8.1</span></div>
          <div class="s42-head-sub">CHỈ ĐỌC (GET-only) • RSA chưa úp WT • Bán xe &amp; Xuất HĐ tháng • Kho xe mới • Doanh thu ngày • Duyệt WC/WT • KPI</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button class="s42-btn ok" id="s42-btn-scan-l1" type="button">🔄 Quét toàn xưởng</button>
          <button class="s42-btn" id="s42-btn-scan-wo-quick" type="button" style="background:#f59e0b;color:#111827;border-color:#d97706;font-weight:700;" title="Bấm 1 cái biết ngay bao nhiêu lệnh WO hạng mục W đã quyết toán chưa úp bảo hành lên WC">🔎 WO chưa úp WC <span id="s42-cnt-wo-missing" style="display:none;background:#dc2626;color:#fff;padding:1px 6px;border-radius:999px;font-size:11px;margin-left:3px;">0</span></button>
          <button class="s42-btn" id="s42-btn-scan-rsa-quick" type="button" style="background:#e11d48;color:#fff;border-color:#be123c;font-weight:700;" title="Bấm 1 cái rà soát các hồ sơ xe đã cứu hộ (RSA) nhưng chưa úp ĐX cứu hộ (WT) hoặc WT còn mở/nháp/trả về">🚨 RSA chưa úp WT <span id="s42-cnt-rsa-missing" style="display:none;background:#111827;color:#fff;padding:1px 6px;border-radius:999px;font-size:11px;margin-left:3px;">0</span></button>
          <button class="s42-btn" id="s42-btn-scan-recent" type="button" title="Chạy thử trên 5 WC &amp; 5 WT gần nhất để đối chiếu tay">🧪 Thử 5 WC + 5 WT</button>
          <button class="s42-btn" id="s42-btn-close" type="button">✕ Đóng</button>
        </div>
      </div>

      <div class="s42-toolbar">
        <div class="s42-tabs">
          <button class="s42-tab" data-tab="briefing" type="button">☀️ Việc gấp (<span id="s42-cnt-urgent">0</span>)</button>
          <button class="s42-tab" data-tab="rsa" type="button">🚨 RSA→WT (<span id="s42-cnt-rsa-tab">0</span>)</button>
          <button class="s42-tab" data-tab="revenue" type="button">💰 Doanh thu</button>
          <button class="s42-tab" data-tab="vehicles" type="button">🚗 Bán xe &amp; Kho (<span id="s42-cnt-vehicles">0</span>)</button>
          <button class="s42-tab active" data-tab="zalo" type="button">💬 Nhắn Zalo</button>
          <button class="s42-tab" data-tab="wc" type="button">🛠️ WC (<span id="s42-cnt-wc">0</span>)</button>
          <button class="s42-tab" data-tab="wt" type="button">🚛 WT (<span id="s42-cnt-wt">0</span>)</button>
          <button class="s42-tab" data-tab="parts" type="button">📦 Phụ tùng (<span id="s42-cnt-parts">0</span>)</button>
          <button class="s42-tab" data-tab="ops" type="button">🔧 WO &amp; Kho (<span id="s42-cnt-ops">0</span>)</button>
          <button class="s42-tab" data-tab="tier2" type="button">🧠 Cấp 2 (<span id="s42-cnt-tier2">0</span>)</button>
          <button class="s42-tab" data-tab="overview" type="button">📊 KPI</button>
          <button class="s42-tab" data-tab="config" type="button">⚙️ Cấu hình</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button class="s42-btn" id="s42-btn-copy-tsv" type="button">📋 Copy bảng (TSV)</button>
          <button class="s42-btn" id="s42-btn-export-xlsx" type="button">📥 Xuất Excel</button>
        </div>
      </div>

      <div class="s42-body" id="s42-body"></div>

      <div id="s42-media-drawer"></div>

      <div class="s42-status-bar">
        <span id="s42-status-text">Sẵn sàng quét dữ liệu DMS...</span>
        <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="s42-autopoll-chk" ${state.autoPollEnabled ? 'checked' : ''} />
          <span>Tự động quét mỗi ${state.autoPollMinutes} phút</span>
        </label>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const bodyEl = overlay.querySelector('#s42-body');
  const mediaDrawerEl = overlay.querySelector('#s42-media-drawer');
  const statusEl = overlay.querySelector('#s42-status-text');
  const fabBadge = fab.querySelector('#s42-fab-badge');

  function updateFabBadge() {
    if (state.isScanning) {
      fabBadge.className = 's42-badge';
      fabBadge.textContent = 'Đang quét...';
      return;
    }
    if (!state.lastScan) {
      fabBadge.className = 's42-badge';
      fabBadge.textContent = 'Chưa quét';
      return;
    }
    const all = [...state.lastScan.wcResults, ...state.lastScan.wtResults];
    const redCount = all.filter((r) => r.verdict === VERDICT.NOT_OK).length;
    if (all.length === 0) {
      fabBadge.className = 's42-badge green';
      fabBadge.textContent = '0 chờ cấp 1';
    } else if (redCount > 0) {
      fabBadge.className = 's42-badge red';
      fabBadge.textContent = `${redCount} cần sửa / ${all.length} chờ`;
    } else {
      fabBadge.className = 's42-badge green';
      fabBadge.textContent = `${all.length} chờ (0 lỗi đỏ)`;
    }
  }

  function recalculateWtByCode(code) {
    if (!state.lastScan) return;
    const idx = state.lastScan.wtResults.findIndex((r) => r.code === code);
    if (idx === -1) return;
    const oldRes = state.lastScan.wtResults[idx];
    const baseEval = evaluateWtClaim(
      oldRes.record,
      {
        gmapsKm: state.gmapsKmByCode[code],
        checkedPhotoIds: state.checkedPhotosByCode[code] || [],
        a1: state.a1,
      },
      getEffectiveConfig()
    );
    const manualMedia = state.mediaDefectsByCode[code];
    const withMedia = manualMedia ? applyManualMediaDefects(baseEval, manualMedia) : baseEval;
    state.lastScan.wtResults[idx] = applyTier2MemoryReminders(withMedia, state.tier2Memories);
    updateFabBadge();
  }

  function renderVerdictPill(verdict) {
    if (verdict === VERDICT.NOT_OK) return `<span class="s42-pill red">🔴 ${esc(verdict)}</span>`;
    if (verdict === VERDICT.NEED_PHOTO) return `<span class="s42-pill yellow">🟡 ${esc(verdict)}</span>`;
    return `<span class="s42-pill green">🟢 ${esc(verdict)}</span>`;
  }

  // ===== INLINE MEDIA & DTR VIEWER + GEMINI AI =====
  let activeBlobUrls = [];
  let mediaDiagLogs = [];

  function revokeActiveBlobUrls() {
    for (const u of activeBlobUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch (_) {}
    }
    activeBlobUrls = [];
  }

  function closeMediaDrawer() {
    revokeActiveBlobUrls();
    state.activeMediaCode = null;
    state.activeMediaType = null;
    mediaDrawerEl.style.display = 'none';
    mediaDrawerEl.innerHTML = '';
    renderActiveTab();
  }

  function openMediaDrawer(entityType, code) {
    state.activeMediaType = entityType;
    state.activeMediaCode = code;
    renderMediaDrawer();
    mediaDrawerEl.style.display = 'flex';
  }

  let cachedWinningFilePattern = null;

  function extractUrlFromJsonPayload(json, depth = 0) {
    if (!json || depth > 4) return null;
    if (typeof json === 'string' && /^https?:\/\//i.test(json.trim())) return json.trim();
    if (Array.isArray(json)) {
      for (const el of json) {
        const hit = extractUrlFromJsonPayload(el, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof json === 'object') {
      const priorityKeys = ['presignedUrl', 'signedUrl', 'previewUrl', 'downloadUrl', 'fileUrl', 'url', 'signed_url', 'presigned_url'];
      for (const k of priorityKeys) {
        if (typeof json[k] === 'string' && /^https?:\/\//i.test(json[k].trim())) return json[k].trim();
      }
      for (const k of ['data', 'result', 'file', 'item']) {
        if (json[k]) {
          const hit = extractUrlFromJsonPayload(json[k], depth + 1);
          if (hit) return hit;
        }
      }
    }
    return null;
  }

  async function tryFetchBlobUrl(url) {
    let isVf = false;
    try {
      const h = new URL(url).hostname.toLowerCase();
      isVf = h === 'vinfast.com' || h.endsWith('.vinfast.com');
    } catch (_) {}

    try {
      const res = await fetch(url, { method: 'GET', credentials: isVf ? 'include' : 'omit' });
      if (!res.ok) return { ok: false, status: res.status };
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json') || ct.includes('text/plain')) {
        const text = await res.text().catch(() => '');
        if (/^https?:\/\//i.test(text.trim())) {
          return { ok: true, directUrl: text.trim() };
        }
        try {
          const json = JSON.parse(text);
          const signed = extractUrlFromJsonPayload(json);
          if (signed) return { ok: true, directUrl: signed };
        } catch (_) {}
        return { ok: false, status: 'JSON_NO_URL' };
      }
      if (ct.includes('text/html')) {
        return { ok: false, status: 'HTML_FALLBACK' };
      }
      const blob = await res.blob();
      if (!blob || blob.size === 0) return { ok: false, status: 'EMPTY_BLOB' };
      const objUrl = URL.createObjectURL(blob);
      activeBlobUrls.push(objUrl);
      return { ok: true, blobUrl: objUrl, mimeType: blob.type || ct };
    } catch (err) {
      // Nếu là kho ảnh S3/CDN ngoài vinfast.com bị chặn CORS -> thử đọc qua GM_xmlhttpRequest
      if (!isVf) {
        try {
          const blob = await fetchMediaBlobSmart(url);
          if (blob && blob.size > 0) {
            const objUrl = URL.createObjectURL(blob);
            activeBlobUrls.push(objUrl);
            return { ok: true, blobUrl: objUrl, mimeType: blob.type || '' };
          }
        } catch (_) {}
      }
      return { ok: false, status: err.name || 'FETCH_ERR' };
    }
  }

  function buildMediaCandidateUrls(mediaItem, evalRes) {
    const apiBase = CONFIG?.api?.baseUrl || 'https://dealer-portal-api.vinfast.com/api/';
    const entries = [];
    const seen = new Set();
    const push = (label, url) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      entries.push({ label, url });
    };

    if (mediaItem.url) push('direct_url', mediaItem.url);
    for (const u of mediaItem.fallbackUrls || []) push('fallback_url', u);

    // Endpoint chính thức đã xác minh thực tế trên VinFast DMS S42001: GET /api/files/{fileId}/url
    const fidRaw = mediaItem.fileId;
    if (fidRaw) {
      const fid = encodeURIComponent(fidRaw);
      push('files/{id}/url', `${apiBase}files/${fid}/url`);
      push('files/{id}', `${apiBase}files/${fid}`);
    }

    return entries;
  }

  async function resolveMediaSource(mediaItem, evalRes) {
    if (mediaItem.resolvedBlobUrl || mediaItem.resolvedUrl) {
      return { ok: true, blobUrl: mediaItem.resolvedBlobUrl || null, directUrl: mediaItem.resolvedUrl || null, tried: [] };
    }
    const candidates = buildMediaCandidateUrls(mediaItem, evalRes);
    const tried = [];
    for (const c of candidates) {
      let r = await tryFetchBlobUrl(c.url);
      // Nếu vừa dính 401 thoáng qua do xoay vòng token phiên, thử lại đúng 1 lần sau 400ms
      if (!r.ok && r.status === 401) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        r = await tryFetchBlobUrl(c.url);
      }
      if (r.ok && (r.blobUrl || r.directUrl)) {
        if (c.label !== 'direct_url' && c.label !== 'fallback_url') {
          cachedWinningFilePattern = c.label;
        }
        if (r.blobUrl) mediaItem.resolvedBlobUrl = r.blobUrl;
        if (r.directUrl) mediaItem.resolvedUrl = r.directUrl;
        return { ok: true, blobUrl: r.blobUrl || null, directUrl: r.directUrl || null, tried };
      }
      tried.push(`${c.label}:${r.status}`);
      // Dừng ngay nếu 401 hết phiên đăng nhập DMS, tránh gọi tiếp gây lỗi hàng loạt
      if (r.status === 401) {
        return { ok: false, authExpired: true, lastStatus: '401', tried };
      }
    }
    return { ok: false, authExpired: false, lastStatus: tried.length > 0 ? tried[tried.length - 1] : 'NO_URL', tried };
  }

  function renderMediaDrawer() {
    revokeActiveBlobUrls();
    mediaDiagLogs = [];

    const evalRes = findEvalResult(state.activeMediaType, state.activeMediaCode);
    if (!evalRes) return closeMediaDrawer();

    const { items: mediaItems, summary } = collectClaimMedia(evalRes);
    const manual = getManualMediaState(evalRes.code);
    const defectCatalog = QUICK_PHOTO_DEFECTS[evalRes.entityType] || [];
    const aiReport = state.aiReportsByCode[evalRes.code] || null;
    const commentNow = buildDmsReturnComment(evalRes);

    const aiCandidateIndices = mediaItems
      .map((m, idx) => ((m.kind === 'image' || m.kind === 'pdf') ? idx : -1))
      .filter((idx) => idx >= 0);
    const readyAiCount = () =>
      mediaItems.filter((m) => (m.kind === 'image' || m.kind === 'pdf') && Boolean(m.resolvedBlobUrl || m.resolvedUrl || m.url)).length;

    const sourceBadges = Object.entries(summary.bySource)
      .map(([src, cnt]) => `<span class="s42-pill blue">${esc(src)}: ${cnt} file</span>`)
      .join(' ');

    const galleryHtml =
      mediaItems.length === 0
        ? `<div class="s42-card" style="color:#c62828;">
            Không đọc thấy file ảnh/video nào trong JSON của ${esc(evalRes.code)}${evalRes.entityType === 'WC' ? ' và DTR' : ''}.
            Hãy kiểm tra trực tiếp trên DMS hoặc chạy <strong>Bước 0 dumpSample()</strong> trong tab Cấu hình.
          </div>`
        : `<div class="s42-thumb-grid">
            ${mediaItems
              .map((m, idx) => {
                const aiPos = aiCandidateIndices.indexOf(idx);
                const checkedAi = aiPos !== -1 && aiPos < 6 ? 'checked' : '';
                const aiChkHtml =
                  m.kind === 'image' || m.kind === 'pdf'
                    ? `<label style="cursor:pointer;font-size:10.5px;color:#475569;" title="Chọn gửi ảnh/PDF này cho AI soi">
                         <input type="checkbox" class="s42-ai-pick-img" data-midx="${idx}" ${checkedAi} /> AI soi
                       </label>`
                    : '';

                if (m.kind === 'image' && m.url) {
                  return `
                    <div class="s42-thumb-card" data-card-midx="${idx}">
                      <img class="s42-thumb-img s42-zoomable s42-media-el" data-midx="${idx}" src="${esc(m.url)}" data-orig-url="${esc(m.url)}" data-caption="[${esc(m.source)} / ${esc(m.section)}] ${esc(m.name)}" alt="${esc(m.name)}" loading="lazy" />
                      <div class="s42-thumb-meta">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                          <span class="s42-pill blue">${esc(m.source)}</span>
                          ${aiChkHtml}
                        </div>
                        <div style="font-weight:600;word-break:break-word;">${esc(m.section)}</div>
                        <div style="color:#64748b;word-break:break-all;">${esc(m.name)}</div>
                      </div>
                    </div>`;
                }
                if (m.kind === 'video' && m.url) {
                  return `
                    <div class="s42-thumb-card" data-card-midx="${idx}">
                      <video class="s42-thumb-video s42-media-el" data-midx="${idx}" src="${esc(m.url)}" controls playsinline preload="metadata"></video>
                      <div class="s42-thumb-meta">
                        <span class="s42-pill yellow">${esc(m.source)} • VIDEO</span>
                        <div style="font-weight:600;word-break:break-word;">${esc(m.section)}</div>
                        <div style="color:#64748b;word-break:break-all;">${esc(m.name)}</div>
                      </div>
                    </div>`;
                }
                const needsHydrate = !m.url && Boolean(m.fileId || m.rawFileUrl);
                return `
                  <div class="s42-thumb-card" data-card-midx="${idx}">
                    <div class="s42-media-slot" data-slot-midx="${idx}" style="height:125px;background:#f1f5f9;color:#475569;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:10px;text-align:center;font-size:11px;">
                      ${
                        needsHydrate
                          ? '<div>⏳ Đang lấy ảnh/file từ DMS...</div>'
                          : m.url
                          ? `<a class="s42-btn" href="${esc(m.url)}" target="_blank" rel="noopener">📄 Mở ${esc(m.kind.toUpperCase())}</a>`
                          : '<div>Đã có file trên DMS</div>'
                      }
                    </div>
                    <div class="s42-thumb-meta">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                        <span class="s42-pill ${m.kind === 'video' ? 'yellow' : 'blue'}">${esc(m.source)} • ${esc(m.kind.toUpperCase())}</span>
                        ${aiChkHtml}
                      </div>
                      <div style="font-weight:600;word-break:break-word;">${esc(m.section)}</div>
                      <div style="color:#64748b;word-break:break-all;">${esc(m.name)}</div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`;

    const quickDefectsHtml = defectCatalog
      .map(
        (d) => `
        <label class="s42-chk-row">
          <input type="checkbox" class="s42-media-defect-chk" data-did="${esc(d.id)}" ${manual.defectIds.includes(d.id) ? 'checked' : ''} />
          <span><span class="s42-pill red">${esc(d.ruleId)}</span> ${esc(d.label)}</span>
        </label>`
      )
      .join('');

    const customNotesHtml =
      manual.customNotes.length > 0
        ? `<div style="margin-top:8px;">
            <div style="font-size:11.5px;font-weight:700;color:#475569;margin-bottom:4px;">Lỗi đã thêm từ gợi ý AI:</div>
            ${manual.customNotes
              .map(
                (n, idx) =>
                  `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;background:#fdecec;border:1px solid #f5bcbc;padding:5px 8px;border-radius:6px;margin-bottom:4px;font-size:11.5px;">
                    <span>${esc(n)}</span>
                    <button class="s42-btn s42-rm-custom-note" data-idx="${idx}" type="button" style="padding:2px 6px;font-size:11px;">✕</button>
                  </div>`
              )
              .join('')}
          </div>`
        : '';

    const aiBoxHtml = aiReport
      ? `<div style="margin-top:10px;background:#fef5e7;border:1px solid #f6dcad;border-radius:8px;padding:10px;font-size:12px;">
          <div style="font-weight:700;color:#92400e;margin-bottom:4px;">${esc(aiReport.severityLabel)}</div>
          <div style="margin-bottom:6px;">${esc(aiReport.summary)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px;font-size:11.5px;">
            <span><strong>ODO AI đọc:</strong> ${esc(aiReport.odoReadFromPhoto ?? 'Không thấy')}</span>
            ${aiReport.isTripInsteadOfOdo ? '<span class="s42-pill red">⚠️ NGHI CHỤP TRIP A/B!</span>' : ''}
            ${aiReport.signaturesCount !== null ? `<span><strong>Số chữ ký AI thấy:</strong> ${esc(aiReport.signaturesCount)}</span>` : ''}
            ${aiReport.dtcPhotoHasVinAndDate !== null ? `<span><strong>DTC đủ VIN &amp; ngày giờ:</strong> ${aiReport.dtcPhotoHasVinAndDate ? 'Có' : 'Không rõ / Thiếu'}</span>` : ''}
          </div>
          ${
            aiReport.warnings.length === 0
              ? '<div style="color:#0d8a55;">AI chưa phát hiện bất thường rõ rệt trong các ảnh/PDF đã soi (anh vẫn cần tự xác nhận trước khi duyệt).</div>'
              : aiReport.warnings
                  .map(
                    (w) => `
                    <div style="background:#fff;border:1px solid #f6dcad;border-radius:6px;padding:7px 8px;margin-top:6px;">
                      <div><span class="s42-pill yellow">${esc(w.ruleId)}</span> <strong>${esc(w.issue)}</strong></div>
                      <div style="color:#475569;margin:3px 0;">→ ${esc(w.suggestedFix)}</div>
                      <button class="s42-btn s42-promote-ai-warn" data-fix="${esc(w.suggestedFix)}" type="button" style="padding:3px 8px;font-size:11.5px;">+ Thêm vào lỗi trả về &amp; Zalo</button>
                    </div>`
                  )
                  .join('')
          }
        </div>`
      : '';

    mediaDrawerEl.innerHTML = `
      <div class="s42-head" style="background:#162a47;">
        <div>
          <div class="s42-head-title">👁️ Kiểm tra Ảnh / Video (${esc(evalRes.entityType)} ${esc(evalRes.code)} • ${esc(evalRes.licensePlate)})</div>
          <div class="s42-head-sub">CVDV: <strong>${esc(evalRes.cvdvFullName)}</strong> • WO: ${esc(evalRes.workOrderNumber)} • ${summary.images} ảnh, ${summary.videos} video, ${summary.pdfs} PDF (xem trực tiếp, không tải về máy)</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${renderVerdictPill(evalRes.verdict)}
          <button class="s42-btn primary" id="s42-media-copy-zalo" type="button">📋 Copy tin nhắn Zalo CVDV này</button>
          <button class="s42-btn" id="s42-media-close" type="button">← Quay lại danh sách</button>
        </div>
      </div>

      <div class="s42-media-split">
        <div class="s42-media-col">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <strong style="font-size:13px;">Thư viện ảnh/video:</strong>
              ${sourceBadges || '<span class="s42-pill red">0 file</span>'}
            </div>
            <button class="s42-btn" id="s42-btn-copy-media-diag" type="button" style="padding:3px 8px;font-size:11px;">🔍 Copy chẩn đoán link ảnh</button>
          </div>
          ${galleryHtml}
        </div>

        <div class="s42-media-col">
          ${
            Array.isArray(evalRes.tier2Reminders) && evalRes.tier2Reminders.length > 0
              ? `<div class="s42-card" style="background:#faf5ff;border-color:#d8b4fe;">
                   <strong style="font-size:13px;color:#6b21a8;">🧠 Nhắc kinh nghiệm Cấp 2 cho hồ sơ này (${evalRes.tier2Reminders.length})</strong>
                   <div style="font-size:11.5px;color:#4c1d95;margin-top:6px;">
                     ${evalRes.tier2Reminders
                       .map(
                         (rem) =>
                           `<div style="margin-bottom:5px;padding-bottom:5px;border-bottom:1px dashed #e9d5ff;">
                              <span class="s42-pill ${rem.severity === SEVERITY.RED ? 'red' : 'purple'}">${esc(rem.ruleId || 'MEM-C2')}</span>
                              <strong>${esc(rem.title)}</strong> <span style="font-size:10.5px;color:#6b21a8;">(${esc(rem.matchReason)})</span>
                              <div style="margin-top:2px;color:#3b0764;">→ ${esc(rem.reminderText)}</div>
                            </div>`
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
          <div class="s42-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="font-size:13px;">🤖 AI soi ảnh &amp; PDF (Gemini – chỉ gợi ý 🟡)</strong>
                <div style="font-size:11px;color:#64748b;">Soi ODO/Trip, chữ ký biên bản, báo cáo DTC PDF có VIN &amp; ngày giờ (tối đa 6 file đã tick)</div>
              </div>
              <button class="s42-btn warn" id="s42-btn-run-ai" type="button" ${aiCandidateIndices.length === 0 ? 'disabled' : ''}>🤖 AI soi ảnh</button>
            </div>
            <div id="s42-ai-status" style="font-size:11.5px;color:#475569;margin-top:6px;">
              ${state.geminiApiKey ? `Đang dùng model: <code>${esc(state.geminiModel)}</code>` : 'Chưa nhập Gemini API Key → bấm nút để chuyển sang tab Cấu hình nhập key.'}
            </div>
            ${aiBoxHtml}
          </div>

          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:8px;">☑️ Tick lỗi ảnh / DTR (tự cộng vào Comment DMS &amp; Zalo)</strong>
            ${quickDefectsHtml}
            ${customNotesHtml}
            <div style="margin-top:8px;">
              <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:4px;">Ghi chú lỗi ảnh/video khác (tùy chọn):</label>
              <input id="s42-media-free-note" type="text" value="${esc(manual.freeNote)}" placeholder="VD: Ảnh chụp mờ góc phải, bổ sung ảnh rõ biển số..." style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" />
            </div>
          </div>

          <div class="s42-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong style="font-size:12.5px;">Comment trả về DMS (đã cập nhật):</strong>
              <button class="s42-btn" id="s42-media-copy-comment" type="button" style="padding:3px 8px;font-size:11.5px;">📋 Copy Comment</button>
            </div>
            <div style="font-family:ui-monospace,monospace;font-size:11.5px;background:#f8fafc;border:1px solid #e2e8f0;padding:8px;border-radius:6px;">${esc(commentNow || 'Chưa có lỗi đỏ nào.')}</div>
          </div>
        </div>
      </div>
    `;

    const aiBtn = mediaDrawerEl.querySelector('#s42-btn-run-ai');
    const aiStatusEl = mediaDrawerEl.querySelector('#s42-ai-status');

    function bindLightboxImg(img) {
      if (!img || img.dataset.s42ZoomBound === '1') return;
      img.dataset.s42ZoomBound = '1';
      img.addEventListener('click', () => {
        lightbox.querySelector('#s42-lightbox-img').src = img.src;
        lightbox.querySelector('#s42-lightbox-caption').textContent = img.getAttribute('data-caption') || '';
        const openLink = lightbox.querySelector('#s42-lightbox-open');
        if (openLink) openLink.href = img.dataset.resolvedUrl || img.getAttribute('data-orig-url') || img.src;
        lightbox.style.display = 'flex';
      });
    }

    function updateAiReadinessStatus() {
      const ready = readyAiCount();
      if (aiBtn) aiBtn.disabled = aiCandidateIndices.length === 0;
      if (aiStatusEl && state.geminiApiKey && !aiReport) {
        aiStatusEl.innerHTML = `Đang dùng model: <code>${esc(state.geminiModel)}</code> • Sẵn sàng soi: <strong>${ready}/${aiCandidateIndices.length}</strong> ảnh/PDF.`;
      }
    }

    async function hydrateMediaElement(el, m) {
      if (!el || el.dataset.s42Hydrated === '1') return;
      el.dataset.s42Hydrated = '1';
      const r = await resolveMediaSource(m, evalRes);
      if (r.ok && (r.blobUrl || r.directUrl)) {
        el.src = r.blobUrl || r.directUrl;
        el.dataset.resolvedUrl = r.directUrl || m.url || r.blobUrl;
        updateAiReadinessStatus();
        return;
      }
      mediaDiagLogs.push({
        source: m.source,
        rawSection: m.rawSection || m.section,
        kind: m.kind,
        rawFileUrlShape: m.rawFileUrlShape || 'none',
        hasFileId: Boolean(m.fileId),
        tried: r.tried.slice(0, 6),
      });
      const fallbackBox = document.createElement('div');
      fallbackBox.style.cssText =
        'height:135px;background:#1e293b;color:#cbd5e1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:10px;text-align:center;font-size:11px;';
      fallbackBox.innerHTML = `
        <div>🔒 Ảnh nội bộ DMS</div>
        ${
          m.url
            ? `<a class="s42-btn" href="${esc(m.url)}" target="_blank" rel="noopener" style="padding:4px 8px;font-size:11px;">🔗 Mở tab mới</a>`
            : '<span style="color:#94a3b8;">Bấm "🔍 Copy chẩn đoán link ảnh" gửi dev nối link</span>'
        }
      `;
      el.replaceWith(fallbackBox);
    }

    async function hydratePlaceholderSlot(slotEl, m, idx) {
      if (!slotEl || slotEl.dataset.s42Hydrated === '1') return;
      slotEl.dataset.s42Hydrated = '1';
      const r = await resolveMediaSource(m, evalRes);
      if (r.ok && (r.blobUrl || r.directUrl)) {
        const srcUrl = r.blobUrl || r.directUrl;
        if (m.kind === 'image') {
          const img = document.createElement('img');
          img.className = 's42-thumb-img s42-zoomable';
          img.src = srcUrl;
          img.alt = m.name;
          img.dataset.origUrl = r.directUrl || srcUrl;
          img.dataset.resolvedUrl = r.directUrl || srcUrl;
          img.setAttribute('data-caption', `[${m.source} / ${m.section}] ${m.name}`);
          slotEl.replaceWith(img);
          bindLightboxImg(img);
        } else if (m.kind === 'video') {
          const vid = document.createElement('video');
          vid.className = 's42-thumb-video';
          vid.src = srcUrl;
          vid.controls = true;
          vid.playsInline = true;
          vid.preload = 'metadata';
          slotEl.replaceWith(vid);
        } else {
          slotEl.style.background = '#ecfdf5';
          slotEl.style.color = '#065f46';
          slotEl.innerHTML = `
            <div>✅ Đã tải ${esc(m.kind.toUpperCase())} ${m.kind === 'pdf' ? '(AI đọc được)' : ''}</div>
            <a class="s42-btn" href="${esc(r.directUrl || srcUrl)}" target="_blank" rel="noopener" style="padding:4px 8px;font-size:11px;">🔗 Mở ${esc(m.kind.toUpperCase())}</a>
          `;
        }
        updateAiReadinessStatus();
        return;
      }

      mediaDiagLogs.push({
        source: m.source,
        rawSection: m.rawSection || m.section,
        kind: m.kind,
        rawFileUrlShape: m.rawFileUrlShape || 'none',
        hasFileId: Boolean(m.fileId),
        tried: r.tried.slice(0, 6),
      });
      slotEl.style.background = '#1e293b';
      slotEl.style.color = '#cbd5e1';
      slotEl.innerHTML = r.authExpired
        ? `<div>🔒 Phiên DMS hết hạn (401)</div>
           <div style="font-size:10px;color:#94a3b8;">Tải lại trang DMS rồi mở lại</div>`
        : `<div>🔒 Chưa đọc được file DTR (${esc(String(r.lastStatus || 'ERR'))})</div>
           <div style="font-size:10px;color:#94a3b8;">Bấm "🔍 Copy chẩn đoán link ảnh" bên trên</div>`;
      return r;
    }

    // Tự động cứu ảnh/video có sẵn URL bị chặn cookie/403
    mediaDrawerEl.querySelectorAll('.s42-media-el').forEach((el) => {
      const m = mediaItems[Number(el.getAttribute('data-midx'))];
      if (!m) return;
      el.addEventListener('error', () => hydrateMediaElement(el, m));
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth === 0) {
        hydrateMediaElement(el, m);
      }
    });

    // Tự động lấy link ảnh/video/PDF DTR qua GET /api/files/{fileId}/url (nhóm 3 request/lượt để êm phiên DMS)
    const pendingSlots = Array.from(mediaDrawerEl.querySelectorAll('.s42-media-slot'))
      .map((slotEl) => {
        const idx = Number(slotEl.getAttribute('data-slot-midx'));
        const m = mediaItems[idx];
        return m && !m.url && m.fileId ? { slotEl, m, idx } : null;
      })
      .filter(Boolean);

    if (pendingSlots.length > 0) {
      (async () => {
        for (let i = 0; i < pendingSlots.length; i += 3) {
          if (mediaDrawerEl.style.display === 'none') break;
          const batch = pendingSlots.slice(i, i + 3);
          const outcomes = await Promise.all(batch.map((x) => hydratePlaceholderSlot(x.slotEl, x.m, x.idx)));
          if (outcomes.some((o) => o && o.authExpired)) {
            // Đánh dấu luôn các ô còn lại thay vì gọi thêm 401
            for (const rem of pendingSlots.slice(i + 3)) {
              rem.slotEl.style.background = '#1e293b';
              rem.slotEl.style.color = '#cbd5e1';
              rem.slotEl.innerHTML = '<div>🔒 Phiên DMS hết hạn (401)</div><div style="font-size:10px;color:#94a3b8;">Tải lại trang DMS rồi mở lại</div>';
            }
            break;
          }
        }
      })();
    }

    updateAiReadinessStatus();

    // Bind Media Drawer events
    mediaDrawerEl.querySelector('#s42-media-close').addEventListener('click', closeMediaDrawer);

    mediaDrawerEl.querySelector('#s42-btn-copy-media-diag').addEventListener('click', async () => {
      const sampleMeta = mediaItems.slice(0, 4).map((m) => {
        let host = 'no-url';
        let pathPrefix = '';
        try {
          if (m.url) {
            const u = new URL(m.url);
            host = u.host;
            pathPrefix = u.pathname.split('/').slice(0, 4).join('/');
          }
        } catch (_) {}
        return {
          source: m.source,
          rawSection: m.rawSection || m.section,
          kind: m.kind,
          host,
          pathPrefix,
          rawFileUrlShape: m.rawFileUrlShape || 'none',
          hasQuery: Boolean(m.url && m.url.includes('?')),
          hasFileId: Boolean(m.fileId),
          hasSourceRepairMediaFileId: Boolean(m.sourceRepairMediaFileId),
          resolved: Boolean(m.resolvedBlobUrl || m.resolvedUrl),
          rawKeys: m.rawKeys || [],
          fallbackCount: (m.fallbackUrls || []).length,
        };
      });
      await copyClipboard(
        JSON.stringify(
          {
            code: evalRes.code,
            winningPattern: cachedWinningFilePattern,
            sampleMeta,
            errors: mediaDiagLogs.slice(0, 4),
          },
          null,
          2
        )
      );
      toast('Đã copy chẩn đoán link ảnh (đã ẩn PII/token)!');
    });

    mediaDrawerEl.querySelectorAll('.s42-zoomable').forEach(bindLightboxImg);

    mediaDrawerEl.querySelectorAll('.s42-media-defect-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const did = chk.getAttribute('data-did');
        const set = new Set(manual.defectIds);
        if (chk.checked) set.add(did);
        else set.delete(did);
        manual.defectIds = Array.from(set);
        persistState();
        reapplyManualMedia(evalRes.entityType, evalRes.code);
        renderMediaDrawer();
      });
    });

    const freeNoteInput = mediaDrawerEl.querySelector('#s42-media-free-note');
    freeNoteInput.addEventListener('change', () => {
      manual.freeNote = freeNoteInput.value.trim();
      persistState();
      reapplyManualMedia(evalRes.entityType, evalRes.code);
      renderMediaDrawer();
      toast('Đã cập nhật ghi chú lỗi ảnh vào Comment & Zalo!');
    });

    mediaDrawerEl.querySelectorAll('.s42-rm-custom-note').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        manual.customNotes.splice(idx, 1);
        persistState();
        reapplyManualMedia(evalRes.entityType, evalRes.code);
        renderMediaDrawer();
      });
    });

    mediaDrawerEl.querySelectorAll('.s42-promote-ai-warn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fix = btn.getAttribute('data-fix') || '';
        if (fix && !manual.customNotes.includes(fix)) {
          manual.customNotes.push(fix);
          persistState();
          reapplyManualMedia(evalRes.entityType, evalRes.code);
          renderMediaDrawer();
          toast('Đã cộng gợi ý lỗi vào Comment DMS & tin nhắn Zalo!');
        }
      });
    });

    mediaDrawerEl.querySelector('#s42-media-copy-comment').addEventListener('click', async () => {
      const latest = findEvalResult(evalRes.entityType, evalRes.code);
      const txt = buildDmsReturnComment(latest);
      if (!txt) return toast('Chưa có lỗi đỏ nào để copy Comment.');
      await copyClipboard(txt);
      toast('Đã copy Comment trả về DMS!');
    });

    mediaDrawerEl.querySelector('#s42-media-copy-zalo').addEventListener('click', async () => {
      const latest = findEvalResult(evalRes.entityType, evalRes.code);
      const groups = groupMessagesByCvdv([latest], { includeNeedPhoto: true });
      if (groups.length === 0) return toast('Đề xuất này hiện chưa có lỗi để nhắc CVDV.');
      await copyClipboard(groups[0].zaloMessage);
      toast(`Đã copy tin nhắn Zalo gửi ${groups[0].cvdvFullName}!`);
    });

    aiBtn.addEventListener('click', async () => {
      if (!state.geminiApiKey) {
        closeMediaDrawer();
        state.activeTab = 'config';
        renderActiveTab();
        toast('Hãy nhập Gemini API Key ở tab Cấu hình trước khi soi ảnh.');
        return;
      }

      const selectedIndices = Array.from(mediaDrawerEl.querySelectorAll('.s42-ai-pick-img:checked')).map((el) =>
        Number(el.getAttribute('data-midx'))
      );
      const pickedItems = selectedIndices.map((i) => mediaItems[i]).filter(Boolean);
      if (pickedItems.length === 0) {
        return toast('Hãy tick ít nhất 1 ảnh hoặc PDF để gửi AI soi.');
      }

      aiBtn.disabled = true;
      aiStatusEl.textContent = `Đang chuẩn bị ${Math.min(6, pickedItems.length)} file ảnh/PDF gửi sang Gemini (${state.geminiModel})...`;

      try {
        // Đảm bảo các file chưa hydrate xong được lấy link trước khi gửi AI
        for (const it of pickedItems.slice(0, 6)) {
          if (!it.resolvedBlobUrl && !it.resolvedUrl && !it.url) {
            await resolveMediaSource(it, evalRes);
          }
        }
        const readyPicked = pickedItems.filter((it) => Boolean(it.resolvedBlobUrl || it.resolvedUrl || it.url));
        if (readyPicked.length === 0) {
          throw new Error('Chưa tải được ảnh/PDF từ DMS (bấm "🔍 Copy chẩn đoán link ảnh" gửi dev để nối đúng cổng tải file DTR).');
        }

        aiStatusEl.textContent = `Đang gửi ${Math.min(6, readyPicked.length)} ảnh/PDF sang Gemini (${state.geminiModel})...`;
        const result = await runGeminiImageInspection({
          apiKey: state.geminiApiKey,
          model: state.geminiModel,
          evalResult: findEvalResult(evalRes.entityType, evalRes.code),
          imageItems: readyPicked,
          maxImages: 6,
        });
        state.aiReportsByCode[evalRes.code] = result;
        renderMediaDrawer();
        toast(`AI đã soi xong ${result.inspectedCount} file ảnh/PDF (chỉ mang tính gợi ý 🟡).`);
      } catch (err) {
        aiStatusEl.textContent = 'Lỗi AI soi ảnh: ' + err.message;
        toast('Lỗi AI soi ảnh: ' + err.message);
      } finally {
        aiBtn.disabled = false;
      }
    });
  }

  // ===== MAIN TABS =====
  function renderZaloTab() {
    if (!state.lastScan) {
      return `<div class="s42-card">Đang chờ quét dữ liệu DMS... Bấm <strong>🔄 Quét chờ cấp 1</strong> ở góc trên để kiểm tra ngay.</div>`;
    }

    const all = [...state.lastScan.wcResults, ...state.lastScan.wtResults];
    const groups = groupMessagesByCvdv(all, { includeNeedPhoto: state.includeNeedPhotoInZalo });

    const headerBar = `
      <div class="s42-card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <strong>Bản nhắn Zalo gom theo từng CVDV (Họ tên đầy đủ – không viết tắt)</strong>
          <div style="font-size:12px;color:#64748b;margin-top:2px;">
            Đang có <strong>${all.length}</strong> đề xuất (${state.lastScan.wcResults.length} WC, ${state.lastScan.wtResults.length} WT) • <strong>${groups.length}</strong> CVDV cần gửi nhắc sửa.
          </div>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="s42-zalo-include-yellow" ${state.includeNeedPhotoInZalo ? 'checked' : ''} />
            <span>Gồm cả đề xuất "CẦN XEM ẢNH"</span>
          </label>
          <button class="s42-btn primary" id="s42-copy-all-zalo" type="button">📋 Copy tất cả tin nhắn</button>
        </div>
      </div>
    `;

    if (groups.length === 0) {
      return (
        headerBar +
        `<div class="s42-card" style="color:#0d8a55;font-weight:600;">
          Không có đề xuất nào bị lỗi đỏ (CHƯA ĐỦ) cần nhắc CVDV! ${
            all.length === 0
              ? 'Nếu hiện chưa có lệnh chờ cấp 1, anh có thể bấm "🧪 Thử 5 WC + 5 WT" ở góc trên để test ngay.'
              : 'Anh có thể bật "Gồm cả đề xuất CẦN XEM ẢNH" hoặc mở xem ảnh ở tab WC / WT để tick lỗi ảnh.'
          }
        </div>`
      );
    }

    const cards = groups
      .map(
        (g, idx) => `
        <div class="s42-card" style="margin-bottom:0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <div>
              <strong style="font-size:14px;">${esc(g.cvdvFullName)}</strong>
              <div style="margin-top:3px;display:flex;gap:6px;flex-wrap:wrap;">
                ${g.redCount > 0 ? `<span class="s42-pill red">${g.redCount} CHƯA ĐỦ</span>` : ''}
                ${g.yellowCount > 0 ? `<span class="s42-pill yellow">${g.yellowCount} CẦN XEM ẢNH</span>` : ''}
              </div>
            </div>
            <button class="s42-btn primary s42-copy-cvdv-btn" data-idx="${idx}" type="button">📋 Copy tin nhắn</button>
          </div>
          <textarea class="s42-zalo-box" id="s42-zalo-ta-${idx}" rows="${Math.min(12, Math.max(4, g.zaloMessage.split('\n').length + 1))}">${esc(g.zaloMessage)}</textarea>
        </div>`
      )
      .join('');

    return headerBar + `<div class="s42-zalo-grid">${cards}</div>`;
  }

  function renderWcTab() {
    if (!state.lastScan) return `<div class="s42-card">Chưa có dữ liệu WC.</div>`;
    const list = state.lastScan.wcResults;
    if (list.length === 0) {
      return `<div class="s42-card">Không có đề xuất WC nào đang chờ duyệt cấp 1.</div>`;
    }

    const over5m = buildOver5mTable(list);
    const over5mHtml =
      over5m.length > 0
        ? `
        <div class="s42-card">
          <strong style="color:#b46908;">⚠️ Bảng riêng WC ≥ 5.000.000đ (Thẩm định – VF duyệt) – ${over5m.length} đề xuất</strong>
          <div class="s42-table-wrap" style="margin-top:8px;">
            <table class="s42-table">
              <thead><tr><th>Số LSC / WC</th><th>CVDV (họ tên đầy đủ)</th><th>Số tiền</th><th>Kết luận</th><th>Vấn đề cần đối chiếu</th></tr></thead>
              <tbody>
                ${over5m
                  .map(
                    (r) =>
                      `<tr><td><code>${esc(r.woAndWc)}</code></td><td><strong>${esc(r.cvdvFullName)}</strong></td><td>${fmtVnd(r.amount)}</td><td>${renderVerdictPill(r.verdict)}</td><td>${esc(r.issuesToVerify)}</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>`
        : '';

    const rowsHtml = list
      .map((r, idx) => {
        const comment = buildDmsReturnComment(r);
        const media = collectClaimMedia(r);
        const rem = r.deadline?.remainingDays;
        const remHtml =
          rem === null || rem === undefined
            ? '<span style="color:#64748b;">--</span>'
            : rem <= 1
            ? `<span class="s42-pill red">${rem} ngày</span>`
            : `<span class="s42-pill green">${rem} ngày</span>`;
        const issueHtml = (r.findings || [])
          .filter((f) => f.severity === SEVERITY.RED || f.severity === SEVERITY.YELLOW)
          .map(
            (f) => {
              const pillCls = f.isTier2Memory ? (f.severity === SEVERITY.RED ? 'red' : 'purple') : f.severity === SEVERITY.RED ? 'red' : 'yellow';
              const pillLabel = f.isTier2Memory ? 'Giống Cấp 2 trả về' : f.ruleId;
              return `<div style="margin-bottom:4px;"><span class="s42-pill ${pillCls}">${esc(pillLabel)}</span> ${esc(f.message)}${f.action && !f.isTier2Memory ? `<br/><em>→ ${esc(f.action)}</em>` : ''}</div>`;
            }
          )
          .join('');

        return `
          <tr>
            <td>${idx + 1}</td>
            <td><code>${esc(r.code)}</code><div style="font-size:11px;color:#64748b;">WO: ${esc(r.workOrderNumber)}</div></td>
            <td><strong>${esc(r.licensePlate)}</strong><div style="font-size:11px;color:#64748b;">${esc(r.vin)}</div></td>
            <td><strong>${esc(r.cvdvFullName)}</strong></td>
            <td>${fmtVnd(r.proposedAmount)}<div style="font-size:11px;color:#1464f4;">${esc(r.authority?.label || '')}</div></td>
            <td>${remHtml}</td>
            <td>
              <button class="s42-btn s42-open-media" data-type="WC" data-code="${esc(r.code)}" type="button">
                👁️ Xem (${media.summary.images} ảnh, ${media.summary.videos} vid)
              </button>
              <div style="font-size:10.5px;color:#64748b;margin-top:3px;">
                DTR: ${media.summary.bySource.DTR || 0} • WC: ${media.summary.bySource.WC || 0}
              </div>
            </td>
            <td>${renderVerdictPill(r.verdict)}</td>
            <td style="min-width:240px;">${issueHtml || '<span style="color:#0d8a55;">Không có lỗi</span>'}</td>
            <td style="min-width:200px;">
              ${
                comment
                  ? `<div style="font-size:11.5px;margin-bottom:4px;">${esc(comment)}</div>
                     <button class="s42-btn s42-copy-comment" data-text="${esc(comment)}" type="button">📋 Copy Comment</button>`
                  : '<span style="color:#64748b;">--</span>'
              }
            </td>
          </tr>`;
      })
      .join('');

    return `
      ${over5mHtml}
      <div class="s42-table-wrap">
        <table class="s42-table">
          <thead>
            <tr>
              <th>#</th><th>Mã WC / WO</th><th>Biển số / VIN</th><th>CVDV (họ tên đầy đủ)</th>
              <th>Số tiền / Phân quyền</th><th>Hạn còn</th><th>Ảnh / Video &amp; DTR</th><th>Kết luận</th><th>Lỗi &amp; Cần sửa</th><th>Comment trả về DMS</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderWtTab() {
    if (!state.lastScan) return `<div class="s42-card">Chưa có dữ liệu WT.</div>`;
    const list = state.lastScan.wtResults;
    if (list.length === 0) {
      return `<div class="s42-card">Không có đề xuất WT nào đang chờ duyệt cấp 1.</div>`;
    }

    const checklistDefs = CONFIG?.wt?.requiredAttachmentChecklist || [];
    const a1Notice =
      state.a1 === null
        ? `<div class="s42-card" style="background:#fef5e7;border-color:#f6dcad;color:#92400e;">
            ⚠️ Chưa cấu hình đơn giá <strong>A1</strong> (đ/km từ km thứ 11). Hãy sang tab <strong>⚙️ Cấu hình</strong> để nhập A1 thì app sẽ tự tính chính xác CPCH (WT-07).
           </div>`
        : '';

    const rowsHtml = list
      .map((r, idx) => {
        const comment = buildDmsReturnComment(r);
        const media = collectClaimMedia(r);
        const savedKm = state.gmapsKmByCode[r.code] ?? '';
        const checkedIds = state.checkedPhotosByCode[r.code] || [];
        const issueHtml = (r.findings || [])
          .filter((f) => f.severity === SEVERITY.RED || f.severity === SEVERITY.YELLOW)
          .map(
            (f) => {
              const pillCls = f.isTier2Memory ? (f.severity === SEVERITY.RED ? 'red' : 'purple') : f.severity === SEVERITY.RED ? 'red' : 'yellow';
              const pillLabel = f.isTier2Memory ? 'Giống Cấp 2 trả về' : f.ruleId;
              return `<div style="margin-bottom:4px;"><span class="s42-pill ${pillCls}">${esc(pillLabel)}</span> ${esc(f.message)}${f.action && !f.isTier2Memory ? `<br/><em>→ ${esc(f.action)}</em>` : ''}</div>`;
            }
          )
          .join('');

        const photoChecksHtml = checklistDefs
          .map(
            (p) =>
              `<label style="display:block;font-size:11.5px;margin:2px 0;cursor:pointer;">
                <input type="checkbox" class="s42-wt-photo-chk" data-code="${esc(r.code)}" data-pid="${p.id}" ${checkedIds.includes(p.id) ? 'checked' : ''} />
                (${p.id}) ${esc(p.label)}
              </label>`
          )
          .join('');

        const rsaDt = formatDateTimeVi(r.record?.rsaCreatedAt);
        const chvDt = formatDateTimeVi(r.record?.chvArrivedAt);
        const timeInfoHtml =
          rsaDt || chvDt
            ? `<div style="font-size:10.5px;color:#475569;margin-top:3px;line-height:1.35;">
                 ⏱️ RSA: ${esc(rsaDt || '--')}<br/>
                 🚐 CHV: ${esc(chvDt || '--')}${r.actualMinutes !== null && r.actualMinutes !== undefined ? ` <strong>(${esc(formatDurationVi(r.actualMinutes))})</strong>` : ''}
               </div>`
            : '';

        return `
          <tr>
            <td>${idx + 1}</td>
            <td><code>${esc(r.code)}</code><div style="font-size:11px;color:#64748b;">WO: ${esc(r.workOrderNumber)} • RSA: ${esc(r.record?.rsaCode || '--')}</div>${timeInfoHtml}</td>
            <td><strong>${esc(r.licensePlate)}</strong><div style="font-size:11px;color:#64748b;">${esc(r.vin)}</div></td>
            <td><strong>${esc(r.cvdvFullName)}</strong></td>
            <td style="min-width:170px;">
              <div style="font-size:11.5px;">DMS: <strong>${r.record?.kmDms ?? '--'} km</strong>${r.record?.kmApp !== null ? ` • App: ${r.record.kmApp}` : ''}</div>
              <div style="display:flex;gap:4px;align-items:center;margin-top:4px;">
                <input class="s42-km-input" type="number" step="0.1" min="0" placeholder="km GMaps" data-code="${esc(r.code)}" value="${esc(savedKm)}" />
                <a class="s42-btn" href="${esc(r.gmapsUrl)}" target="_blank" rel="noopener" title="Mở Google Maps đo km ngắn nhất về S42001">🗺️ Maps</a>
              </div>
              <div style="margin-top:6px;">
                <button class="s42-btn s42-open-media" data-type="WT" data-code="${esc(r.code)}" type="button" style="width:100%;justify-content:center;">
                  👁️ Ảnh/AI (${media.summary.images} ảnh, ${media.summary.videos} vid)
                </button>
              </div>
              <details style="margin-top:5px;">
                <summary style="cursor:pointer;font-size:11px;color:#1464f4;font-weight:600;">☑️ Checklist 9 mục (${checkedIds.length}/9)</summary>
                <div style="margin-top:4px;">${photoChecksHtml}</div>
              </details>
            </td>
            <td>
              <div>Đề xuất: <strong>${fmtVnd(r.proposedAmount)}</strong></div>
              <div style="font-size:11.5px;color:#0d8a55;">Đúng: <strong>${fmtVnd(r.expectedAmount)}</strong></div>
            </td>
            <td>${renderVerdictPill(r.verdict)}</td>
            <td style="min-width:240px;">${issueHtml || '<span style="color:#0d8a55;">Đạt</span>'}</td>
            <td style="min-width:200px;">
              ${
                comment
                  ? `<div style="font-size:11.5px;margin-bottom:4px;">${esc(comment)}</div>
                     <button class="s42-btn s42-copy-comment" data-text="${esc(comment)}" type="button">📋 Copy Comment</button>`
                  : '<span style="color:#64748b;">--</span>'
              }
            </td>
          </tr>`;
      })
      .join('');

    return `
      ${a1Notice}
      <div class="s42-table-wrap">
        <table class="s42-table">
          <thead>
            <tr>
              <th>#</th><th>Mã WT / WO / RSA</th><th>Biển số / VIN</th><th>CVDV (họ tên đầy đủ)</th>
              <th>Đo km Maps &amp; Xem Ảnh/AI</th><th>Tiền ĐX / Đúng</th><th>Kết luận</th><th>Lỗi &amp; Cần sửa</th><th>Comment trả về DMS</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderTier2Tab() {
    const live = state.tier2Live;
    const memories = state.tier2Memories || [];
    const enabledCount = memories.filter((m) => m.enabled !== false).length;
    const events = Array.isArray(live?.events) ? live.events : [];
    const filteredEvents =
      state.tier2FilterType === 'ALL'
        ? events
        : events.filter((e) => e.entityType === state.tier2FilterType);

    const addFormHtml = state.showAddMemoryForm
      ? `
      <div class="s42-card" style="background:#faf5ff;border-color:#d8b4fe;">
        <strong style="font-size:13px;color:#6b21a8;">➕ Thêm bài học ghi nhớ mới (tự động nhắc lần sau trước khi duyệt cấp 1)</strong>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:10px;">
          <div>
            <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:3px;">Áp dụng cho</label>
            <select id="s42-mem-type" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;">
              <option value="WC">WC – Đề xuất bảo hành</option>
              <option value="WT">WT – Đề xuất cứu hộ</option>
              <option value="BOTH">Cả WC &amp; WT</option>
            </select>
          </div>
          <div>
            <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:3px;">Mức độ nhắc</label>
            <select id="s42-mem-severity" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;">
              <option value="yellow">🟡 Nhắc kiểm tra tay (không chặn Zalo)</option>
              <option value="red">🔴 Chặn bắt sửa (tự cộng vào Comment DMS &amp; Zalo)</option>
            </select>
          </div>
          <div style="grid-column:1 / -1;">
            <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:3px;">Tên lỗi / Kinh nghiệm cần nhớ *</label>
            <input id="s42-mem-title" type="text" placeholder="VD: Thay càng chữ I phải chọn loại hình Chiến dịch" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div style="grid-column:1 / -1;">
            <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:3px;">Từ khóa tự động kích hoạt (cách nhau dấu phẩy – để trống nếu muốn luôn nhắc)</label>
            <input id="s42-mem-keywords" type="text" placeholder="VD: càng chữ i, pin, dtc, con lăn, câu bình, odo" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:11.5px;margin-top:5px;cursor:pointer;">
              <input id="s42-mem-always" type="checkbox" />
              <span>Luôn nhắc trên mọi hồ sơ thuộc loại này (không cần khớp từ khóa)</span>
            </label>
          </div>
          <div style="grid-column:1 / -1;">
            <label style="display:block;font-size:11.5px;font-weight:700;margin-bottom:3px;">Lời nhắc nhở cụ thể cho lần duyệt sau *</label>
            <textarea id="s42-mem-reminder" rows="2" placeholder="VD: Kiểm tra kỹ mục ảnh QR phụ tùng mới và báo cáo DTC trước khi bấm duyệt cấp 1..." style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-family:inherit;font-size:12.5px;"></textarea>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
          <button class="s42-btn primary" id="s42-mem-save-new" type="button">💾 Lưu vào Sổ tay ghi nhớ</button>
          <button class="s42-btn" id="s42-mem-cancel-new" type="button">Hủy</button>
        </div>
      </div>`
      : '';

    const memoriesHtml =
      memories.length === 0
        ? `<div style="color:#64748b;font-size:12.5px;">Chưa có bài học ghi nhớ nào. Bấm "🔍 Quét cấp 2 trả về" hoặc "➕ Thêm ghi nhớ mới".</div>`
        : memories
            .map(
              (m) => `
              <div style="border:1px solid ${m.enabled === false ? '#e2e8f0' : m.severity === 'red' ? '#f5bcbc' : '#d8b4fe'};background:${m.enabled === false ? '#f8fafc' : '#fff'};border-radius:8px;padding:10px 12px;margin-bottom:8px;opacity:${m.enabled === false ? '0.65' : '1'};">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                  <div style="flex:1;min-width:220px;">
                    <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-bottom:4px;">
                      <span class="s42-pill blue">${esc(m.entityType || 'BOTH')}</span>
                      <span class="s42-pill ${m.severity === 'red' ? 'red' : 'purple'}">${m.severity === 'red' ? '🔴 Chặn & nhắc Zalo' : '🟡 Nhắc trước duyệt'}</span>
                      ${m.alwaysRemind ? '<span class="s42-pill yellow">📌 Luôn nhắc</span>' : ''}
                      <span style="font-size:11px;color:#64748b;">Đã rớt Cấp 2: <strong>${Number(m.hitCount || 1)}</strong> lần • ${m.source === 'manual' ? 'Tự ghi' : m.source === 'auto' ? 'Tự học từ DMS' : 'Seed S42001'}</span>
                    </div>
                    <div style="font-weight:700;font-size:13px;color:#0f172a;">${esc(m.title)}</div>
                    <div style="font-size:12px;color:#334155;margin-top:3px;">→ ${esc(m.reminderText)}</div>
                    ${
                      (m.keywords || []).length > 0
                        ? `<div style="font-size:11px;color:#64748b;margin-top:4px;">Từ khóa khớp: <code>${esc(m.keywords.join(', '))}</code></div>`
                        : ''
                    }
                    ${
                      (m.examples || []).length > 0
                        ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">Ví dụ từng rớt: <code>${esc(m.examples.slice(0, 4).join(', '))}</code></div>`
                        : ''
                    }
                    ${
                      (m.cvdvs || []).length > 0
                        ? `<div style="font-size:11px;color:#6b21a8;margin-top:2px;">CVDV từng gặp: ${esc(m.cvdvs.join(', '))}</div>`
                        : ''
                    }
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    <button class="s42-btn s42-mem-toggle" data-id="${esc(m.id)}" type="button" style="padding:4px 8px;font-size:11.5px;">${m.enabled === false ? '▶️ Bật lại' : '⏸️ Tạm tắt'}</button>
                    <button class="s42-btn s42-mem-severity-toggle" data-id="${esc(m.id)}" type="button" style="padding:4px 8px;font-size:11.5px;" title="Chuyển giữa Nhắc vàng và Chặn đỏ">${m.severity === 'red' ? 'Đổi → 🟡' : 'Đổi → 🔴'}</button>
                    <button class="s42-btn s42-mem-delete" data-id="${esc(m.id)}" type="button" style="padding:4px 8px;font-size:11.5px;color:#c62828;">🗑️</button>
                  </div>
                </div>
              </div>`
            )
            .join('');

    return `
      <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div>
            <strong style="font-size:14px;">🧠 Học từ Cấp 2 trả về &amp; Tự động nhắc lần sau (để không rớt Cấp 2)</strong>
            <div style="font-size:12px;color:#475569;margin-top:2px;">
              App tự cập nhật lịch sử <strong>Cấp 2 / VF / BHTC / Hậu kiểm trả về hoặc khóa</strong> khi quét chờ cấp 1 → chỉ bật thẻ <span class="s42-pill purple">Giống Cấp 2 trả về</span> &amp; lồng vào tin nhắn Zalo <strong>khi hồ sơ thật sự có dấu hiệu sai giống đợt trước</strong> (không nhắc tràn lan).
            </div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <select id="s42-tier2-months" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:7px;font-size:12.5px;background:#fff;">
              <option value="3" ${state.tier2ScanMonths === 3 ? 'selected' : ''}>3 tháng gần nhất</option>
              <option value="6" ${state.tier2ScanMonths === 6 ? 'selected' : ''}>6 tháng gần nhất</option>
              <option value="12" ${state.tier2ScanMonths === 12 ? 'selected' : ''}>12 tháng gần nhất</option>
            </select>
            <button class="s42-btn primary" id="s42-btn-scan-tier2" type="button">🔍 Quét cấp 2 trả về từ DMS</button>
            ${
              events.length > 0
                ? `<button class="s42-btn ok" id="s42-btn-autolearn-tier2" type="button">✨ Tự rút kinh nghiệm vào Sổ tay</button>`
                : ''
            }
          </div>
        </div>
        ${
          live
            ? `<div style="font-size:11.5px;color:#475569;margin-top:8px;">
                 Lần quét gần nhất: <strong>${esc(formatDateTimeVi(live.scannedAt) || '--')}</strong> (${live.months || state.tier2ScanMonths} tháng) • Tìm thấy <strong>${live.totalRejectEvents || 0}</strong> lượt Cấp 2 trả về / hậu kiểm / khóa • <strong>${(live.unmatchedNewErrors || []).length}</strong> lỗi mới chưa có rule.
               </div>`
            : `<div style="font-size:11.5px;color:#b46908;margin-top:8px;">
                 💡 Bấm <strong>🔍 Quét cấp 2 trả về từ DMS</strong> để đọc toàn bộ comment VinFast cấp 2 đã trả về cho S42001 và tự rút kinh nghiệm!
               </div>`
        }
      </div>

      ${addFormHtml}

      <div class="s42-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div>
            <strong style="font-size:13.5px;">📒 Sổ tay ghi nhớ nhắc lần sau (${enabledCount}/${memories.length} bài học đang bật)</strong>
            <div style="font-size:11.5px;color:#64748b;">Tự động lưu trên máy anh và tự đối chiếu vào mọi lệnh WC/WT khi quét cấp 1.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="s42-btn primary" id="s42-btn-open-add-mem" type="button">➕ Thêm ghi nhớ mới</button>
            <button class="s42-btn" id="s42-btn-export-mem" type="button">📋 Sao lưu JSON</button>
            <button class="s42-btn" id="s42-btn-import-mem" type="button">📥 Nhập JSON</button>
          </div>
        </div>
        ${memoriesHtml}
      </div>

      ${
        live
          ? `
          <div class="s42-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <strong style="font-size:13.5px;">📋 Danh sách chi tiết hồ sơ bị Cấp 2 trả về (${filteredEvents.length} lượt)</strong>
              <div style="display:flex;gap:6px;">
                <button class="s42-btn ${state.tier2FilterType === 'ALL' ? 'primary' : ''} s42-t2-filter" data-ft="ALL" type="button" style="padding:3px 9px;font-size:11.5px;">Tất cả (${events.length})</button>
                <button class="s42-btn ${state.tier2FilterType === 'WC' ? 'primary' : ''} s42-t2-filter" data-ft="WC" type="button" style="padding:3px 9px;font-size:11.5px;">WC (${events.filter((e) => e.entityType === 'WC').length})</button>
                <button class="s42-btn ${state.tier2FilterType === 'WT' ? 'primary' : ''} s42-t2-filter" data-ft="WT" type="button" style="padding:3px 9px;font-size:11.5px;">WT (${events.filter((e) => e.entityType === 'WT').length})</button>
              </div>
            </div>
            <div class="s42-table-wrap" style="max-height:360px;">
              <table class="s42-table">
                <thead>
                  <tr><th>Loại</th><th>Mã đề xuất / Biển số</th><th>CVDV (họ tên đầy đủ)</th><th>Thời gian / Người trả</th><th>Comment gốc Cấp 2</th><th>Nhóm lỗi</th><th>Hành động</th></tr>
                </thead>
                <tbody>
                  ${
                    filteredEvents.length === 0
                      ? '<tr><td colspan="7">Không có hồ sơ bị cấp 2 trả về nào trong mục lọc này.</td></tr>'
                      : filteredEvents
                          .slice(0, 80)
                          .map(
                            (ev, idx) => `
                            <tr>
                              <td><span class="s42-pill blue">${esc(ev.entityType)}</span></td>
                              <td><code>${esc(ev.code)}</code><div style="font-size:11px;color:#64748b;">${esc(ev.licensePlate || '--')}</div></td>
                              <td><strong>${esc(ev.cvdvFullName || '--')}</strong></td>
                              <td style="font-size:11px;">${esc(formatDateTimeVi(ev.timestamp) || '--')}<div style="color:#64748b;">${esc(ev.actor || '')}</div></td>
                              <td style="font-size:12px;min-width:200px;">${esc(ev.comment)}</td>
                              <td>${ev.isNewRuleNeeded ? `<span class="s42-pill red">⚠️ Lỗi mới</span>` : `<span class="s42-pill yellow">${esc(ev.group)}</span>`}</td>
                              <td>
                                <button class="s42-btn s42-pin-event-mem" data-eidx="${idx}" type="button" style="padding:4px 8px;font-size:11.5px;">📌 Ghi nhớ lỗi này</button>
                              </td>
                            </tr>`
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="s42-card">
            <strong style="font-size:13.5px;display:block;margin-bottom:8px;">📊 Bảng gom nhóm lỗi Cấp 2 trả về (${(live.rows || []).length} nhóm)</strong>
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead><tr><th>Nhóm lỗi</th><th>Số lần</th><th>Ví dụ mã WC/WT</th><th>CVDV</th><th>Comment gốc</th><th>Rule tương ứng</th></tr></thead>
                <tbody>
                  ${(live.rows || [])
                    .map(
                      (r) =>
                        `<tr>
                          <td>${r.isNewRuleNeeded ? `<span class="s42-pill red">${esc(r.group)}</span>` : `<strong>${esc(r.group)}</strong>`}</td>
                          <td><strong>${r.count}</strong></td>
                          <td><code>${esc((r.examples || []).join(', '))}</code></td>
                          <td>${esc((r.cvdvs || []).join(', '))}</td>
                          <td style="font-size:11.5px;">${esc((r.rawComments || []).join(' | '))}</td>
                          <td><code>${esc(r.ruleId)}</code></td>
                        </tr>`
                    )
                    .join('') || '<tr><td colspan="6">Không tìm thấy lượt trả về cấp 2 nào.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>`
          : ''
      }
    `;
  }

  function buildMergedCvdvPresets() {
    const base = CONFIG?.revenueReport?.cvdvPresets || [];
    return base.map((p) => {
      const ov = state.revCvdvOverrides?.[p.key] || {};
      return {
        ...p,
        monthlyTarget: ov.monthlyTarget !== undefined ? ov.monthlyTarget : p.monthlyTarget,
        ytdOpening: ov.ytdOpening !== undefined ? ov.ytdOpening : p.ytdOpening,
      };
    });
  }

  function getCurrentRevenueReport() {
    const woSource = state.revScan?.enrichedWos || state.lastScan?.rawWoList || [];
    return buildDailyRevenueReport(
      woSource,
      {
        reportDate: state.revDate,
        vatMode: state.revVatMode,
        dateMode: state.revDateMode,
        monthlyTargetsOverride: state.revTargetsOverride,
        ytdOpeningOverride: state.revOpeningOverride,
        cvdvPresetsOverride: buildMergedCvdvPresets(),
      },
      getEffectiveConfig()
    );
  }

  function renderRevenueTab() {
    const rep = getCurrentRevenueReport();
    const hasDedicatedScan = Boolean(state.revScan);
    const nowDt = new Date();
    const curYear = nowDt.getFullYear();
    const curMonth = nowDt.getMonth() + 1;
    const lastDayOfCurMonth = new Date(curYear, curMonth, 0).getDate();
    const monthMinStr = `${curYear}-${String(curMonth).padStart(2, '0')}-01`;
    const monthMaxStr = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(lastDayOfCurMonth).padStart(2, '0')}`;

    const fmtCellNum = (v, isZeroDash = true) => {
      if (v === null || v === undefined || v === '') return '-';
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) return '-';
      if (isZeroDash && n === 0) return '-';
      return n.toLocaleString('vi-VN');
    };
    const fmtPctCell = (pct) => {
      if (pct === null || pct === undefined || !Number.isFinite(pct)) return '--';
      return `${pct.toFixed(2).replace('.', ',')}%`;
    };

    const rowStyleCss = (style) => {
      if (style === 'section_visit') return 'background:#fff2cc;color:#c2410c;font-weight:800;';
      if (style === 'section_rev') return 'background:#fce5cd;color:#c2410c;font-weight:800;';
      if (style === 'italic_green') return 'color:#15803d;font-style:italic;';
      if (style === 'aux') return 'background:#e8f1fb;font-weight:700;';
      if (style === 'bold') return 'font-weight:700;';
      return '';
    };

    const mainRowsHtml = rep.rows
      .map((r) => {
        const trStyle = rowStyleCss(r.style);
        const codeCell = r.code ? `<span style="display:inline-block;min-width:52px;">${esc(r.code)}</span>` : '';
        return `<tr style="${trStyle}">
          <td style="white-space:nowrap;">${codeCell}${esc(r.label)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${fmtCellNum(r.day)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${fmtCellNum(r.mtd)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${r.target !== null ? fmtCellNum(r.target, false) : ''}</td>
          <td style="text-align:right;font-weight:700;">${fmtPctCell(r.pct)}</td>
        </tr>`;
      })
      .join('');

    const cvdvRowsHtml = rep.cvdvRows
      .map((c) => {
        const pctBar = c.pct !== null ? Math.max(0, Math.min(100, Math.round(c.pct))) : 0;
        const pctBg =
          c.pct !== null
            ? `background:linear-gradient(90deg, rgba(245,158,11,0.55) ${pctBar}%, transparent ${pctBar}%);color:#b45309;font-weight:700;`
            : 'color:#94a3b8;';
        return `<tr style="color:#1d4ed8;">
          <td style="white-space:nowrap;font-style:italic;font-weight:600;">${esc(c.label)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${fmtCellNum(c.day, false)}</td>
          <td style="text-align:right;background:#fce8e6;color:#991b1b;font-weight:700;font-variant-numeric:tabular-nums;">${fmtCellNum(c.mtd)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${c.target !== null ? fmtCellNum(c.target, false) : ''}</td>
          <td style="text-align:right;${pctBg}">${fmtPctCell(c.pct)}</td>
        </tr>`;
      })
      .join('');

    const editPanelHtml = state.revEditTargets
      ? `<div class="s42-card" style="background:#f8fafc;border-color:#93c5fd;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13px;">✏️ Sửa Chỉ tiêu ${esc(rep.monthLabel)}/${rep.year} (lưu bền trên trình duyệt)</strong>
            <div style="display:flex;gap:6px;">
              <button class="s42-btn primary" id="s42-btn-rev-save-targets" type="button">💾 Lưu chỉ tiêu &amp; tính lại</button>
              <button class="s42-btn" id="s42-btn-rev-reset-targets" type="button">Khôi phục mặc định</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;font-size:11.5px;">
            ${rep.rows
              .map(
                (r) => `<div style="background:#fff;padding:6px 8px;border:1px solid #e2e8f0;border-radius:6px;">
                  <div style="font-weight:700;margin-bottom:4px;">${esc(r.code ? `${r.code} ${r.label}` : r.label)}</div>
                  <input class="s42-rev-target-inp" data-key="${esc(r.key)}" type="number" value="${r.target ?? ''}" placeholder="Chỉ tiêu ${esc(rep.monthLabel)}" style="width:100%;padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:11.5px;" />
                </div>`
              )
              .join('')}
            ${rep.cvdvRows
              .filter((c) => !String(c.key).startsWith('extra:'))
              .map(
                (c) => `<div style="background:#eff6ff;padding:6px 8px;border:1px solid #bfdbfe;border-radius:6px;">
                  <div style="font-weight:700;color:#1d4ed8;margin-bottom:4px;">${esc(c.label)}</div>
                  <input class="s42-rev-cvdv-target" data-key="${esc(c.key)}" type="number" value="${c.target ?? ''}" placeholder="Chỉ tiêu ${esc(rep.monthLabel)}" style="width:100%;padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:11.5px;" />
                </div>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    return `
      <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong style="font-size:14px;">💰 Báo cáo Doanh thu Dịch vụ Phụ tùng ${esc(rep.monthLabel)}/${rep.year} – S42001</strong>
            <div style="font-size:11.5px;color:#475569;margin-top:2px;">
              ${
                hasDedicatedScan
                  ? `Đã đọc <strong>${rep.matchedWoMtd}</strong> WO quyết toán trong ${esc(rep.monthLabel)} (trong ngày: <strong>${rep.matchedWoDay}</strong> WO${rep.missingLineItemsCount > 0 ? ` • ${rep.missingLineItemsCount} WO chưa tách dòng chi tiết` : ''}).`
                  : `Bấm <strong>🔄 Lấy doanh thu từ DMS</strong> để tải toàn bộ Lệnh sửa chữa tháng ${curMonth}/${curYear} &amp; tách chi tiết PT / CLĐ.`
              }
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <input id="s42-rev-date" type="date" min="${esc(monthMinStr)}" max="${esc(monthMaxStr)}" value="${esc(state.revDate)}" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;" />
            <select id="s42-rev-vat" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;">
              <option value="excl_tax" ${state.revVatMode === 'excl_tax' ? 'selected' : ''}>Trước VAT</option>
              <option value="incl_tax" ${state.revVatMode === 'incl_tax' ? 'selected' : ''}>Sau VAT</option>
            </select>
            <select id="s42-rev-datemode" style="padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:#fff;">
              <option value="invoiced" ${state.revDateMode === 'invoiced' ? 'selected' : ''}>Theo ngày quyết toán</option>
              <option value="service_end" ${state.revDateMode === 'service_end' ? 'selected' : ''}>Theo ngày hoàn thành SC</option>
            </select>
            <button class="s42-btn primary" id="s42-btn-scan-revenue" type="button">🔄 Lấy doanh thu từ DMS</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          <button class="s42-btn ok s42-copy-inline" data-ta="s42-rev-zalo" type="button">📋 Copy báo cáo Zalo</button>
          <button class="s42-btn" id="s42-btn-rev-export-xlsx" type="button">📥 Xuất Excel (${esc(rep.monthLabel)})</button>
          <button class="s42-btn" id="s42-btn-rev-toggle-edit" type="button">${state.revEditTargets ? '✕ Đóng sửa chỉ tiêu' : `✏️ Sửa Chỉ tiêu ${esc(rep.monthLabel)}`}</button>
          <button class="s42-btn" id="s42-btn-copy-rev-diag" type="button" ${state.lastRevDiagJson ? '' : 'disabled'}>🔍 Copy chẩn đoán API DT</button>
        </div>
      </div>

      ${editPanelHtml}

      <div class="s42-card" style="padding:0;overflow:hidden;">
        <div style="text-align:center;font-weight:800;font-size:13.5px;padding:10px 8px;background:#ffffff;border-bottom:1px solid #cbd5e1;color:#0f172a;">
          ${esc(rep.title)}
        </div>
        <div class="s42-table-wrap" style="border:none;border-radius:0;">
          <table class="s42-table" style="font-size:12px;">
            <thead>
              <tr style="background:#d9ead3;">
                <th style="background:#d9ead3;color:#0f172a;text-align:center;">XDV XE VINFAST</th>
                <th style="background:#d9ead3;color:#0f172a;text-align:right;">TỔNG PS TRONG NGÀY</th>
                <th style="background:#d9ead3;color:#0f172a;text-align:right;">LUỸ KẾ ${esc(rep.monthLabel)}</th>
                <th style="background:#d9ead3;color:#0f172a;text-align:right;">CHỈ TIÊU ${esc(rep.monthLabel)}</th>
                <th style="background:#d9ead3;color:#0f172a;text-align:right;">% THỰC HIỆN</th>
              </tr>
            </thead>
            <tbody>
              ${mainRowsHtml}
              ${cvdvRowsHtml}
            </tbody>
          </table>
        </div>
      </div>

      <div class="s42-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong style="font-size:13px;">💬 Bản tóm tắt gửi Zalo cuối ngày</strong>
          <button class="s42-btn primary s42-copy-inline" data-ta="s42-rev-zalo" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
        </div>
        <textarea id="s42-rev-zalo" class="s42-zalo-box" rows="9">${esc(rep.zaloMessage)}</textarea>
      </div>
    `;
  }

  function renderBriefingTab() {
    const ops = state.lastScan?.opsControl;
    const effectiveWoOps = state.woDeepScan?.woOps || ops?.woOps || null;
    const partsAudit = state.partsScan?.audit || null;
    if (!state.lastScan && !partsAudit && !state.woDeepScan) {
      return `
        <div class="s42-card">
          Bấm <strong>🔄 Quét toàn xưởng</strong> để tổng hợp màn hình <strong>☀️ Việc gấp hôm nay</strong> trong 30 giây,
          hoặc bấm <button class="s42-btn primary" data-jump-ops="wo" type="button" style="padding:4px 10px;font-size:12px;">🔎 Dò WO quyết toán thiếu WC</button> để soi ngay các lệnh hạng mục W chưa úp WC.
        </div>
      `;
    }

    const briefing = buildMorningBriefing({
      wcResults: state.lastScan?.wcResults || [],
      wtResults: state.lastScan?.wtResults || [],
      returnedWatch: ops?.returnedWatch || null,
      woOps: effectiveWoOps,
      unbilled: ops?.unbilled || null,
      partsAudit,
    });
    const c = briefing.counts;

    const returnedTop = (ops?.returnedWatch?.items || []).slice(0, 6);
    const missingWcTop = (effectiveWoOps?.missingWcAlerts || []).slice(0, 6);
    const agingTop = (effectiveWoOps?.agingWos || []).filter((x) => x.severity === SEVERITY.RED).slice(0, 6);
    const partsTop = (partsAudit?.items || []).filter((x) => x.severity === SEVERITY.RED).slice(0, 6);

    return `
      <div class="s42-kpi-grid">
        <div class="s42-kpi" style="border-left:4px solid #dc2626;">
          <div class="s42-kpi-label">🔴 Duyệt cấp 1 &amp; Sắp quá hạn</div>
          <div class="s42-kpi-val" style="color:#c62828;">${c.pendingRed} <span style="font-size:13px;color:#64748b;">/ ${c.pendingTotal} chờ</span></div>
          <div style="font-size:11.5px;">≤ 1 ngày: <strong>${c.pendingUrgent}</strong> ca</div>
        </div>
        <div class="s42-kpi" style="border-left:4px solid #ea580c;">
          <div class="s42-kpi-label">⏳ Bị trả về sắp khóa (3 ngày)</div>
          <div class="s42-kpi-val" style="color:#c2410c;">${c.returnedUrgent} <span style="font-size:13px;color:#64748b;">/ ${c.returnedTotal} ca</span></div>
          <div style="font-size:11.5px;">Đã khóa: <strong>${ops?.returnedWatch?.lockedCount || 0}</strong></div>
        </div>
        <div class="s42-kpi" style="border-left:4px solid #d97706;">
          <div class="s42-kpi-label">🔧 WO quên WC &amp; Nằm xưởng</div>
          <div class="s42-kpi-val" style="color:#b45309;">${c.missingWcTotal + c.agingRedCount}</div>
          <div style="font-size:11.5px;">Quên WC: <strong>${c.missingWcTotal}</strong> • Mở ≥${state.woAgingRedDays}d: <strong>${c.agingRedCount}</strong></div>
        </div>
        <div class="s42-kpi" style="border-left:4px solid #1464f4;">
          <div class="s42-kpi-label">📦 Phụ tùng VOR &amp; Bảng kê</div>
          <div class="s42-kpi-val" style="color:#1464f4;">${c.partsRedCount + c.unbilledCount}</div>
          <div style="font-size:11.5px;">Đơn PT lỗi: <strong>${c.partsRedCount}</strong> • Chưa WCS/WTS: <strong>${c.unbilledCount}</strong></div>
        </div>
      </div>

      <div class="s42-card" style="background:#f8fafc;border-color:#93c5fd;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong style="font-size:14px;">💬 Tin nhắn giao việc sáng (copy 1 phát gửi nhóm Zalo xưởng)</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="s42-btn primary s42-copy-inline" data-ta="s42-morning-zalo" type="button">📋 Copy giao việc sáng</button>
            <button class="s42-btn" data-jump-ops="wo" type="button">🔎 Dò WO hạng mục W thiếu WC</button>
            <button class="s42-btn" data-jump-tab="parts" type="button">📦 Quét Phụ tùng VOR</button>
          </div>
        </div>
        <textarea id="s42-morning-zalo" class="s42-zalo-box" rows="7">${esc(briefing.morningZaloMessage)}</textarea>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;">
        <div class="s42-card">
          <strong style="font-size:13px;">⏳ Hồ sơ bị trả về (đếm ngược khóa 3 ngày)</strong>
          ${
            returnedTop.length > 0
              ? returnedTop
                  .map(
                    (x) => `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:${x.severity === SEVERITY.RED ? '#fef2f2' : '#fffbeb'};font-size:12px;">
                      <span class="s42-pill ${x.severity === SEVERITY.RED ? 'red' : 'yellow'}">${x.isLocked ? 'ĐÃ KHÓA' : x.remainingDays !== null ? `Còn ${x.remainingDays}d` : 'Trả về'}</span>
                      <code>${esc(x.code)}</code> • <strong>${esc(x.cvdvFullName)}</strong>
                      <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(x.levelLabel)} (lần ${x.returnCount}/${x.maxReject})${x.reason ? ` • ${esc(x.reason)}` : ''}</div>
                    </div>`
                  )
                  .join('')
              : '<div style="font-size:12px;color:#0d8a55;margin-top:6px;">Không có hồ sơ bị trả về đang đếm ngược khóa.</div>'
          }
        </div>

        <div class="s42-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:13px;">🚨 WO hạng mục W đã quyết toán chưa úp WC</strong>
            <button class="s42-btn" data-jump-ops="wo" type="button" style="padding:3px 8px;font-size:11px;">🔎 Dò sâu WO</button>
          </div>
          ${
            missingWcTop.length > 0
              ? missingWcTop
                  .map(
                    (m) => `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:${m.severity === SEVERITY.RED ? '#fef2f2' : '#fffbeb'};font-size:12px;">
                      <span class="s42-pill ${m.severity === SEVERITY.RED ? 'red' : 'yellow'}">${m.remainingDays < 0 ? `Quá hạn ${Math.abs(m.remainingDays)}d` : `Còn ${m.remainingDays}d / 7d`}</span>
                      ${m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED' ? '<span class="s42-pill yellow">WC nháp</span>' : ''}
                      <code>${esc(m.workOrderNumber)}</code> (${esc(m.licensePlate)}) • <strong>${esc(m.cvdvFullName)}</strong>
                      <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(m.wSummary || m.warrantyLabel)} • ${esc(m.settledLabel || 'Đã xong')} ${m.daysSinceCompleted}d trước</div>
                    </div>`
                  )
                  .join('')
              : '<div style="font-size:12px;color:#0d8a55;margin-top:6px;">Chưa phát hiện WO hạng mục W quên lên WC (bấm <strong>🔎 Dò sâu WO</strong> để soi từng dòng W trên chi tiết WO).</div>'
          }
        </div>

        <div class="s42-card">
          <strong style="font-size:13px;">🚗 Xe nằm xưởng mở lệnh lâu (≥ ${state.woAgingRedDays} ngày)</strong>
          ${
            agingTop.length > 0
              ? agingTop
                  .map(
                    (a) => `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:#fef2f2;font-size:12px;">
                      <span class="s42-pill red">${a.openDays} ngày</span>
                      <code>${esc(a.workOrderNumber)}</code> (${esc(a.licensePlate)}) • <strong>${esc(a.cvdvFullName)}</strong>
                      <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(a.reasonLabel)}</div>
                    </div>`
                  )
                  .join('')
              : `<div style="font-size:12px;color:#0d8a55;margin-top:6px;">Không có WO mở quá ${state.woAgingRedDays} ngày.</div>`
          }
        </div>

        <div class="s42-card">
          <strong style="font-size:13px;">📦 Đơn phụ tùng Thường / VOR / Urgent VOR cần xử lý</strong>
          ${
            !partsAudit
              ? `<div style="font-size:12px;color:#64748b;margin-top:6px;">Chưa quét Phụ tùng trong phiên này. <button class="s42-btn" data-jump-tab="parts" type="button" style="padding:3px 8px;font-size:11px;margin-left:4px;">Mở tab Phụ tùng</button></div>`
              : partsTop.length > 0
              ? partsTop
                  .map(
                    (p) => `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:#fef2f2;font-size:12px;">
                      <span class="s42-pill red">${esc(p.orderTypeLabel)}</span>
                      <code>${esc(p.orderNumber)}</code> ${p.licensePlate ? `(${esc(p.licensePlate)})` : ''}
                      <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(p.topIssue)}</div>
                    </div>`
                  )
                  .join('')
              : '<div style="font-size:12px;color:#0d8a55;margin-top:6px;">Các đơn phụ tùng đang đúng tiến độ.</div>'
          }
        </div>
      </div>
    `;
  }

  function renderPartsTab() {
    const scan = state.partsScan;
    const audit = scan?.audit || null;
    const disc = scan?.discovery || null;
    const allItems = audit?.items || [];
    const filtered =
      state.partsFilterType === 'ALL'
        ? allItems
        : allItems.filter((x) => x.orderType === state.partsFilterType);

    const kpiHtml = audit
      ? `<div class="s42-kpi-grid">
          <div class="s42-kpi"><div class="s42-kpi-label">Tổng đơn PT đọc được</div><div class="s42-kpi-val">${audit.total}</div><div style="font-size:11px;">Urgent VOR: <strong>${audit.byType.URGENT_VOR}</strong> • VOR: <strong>${audit.byType.VOR}</strong> • Thường: <strong>${audit.byType.STOCK}</strong></div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">🔴 Sai loại / Trùng / Còn tồn</div><div class="s42-kpi-val" style="color:#c62828;">${audit.counts.wrongTypeOrDup}</div><div style="font-size:11px;">PT-01 • PT-02 • PT-03</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">⏳ Quá ETA / Backorder</div><div class="s42-kpi-val" style="color:#c2410c;">${audit.counts.backorderOrOverdue}</div><div style="font-size:11px;">Cần hối kho VF &amp; báo khách</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">📦 Đã về kho chưa lắp</div><div class="s42-kpi-val" style="color:#1464f4;">${audit.counts.receivedUninstalled}</div><div style="font-size:11px;">Nhắc CVDV hẹn khách</div></div>
        </div>`
      : '';

    const zaloPartsHtml = audit?.zaloForPartsTeam
      ? `<div class="s42-card" style="background:#fef2f2;border-color:#fecaca;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
            <strong style="font-size:13px;color:#991b1b;">💬 Tin nhắn Zalo nhắc Bộ phận Phụ tùng</strong>
            <button class="s42-btn primary s42-copy-inline" data-ta="s42-parts-team-zalo" type="button">📋 Copy nhắn Phụ tùng</button>
          </div>
          <textarea id="s42-parts-team-zalo" class="s42-zalo-box" rows="5">${esc(audit.zaloForPartsTeam)}</textarea>
        </div>`
      : '';

    const zaloCvdvHtml =
      audit?.zaloByCvdv && audit.zaloByCvdv.length > 0
        ? `<div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:8px;">💬 Tin nhắn nhắc từng CVDV (hàng đã về kho / hàng trễ ETA báo khách)</strong>
            ${audit.zaloByCvdv
              .map(
                (g, i) => `<div style="margin-bottom:10px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <span><strong>${esc(g.cvdvFullName)}</strong> (${g.count} xe)</span>
                    <button class="s42-btn s42-copy-inline" data-ta="s42-parts-cvdv-${i}" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
                  </div>
                  <textarea id="s42-parts-cvdv-${i}" class="s42-zalo-box" rows="3">${esc(g.zaloMessage)}</textarea>
                </div>`
              )
              .join('')}
          </div>`
        : '';

    const tableHtml = audit
      ? `<div class="s42-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <strong>📋 Danh sách đơn Đặt hàng Phụ tùng (${filtered.length})</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${['ALL', 'URGENT_VOR', 'VOR', 'STOCK']
                .map(
                  (t) =>
                    `<button class="s42-btn s42-parts-filter ${state.partsFilterType === t ? 'primary' : ''}" data-pt="${t}" type="button" style="padding:4px 9px;font-size:11.5px;">${t === 'ALL' ? 'Tất cả' : t === 'URGENT_VOR' ? 'Urgent VOR' : t === 'VOR' ? 'VOR' : 'Đơn thường'}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead><tr><th>Mã đơn hàng</th><th>Loại đơn</th><th>ETA / SL</th><th>WO / Xe</th><th>CVDV / Người đặt</th><th>Phụ tùng</th><th>Cảnh báo &amp; Cần xử lý</th></tr></thead>
              <tbody>
                ${
                  filtered
                    .map((ord) => {
                      const typeCls = ord.orderType === 'URGENT_VOR' ? 'red' : ord.orderType === 'VOR' ? 'yellow' : 'blue';
                      const fHtml =
                        ord.findings.length > 0
                          ? ord.findings
                              .map(
                                (f) =>
                                  `<div style="margin-bottom:3px;"><span class="s42-pill ${f.severity === SEVERITY.RED ? 'red' : 'yellow'}">${esc(f.ruleId)}</span> ${esc(f.message)}</div>`
                              )
                              .join('')
                          : `<span style="color:#0d8a55;">${esc(ord.topIssue || 'Đúng quy chuẩn')}</span>`;
                      const partTxt =
                        ord.items
                          .slice(0, 2)
                          .map((i) => `${i.partCode || ''} ${i.partName || ''}`.trim())
                          .join('; ') || (ord.totalOrderQuantity ? `${ord.totalOrderQuantity} món` : '--');
                      const etaStr = ord.etaDate ? formatDateTimeVi(ord.etaDate).split(' ')[0] : '--';
                      const statusNote = ord.statusIsNumericCode ? `TT #${ord.rawStatus}` : (ord.rawStatus || ord.statusGroup);
                      const personHtml = ord.cvdvFullName
                        ? `<strong>${esc(ord.cvdvFullName)}</strong><div style="font-size:10.5px;color:#64748b;">Đặt: ${esc(ord.orderCreatorName || '--')}</div>`
                        : `<span style="color:#475569;">Đặt: ${esc(ord.orderCreatorName || '--')}</span>`;
                      return `<tr>
                        <td><strong><code>${esc(ord.orderNumber)}</code></strong><div style="font-size:10.5px;color:#64748b;">${esc(statusNote)}</div></td>
                        <td><span class="s42-pill ${typeCls}">${esc(ord.orderTypeLabel)}</span></td>
                        <td style="font-size:11.5px;">${esc(etaStr)}${ord.totalOrderQuantity ? `<div style="color:#64748b;">SL: ${ord.totalOrderQuantity}</div>` : ''}</td>
                        <td>${ord.workOrderNumber ? `<code>${esc(ord.workOrderNumber)}</code>` : '--'}<div style="font-size:11px;color:#64748b;">${esc(ord.licensePlate || ord.vin || '')}</div></td>
                        <td style="font-size:11.5px;">${personHtml}</td>
                        <td style="font-size:11.5px;">${esc(partTxt)}</td>
                        <td style="min-width:220px;">${fHtml}</td>
                      </tr>`;
                    })
                    .join('') || '<tr><td colspan="7">Không có đơn nào thuộc bộ lọc này.</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>`
      : '';

    const diagNotice =
      disc && !disc.winningOrderEndpoint
        ? `<div class="s42-card" style="background:#fffbeb;border-color:#fde68a;">
            <strong style="color:#92400e;">💡 Chưa bắt được API Đặt hàng Phụ tùng trên trang DMS hiện tại</strong>
            <div style="font-size:12px;color:#78350f;margin-top:4px;line-height:1.5;">
              1. Trên DMS, anh bấm mở menu <strong>Phụ tùng → Đặt hàng phụ tùng</strong> để trình duyệt tải danh sách đơn.<br/>
              2. Bấm lại nút <strong>🔍 Dò &amp; Quét Phụ tùng</strong> ngay bên trên (app sẽ tự đọc đúng đường dẫn API DMS đang gọi, CHỈ ĐỌC GET).<br/>
              3. Hoặc bấm <strong>📋 Copy chẩn đoán API Phụ tùng</strong> gửi lại em để em khóa cứng endpoint chuẩn 100% cho S42001.
            </div>
            ${
              disc.observedDmsApiPaths && disc.observedDmsApiPaths.length > 0
                ? `<div style="font-size:11px;color:#475569;margin-top:6px;">Các API DMS quan sát được trong phiên: <code>${esc(disc.observedDmsApiPaths.slice(0, 12).join(', '))}</code></div>`
                : ''
            }
          </div>`
        : '';

    return `
      <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong style="font-size:14px;">📦 Kiểm soát Đặt hàng Phụ tùng (Đơn thường • VOR • Urgent VOR • Tồn kho)</strong>
            <div style="font-size:12px;color:#475569;margin-top:2px;">
              Soi sai loại VOR/Urgent VOR (PT-01), đặt trùng mã (PT-02), kho còn tồn (PT-03), trễ cut-off ${esc(state.partsCutoffVor)}/${esc(state.partsCutoffUrgentVor)} (PT-04), quá ETA/Backorder (PT-05), hàng về kho chưa lắp (PT-06).
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="s42-btn primary" id="s42-btn-scan-parts" type="button">🔍 Dò &amp; Quét Phụ tùng</button>
            <button class="s42-btn" id="s42-btn-copy-parts-diag" type="button" ${state.lastPartsDiagJson ? '' : 'disabled'}>📋 Copy chẩn đoán API PT</button>
          </div>
        </div>
        ${
          disc?.winningOrderEndpoint
            ? `<div style="font-size:11.5px;color:#0d8a55;margin-top:6px;">✅ Đang đọc API đơn hàng: <code>${esc(disc.winningOrderEndpoint)}</code>${disc.winningInventoryEndpoint ? ` • Tồn kho: <code>${esc(disc.winningInventoryEndpoint)}</code>` : ''}</div>`
            : ''
        }
      </div>
      ${diagNotice}
      ${kpiHtml}
      ${zaloPartsHtml}
      ${zaloCvdvHtml}
      ${tableHtml}
    `;
  }

  function renderVehiclesTab() {
    const vs = state.vehScan;
    const disc = vs?.discovery || null;
    const analysis = vs?.analysis || null;
    const summary = analysis?.summary || {
      totalAll: 0,
      inStockCount: 0,
      onOrderCount: 0,
      reservedCount: 0,
      modelCount: 0,
      receivableCount: 0,
      totalReceivableVnd: 0,
      totalPaidVnd: 0,
      totalOutstandingVnd: 0,
    };

    const fmtDate = (iso) => {
      if (!iso) return '--';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '--';
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    };

    const activeEps = [
      disc?.winningInventoryEndpoint ? `Tồn kho: <code>${esc(disc.winningInventoryEndpoint)}</code>` : '',
      disc?.winningOrderEndpoint ? `Đặt xe: <code>${esc(disc.winningOrderEndpoint)}</code>` : '',
      disc?.winningSalesInvoiceEndpoint ? `Xuất HĐ/Bán: <code>${esc(disc.winningSalesInvoiceEndpoint)}</code>` : '',
      disc?.winningReceivableEndpoint ? `Công nợ: <code>${esc(disc.winningReceivableEndpoint)}</code>` : '',
    ].filter(Boolean);

    const ms = analysis?.monthlySales || {
      monthKey: state.vehSalesMonth,
      monthLabel: state.vehSalesMonth,
      soldTotalCount: 0,
      invoicedCount: 0,
      deliveredCount: 0,
      soldTodayCount: 0,
      allMonthsSoldCount: 0,
      totalRevenueVnd: 0,
      byModel: [],
      bySalesStaff: [],
      list: [],
      zaloMessage: '',
      tsvText: '',
    };

    let noticeHtml = '';
    if (vs?.sessionExpired) {
      noticeHtml = `<div class="s42-card" style="background:#fef2f2;border-color:#dc2626;font-size:12.5px;">⚠️ Phiên đăng nhập DMS hết hạn (HTTP 401). Anh tải lại trang DMS rồi bấm <strong>🔄 Quét Kho xe mới</strong> lại nha.</div>`;
    } else if (vs?.rateLimited) {
      noticeHtml = `<div class="s42-card" style="background:#fffbeb;border-color:#f59e0b;font-size:12.5px;">⚠️ DMS có tạm giới hạn tốc độ (HTTP 429) — bảng bên dưới vẫn giữ phần dữ liệu đã đọc được. Chờ 15–20 giây rồi quét lại nếu cần.</div>`;
    } else if (
      vs &&
      (!analysis || (!disc?.winningInventoryEndpoint && !disc?.winningOrderEndpoint && !disc?.winningSalesInvoiceEndpoint))
    ) {
      const curPath = disc?.diagnosticJson?.currentPagePath || window.location.pathname || '';
      const isAftersalesPage = /aftersales/i.test(curPath);
      noticeHtml = `
        <div class="s42-card" style="background:#fffbeb;border-color:#f59e0b;font-size:12.5px;">
          <strong>🔎 Chưa bắt được API Kho xe mới / Xuất hóa đơn / Xe đang đặt trên trang hiện tại</strong>
          <div style="margin-top:4px;color:#475569;line-height:1.5;">
            Trang DMS đang đứng: <code>${esc(curPath || '/')}</code>${isAftersalesPage ? ' <strong style="color:#b91c1c;">(đang ở mục Hậu mãi, chưa vào mục Kinh doanh!)</strong>' : ''}<br/>
            1. Anh mở đúng menu <strong>Kinh doanh / Bán hàng → Hóa đơn / Hợp đồng / Giao xe</strong> hoặc <strong>Đơn đặt hàng ô tô / Tồn kho xe mới</strong> trên DMS, chờ bảng danh sách hiện ra.<br/>
            2. Đứng ngay tại trang đó, mở Trợ lý rồi bấm <strong>🔄 Quét Kho xe &amp; Xuất bán</strong>.<br/>
            3. Nếu bảng vẫn chưa đủ, bấm <strong>🛠️ Copy chẩn đoán API Xe mới</strong> (đã ẩn sạch PII) gửi em để em map chuẩn 100% tên API thật nha!
          </div>
        </div>
      `;
    } else if (vs && analysis && !disc?.winningSalesInvoiceEndpoint && ms.allMonthsSoldCount === 0) {
      noticeHtml = `
        <div class="s42-card" style="background:#eff6ff;border-color:#93c5fd;font-size:12px;color:#1e3a8a;">
          ℹ️ Để hiện số liệu <strong>Xuất hóa đơn / Xuất bán xe trong tháng</strong>, anh mở thêm màn hình <strong>Hóa đơn bán xe / Hợp đồng / Giao xe</strong> bên Kinh doanh chờ bảng tải ra, rồi bấm <strong>🔄 Quét lại</strong> (hoặc bấm <strong>🛠️ Copy chẩn đoán API Xe mới</strong> gửi em map thẳng đường dẫn API nhé!).
        </div>
      `;
    }

    const kpiHtml = analysis
      ? `
        <div class="s42-kpi-grid">
          <div class="s42-kpi" style="border-left:4px solid #059669;background:#f0fdf4;">
            <div class="s42-kpi-label">🧾 Xuất bán ${esc(ms.monthLabel)}</div>
            <div class="s42-kpi-val" style="color:#047857;">${ms.soldTotalCount} <span style="font-size:13px;color:#64748b;">xe</span></div>
            <div style="font-size:12px;font-weight:700;color:#065f46;">${ms.totalRevenueVnd > 0 ? `💰 ${esc(vehFmtVndShort(ms.totalRevenueVnd))}` : `HĐ: ${ms.invoicedCount} • Giao: ${ms.deliveredCount}`}</div>
            <div style="font-size:11px;color:#334155;">HĐ: <strong>${ms.invoicedCount}</strong> • Giao: <strong>${ms.deliveredCount}</strong> • Hôm nay: <strong>${ms.soldTodayCount}</strong></div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #1464f4;">
            <div class="s42-kpi-label">🚗 Tổng xe mới &amp; đang đặt</div>
            <div class="s42-kpi-val" style="color:#1464f4;">${summary.totalAll} <span style="font-size:13px;color:#64748b;">xe</span></div>
            <div style="font-size:12px;font-weight:700;color:#0f172a;">💰 ${summary.totalValueVnd > 0 ? esc(vehFmtVndShort(summary.totalValueVnd)) : 'Chưa có giá từ API'}</div>
            <div style="font-size:11px;color:#475569;">Số dòng xe: <strong>${summary.modelCount}</strong>${summary.totalValueVnd > 0 ? ` • ${fmtVnd(summary.totalValueVnd)}` : ''}</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #0d8a55;">
            <div class="s42-kpi-label">🏢 Sẵn tại kho / Showroom</div>
            <div class="s42-kpi-val" style="color:#0d8a55;">${summary.inStockCount} <span style="font-size:13px;color:#64748b;">xe</span></div>
            <div style="font-size:12px;font-weight:700;color:#0d8a55;">${summary.inStockValueVnd > 0 ? `💰 ${esc(vehFmtVndShort(summary.inStockValueVnd))}` : 'Sẵn sàng giao ngay'}</div>
            <div style="font-size:11px;color:#475569;">${summary.inStockValueVnd > 0 ? fmtVnd(summary.inStockValueVnd) : 'Tồn kho thực tế'}</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #d97706;">
            <div class="s42-kpi-label">🚚 Xe đang đặt / Chờ về</div>
            <div class="s42-kpi-val" style="color:#b45309;">${summary.onOrderCount} <span style="font-size:13px;color:#64748b;">xe</span></div>
            <div style="font-size:12px;font-weight:700;color:#b45309;">${summary.onOrderValueVnd > 0 ? `💰 ${esc(vehFmtVndShort(summary.onOrderValueVnd))}` : `${analysis.onOrderList.length} dòng/đơn đặt`}</div>
            <div style="font-size:11px;color:#475569;">${analysis.onOrderList.length} dòng/đơn${summary.onOrderValueVnd > 0 ? ` • ${fmtVnd(summary.onOrderValueVnd)}` : ''}</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #7c3aed;">
            <div class="s42-kpi-label">🔵 Giữ chỗ &amp; Công nợ</div>
            <div class="s42-kpi-val" style="color:#6d28d9;">${summary.reservedCount} <span style="font-size:13px;color:#64748b;">xe</span></div>
            <div style="font-size:12px;font-weight:700;color:#c62828;">${summary.totalOutstandingVnd > 0 ? `Còn nợ: ${esc(vehFmtVndShort(summary.totalOutstandingVnd))}` : summary.reservedValueVnd > 0 ? `💰 ${esc(vehFmtVndShort(summary.reservedValueVnd))}` : `Công nợ: ${summary.receivableCount} dòng`}</div>
            <div style="font-size:11px;color:#475569;">Đối chiếu công nợ: <strong>${summary.receivableCount}</strong> dòng</div>
          </div>
        </div>
        ${
          summary.totalWholesaleVnd > 0 || summary.totalRetailVnd > 0
            ? `<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;margin-bottom:10px;color:#334155;">
                ${summary.totalWholesaleVnd > 0 ? `<span>🏷️ Tổng giá nhập đại lý: <strong style="color:#1464f4;">${fmtVnd(summary.totalWholesaleVnd)}</strong> (${esc(vehFmtVndShort(summary.totalWholesaleVnd))})</span>` : ''}
                ${summary.totalRetailVnd > 0 ? `<span>💎 Tổng giá niêm yết: <strong style="color:#0d8a55;">${fmtVnd(summary.totalRetailVnd)}</strong> (${esc(vehFmtVndShort(summary.totalRetailVnd))})</span>` : ''}
              </div>`
            : ''
        }
      `
      : '';

    let bodyContent = '';
    if (analysis) {
      const subTabs = [
        { id: 'sold_month', label: `🧾 Xuất bán ${ms.monthLabel} (${ms.soldTotalCount})` },
        { id: 'models', label: `📊 Theo dòng xe (${analysis.byModel.length})` },
        { id: 'on_order', label: `🚚 Xe đang đặt (${summary.onOrderCount})` },
        { id: 'in_stock', label: `🏢 Sẵn tại kho (${summary.inStockCount})` },
        { id: 'receivable', label: `💳 Công nợ đối chiếu (${summary.receivableCount})` },
      ];

      const modelOptions = ['ALL', ...analysis.byModel.map((m) => m.model)];
      const q = String(state.vehSearchQuery || '').trim().toLowerCase();
      const filterRow = (item) => {
        if (state.vehModelFilter !== 'ALL' && item.model !== state.vehModelFilter) return false;
        if (q) {
          const hay = `${item.model} ${item.color} ${item.vin} ${item.orderNumber} ${item.statusLabel} ${item.warehouse}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      };

      const filterBarHtml =
        state.vehSubTab === 'on_order' || state.vehSubTab === 'in_stock'
          ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
              <select id="s42-veh-model-filter" class="s42-input" style="padding:5px 8px;font-size:12px;">
                ${modelOptions
                  .map(
                    (m) =>
                      `<option value="${esc(m)}" ${state.vehModelFilter === m ? 'selected' : ''}>${m === 'ALL' ? 'Tất cả dòng xe' : esc(m)}</option>`
                  )
                  .join('')}
              </select>
              <input id="s42-veh-search" class="s42-input" type="text" value="${esc(state.vehSearchQuery)}" placeholder="Tìm VIN, mã đơn, màu xe..." style="padding:5px 8px;font-size:12px;min-width:160px;flex:1;" />
              ${
                state.vehModelFilter !== 'ALL' || q
                  ? `<button id="s42-veh-clear-filter" class="s42-btn" type="button" style="padding:4px 8px;font-size:11.5px;">✕ Bỏ lọc</button>`
                  : ''
              }
            </div>
          `
          : '';

      let subHtml = '';
      if (state.vehSubTab === 'sold_month') {
        const monthChoices = [];
        const baseNow = new Date();
        for (let i = 0; i < 6; i += 1) {
          const dt = new Date(baseNow.getFullYear(), baseNow.getMonth() - i, 1);
          const mk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          monthChoices.push({ key: mk, label: `Tháng ${dt.getMonth() + 1}/${dt.getFullYear()}` });
        }
        if (!monthChoices.some((m) => m.key === state.vehSalesMonth)) {
          monthChoices.unshift({ key: state.vehSalesMonth, label: ms.monthLabel });
        }

        const soldFiltered = (ms.list || []).filter((x) => {
          if (state.vehSoldFilter === 'INVOICED' && !x.isInvoiced) return false;
          if (state.vehSoldFilter === 'DELIVERED' && !x.isDelivered) return false;
          if (q) {
            const hay = `${x.model} ${x.color} ${x.vin} ${x.invoiceNumber} ${x.contractNumber} ${x.orderNumber} ${x.salesStaffFullName} ${x.statusLabel}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        const soldFilteredQty = soldFiltered.reduce((sum, x) => sum + (x.quantity || 1), 0);
        const soldFilteredRev = soldFiltered.reduce((sum, x) => sum + (x.amount || 0), 0);

        subHtml = `
          <div class="s42-card" style="border-color:#6ee7b7;background:#f0fdf4;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <strong style="font-size:13px;color:#065f46;">🧾 Kiểm tra Xuất hóa đơn &amp; Xuất bán xe — ${esc(ms.monthLabel)}</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <select id="s42-veh-sales-month" class="s42-input" style="padding:4px 8px;font-size:12px;">
                  ${monthChoices
                    .map((mc) => `<option value="${esc(mc.key)}" ${state.vehSalesMonth === mc.key ? 'selected' : ''}>${esc(mc.label)}</option>`)
                    .join('')}
                </select>
                <button class="s42-btn" id="s42-btn-copy-veh-sold-tsv" type="button" style="padding:4px 8px;font-size:12px;">📋 Copy TSV xuất bán</button>
              </div>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px;color:#0f172a;">
              <span>Tổng tháng: <strong style="color:#047857;">${ms.soldTotalCount} xe</strong></span>
              <span>Xuất hóa đơn: <strong style="color:#1464f4;">${ms.invoicedCount} xe</strong></span>
              <span>Đã giao / Xuất bán: <strong style="color:#0d8a55;">${ms.deliveredCount} xe</strong></span>
              <span>Hôm nay: <strong style="color:#d97706;">${ms.soldTodayCount} xe</strong></span>
              ${ms.totalRevenueVnd > 0 ? `<span>Doanh thu tháng: <strong style="color:#047857;">${fmtVnd(ms.totalRevenueVnd)}</strong> (${esc(vehFmtVndShort(ms.totalRevenueVnd))})</span>` : ''}
            </div>
          </div>

          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:6px;">📊 Xuất hóa đơn / Xuất bán ${esc(ms.monthLabel)} theo từng Dòng xe</strong>
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>Dòng xe</th>
                    <th style="text-align:right;">Xuất HĐ</th>
                    <th style="text-align:right;">Đã giao / Bán</th>
                    <th style="text-align:right;">Tổng xe</th>
                    <th style="text-align:right;">Tổng doanh thu</th>
                    <th style="text-align:right;">Đơn giá TB</th>
                    <th>Màu sắc</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    (ms.byModel || [])
                      .map(
                        (m) => `<tr>
                          <td><strong>${esc(m.model)}</strong></td>
                          <td style="text-align:right;color:#1464f4;font-weight:700;">${m.invoicedCount}</td>
                          <td style="text-align:right;color:#0d8a55;font-weight:700;">${m.deliveredCount}</td>
                          <td style="text-align:right;"><span class="s42-pill green">${m.soldCount}</span></td>
                          <td style="text-align:right;font-weight:700;white-space:nowrap;">${m.revenueVnd > 0 ? `${fmtVnd(m.revenueVnd)}<div style="font-size:10.5px;color:#047857;">${esc(vehFmtVndShort(m.revenueVnd))}</div>` : '<span style="color:#94a3b8;">--</span>'}</td>
                          <td style="text-align:right;font-size:11.5px;white-space:nowrap;">${m.avgPriceVnd > 0 ? fmtVnd(m.avgPriceVnd) : '<span style="color:#94a3b8;">--</span>'}</td>
                          <td style="font-size:11.5px;">${esc(m.colorsText)}</td>
                        </tr>`
                      )
                      .join('') || `<tr><td colspan="7">Chưa có dữ liệu xe xuất hóa đơn / xuất bán trong ${esc(ms.monthLabel)}.</td></tr>`
                  }
                  ${
                    (ms.byModel || []).length > 0
                      ? `<tr style="background:#f1f5f9;font-weight:700;">
                          <td>TỔNG CỘNG</td>
                          <td style="text-align:right;color:#1464f4;">${ms.invoicedCount}</td>
                          <td style="text-align:right;color:#0d8a55;">${ms.deliveredCount}</td>
                          <td style="text-align:right;">${ms.soldTotalCount}</td>
                          <td style="text-align:right;color:#047857;white-space:nowrap;">${ms.totalRevenueVnd > 0 ? `${fmtVnd(ms.totalRevenueVnd)}<div style="font-size:10.5px;">${esc(vehFmtVndShort(ms.totalRevenueVnd))}</div>` : '--'}</td>
                          <td></td>
                          <td></td>
                        </tr>`
                      : ''
                  }
                </tbody>
              </table>
            </div>
          </div>

          ${
            (ms.bySalesStaff || []).length > 0
              ? `<div class="s42-card">
                  <strong style="font-size:13px;display:block;margin-bottom:6px;">👤 Theo TVBH / Nhân sự bán hàng (${esc(ms.monthLabel)})</strong>
                  <div class="s42-table-wrap">
                    <table class="s42-table">
                      <thead>
                        <tr>
                          <th>Họ tên đầy đủ</th>
                          <th style="text-align:right;">Xuất HĐ</th>
                          <th style="text-align:right;">Đã giao / Bán</th>
                          <th style="text-align:right;">Tổng xe</th>
                          <th style="text-align:right;">Doanh thu</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${ms.bySalesStaff
                          .map(
                            (st) => `<tr>
                              <td><strong>${esc(st.staffFullName)}</strong></td>
                              <td style="text-align:right;color:#1464f4;">${st.invoicedCount}</td>
                              <td style="text-align:right;color:#0d8a55;">${st.deliveredCount}</td>
                              <td style="text-align:right;"><span class="s42-pill green">${st.soldCount}</span></td>
                              <td style="text-align:right;font-weight:700;white-space:nowrap;">${st.revenueVnd > 0 ? fmtVnd(st.revenueVnd) : '--'}</td>
                            </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                </div>`
              : ''
          }

          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:6px;">
              📋 Chi tiết xe xuất hóa đơn / xuất bán ${esc(ms.monthLabel)} (${soldFilteredQty} xe${soldFilteredRev > 0 ? ` • 💰 ${esc(vehFmtVndShort(soldFilteredRev))}` : ''})
            </strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <button class="s42-btn s42-veh-sold-filter ${state.vehSoldFilter === 'ALL' ? 'primary' : ''}" data-sfilter="ALL" type="button" style="font-size:12px;padding:4px 9px;">Tất cả (${ms.soldTotalCount})</button>
              <button class="s42-btn s42-veh-sold-filter ${state.vehSoldFilter === 'INVOICED' ? 'primary' : ''}" data-sfilter="INVOICED" type="button" style="font-size:12px;padding:4px 9px;">🧾 Đã xuất HĐ (${ms.invoicedCount})</button>
              <button class="s42-btn s42-veh-sold-filter ${state.vehSoldFilter === 'DELIVERED' ? 'primary' : ''}" data-sfilter="DELIVERED" type="button" style="font-size:12px;padding:4px 9px;">🤝 Đã giao / Xuất bán (${ms.deliveredCount})</button>
              <input id="s42-veh-search" class="s42-input" type="text" value="${esc(state.vehSearchQuery)}" placeholder="Tìm VIN, số HĐ, dòng xe, TVBH..." style="padding:4px 8px;font-size:12px;min-width:160px;flex:1;" />
            </div>
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>Ngày HĐ / Giao</th>
                    <th>Số HĐ / Hợp đồng</th>
                    <th>VIN &amp; Dòng xe</th>
                    <th>Trạng thái</th>
                    <th>TVBH</th>
                    <th style="text-align:right;">Số tiền (VNĐ)</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    soldFiltered
                      .map(
                        (x) => `<tr>
                          <td style="font-size:11.5px;white-space:nowrap;">
                            ${x.invoiceDate ? `<div>HĐ: <strong>${fmtDate(x.invoiceDate)}</strong></div>` : ''}
                            ${x.deliveryDate ? `<div style="color:#0d8a55;">Giao: ${fmtDate(x.deliveryDate)}</div>` : ''}
                            ${!x.invoiceDate && !x.deliveryDate ? fmtDate(x.saleEventDate) : ''}
                          </td>
                          <td style="font-size:11.5px;">
                            ${x.invoiceNumber ? `<code>${esc(x.invoiceNumber)}</code>` : ''}
                            ${x.contractNumber || x.orderNumber ? `<div style="font-size:10.5px;color:#64748b;">${esc(x.contractNumber || x.orderNumber)}</div>` : !x.invoiceNumber ? '--' : ''}
                          </td>
                          <td>
                            <strong>${esc(x.model)}</strong> <span style="font-size:11px;color:#475569;">(${esc(x.color)})</span>
                            ${x.vin ? `<div style="font-size:10.5px;color:#64748b;"><code>${esc(x.vin)}</code></div>` : ''}
                          </td>
                          <td>
                            ${x.isInvoiced ? `<span class="s42-pill blue">🧾 Xuất HĐ</span> ` : ''}
                            ${x.isDelivered ? `<span class="s42-pill green">🤝 Đã giao</span>` : !x.isInvoiced ? `<span class="s42-pill green">${esc(x.statusLabel)}</span>` : ''}
                          </td>
                          <td style="font-size:11.5px;">${esc(x.salesStaffFullName || '--')}</td>
                          <td style="text-align:right;font-size:11.5px;white-space:nowrap;">
                            ${x.amount > 0 ? `<strong style="color:#047857;">${fmtVnd(x.amount)}</strong>` : '<span style="color:#94a3b8;">--</span>'}
                          </td>
                        </tr>`
                      )
                      .join('') || `<tr><td colspan="6">Không có xe xuất hóa đơn / xuất bán khớp bộ lọc trong ${esc(ms.monthLabel)}.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="s42-card" style="background:#f8fafc;border-color:#6ee7b7;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
              <strong style="font-size:13px;">💬 Báo cáo nhanh Xuất HĐ &amp; Xuất bán ${esc(ms.monthLabel)} (gửi Zalo)</strong>
              <button class="s42-btn primary s42-copy-inline" data-ta="s42-veh-sold-zalo" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
            </div>
            <textarea id="s42-veh-sold-zalo" class="s42-zalo-box" rows="6">${esc(ms.zaloMessage)}</textarea>
          </div>
        `;
      } else if (state.vehSubTab === 'models') {
        subHtml = `
          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:4px;">📊 Tổng hợp Số lượng &amp; Số tiền theo từng Dòng xe</strong>
            <div style="font-size:11.5px;color:#64748b;margin-bottom:6px;">💡 Bấm trực tiếp vào tên dòng xe để xem chi tiết từng chiếc &amp; đơn giá bên trong.</div>
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>Dòng xe</th>
                    <th style="text-align:right;">Sẵn kho</th>
                    <th style="text-align:right;">Đang đặt</th>
                    <th style="text-align:right;">Giữ chỗ</th>
                    <th style="text-align:right;">Tổng SL</th>
                    <th style="text-align:right;">Tổng số tiền</th>
                    <th style="text-align:right;">Đơn giá TB</th>
                    <th>Phân bổ màu sắc</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    analysis.byModel
                      .map(
                        (m) => `<tr>
                          <td>
                            <button class="s42-veh-pick-model" data-model="${esc(m.model)}" data-target="${m.inStock + m.reserved > 0 ? 'in_stock' : 'on_order'}" type="button" style="background:none;border:none;padding:0;color:#1464f4;font-weight:700;cursor:pointer;text-align:left;text-decoration:underline;">
                              ${esc(m.model)}
                            </button>
                          </td>
                          <td style="text-align:right;color:#0d8a55;font-weight:700;">${m.inStock}</td>
                          <td style="text-align:right;color:#b45309;font-weight:700;">${m.onOrder}</td>
                          <td style="text-align:right;color:#6d28d9;">${m.reserved}</td>
                          <td style="text-align:right;"><span class="s42-pill blue">${m.total}</span></td>
                          <td style="text-align:right;font-weight:700;color:#0f172a;white-space:nowrap;">
                            ${m.totalValueVnd > 0 ? `${fmtVnd(m.totalValueVnd)}<div style="font-size:10.5px;color:#1464f4;font-weight:600;">${esc(vehFmtVndShort(m.totalValueVnd))}</div>` : '<span style="color:#94a3b8;">--</span>'}
                          </td>
                          <td style="text-align:right;font-size:11.5px;white-space:nowrap;">
                            ${m.avgUnitPriceVnd > 0 ? fmtVnd(m.avgUnitPriceVnd) : '<span style="color:#94a3b8;">--</span>'}
                          </td>
                          <td style="font-size:11.5px;">${esc(m.colorsText)}</td>
                        </tr>`
                      )
                      .join('') || '<tr><td colspan="8">Chưa có dữ liệu dòng xe.</td></tr>'
                  }
                  <tr style="background:#f1f5f9;font-weight:700;">
                    <td>TỔNG CỘNG</td>
                    <td style="text-align:right;color:#0d8a55;">${summary.inStockCount}</td>
                    <td style="text-align:right;color:#b45309;">${summary.onOrderCount}</td>
                    <td style="text-align:right;color:#6d28d9;">${summary.reservedCount}</td>
                    <td style="text-align:right;">${summary.totalAll}</td>
                    <td style="text-align:right;color:#1464f4;white-space:nowrap;">${summary.totalValueVnd > 0 ? `${fmtVnd(summary.totalValueVnd)}<div style="font-size:10.5px;">${esc(vehFmtVndShort(summary.totalValueVnd))}</div>` : '--'}</td>
                    <td></td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (state.vehSubTab === 'on_order') {
        const list = analysis.onOrderList.filter(filterRow);
        const filteredQty = list.reduce((s, x) => s + x.quantity, 0);
        const filteredMoney = list.reduce((s, x) => s + (x.amount || 0), 0);
        subHtml = `
          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:6px;">
              🚚 Danh sách xe đang đặt / chờ phân bổ / đang về (${filteredQty} xe${filteredMoney > 0 ? ` • 💰 ${esc(vehFmtVndShort(filteredMoney))} / ${fmtVnd(filteredMoney)}` : ''})
            </strong>
            ${filterBarHtml}
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>Mã đơn / VIN</th>
                    <th>Dòng xe &amp; Màu</th>
                    <th style="text-align:right;">SL</th>
                    <th>Trạng thái</th>
                    <th>Ngày đặt / ETA</th>
                    <th style="text-align:right;">Số tiền (VNĐ)</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    list
                      .map(
                        (o) => `<tr>
                          <td><code>${esc(o.orderNumber || o.vin || '--')}</code>${o.orderNumber && o.vin ? `<div style="font-size:10.5px;color:#64748b;">${esc(o.vin)}</div>` : ''}${o.warehouse ? `<div style="font-size:10.5px;color:#64748b;">${esc(o.warehouse)}</div>` : ''}</td>
                          <td><strong>${esc(o.model)}</strong><div style="font-size:11px;color:#475569;">Màu: ${esc(o.color)}${o.interiorColor ? ` / NT: ${esc(o.interiorColor)}` : ''}</div></td>
                          <td style="text-align:right;"><strong>${o.quantity}</strong></td>
                          <td><span class="s42-pill yellow">${esc(o.statusLabel)}</span></td>
                          <td style="font-size:11.5px;">Đặt: ${fmtDate(o.orderDate)}<div style="color:#0f766e;">ETA: <strong>${fmtDate(o.etaDate)}</strong></div></td>
                          <td style="text-align:right;font-size:11.5px;white-space:nowrap;">
                            ${o.amount > 0 ? `<strong style="color:#1464f4;">${fmtVnd(o.amount)}</strong>` : '<span style="color:#94a3b8;">--</span>'}
                            ${o.quantity > 1 && o.unitPrice > 0 ? `<div style="font-size:10.5px;color:#64748b;">ĐG: ${fmtVnd(o.unitPrice)}</div>` : ''}
                            ${o.wholesaleAmount > 0 && o.retailAmount > 0 && o.wholesaleAmount !== o.retailAmount ? `<div style="font-size:10.5px;color:#0d8a55;">NY: ${esc(vehFmtVndShort(o.retailAmount))}</div>` : ''}
                          </td>
                        </tr>`
                      )
                      .join('') || '<tr><td colspan="6">Không có xe đang đặt khớp bộ lọc.</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (state.vehSubTab === 'in_stock') {
        const list = [...analysis.inStockList, ...analysis.reservedList].filter(filterRow);
        const filteredQty = list.reduce((s, x) => s + x.quantity, 0);
        const filteredMoney = list.reduce((s, x) => s + (x.amount || 0), 0);
        subHtml = `
          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:6px;">
              🏢 Danh sách xe sẵn tại kho &amp; giữ chỗ (${filteredQty} xe${filteredMoney > 0 ? ` • 💰 ${esc(vehFmtVndShort(filteredMoney))} / ${fmtVnd(filteredMoney)}` : ''})
            </strong>
            ${filterBarHtml}
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>VIN / Mã</th>
                    <th>Dòng xe &amp; Màu</th>
                    <th>Trạng thái</th>
                    <th>Kho / Vị trí</th>
                    <th>Tồn kho</th>
                    <th style="text-align:right;">Số tiền (VNĐ)</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    list
                      .map(
                        (v) => `<tr>
                          <td><code>${esc(v.vin || v.orderNumber || '--')}</code></td>
                          <td><strong>${esc(v.model)}</strong><div style="font-size:11px;color:#475569;">${esc(v.color)}${v.interiorColor ? ` / NT: ${esc(v.interiorColor)}` : ''}</div></td>
                          <td><span class="s42-pill ${v.bucket === 'RESERVED' ? 'blue' : 'green'}">${esc(v.statusLabel)}</span></td>
                          <td style="font-size:11.5px;">${esc(v.warehouse || '--')}</td>
                          <td style="font-size:11.5px;">${v.daysInStock !== null ? `${v.daysInStock} ngày` : '--'}</td>
                          <td style="text-align:right;font-size:11.5px;white-space:nowrap;">
                            ${v.amount > 0 ? `<strong style="color:#0d8a55;">${fmtVnd(v.amount)}</strong>` : '<span style="color:#94a3b8;">--</span>'}
                            ${v.wholesaleAmount > 0 && v.retailAmount > 0 && v.wholesaleAmount !== v.retailAmount ? `<div style="font-size:10.5px;color:#64748b;">Nhập: ${esc(vehFmtVndShort(v.wholesaleAmount))}</div>` : ''}
                          </td>
                        </tr>`
                      )
                      .join('') || '<tr><td colspan="6">Không có xe sẵn kho khớp bộ lọc.</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (state.vehSubTab === 'receivable') {
        subHtml = `
          <div class="s42-card">
            <strong style="font-size:13px;display:block;margin-bottom:6px;">💳 Đối chiếu công nợ bán hàng (receivable-reconciliations)</strong>
            <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-bottom:8px;color:#334155;">
              <span>Số dòng: <strong>${summary.receivableCount}</strong></span>
              <span>Tổng tiền: <strong style="color:#1464f4;">${fmtVnd(summary.totalReceivableVnd)}</strong></span>
              <span>Đã thanh toán: <strong style="color:#0d8a55;">${fmtVnd(summary.totalPaidVnd)}</strong></span>
              <span>Còn lại: <strong style="color:#c62828;">${fmtVnd(summary.totalOutstandingVnd)}</strong></span>
            </div>
            <div class="s42-table-wrap">
              <table class="s42-table">
                <thead>
                  <tr>
                    <th>Mã chứng từ / VIN</th>
                    <th>Dòng xe</th>
                    <th>Trạng thái</th>
                    <th style="text-align:right;">Tổng tiền</th>
                    <th style="text-align:right;">Còn lại</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    analysis.receivableList
                      .slice(0, 100)
                      .map(
                        (r) => `<tr>
                          <td><code>${esc(r.orderNumber || r.vin || r.id || '--')}</code>${r.orderNumber && r.vin ? `<div style="font-size:10.5px;color:#64748b;">${esc(r.vin)}</div>` : ''}</td>
                          <td>${esc(r.model)}</td>
                          <td><span class="s42-pill blue">${esc(r.statusLabel)}</span></td>
                          <td style="text-align:right;">${r.amount > 0 ? fmtVnd(r.amount) : '--'}</td>
                          <td style="text-align:right;color:#c62828;font-weight:600;">${r.outstandingAmount > 0 ? fmtVnd(r.outstandingAmount) : '--'}</td>
                          <td style="font-size:11.5px;">${esc(r.note || '--')}</td>
                        </tr>`
                      )
                      .join('') || '<tr><td colspan="6">Chưa có dữ liệu đối chiếu công nợ.</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      bodyContent = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
          ${subTabs
            .map(
              (st) =>
                `<button class="s42-btn s42-veh-subtab ${state.vehSubTab === st.id ? 'primary' : ''}" data-vsub="${st.id}" type="button">${esc(st.label)}</button>`
            )
            .join('')}
        </div>
        ${subHtml}
        <div class="s42-card" style="background:#f8fafc;border-color:#93c5fd;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
            <strong style="font-size:13px;">💬 Báo cáo nhanh Tồn kho xe mới &amp; Xe đang đặt (gửi Zalo)</strong>
            <button class="s42-btn primary s42-copy-inline" data-ta="s42-veh-zalo" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
          </div>
          <textarea id="s42-veh-zalo" class="s42-zalo-box" rows="7">${esc(analysis.zaloMessage)}</textarea>
        </div>
      `;
    }

    return `
      <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
        <strong style="font-size:13.5px;display:block;margin-bottom:4px;">🚗 Bán xe mới: Xuất hóa đơn / Xuất bán tháng, Tồn kho, Dòng xe &amp; Xe đang đặt</strong>
        <div style="font-size:12px;color:#475569;margin-bottom:8px;">
          Hỗ trợ kiểm tra số xe xuất hóa đơn / xuất bán trong tháng, tổng tồn kho, xe đang đặt &amp; công nợ bán hàng trên DMS (100% CHỈ ĐỌC GET).
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button class="s42-btn primary" id="s42-btn-scan-vehicles" type="button" ${state.isScanningVehicles ? 'disabled' : ''}>🔄 Quét Kho xe &amp; Xuất bán</button>
          <button class="s42-btn" id="s42-btn-copy-veh-tsv" type="button" ${analysis ? '' : 'disabled'}>📋 Copy bảng (TSV)</button>
          <button class="s42-btn" id="s42-btn-export-veh-xlsx" type="button" ${analysis ? '' : 'disabled'}>📥 Xuất Excel</button>
          <button class="s42-btn" id="s42-btn-copy-veh-diag" type="button" ${state.lastVehDiagJson ? '' : 'disabled'}>🛠️ Copy chẩn đoán API Xe mới</button>
        </div>
        ${
          activeEps.length > 0
            ? `<div style="font-size:11.5px;color:#0d8a55;margin-top:6px;">✅ API đang đọc: ${activeEps.join(' • ')}</div>`
            : ''
        }
        <details style="margin-top:8px;font-size:12px;">
          <summary style="cursor:pointer;color:#475569;">⚙️ Tùy chỉnh đường dẫn API Bán hàng / Kho xe (nếu muốn nhập tay)</summary>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-top:6px;">
            <div>
              <label style="display:block;font-size:11px;font-weight:700;">Endpoint Xuất HĐ / Xuất bán xe</label>
              <input id="s42-veh-ep-sold" class="s42-input" type="text" value="${esc(state.vehSalesInvoiceEndpoint)}" placeholder="vd: sales/invoices hoặc sales/deliveries" style="width:100%;padding:5px;" />
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;">Endpoint Tồn kho xe mới</label>
              <input id="s42-veh-ep-inv" class="s42-input" type="text" value="${esc(state.vehInventoryEndpoint)}" placeholder="vd: sales/vehicle-inventory" style="width:100%;padding:5px;" />
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;">Endpoint Xe đang đặt</label>
              <input id="s42-veh-ep-ord" class="s42-input" type="text" value="${esc(state.vehOrderEndpoint)}" placeholder="vd: purchase-orders" style="width:100%;padding:5px;" />
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:700;">Endpoint Đối chiếu công nợ</label>
              <input id="s42-veh-ep-rec" class="s42-input" type="text" value="${esc(state.vehReceivableEndpoint)}" placeholder="vd: receivable-reconciliations" style="width:100%;padding:5px;" />
            </div>
          </div>
        </details>
      </div>
      ${noticeHtml}
      ${kpiHtml}
      ${bodyContent}
    `;
  }

  function renderRsaTab() {
    const rs = state.rsaScan;
    const disc = rs?.discovery;
    const analysis = rs?.analysis;
    const s = analysis?.summary || {
      totalRsaScanned: 0,
      eligibleRsaCount: 0,
      totalWtScanned: 0,
      submittedOrApprovedCount: 0,
      missingTotal: 0,
      noWtCount: 0,
      draftOpenWtCount: 0,
      returnedWtCount: 0,
      redCount: 0,
      yellowCount: 0,
      totalEstimatedOpenWtVnd: 0,
    };
    const rsaPageUrl =
      CONFIG?.rsaControl?.rsaPageUrl ||
      'https://dealer-portal.vinfast.com/dealer/aftersales/rsa#rsaCreatedDatePreset=ALL&rsaDatePreset=ALL&rsaLimit=20&rsaPage=1';

    let noticeHtml = '';
    if (rs?.sessionExpired) {
      noticeHtml = `<div class="s42-card" style="background:#fef2f2;border-color:#dc2626;font-size:12.5px;">⚠️ Phiên đăng nhập DMS hết hạn (HTTP 401). Anh tải lại trang DMS rồi bấm <strong>🔄 Quét RSA chưa úp WT</strong> lại nha.</div>`;
    } else if (rs?.rateLimited) {
      noticeHtml = `<div class="s42-card" style="background:#fffbeb;border-color:#f59e0b;font-size:12.5px;">⚠️ DMS tạm giới hạn tốc độ (HTTP 429) — bảng dưới vẫn giữ phần dữ liệu đã đọc được.</div>`;
    } else if (rs && !disc?.winningRsaEndpoint) {
      const curPath = disc?.diagnosticJson?.currentPagePath || window.location.pathname || '';
      const onRsaPage = /\/aftersales\/rsa/i.test(curPath);
      noticeHtml = `
        <div class="s42-card" style="background:#fffbeb;border-color:#f59e0b;font-size:12.5px;">
          <strong>🔎 Đã quét xong toàn bộ WT đang Mở / Nháp / Bị trả về (${s.draftOpenWtCount + s.returnedWtCount} hồ sơ), nhưng chưa bắt được API danh sách RSA</strong>
          <div style="margin-top:4px;color:#475569;line-height:1.5;">
            Trang DMS đang đứng: <code>${esc(curPath || '/')}</code>${onRsaPage ? '' : ' <strong style="color:#b91c1c;">(chưa mở trang RSA!)</strong>'}<br/>
            1. Anh bấm <strong>🔗 Mở trang RSA DMS</strong> (<code>/dealer/aftersales/rsa</code>) để DMS tải danh sách hồ sơ cứu hộ.<br/>
            2. Đứng ngay tại trang RSA đó, mở Trợ lý rồi bấm <strong>🔄 Quét RSA chưa úp WT</strong> — app sẽ tự bắt đúng API RSA.<br/>
            3. Nếu vẫn chưa lên phần <strong>Chưa tạo WT</strong>, bấm <strong>🛠️ Copy chẩn đoán API RSA</strong> (ẩn sạch PII) gửi em để em map chuẩn 100% tên API thật nha!
          </div>
        </div>
      `;
    }

    const q = String(state.rsaSearchQuery || '').trim().toLowerCase();
    const filteredAlerts = (analysis?.alerts || []).filter((a) => {
      if (state.rsaFilterType !== 'ALL' && a.alertType !== state.rsaFilterType) return false;
      if (q) {
        const hay = `${a.rsaCode} ${a.wtCode} ${a.licensePlate} ${a.vin} ${a.cvdvFullName} ${a.rsaStatusLabel} ${a.wtStatusLabel} ${a.location} ${a.issueText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filterPills = [
      { id: 'ALL', label: `Tất cả chưa úp (${s.missingTotal})` },
      { id: 'NO_WT', label: `🔴 Chưa tạo WT (${s.noWtCount})` },
      { id: 'WT_DRAFT_OPEN', label: `🟡 WT Mở / Nháp (${s.draftOpenWtCount})` },
      { id: 'WT_RETURNED', label: `↩️ WT Bị trả về (${s.returnedWtCount})` },
    ];

    const kpiHtml = analysis
      ? `
        <div class="s42-kpi-grid">
          <div class="s42-kpi" style="border-left:4px solid #e11d48;">
            <div class="s42-kpi-label">🚨 Tổng hồ sơ chưa úp WT</div>
            <div class="s42-kpi-val" style="color:#e11d48;">${s.missingTotal} <span style="font-size:13px;color:#64748b;">hồ sơ</span></div>
            <div style="font-size:11px;color:#475569;">Gấp: <strong style="color:#dc2626;">${s.redCount}</strong> • Nhắc sớm: <strong style="color:#b45309;">${s.yellowCount}</strong></div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #dc2626;">
            <div class="s42-kpi-label">🔴 Đã cứu hộ — Chưa tạo WT</div>
            <div class="s42-kpi-val" style="color:#dc2626;">${s.noWtCount}</div>
            <div style="font-size:11px;color:#475569;">Đã quét ${s.totalRsaScanned} RSA (${s.eligibleRsaCount} hợp lệ)</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #d97706;">
            <div class="s42-kpi-label">🟡 WT còn Mở / Nháp</div>
            <div class="s42-kpi-val" style="color:#b45309;">${s.draftOpenWtCount}</div>
            <div style="font-size:11px;color:#475569;">${s.totalEstimatedOpenWtVnd > 0 ? `Tiền WT tồn: ${fmtVnd(s.totalEstimatedOpenWtVnd)}` : 'Chưa bấm nộp duyệt'}</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #7c3aed;">
            <div class="s42-kpi-label">↩️ WT Bị trả về / Đã nộp</div>
            <div class="s42-kpi-val" style="color:#6d28d9;">${s.returnedWtCount} <span style="font-size:12px;color:#0d8a55;">/ ✅ ${s.submittedOrApprovedCount}</span></div>
            <div style="font-size:11px;color:#475569;">Đối chiếu trên ${s.totalWtScanned} WT</div>
          </div>
        </div>
      `
      : '';

    const typeBadge = (a) => {
      if (a.alertType === 'NO_WT') return `<span class="s42-pill red">🔴 Chưa tạo WT</span>`;
      if (a.alertType === 'WT_RETURNED') return `<span class="s42-pill red">↩️ WT Bị trả về</span>`;
      return `<span class="s42-pill yellow">🟡 WT Mở / Nháp</span>`;
    };

    const bodyHtml = analysis
      ? `
        <div class="s42-card">
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            ${filterPills
              .map(
                (fp) =>
                  `<button class="s42-btn s42-rsa-filter-pill ${state.rsaFilterType === fp.id ? 'primary' : ''}" data-rfilter="${fp.id}" type="button" style="font-size:12px;padding:4px 9px;">${esc(fp.label)}</button>`
              )
              .join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
            <input id="s42-rsa-search" class="s42-input" type="text" value="${esc(state.rsaSearchQuery)}" placeholder="Tìm mã RSA, mã WT, biển số, VIN, CVDV..." style="padding:5px 8px;font-size:12px;min-width:180px;flex:1;" />
          </div>
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Phân loại</th>
                  <th>Mã RSA / Mã WT</th>
                  <th>Biển số &amp; VIN</th>
                  <th>Nhân sự / CVDV</th>
                  <th>Ngày cứu hộ / Tồn</th>
                  <th>Trạng thái RSA / WT</th>
                  <th>Ghi chú &amp; Cần xử lý</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filteredAlerts
                    .map(
                      (a, idx) => `<tr>
                        <td>${idx + 1}</td>
                        <td>${typeBadge(a)}</td>
                        <td>
                          <code>${esc(a.rsaCode)}</code>
                          ${a.wtCode ? `<div style="font-size:11px;color:#1464f4;font-weight:700;">WT: ${esc(a.wtCode)}</div>` : ''}
                          ${a.proposedAmount > 0 ? `<div style="font-size:10.5px;color:#0d8a55;">${fmtVnd(a.proposedAmount)}</div>` : ''}
                        </td>
                        <td>
                          <strong>${esc(a.licensePlate)}</strong>
                          <div style="font-size:10.5px;color:#64748b;">${esc(a.vin)}</div>
                        </td>
                        <td><strong>${esc(a.cvdvFullName)}</strong></td>
                        <td style="white-space:nowrap;">
                          ${fmtDate(a.rsaDate)}
                          ${a.daysSinceRsa !== null ? `<div style="font-size:11px;font-weight:700;color:${a.severity === SEVERITY.RED ? '#dc2626' : '#b45309'};">Tồn ${a.daysSinceRsa} ngày</div>` : ''}
                        </td>
                        <td style="font-size:11.5px;">
                          <div>RSA: <strong>${esc(a.rsaStatusLabel)}</strong></div>
                          <div>WT: <strong style="color:${a.alertType === 'NO_WT' ? '#dc2626' : '#b45309'};">${esc(a.wtStatusLabel)}</strong></div>
                        </td>
                        <td style="font-size:11.5px;">
                          ${a.location ? `<div style="color:#475569;">📍 ${esc(a.location)}</div>` : ''}
                          ${a.issueText ? `<div style="color:#334155;">• ${esc(a.issueText)}</div>` : ''}
                          <div style="color:#0f172a;margin-top:2px;">👉 ${esc(a.actionText)}</div>
                        </td>
                      </tr>`
                    )
                    .join('') ||
                  `<tr><td colspan="8" style="text-align:center;color:#0d8a55;font-weight:600;">✅ Không có hồ sơ cứu hộ tồn chưa úp WT khớp bộ lọc hiện tại.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="s42-card" style="background:#f8fafc;border-color:#fda4af;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
            <strong style="font-size:13px;">💬 Nhắn Zalo nhắc úp hồ sơ cứu hộ (WT) theo từng nhân sự / CVDV</strong>
            <button class="s42-btn primary s42-copy-inline" data-ta="s42-rsa-zalo-all" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy toàn bộ</button>
          </div>
          <textarea id="s42-rsa-zalo-all" class="s42-zalo-box" rows="6">${esc(analysis.zaloMessageAll)}</textarea>
          ${
            (analysis.zaloGroups || []).length > 1
              ? `<div style="margin-top:8px;display:grid;gap:8px;">
                  ${analysis.zaloGroups
                    .map(
                      (g, gi) => `
                        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:8px;">
                          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                            <strong style="font-size:12.5px;">👤 ${esc(g.cvdvFullName)} (${g.count} hồ sơ${g.redCount > 0 ? ` • ${g.redCount} gấp` : ''})</strong>
                            <button class="s42-btn s42-copy-inline" data-ta="s42-rsa-zalo-g-${gi}" type="button" style="padding:3px 8px;font-size:11.5px;">📋 Copy</button>
                          </div>
                          <textarea id="s42-rsa-zalo-g-${gi}" class="s42-zalo-box" rows="4">${esc(g.message)}</textarea>
                        </div>
                      `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>
      `
      : `
        <div class="s42-card" style="background:#fff1f2;border-color:#fda4af;font-size:12.5px;">
          <strong>🚨 Sẵn sàng rà soát hồ sơ xe đã cứu hộ (RSA) chưa úp ĐX cứu hộ (WT)</strong>
          <div style="margin-top:4px;color:#475569;line-height:1.5;">
            Bấm <strong>🔄 Quét RSA chưa úp WT</strong> để đối chiếu toàn bộ sự vụ cứu hộ RSA với danh sách Đề xuất cứu hộ (WT):
            bắt ngay những xe <strong>đã cứu hộ nhưng chưa tạo WT</strong> và những WT <strong>đang để Mở / Nháp / Bị trả về chưa nộp lại</strong>.
          </div>
        </div>
      `;

    return `
      <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
        <strong style="font-size:13.5px;display:block;margin-bottom:4px;">🚨 Rà soát Hồ sơ Cứu hộ (RSA) chưa úp Đề xuất Cứu hộ (WT)</strong>
        <div style="font-size:12px;color:#475569;margin-bottom:8px;">
          Đối chiếu 100% CHỈ ĐỌC (GET) giữa danh sách <code>/dealer/aftersales/rsa</code> và <code>warranty/towings</code> để không sót hồ sơ chưa tạo WT hoặc còn Mở / Nháp / Trả về.
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
          <button class="s42-btn primary" id="s42-btn-scan-rsa" type="button" ${state.isScanningRsa ? 'disabled' : ''}>🔄 Quét RSA chưa úp WT</button>
          <a class="s42-btn" href="${esc(rsaPageUrl)}" style="text-decoration:none;display:inline-flex;align-items:center;">🔗 Mở trang RSA DMS</a>
          <button class="s42-btn" id="s42-btn-copy-rsa-tsv" type="button" ${analysis ? '' : 'disabled'}>📋 Copy bảng (TSV)</button>
          <button class="s42-btn" id="s42-btn-export-rsa-xlsx" type="button" ${analysis ? '' : 'disabled'}>📥 Xuất Excel</button>
          <button class="s42-btn" id="s42-btn-copy-rsa-diag" type="button" ${state.lastRsaDiagJson ? '' : 'disabled'}>🛠️ Copy chẩn đoán API RSA</button>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:12px;color:#334155;">
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
            <input id="s42-rsa-only-completed" type="checkbox" ${state.rsaOnlyCompleted ? 'checked' : ''} />
            Chỉ lọc RSA đã cứu hộ xong (bỏ tick để xem cả RSA đang mở)
          </label>
          <label style="display:inline-flex;align-items:center;gap:5px;">
            Khoảng thời gian:
            <select id="s42-rsa-lookback" class="s42-input" style="padding:3px 6px;font-size:12px;">
              <option value="30" ${state.rsaLookbackDays === 30 ? 'selected' : ''}>30 ngày gần nhất</option>
              <option value="60" ${state.rsaLookbackDays === 60 ? 'selected' : ''}>60 ngày gần nhất</option>
              <option value="90" ${state.rsaLookbackDays === 90 ? 'selected' : ''}>90 ngày gần nhất</option>
              <option value="0" ${state.rsaLookbackDays === 0 ? 'selected' : ''}>Tất cả (ALL)</option>
            </select>
          </label>
        </div>
        ${
          disc?.winningRsaEndpoint
            ? `<div style="font-size:11.5px;color:#0d8a55;margin-top:6px;">✅ API RSA đang đọc: <code>${esc(disc.winningRsaEndpoint)}</code> • Đối chiếu trên <code>warranty/towings</code></div>`
            : ''
        }
        <details style="margin-top:8px;font-size:12px;">
          <summary style="cursor:pointer;color:#475569;">⚙️ Tùy chỉnh đường dẫn API RSA (nếu muốn nhập tay)</summary>
          <div style="margin-top:6px;max-width:340px;">
            <label style="display:block;font-size:11px;font-weight:700;">Endpoint danh sách RSA</label>
            <input id="s42-rsa-ep" class="s42-input" type="text" value="${esc(state.rsaEndpoint)}" placeholder="vd: rsa hoặc rsa-requests" style="width:100%;padding:5px;" />
          </div>
        </details>
      </div>
      ${noticeHtml}
      ${kpiHtml}
      ${bodyHtml}
    `;
  }

  function renderOpsTab() {
    const ops = state.lastScan?.opsControl || null;
    const returnedWatch = ops?.returnedWatch || { total: 0, lockedCount: 0, urgentCount: 0, items: [], zaloByCvdv: [] };
    const woOps = state.woDeepScan?.woOps || ops?.woOps || {
      scannedWoCount: 0,
      hydratedWoCount: 0,
      settledWoCheckedCount: 0,
      unhydratedSettledCount: 0,
      noWcCount: 0,
      draftOnlyWcCount: 0,
      overdueWcCount: 0,
      totalMissingWAmount: 0,
      missingWcAlerts: [],
      missingWcZaloByCvdv: [],
      agingWos: [],
      zaloByCvdv: [],
    };
    const unbilled = ops?.unbilled || { unbilledWc: [], unbilledWt: [], totalUnbilledWcVnd: 0, totalUnbilledWtVnd: 0, totalUnbilledVnd: 0, atRiskWcs: [], zaloMessage: '' };
    const retentionParts = ops?.retentionParts || { total: 0, recallHoldCount: 0, battery12vCount: 0, standardCount: 0, items: [] };

    const subTabs = [
      { id: 'wo', label: `🔎 WO quyết toán thiếu WC (${woOps.missingWcAlerts.length})` },
      { id: 'returned', label: `⏳ Trả về 3 ngày (${returnedWatch.total})` },
      { id: 'wcs', label: `💰 Sót bảng kê WCS (${unbilled.unbilledWc.length + unbilled.unbilledWt.length})` },
      { id: 'retention', label: `🏷️ Kho thu hồi WC-13 (${retentionParts.total})` },
    ];

    let contentHtml = '';
    if (state.opsSubTab === 'returned') {
      if (!ops) {
        contentHtml = `<div class="s42-card">Bấm <strong>🔄 Quét toàn xưởng</strong> để đọc danh sách WC/WT bị trả về sắp khóa 3 ngày.</div>`;
      } else {
        const zaloHtml =
          returnedWatch.zaloByCvdv.length > 0
            ? `<div class="s42-card">
                <strong style="font-size:13px;display:block;margin-bottom:8px;">💬 Tin nhắn nhắc nộp lại gấp trước khi DMS khóa 3 ngày</strong>
                ${returnedWatch.zaloByCvdv
                  .map(
                    (g, i) => `<div style="margin-bottom:10px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                        <strong>${esc(g.cvdvFullName)} (${g.count} hồ sơ)</strong>
                        <button class="s42-btn primary s42-copy-inline" data-ta="s42-ret-zalo-${i}" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
                      </div>
                      <textarea id="s42-ret-zalo-${i}" class="s42-zalo-box" rows="4">${esc(g.zaloMessage)}</textarea>
                    </div>`
                  )
                  .join('')}
              </div>`
            : '';
        contentHtml = `
          ${zaloHtml}
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead><tr><th>Loại</th><th>Mã WC/WT</th><th>Biển số / WO</th><th>CVDV (đầy đủ)</th><th>Trạng thái</th><th>Hạn 3 ngày</th><th>Số lần trả</th><th>Lý do</th></tr></thead>
              <tbody>
                ${
                  returnedWatch.items
                    .map(
                      (x) => `<tr>
                        <td><span class="s42-pill blue">${esc(x.entityType)}</span></td>
                        <td><code>${esc(x.code)}</code></td>
                        <td>${esc(x.licensePlate || '--')}<div style="font-size:11px;color:#64748b;">${esc(x.workOrderNumber || '')}</div></td>
                        <td><strong>${esc(x.cvdvFullName)}</strong></td>
                        <td><span class="s42-pill ${x.isLocked ? 'red' : 'yellow'}">${x.isLocked ? 'ĐÃ KHÓA' : esc(x.levelLabel)}</span></td>
                        <td>${x.remainingDays !== null ? `<span class="s42-pill ${x.remainingDays <= 1 ? 'red' : 'green'}">${x.remainingDays} ngày</span>` : '--'}</td>
                        <td><strong>${x.returnCount}/${x.maxReject}</strong></td>
                        <td style="font-size:11.5px;">${esc(x.reason || '--')}</td>
                      </tr>`
                    )
                    .join('') || '<tr><td colspan="8">Không có WC/WT nào đang bị trả về hoặc bị khóa.</td></tr>'
                }
              </tbody>
            </table>
          </div>
        `;
      }
    } else if (state.opsSubTab === 'wo') {
      const allMissing = woOps.missingWcAlerts || [];
      const noWcCount = allMissing.filter((x) => x.wcUploadStatus !== 'DRAFT_NOT_SUBMITTED').length;
      const draftCount = allMissing.filter((x) => x.wcUploadStatus === 'DRAFT_NOT_SUBMITTED').length;
      const overdueCount = allMissing.filter((x) => x.remainingDays < 0).length;

      const filteredMissing = allMissing.filter((m) => {
        if (state.woMissingFilter === 'NO_WC') return m.wcUploadStatus !== 'DRAFT_NOT_SUBMITTED';
        if (state.woMissingFilter === 'DRAFT') return m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED';
        if (state.woMissingFilter === 'OVERDUE') return m.remainingDays < 0;
        return true;
      });

      const missingZaloGroups = buildMissingWcZaloGroups(filteredMissing);
      const deepMeta = state.woDeepScan;

      const fmtShortDate = (iso) => {
        if (!iso) return '--';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '--';
        return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
      };

      const rateLimitBanner = deepMeta?.rateLimited
        ? `<div class="s42-card" style="background:#fffbeb;border-color:#f59e0b;font-size:12px;">
            ⚠️ DMS có tạm giới hạn tốc độ (HTTP 429) ở cuối phiên dò — bảng bên dưới vẫn giữ nguyên <strong>${deepMeta.hydratedCount + deepMeta.reusedHydratedCount}</strong> lệnh WO đã soi xong chi tiết hạng mục W. Anh có thể chờ 15–20 giây rồi bấm dò tiếp nếu cần.
          </div>`
        : '';

      const needDeepTip =
        !deepMeta && (woOps.unhydratedSettledCount || 0) > 0
          ? `<div class="s42-card" style="background:#eff6ff;border-color:#93c5fd;font-size:12.5px;">
              💡 Có <strong>${woOps.unhydratedSettledCount}</strong> lệnh WO đã quyết toán chưa đọc chi tiết từng dòng <strong>hạng mục W</strong>. Bấm <strong>🔎 Dò WO quyết toán thiếu WC</strong> ở trên để soi chính xác 100% lệnh nào có hạng mục <strong>W</strong> mà chưa úp hồ sơ WC!
            </div>`
          : '';

      const missingZaloHtml =
        missingZaloGroups.length > 0
          ? `<div class="s42-card" style="background:#f8fafc;border-color:#93c5fd;">
              <strong style="font-size:13px;display:block;margin-bottom:8px;">💬 Tin nhắn Zalo nhắc từng CVDV úp hồ sơ WC (gom theo HỌ TÊN ĐẦY ĐỦ)</strong>
              ${missingZaloGroups
                .map(
                  (g, i) => `<div style="margin-bottom:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                      <strong>${esc(g.cvdvFullName)} (${g.count} WO${g.overdueCount > 0 ? ` • ${g.overdueCount} quá hạn 7d` : ''}${g.draftCount > 0 ? ` • ${g.draftCount} WC nháp` : ''})</strong>
                      <button class="s42-btn primary s42-copy-inline" data-ta="s42-wo-miss-zalo-${i}" type="button" style="padding:4px 10px;font-size:12px;">📋 Copy Zalo</button>
                    </div>
                    <textarea id="s42-wo-miss-zalo-${i}" class="s42-zalo-box" rows="4">${esc(g.zaloMessage)}</textarea>
                  </div>`
                )
                .join('')}
            </div>`
          : '';

      contentHtml = `
        <div class="s42-card" style="background:#f8fafc;border-color:#cbd5e1;">
          <strong style="font-size:13.5px;display:block;margin-bottom:6px;">🔎 Dò lệnh WO có hạng mục W (Bảo hành) đã quyết toán nhưng CHƯA úp lên WC</strong>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
            <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;">
              Phạm vi:
              <select id="s42-wo-lookback" class="s42-input" style="padding:4px 8px;font-size:12px;">
                ${[7, 14, 30, 60]
                  .map((d) => `<option value="${d}" ${Number(state.woMissingLookbackDays) === d ? 'selected' : ''}>${d} ngày gần nhất</option>`)
                  .join('')}
              </select>
            </label>
            <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input id="s42-wo-settled-only" type="checkbox" ${state.woMissingSettledOnly ? 'checked' : ''} />
              Chỉ lọc lệnh có ngày quyết toán (invoicedDate)
            </label>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button class="s42-btn primary" id="s42-btn-scan-wo-missing" type="button">🔎 Dò WO quyết toán thiếu WC</button>
            <button class="s42-btn" id="s42-btn-copy-wo-tsv" type="button" ${allMissing.length > 0 ? '' : 'disabled'}>📋 Copy bảng (TSV)</button>
            <button class="s42-btn" id="s42-btn-export-wo-xlsx" type="button" ${allMissing.length > 0 ? '' : 'disabled'}>📥 Xuất Excel</button>
            ${
              state.lastWoMissingDiagJson
                ? `<button class="s42-btn" id="s42-btn-copy-wo-diag" type="button">🛠️ Copy chẩn đoán WO</button>`
                : ''
            }
          </div>
          <div style="font-size:11.5px;color:#475569;margin-top:6px;">
            ${
              deepMeta
                ? `Đã dò <strong>${deepMeta.totalWosScanned}</strong> WO & đối chiếu <strong>${deepMeta.totalWcsChecked}</strong> hồ sơ WC (soi chi tiết dòng W cho <strong>${deepMeta.hydratedCount + deepMeta.reusedHydratedCount}</strong> WO đã quyết toán chưa nộp WC).`
                : `Đã quét nhanh <strong>${woOps.scannedWoCount}</strong> WO. Bấm <strong>🔎 Dò WO quyết toán thiếu WC</strong> để đọc chi tiết từng dòng hạng mục <strong>W</strong> trên DMS (CHỈ ĐỌC GET, tự giãn nhịp chống 429).`
            }
          </div>
        </div>

        ${rateLimitBanner}
        ${needDeepTip}

        <div class="s42-kpi-grid">
          <div class="s42-kpi" style="border-left:4px solid #dc2626;">
            <div class="s42-kpi-label">🚨 WO hạng mục W chưa úp WC</div>
            <div class="s42-kpi-val" style="color:#c62828;">${allMissing.length}</div>
            <div style="font-size:11.5px;">Chưa tạo: <strong>${noWcCount}</strong> • Mới nháp: <strong>${draftCount}</strong></div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #ea580c;">
            <div class="s42-kpi-label">⏰ Đã quá hạn 7 ngày</div>
            <div class="s42-kpi-val" style="color:#c2410c;">${overdueCount}</div>
            <div style="font-size:11.5px;">Sắp hạn (≤2d): <strong>${allMissing.filter((x) => x.remainingDays >= 0 && x.remainingDays <= 2).length}</strong></div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #1464f4;">
            <div class="s42-kpi-label">💰 Tổng giá trị W chưa lên WC</div>
            <div class="s42-kpi-val" style="color:#1464f4;font-size:16px;">${woOps.totalMissingWAmount > 0 ? fmtVnd(woOps.totalMissingWAmount) : '--'}</div>
            <div style="font-size:11.5px;">Tính từ dòng W trong chi tiết WO</div>
          </div>
          <div class="s42-kpi" style="border-left:4px solid #0d8a55;">
            <div class="s42-kpi-label">✅ WO đã quyết toán đã kiểm</div>
            <div class="s42-kpi-val" style="color:#0d8a55;">${woOps.settledWoCheckedCount || 0}</div>
            <div style="font-size:11.5px;">Đã soi dòng chi tiết: <strong>${woOps.hydratedWoCount || 0}</strong></div>
          </div>
        </div>

        ${missingZaloHtml}

        <div class="s42-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
            <strong style="font-size:13px;">🚨 Danh sách WO hạng mục W đã quyết toán chưa úp lên WC (${filteredMissing.length})</strong>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${[
                { id: 'ALL', label: `Tất cả (${allMissing.length})` },
                { id: 'NO_WC', label: `Chưa tạo WC (${noWcCount})` },
                { id: 'DRAFT', label: `Mới tạo nháp (${draftCount})` },
                { id: 'OVERDUE', label: `Quá hạn >7d (${overdueCount})` },
              ]
                .map(
                  (f) =>
                    `<button class="s42-btn s42-wo-filter ${state.woMissingFilter === f.id ? 'primary' : ''}" data-wf="${f.id}" type="button" style="padding:3px 8px;font-size:11.5px;">${esc(f.label)}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead>
                <tr>
                  <th>Mã WO</th>
                  <th>Biển số / VIN</th>
                  <th>CVDV (đầy đủ)</th>
                  <th>Hạng mục W (Bảo hành)</th>
                  <th>Quyết toán</th>
                  <th>Trạng thái WC</th>
                  <th>Hạn 7 ngày</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filteredMissing
                    .map((m) => {
                      const wcBadge =
                        m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
                          ? `<span class="s42-pill yellow">WC nháp chưa nộp</span><div style="font-size:10.5px;color:#64748b;"><code>${esc(m.draftWcNumber || 'DRAFT')}</code></div>`
                          : `<span class="s42-pill red">Chưa tạo WC</span>`;
                      const dlBadge =
                        m.remainingDays < 0
                          ? `<span class="s42-pill red">Quá hạn ${Math.abs(m.remainingDays)}d</span>`
                          : m.remainingDays === 0
                          ? `<span class="s42-pill red">Hôm nay (0d)</span>`
                          : `<span class="s42-pill ${m.remainingDays <= 2 ? 'red' : m.remainingDays <= 4 ? 'yellow' : 'green'}">Còn ${m.remainingDays}d</span>`;
                      const wAmtTxt = m.wTotalAmount > 0 ? `<div style="font-size:11px;color:#0f766e;font-weight:600;">${fmtVnd(m.wTotalAmount)}</div>` : '';
                      const wDetailTxt = m.wSummary
                        ? `<span class="s42-pill blue">W</span> ${esc(m.wSummary)}`
                        : esc(m.warrantyLabel);
                      return `<tr>
                        <td><code>${esc(m.workOrderNumber)}</code></td>
                        <td><strong>${esc(m.licensePlate)}</strong><div style="font-size:11px;color:#64748b;">${esc(m.vin)}</div></td>
                        <td><strong>${esc(m.cvdvFullName)}</strong></td>
                        <td style="font-size:12px;">${wDetailTxt}${wAmtTxt}</td>
                        <td style="font-size:11.5px;"><strong>${fmtShortDate(m.settledAt || m.completedAt)}</strong><div style="color:#64748b;">${esc(m.settledLabel || '')} (${m.daysSinceCompleted}d trước)</div></td>
                        <td>${wcBadge}</td>
                        <td>${dlBadge}<div style="font-size:10.5px;color:#64748b;">Hạn ${fmtShortDate(m.deadlineDate)}</div></td>
                      </tr>`;
                    })
                    .join('') ||
                  `<tr><td colspan="7">${
                    deepMeta
                      ? 'Không phát hiện lệnh WO hạng mục W đã quyết toán nào chưa úp lên WC trong khoảng thời gian đã chọn.'
                      : 'Chưa phát hiện lệnh nào — bấm <strong>🔎 Dò WO quyết toán thiếu WC</strong> ở trên để soi sâu từng dòng hạng mục W trên DMS.'
                  }</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="s42-card">
          <strong style="font-size:13px;display:block;margin-bottom:6px;">🚗 Xe nằm xưởng – WO đang mở lâu (${woOps.agingWos.length})</strong>
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead><tr><th>Mã WO</th><th>Biển số / VIN</th><th>CVDV</th><th>Mở được</th><th>Phân loại nguyên nhân</th><th>Yêu cầu KH</th></tr></thead>
              <tbody>
                ${
                  woOps.agingWos
                    .map(
                      (a) => `<tr>
                        <td><code>${esc(a.workOrderNumber)}</code></td>
                        <td><strong>${esc(a.licensePlate)}</strong><div style="font-size:11px;color:#64748b;">${esc(a.vin)}</div></td>
                        <td><strong>${esc(a.cvdvFullName)}</strong></td>
                        <td><span class="s42-pill ${a.severity === SEVERITY.RED ? 'red' : 'yellow'}">${a.openDays} ngày</span></td>
                        <td>${esc(a.reasonLabel)}</td>
                        <td style="font-size:11.5px;">${esc(a.customerRequest || '--')}</td>
                      </tr>`
                    )
                    .join('') || '<tr><td colspan="6">Không có xe nào mở lệnh quá ngưỡng cảnh báo.</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (state.opsSubTab === 'wcs') {
      const combined = [...unbilled.unbilledWc, ...unbilled.unbilledWt];
      contentHtml = `
        <div class="s42-kpi-grid">
          <div class="s42-kpi"><div class="s42-kpi-label">WC đã duyệt chưa lên WCS</div><div class="s42-kpi-val">${unbilled.unbilledWc.length}</div><div style="font-size:11.5px;color:#0d8a55;">${fmtVnd(unbilled.totalUnbilledWcVnd)}</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">WT đã duyệt chưa lên WTS</div><div class="s42-kpi-val">${unbilled.unbilledWt.length}</div><div style="font-size:11.5px;color:#0d8a55;">${fmtVnd(unbilled.totalUnbilledWtVnd)}</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">Tổng tiền chưa gom bảng kê</div><div class="s42-kpi-val" style="color:#1464f4;">${fmtVnd(unbilled.totalUnbilledVnd)}</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">⚠️ WCS có nguy cơ bị kẹt</div><div class="s42-kpi-val" style="color:#c62828;">${unbilled.atRiskWcs.length}</div></div>
        </div>
        ${
          unbilled.zaloMessage
            ? `<div class="s42-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong>💬 Nhắn Kế toán / Bảo hành chốt bảng kê</strong>
                  <button class="s42-btn primary s42-copy-inline" data-ta="s42-wcs-zalo" type="button">📋 Copy Zalo</button>
                </div>
                <textarea id="s42-wcs-zalo" class="s42-zalo-box" rows="4">${esc(unbilled.zaloMessage)}</textarea>
              </div>`
            : ''
        }
        <div class="s42-table-wrap">
          <table class="s42-table">
            <thead><tr><th>Loại</th><th>Mã đề xuất</th><th>CVDV</th><th>Số tiền</th><th>Ngày duyệt</th></tr></thead>
            <tbody>
              ${
                combined
                  .slice(0, 60)
                  .map(
                    (x) => `<tr>
                      <td><span class="s42-pill blue">${esc(x.entityType)}</span></td>
                      <td><code>${esc(x.code)}</code></td>
                      <td><strong>${esc(x.cvdvFullName)}</strong></td>
                      <td>${fmtVnd(x.amount)}</td>
                      <td>${esc(formatDateTimeVi(x.approvedAt) || '--')}</td>
                    </tr>`
                  )
                  .join('') || '<tr><td colspan="5">Tất cả WC/WT đã duyệt đều đã nằm trong bảng kê!</td></tr>'
              }
            </tbody>
          </table>
        </div>
      `;
    } else {
      contentHtml = `
        <div class="s42-kpi-grid">
          <div class="s42-kpi"><div class="s42-kpi-label">🔴 Cấm hủy (VF thu hồi)</div><div class="s42-kpi-val" style="color:#c62828;">${retentionParts.recallCount}</div><div style="font-size:11px;">Pin HV, túi khí, động cơ, PDU, OBC</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">🟡 Ắc quy 12V (lưu 30d)</div><div class="s42-kpi-val" style="color:#b45309;">${retentionParts.battery12VCount}</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">🔵 PT khác (lưu 60d)</div><div class="s42-kpi-val" style="color:#1464f4;">${retentionParts.standardHoldCount}</div></div>
          <div class="s42-kpi"><div class="s42-kpi-label">🟢 Hết hạn lưu kho</div><div class="s42-kpi-val" style="color:#0d8a55;">${retentionParts.readyToDisposeCount}</div></div>
        </div>
        <div class="s42-table-wrap">
          <table class="s42-table">
            <thead><tr><th>Phân loại WC-13</th><th>Mã WC / WO</th><th>Phụ tùng</th><th>CVDV</th><th>Ngày duyệt</th><th>Giữ kho đến</th></tr></thead>
            <tbody>
              ${
                retentionParts.items
                  .slice(0, 80)
                  .map(
                    (it) => `<tr>
                      <td><span class="s42-pill ${it.category === 'RECALL_HOLD' ? 'red' : it.category === 'BATTERY_12V' ? 'yellow' : 'blue'}">${esc(it.categoryLabel)}</span></td>
                      <td><code>${esc(it.code)}</code><div style="font-size:11px;color:#64748b;">${esc(it.workOrderNumber || '')}</div></td>
                      <td>${esc(it.partSummary)}</td>
                      <td><strong>${esc(it.cvdvFullName)}</strong></td>
                      <td>${esc(it.approvedDateText)}</td>
                      <td>${it.remainingHoldDays !== null ? (it.remainingHoldDays > 0 ? `<strong>${esc(it.holdUntilText)}</strong> (còn ${it.remainingHoldDays}d)` : `<span style="color:#0d8a55;">Đã đủ hạn (${esc(it.holdUntilText)})</span>`) : '<strong style="color:#c62828;">Chờ lệnh thu hồi VF</strong>'}</td>
                    </tr>`
                  )
                  .join('') || '<tr><td colspan="6">Không có WC đã duyệt trong 90 ngày gần nhất.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      `;
    }

    return `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
        ${subTabs
          .map(
            (st) =>
              `<button class="s42-btn s42-ops-subtab ${state.opsSubTab === st.id ? 'primary' : ''}" data-sub="${st.id}" type="button">${esc(st.label)}</button>`
          )
          .join('')}
      </div>
      ${contentHtml}
    `;
  }

  function renderOverviewTab() {
    const stats = state.lastScan
      ? buildOverviewStats(state.lastScan.wcResults, state.lastScan.wtResults)
      : buildOverviewStats([], []);
    const kpi = state.lastScan?.opsControl?.cvdvKpi || null;

    const enabledMemories = (state.tier2Memories || []).filter((m) => m.enabled !== false).length;
    const seeded = CONFIG?.tier2Lessons?.seededCases || [];

    const kpiBoardHtml = kpi
      ? `<div class="s42-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <div>
              <strong style="font-size:14px;">📊 Bảng KPI giao ban theo CVDV (${kpi.windowDays} ngày gần nhất)</strong>
              <div style="font-size:11.5px;color:#475569;margin-top:2px;">
                Tỷ lệ bị Cấp 2 trả về toàn xưởng: <strong style="color:${kpi.dealerL2RatePercent > kpi.hoTargetPercent ? '#c62828' : '#0d8a55'};">${kpi.dealerL2RatePercent}%</strong> (mục tiêu ≤ ${kpi.hoTargetPercent}%)
                • Duyệt cấp 1 đúng hạn 3 ngày: <strong>${kpi.onTimeApprovePercent !== null ? `${kpi.onTimeApprovePercent}% (${kpi.onTimePassed}/${kpi.onTimeChecked})` : 'Chưa đủ mốc giờ duyệt trên danh sách DMS'}</strong> (mục tiêu ≥ ${kpi.onTimeTargetPercent}%)
              </div>
            </div>
            <button class="s42-btn primary" id="s42-goto-tier2-tab" type="button">🧠 Mở Sổ tay Cấp 2</button>
          </div>
          <div class="s42-table-wrap">
            <table class="s42-table">
              <thead><tr><th>CVDV (họ tên đầy đủ)</th><th>Tổng hồ sơ</th><th>Trả về C1</th><th>Trả về C2 / Hậu kiểm</th><th>Tỷ lệ C2 (%)</th><th>Đang lỗi đỏ C1</th><th>WO quên WC</th><th>Lỗi hay mắc</th></tr></thead>
              <tbody>
                ${
                  kpi.rows
                    .map(
                      (r) => `<tr>
                        <td><strong>${esc(r.cvdvFullName)}</strong></td>
                        <td>${r.totalClaims} <span style="font-size:11px;color:#64748b;">(${r.wcCount} WC, ${r.wtCount} WT)</span></td>
                        <td>${r.l1ReturnedCount}</td>
                        <td>${r.l2ReturnedCount > 0 ? `<span class="s42-pill red">${r.l2ReturnedCount}</span>` : '0'}</td>
                        <td><span class="s42-pill ${r.exceedsHoTarget ? 'red' : 'green'}">${r.l2RejectRatePercent}%</span></td>
                        <td>${r.currentPendingRed > 0 ? `<span class="s42-pill red">${r.currentPendingRed}</span>` : '0'}</td>
                        <td>${r.missingWcCount > 0 ? `<span class="s42-pill yellow">${r.missingWcCount}</span>` : '0'}</td>
                        <td style="font-size:11.5px;">${esc(r.topIssues.join(', ') || '--')}</td>
                      </tr>`
                    )
                    .join('') || '<tr><td colspan="8">Chưa có dữ liệu KPI trong kỳ.</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>`
      : '';

    return `
      <div class="s42-kpi-grid">
        <div class="s42-kpi"><div class="s42-kpi-label">WC chờ cấp 1</div><div class="s42-kpi-val">${stats.wc.total}</div><div style="font-size:11.5px;">🔴 ${stats.wc.notOk} • 🟡 ${stats.wc.needPhoto} • 🟢 ${stats.wc.ok}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">WT chờ cấp 1</div><div class="s42-kpi-val">${stats.wt.total}</div><div style="font-size:11.5px;">🔴 ${stats.wt.notOk} • 🟡 ${stats.wt.needPhoto} • 🟢 ${stats.wt.ok}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">Sắp quá hạn (≤ 1 ngày)</div><div class="s42-kpi-val" style="color:#c62828;">${stats.urgentCount}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">🧠 Sổ tay Cấp 2 đang bật</div><div class="s42-kpi-val" style="color:#6b21a8;">${enabledMemories}</div><div style="font-size:11.5px;">${state.tier2Live ? `${state.tier2Live.totalRejectEvents} ca cấp 2 đã quét` : 'Tự cập nhật khi quét'}</div></div>
      </div>

      ${kpiBoardHtml}

      <div class="s42-card">
        <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;">📚 Bài học thực tế S42001 đã tích hợp sẵn vào bộ rule:</div>
        <div class="s42-table-wrap">
          <table class="s42-table">
            <thead><tr><th>Loại</th><th>Rule</th><th>Lỗi cấp 2 ghi nhận</th><th>Ví dụ mã</th></tr></thead>
            <tbody>
              ${seeded
                .map(
                  (c) =>
                    `<tr><td><span class="s42-pill blue">${esc(c.type)}</span></td><td><code>${esc(c.ruleId)}</code></td><td>${esc(c.issue)}</td><td><code>${esc((c.codes || []).join(', '))}</code></td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderConfigTab() {
    return `
      <div class="s42-card">
        <strong style="font-size:14px;">⚙️ Cấu hình đơn giá, ngưỡng WO, Phụ tùng VOR &amp; AI soi ảnh (lưu cục bộ)</strong>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:12px;">
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Đơn giá A1 từ km 11 (đ/km, trước VAT)</label>
            <input id="s42-cfg-a1" type="number" step="1000" min="0" value="${state.a1 !== null ? esc(state.a1) : ''}" placeholder="VD: 25000" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Chu kỳ tự động quét (phút)</label>
            <input id="s42-cfg-poll" type="number" step="1" min="1" max="60" value="${esc(state.autoPollMinutes)}" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Ngưỡng báo đỏ xe nằm xưởng (số ngày mở WO)</label>
            <input id="s42-cfg-wo-aging" type="number" step="1" min="1" max="60" value="${esc(state.woAgingRedDays)}" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Giờ cut-off đơn VOR / Urgent VOR</label>
            <div style="display:flex;gap:6px;">
              <input id="s42-cfg-cut-vor" type="text" value="${esc(state.partsCutoffVor)}" placeholder="14:30" style="width:50%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
              <input id="s42-cfg-cut-uvor" type="text" value="${esc(state.partsCutoffUrgentVor)}" placeholder="15:30" style="width:50%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
            </div>
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Endpoint API Đơn Phụ tùng (tự điền khi dò)</label>
            <input id="s42-cfg-parts-ep" type="text" value="${esc(state.partsOrderEndpoint)}" placeholder="Để trống để app tự dò trên DMS" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Endpoint API Tồn kho PT (tùy chọn)</label>
            <input id="s42-cfg-inv-ep" type="text" value="${esc(state.partsInventoryEndpoint)}" placeholder="Để trống để app tự dò trên DMS" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div style="grid-column:1/-1;">
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Ngày lễ áp dụng D = 2 (YYYY-MM-DD, cách nhau dấu phẩy)</label>
            <input id="s42-cfg-holidays" type="text" value="${esc((state.holidays || []).join(', '))}" placeholder="VD: 2026-01-01, 2026-04-30, 2026-05-01, 2026-09-02" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">🤖 Gemini API Key (tùy chọn – chỉ lưu trên máy anh)</label>
            <input id="s42-cfg-gemini-key" type="password" value="${esc(state.geminiApiKey)}" placeholder="AQ.... hoặc AIza..." style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Model Gemini soi ảnh</label>
            <select id="s42-cfg-gemini-model" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;">
              <option value="gemini-3.5-flash-lite" ${state.geminiModel === 'gemini-3.5-flash-lite' ? 'selected' : ''}>gemini-3.5-flash-lite (Nhanh – Khuyến nghị)</option>
              <option value="gemini-3.8-flash" ${state.geminiModel === 'gemini-3.8-flash' ? 'selected' : ''}>gemini-3.8-flash (Thông minh nhất – Đọc chữ kỹ)</option>
              <option value="gemini-2.5-flash-lite" ${state.geminiModel === 'gemini-2.5-flash-lite' ? 'selected' : ''}>gemini-2.5-flash-lite (Ổn định)</option>
            </select>
          </div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button class="s42-btn primary" id="s42-cfg-save" type="button">💾 Lưu cấu hình &amp; tính lại</button>
          <button class="s42-btn" id="s42-cfg-clear-key" type="button">Xóa Gemini API Key</button>
        </div>
      </div>

      <div class="s42-card">
        <strong style="font-size:14px;">📱 Đồng bộ tự động sang App Điện thoại (Secret GitHub Gist – riêng tư, không PII)</strong>
        <p style="font-size:12px;color:#64748b;margin:4px 0 10px;">
          Máy tính ở xưởng mở DMS sẽ tự đẩy kết quả check cấp 1 &amp; tin nhắn Zalo soạn sẵn lên Secret Gist mỗi khi quét xong. Mở App trên điện thoại (<code>nguyentaiduc97.github.io/tro-ly-duyet-cap-1-s42001/</code>) để xem &amp; copy gửi Zalo mọi lúc mọi nơi.
        </p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;">
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">GitHub Token (chỉ cần quyền <code>gist</code>)</label>
            <input id="s42-cfg-gist-token" type="password" value="${esc(state.githubGistToken)}" placeholder="ghp_... hoặc github_pat_..." style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Gist ID (để trống lần đầu sẽ tự tạo Secret Gist mới)</label>
            <input id="s42-cfg-gist-id" type="text" value="${esc(state.githubGistId)}" placeholder="Tự động điền sau lần đồng bộ đầu tiên" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
        </div>
        <label style="display:inline-flex;align-items:center;gap:6px;margin-top:10px;font-size:12.5px;cursor:pointer;">
          <input id="s42-cfg-sync-enabled" type="checkbox" ${state.syncEnabled ? 'checked' : ''} />
          <span>Tự động đẩy dữ liệu sang App Điện thoại sau mỗi lần quét DMS</span>
        </label>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button class="s42-btn ok" id="s42-btn-sync-now" type="button">☁️ Đồng bộ lên Điện thoại ngay</button>
          <button class="s42-btn" id="s42-btn-copy-mobile-json" type="button">📋 Copy gói dữ liệu (dán tay lên điện thoại)</button>
          <span style="font-size:11.5px;color:#64748b;">${state.lastSyncedAt ? `Đồng bộ gần nhất: ${new Date(state.lastSyncedAt).toLocaleString('vi-VN')}` : 'Chưa đồng bộ lần nào'}</span>
        </div>
      </div>

      <div class="s42-card">
        <strong style="font-size:14px;">🔎 Công cụ Bước 0 – Dump Sample Schema (ẩn PII)</strong>
        <p style="font-size:12.5px;color:#64748b;margin:4px 0 10px;">
          Nếu có trường nào báo "KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay" hoặc DTR chưa hiện ảnh, bấm chạy công cụ này để xuất cây key/kiểu dữ liệu JSON (đã ẩn toàn bộ SĐT/CCCD/tên KH) gửi lại để tinh chỉnh mapping chính xác 100%.
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <button class="s42-btn" id="s42-btn-dump-sample" type="button">▶ Chạy dumpSample()</button>
          <button class="s42-btn" id="s42-btn-copy-dump" type="button" ${state.lastDumpJson ? '' : 'disabled'}>📋 Copy JSON Schema</button>
        </div>
        <textarea id="s42-dump-out" class="s42-zalo-box" rows="8" readonly placeholder="Kết quả schema JSON Bước 0 sẽ hiển thị tại đây...">${esc(state.lastDumpJson)}</textarea>
      </div>
    `;
  }

  function renderActiveTab() {
    const wcCnt = state.lastScan ? state.lastScan.wcResults.length : 0;
    const wtCnt = state.lastScan ? state.lastScan.wtResults.length : 0;
    const memEnabledCnt = (state.tier2Memories || []).filter((m) => m.enabled !== false).length;
    const ops = state.lastScan?.opsControl;
    const effectiveWoOps = state.woDeepScan?.woOps || ops?.woOps || null;
    const opsCnt =
      (ops?.returnedWatch?.total || 0) +
      (effectiveWoOps?.missingWcAlerts?.length || 0) +
      (effectiveWoOps?.agingWos?.filter((x) => x.severity === SEVERITY.RED).length || 0);
    const partsRedCnt = state.partsScan?.audit?.counts?.red || 0;
    const missingWcUrgent = (effectiveWoOps?.missingWcAlerts || []).filter((x) => x.severity === SEVERITY.RED).length;
    const urgentTotal =
      (ops?.morningBriefing?.counts?.returnedUrgent || 0) +
      missingWcUrgent +
      (ops?.morningBriefing?.counts?.pendingUrgent || 0) +
      partsRedCnt;

    overlay.querySelector('#s42-cnt-wc').textContent = String(wcCnt);
    overlay.querySelector('#s42-cnt-wt').textContent = String(wtCnt);
    const t2CntEl = overlay.querySelector('#s42-cnt-tier2');
    if (t2CntEl) t2CntEl.textContent = String(memEnabledCnt);
    const opsCntEl = overlay.querySelector('#s42-cnt-ops');
    if (opsCntEl) opsCntEl.textContent = String(opsCnt);
    const woMissBadgeEl = overlay.querySelector('#s42-cnt-wo-missing');
    if (woMissBadgeEl) {
      const missCnt = effectiveWoOps?.missingWcAlerts?.length || 0;
      if (state.woDeepScan || missCnt > 0) {
        woMissBadgeEl.textContent = String(missCnt);
        woMissBadgeEl.style.display = 'inline-block';
        woMissBadgeEl.style.background = missCnt > 0 ? '#dc2626' : '#0d8a55';
      } else {
        woMissBadgeEl.style.display = 'none';
      }
    }
    const partsCntEl = overlay.querySelector('#s42-cnt-parts');
    if (partsCntEl) partsCntEl.textContent = String(partsRedCnt);
    const vehCntEl = overlay.querySelector('#s42-cnt-vehicles');
    if (vehCntEl) vehCntEl.textContent = String(state.vehScan?.analysis?.summary?.totalAll || 0);
    const rsaMissingCnt = state.rsaScan?.analysis?.summary?.missingTotal || 0;
    const rsaTabCntEl = overlay.querySelector('#s42-cnt-rsa-tab');
    if (rsaTabCntEl) rsaTabCntEl.textContent = String(rsaMissingCnt);
    const rsaQuickBadgeEl = overlay.querySelector('#s42-cnt-rsa-missing');
    if (rsaQuickBadgeEl) {
      if (state.rsaScan || rsaMissingCnt > 0) {
        rsaQuickBadgeEl.textContent = String(rsaMissingCnt);
        rsaQuickBadgeEl.style.display = 'inline-block';
        rsaQuickBadgeEl.style.background = rsaMissingCnt > 0 ? '#111827' : '#0d8a55';
      } else {
        rsaQuickBadgeEl.style.display = 'none';
      }
    }
    const urgCntEl = overlay.querySelector('#s42-cnt-urgent');
    if (urgCntEl) urgCntEl.textContent = String(urgentTotal);

    overlay.querySelectorAll('.s42-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === state.activeTab);
    });

    if (state.activeTab === 'briefing') bodyEl.innerHTML = renderBriefingTab();
    else if (state.activeTab === 'rsa') bodyEl.innerHTML = renderRsaTab();
    else if (state.activeTab === 'revenue') bodyEl.innerHTML = renderRevenueTab();
    else if (state.activeTab === 'vehicles') bodyEl.innerHTML = renderVehiclesTab();
    else if (state.activeTab === 'zalo') bodyEl.innerHTML = renderZaloTab();
    else if (state.activeTab === 'wc') bodyEl.innerHTML = renderWcTab();
    else if (state.activeTab === 'wt') bodyEl.innerHTML = renderWtTab();
    else if (state.activeTab === 'parts') bodyEl.innerHTML = renderPartsTab();
    else if (state.activeTab === 'ops') bodyEl.innerHTML = renderOpsTab();
    else if (state.activeTab === 'tier2') bodyEl.innerHTML = renderTier2Tab();
    else if (state.activeTab === 'overview') bodyEl.innerHTML = renderOverviewTab();
    else if (state.activeTab === 'config') bodyEl.innerHTML = renderConfigTab();

    bindDynamicEvents();
  }

  async function runRsaMissingWtScan() {
    if (state.isScanningRsa) return;
    const epInp = bodyEl.querySelector('#s42-rsa-ep');
    if (epInp) {
      const badEp = /^(exports|inventory\/adjustments|warranty\/towings|warranty\/claims|work-orders)(\/|$)/i;
      const rawEp = epInp.value.trim();
      state.rsaEndpoint = badEp.test(rawEp) ? '' : rawEp;
    }
    state.isScanningRsa = true;
    closeMediaDrawer();
    state.activeTab = 'rsa';
    renderActiveTab();

    const quickBtn = overlay.querySelector('#s42-btn-scan-rsa-quick');
    const tabBtn = bodyEl.querySelector('#s42-btn-scan-rsa');
    if (quickBtn) quickBtn.disabled = true;
    if (tabBtn) tabBtn.disabled = true;

    statusEl.textContent = 'Đang đối chiếu hồ sơ cứu hộ RSA với Đề xuất cứu hộ (WT) Mở / Nháp / Chưa úp...';
    try {
      const res = await scanRsaMissingWt({
        config: getEffectiveConfig(),
        customRsaEndpoint: state.rsaEndpoint,
        onlyCompletedRsa: state.rsaOnlyCompleted,
        lookbackDays: state.rsaLookbackDays,
        onProgress: (m) => {
          statusEl.textContent = m;
        },
      });
      state.rsaScan = res;
      state.lastRsaDiagJson = JSON.stringify(res.discovery?.diagnosticJson || {}, null, 2);
      if (res.discovery?.winningRsaEndpoint) {
        state.rsaEndpoint = res.discovery.winningRsaEndpoint;
      }
      persistState();
      if (res.sessionExpired) {
        statusEl.textContent = 'Phiên DMS hết hạn (401) — hãy tải lại trang DMS rồi thử lại.';
        toast('Phiên DMS đã hết hạn, hãy tải lại trang DMS nha!');
      } else {
        const s = res.analysis.summary;
        const rlTxt = res.rateLimited ? ' (DMS tạm giới hạn 429 ở cuối)' : '';
        statusEl.textContent = `RSA → WT: Có ${s.missingTotal} hồ sơ cần xử lý (${s.noWtCount} chưa tạo WT • ${s.draftOpenWtCount} WT Mở/Nháp • ${s.returnedWtCount} bị trả về)${rlTxt}.`;
        toast(
          s.missingTotal > 0
            ? `Phát hiện ${s.missingTotal} hồ sơ cứu hộ chưa úp xong WT (${s.noWtCount} chưa tạo, ${s.draftOpenWtCount} mở/nháp)!`
            : 'Tuyệt vời! Không có hồ sơ cứu hộ / WT tồn chưa úp.'
        );
      }
      renderActiveTab();
    } catch (err) {
      statusEl.textContent = 'Lỗi quét RSA chưa úp WT: ' + err.message;
      toast('Lỗi quét RSA chưa úp WT: ' + err.message);
    } finally {
      state.isScanningRsa = false;
      if (quickBtn) quickBtn.disabled = false;
      const refreshedTabBtn = bodyEl.querySelector('#s42-btn-scan-rsa');
      if (refreshedTabBtn) refreshedTabBtn.disabled = false;
    }
  }

  async function runWoMissingWcDeepScan() {
    if (state.isScanningWoMissing) return;
    state.isScanningWoMissing = true;
    closeMediaDrawer();
    state.activeTab = 'ops';
    state.opsSubTab = 'wo';
    renderActiveTab();

    const quickBtn = overlay.querySelector('#s42-btn-scan-wo-quick');
    const tabBtn = bodyEl.querySelector('#s42-btn-scan-wo-missing');
    if (quickBtn) quickBtn.disabled = true;
    if (tabBtn) tabBtn.disabled = true;

    statusEl.textContent = `Đang dò lệnh WO hạng mục W đã quyết toán chưa úp lên WC (${state.woMissingLookbackDays} ngày)...`;
    try {
      const cachedHydrated = [
        ...(state.woDeepScan?.enrichedWos || []),
        ...(state.revScan?.enrichedWos || []),
      ];
      const res = await scanSettledWoMissingWc({
        config: getEffectiveConfig(),
        lookbackDays: state.woMissingLookbackDays,
        settledOnly: state.woMissingSettledOnly,
        cachedWcList: state.lastScan?.rawWcList || state.woDeepScan?.rawWcList || [],
        cachedWoList: state.lastScan?.rawWoList || [],
        cachedHydratedWos: cachedHydrated,
        onProgress: (m) => {
          statusEl.textContent = m;
        },
      });
      state.woDeepScan = res;
      state.lastWoMissingDiagJson = JSON.stringify(res.diagnosticJson || {}, null, 2);
      if (state.lastScan?.opsControl) {
        state.lastScan.opsControl.woOps = res.woOps;
        if (Array.isArray(res.enrichedWos) && res.enrichedWos.length > 0) {
          state.lastScan.rawWoList = res.enrichedWos;
        }
      }
      if (res.sessionExpired) {
        statusEl.textContent = 'Phiên DMS hết hạn (401) — hãy tải lại trang DMS rồi thử lại.';
        toast('Phiên DMS đã hết hạn, hãy tải lại trang DMS nha!');
      } else {
        const foundCnt = res.woOps.missingWcAlerts.length;
        const rlTxt = res.rateLimited ? ' (DMS tạm giới hạn 429 ở cuối, vẫn giữ đủ phần đã soi)' : '';
        statusEl.textContent = `Có ${foundCnt} lệnh WO hạng mục W đã quyết toán chưa úp WC (${res.woOps.noWcCount} chưa tạo, ${res.woOps.draftOnlyWcCount} mới nháp)${rlTxt}.`;
        toast(
          foundCnt > 0
            ? `Đang có ${foundCnt} lệnh WO hạng mục W chưa úp bảo hành WC!`
            : 'Tuyệt vời! Không có lệnh WO hạng mục W nào bị sót chưa úp WC.'
        );
      }
      renderActiveTab();
    } catch (err) {
      statusEl.textContent = 'Lỗi dò WO thiếu WC: ' + err.message;
      toast('Lỗi dò WO thiếu WC: ' + err.message);
    } finally {
      state.isScanningWoMissing = false;
      if (quickBtn) quickBtn.disabled = false;
      const refreshedTabBtn = bodyEl.querySelector('#s42-btn-scan-wo-missing');
      if (refreshedTabBtn) refreshedTabBtn.disabled = false;
    }
  }

  function buildFullSyncOptions() {
    return {
      includeNeedPhoto: state.includeNeedPhotoInZalo,
      woOps: state.woDeepScan?.woOps || state.lastScan?.opsControl?.woOps || null,
      returnedWatch: state.lastScan?.opsControl?.returnedWatch || null,
      partsAudit: state.partsScan?.audit || null,
      dailyRevenue: state.revScan?.report || null,
      vehicleStock: state.vehScan?.analysis || null,
      rsaMissingWt: state.rsaScan?.analysis || null,
    };
  }

  async function syncScanToMobile(silent = false) {
    if (!state.lastScan && !state.woDeepScan && !state.revScan && !state.vehScan && !state.rsaScan) return;
    if (!state.githubGistToken) return;
    try {
      const payload = buildMobileSyncPayload(state.lastScan || { wcResults: [], wtResults: [] }, buildFullSyncOptions());
      const res = await pushSnapshotToGist({
        token: state.githubGistToken,
        gistId: state.githubGistId,
        payload,
      });
      state.githubGistId = res.gistId;
      state.lastSyncedAt = res.updatedAt;
      persistState();
      if (!silent) {
        toast(`Đã đồng bộ lên Điện thoại! (Gist ID: ${res.gistId})`);
        if (state.activeTab === 'config') renderActiveTab();
      }
    } catch (err) {
      if (!silent) toast('Lỗi đồng bộ điện thoại: ' + err.message);
    }
  }

  function bindDynamicEvents() {
    // Báo cáo Doanh thu hàng ngày controls
    const revDateInp = bodyEl.querySelector('#s42-rev-date');
    if (revDateInp) {
      revDateInp.addEventListener('change', () => {
        if (revDateInp.value) {
          state.revDate = revDateInp.value;
          renderActiveTab();
        }
      });
    }

    const revVatSel = bodyEl.querySelector('#s42-rev-vat');
    if (revVatSel) {
      revVatSel.addEventListener('change', () => {
        state.revVatMode = revVatSel.value;
        persistState();
        renderActiveTab();
      });
    }

    const revDateModeSel = bodyEl.querySelector('#s42-rev-datemode');
    if (revDateModeSel) {
      revDateModeSel.addEventListener('change', () => {
        state.revDateMode = revDateModeSel.value;
        persistState();
        renderActiveTab();
      });
    }

    const scanRevBtn = bodyEl.querySelector('#s42-btn-scan-revenue');
    if (scanRevBtn) {
      scanRevBtn.addEventListener('click', async () => {
        scanRevBtn.disabled = true;
        statusEl.textContent = `Đang tải dữ liệu Báo cáo Doanh thu tháng ${state.revDate.slice(5, 7)}/${state.revDate.slice(0, 4)} từ DMS...`;
        try {
          const revRes = await scanDailyRevenueData({
            config: getEffectiveConfig(),
            reportDate: state.revDate,
            vatMode: state.revVatMode,
            dateMode: state.revDateMode,
            cachedWoList: state.lastScan?.rawWoList || [],
            monthlyTargetsOverride: state.revTargetsOverride,
            ytdOpeningOverride: state.revOpeningOverride,
            cvdvPresetsOverride: buildMergedCvdvPresets(),
            onProgress: (m) => {
              statusEl.textContent = m;
            },
          });
          state.revScan = revRes;
          state.lastRevDiagJson = JSON.stringify(revRes.diagnosticJson || {}, null, 2);
          if (revRes.sessionExpired) {
            statusEl.textContent = 'Phiên DMS hết hạn (401) — tải lại trang DMS rồi bấm lại nha anh.';
            toast('Phiên DMS đã hết hạn, anh tải lại trang DMS nha!');
          } else if (revRes.rateLimited) {
            const r = revRes.report;
            statusEl.textContent = `DMS tạm giới hạn tốc độ (429) — đã hiển thị ${r.matchedWoDay} WO trong ngày / ${r.matchedWoMtd} WO luỹ kế đã tải được. Đợi ~15 giây bấm lại để tải đủ nếu cần.`;
            toast(`Đã lấy được ${r.matchedWoMtd} WO trước khi DMS giới hạn tốc độ!`);
          } else {
            const r = revRes.report;
            statusEl.textContent = `Báo cáo Doanh thu ${state.revDate}: ${r.matchedWoDay} WO trong ngày / ${r.matchedWoMtd} WO luỹ kế tháng.`;
            toast(`Xong Báo cáo Doanh thu (${r.matchedWoDay} xe trong ngày, ${r.matchedWoMtd} xe luỹ kế tháng)!`);
          }
          renderActiveTab();
        } catch (err) {
          statusEl.textContent = 'Lỗi tải Báo cáo Doanh thu: ' + err.message;
          toast('Lỗi tải Báo cáo Doanh thu: ' + err.message);
        } finally {
          scanRevBtn.disabled = false;
        }
      });
    }

    const toggleRevEditBtn = bodyEl.querySelector('#s42-btn-rev-toggle-edit');
    if (toggleRevEditBtn) {
      toggleRevEditBtn.addEventListener('click', () => {
        state.revEditTargets = !state.revEditTargets;
        renderActiveTab();
      });
    }

    const saveRevTargetsBtn = bodyEl.querySelector('#s42-btn-rev-save-targets');
    if (saveRevTargetsBtn) {
      saveRevTargetsBtn.addEventListener('click', () => {
        const nextTargets = { ...state.revTargetsOverride };
        const nextOpen = { ...state.revOpeningOverride };
        bodyEl.querySelectorAll('.s42-rev-target-inp').forEach((inp) => {
          const k = inp.getAttribute('data-key');
          nextTargets[k] = inp.value.trim() === '' ? null : Number(inp.value);
        });
        bodyEl.querySelectorAll('.s42-rev-open-inp').forEach((inp) => {
          const k = inp.getAttribute('data-key');
          nextOpen[k] = inp.value.trim() === '' ? 0 : Number(inp.value);
        });
        const nextCvdv = { ...state.revCvdvOverrides };
        bodyEl.querySelectorAll('.s42-rev-cvdv-target').forEach((inp) => {
          const k = inp.getAttribute('data-key');
          if (!nextCvdv[k]) nextCvdv[k] = {};
          nextCvdv[k].monthlyTarget = inp.value.trim() === '' ? null : Number(inp.value);
        });
        bodyEl.querySelectorAll('.s42-rev-cvdv-open').forEach((inp) => {
          const k = inp.getAttribute('data-key');
          if (!nextCvdv[k]) nextCvdv[k] = {};
          nextCvdv[k].ytdOpening = inp.value.trim() === '' ? 0 : Number(inp.value);
        });
        state.revTargetsOverride = nextTargets;
        state.revOpeningOverride = nextOpen;
        state.revCvdvOverrides = nextCvdv;
        state.revEditTargets = false;
        persistState();
        renderActiveTab();
        toast('Đã lưu Chỉ tiêu & Đầu kì mới và tính lại toàn bộ báo cáo!');
      });
    }

    const resetRevTargetsBtn = bodyEl.querySelector('#s42-btn-rev-reset-targets');
    if (resetRevTargetsBtn) {
      resetRevTargetsBtn.addEventListener('click', () => {
        state.revTargetsOverride = {};
        state.revOpeningOverride = {};
        state.revCvdvOverrides = {};
        persistState();
        renderActiveTab();
        toast('Đã khôi phục Chỉ tiêu & Đầu kì mặc định!');
      });
    }

    const exportRevXlsxBtn = bodyEl.querySelector('#s42-btn-rev-export-xlsx');
    if (exportRevXlsxBtn) {
      exportRevXlsxBtn.addEventListener('click', async () => {
        try {
          exportRevXlsxBtn.disabled = true;
          const XLSX = await loadSheetJsOnDemand();
          const rep = getCurrentRevenueReport();
          const wb = XLSX.utils.book_new();
          const ws = XLSX.utils.aoa_to_sheet(rep.excelAoA);
          ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];
          ws['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 14 }];
          XLSX.utils.book_append_sheet(wb, ws, 'BaoCaoDoanhThu');
          XLSX.writeFile(wb, `S42001_BaoCaoDoanhThu_${rep.reportDate}.xlsx`);
          toast('Đã xuất file Excel Báo cáo Doanh thu chuẩn mẫu!');
        } catch (err) {
          toast('Lỗi xuất Excel: ' + err.message);
        } finally {
          exportRevXlsxBtn.disabled = false;
        }
      });
    }

    const copyRevDiagBtn = bodyEl.querySelector('#s42-btn-copy-rev-diag');
    if (copyRevDiagBtn) {
      copyRevDiagBtn.addEventListener('click', async () => {
        if (!state.lastRevDiagJson) return;
        await copyClipboard(state.lastRevDiagJson);
        toast('Đã copy chẩn đoán API Doanh thu (đã ẩn PII)! Anh dán gửi em nha.');
      });
    }

    // Copy nhanh mọi ô Zalo theo data-ta (Việc gấp, Phụ tùng, Trả về 3 ngày, WO, Bảng kê WCS)
    bodyEl.querySelectorAll('.s42-copy-inline').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const taId = btn.getAttribute('data-ta');
        const ta = taId ? bodyEl.querySelector(`#${taId}`) : null;
        if (!ta || !ta.value.trim()) return toast('Chưa có nội dung để copy.');
        await copyClipboard(ta.value);
        toast('Đã copy tin nhắn Zalo!');
      });
    });

    bodyEl.querySelectorAll('[data-jump-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-jump-tab');
        if (target) {
          state.activeTab = target;
          renderActiveTab();
        }
      });
    });

    bodyEl.querySelectorAll('[data-jump-ops]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.getAttribute('data-jump-ops') || 'wo';
        state.activeTab = 'ops';
        state.opsSubTab = sub;
        renderActiveTab();
      });
    });

    bodyEl.querySelectorAll('.s42-ops-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.opsSubTab = btn.getAttribute('data-sub') || 'wo';
        renderActiveTab();
      });
    });

    const woLookbackSel = bodyEl.querySelector('#s42-wo-lookback');
    if (woLookbackSel) {
      woLookbackSel.addEventListener('change', () => {
        state.woMissingLookbackDays = Number(woLookbackSel.value || 30);
        persistState();
      });
    }

    const woSettledOnlyChk = bodyEl.querySelector('#s42-wo-settled-only');
    if (woSettledOnlyChk) {
      woSettledOnlyChk.addEventListener('change', () => {
        state.woMissingSettledOnly = Boolean(woSettledOnlyChk.checked);
        persistState();
      });
    }

    bodyEl.querySelectorAll('.s42-wo-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.woMissingFilter = btn.getAttribute('data-wf') || 'ALL';
        renderActiveTab();
      });
    });

    const scanWoMissingBtn = bodyEl.querySelector('#s42-btn-scan-wo-missing');
    if (scanWoMissingBtn) {
      scanWoMissingBtn.addEventListener('click', () => runWoMissingWcDeepScan());
    }

    const copyWoTsvBtn = bodyEl.querySelector('#s42-btn-copy-wo-tsv');
    if (copyWoTsvBtn) {
      copyWoTsvBtn.addEventListener('click', async () => {
        const list = (state.woDeepScan?.woOps || state.lastScan?.opsControl?.woOps)?.missingWcAlerts || [];
        if (list.length === 0) return toast('Chưa có dữ liệu WO thiếu WC để copy.');
        await copyClipboard(buildMissingWcTsv(list));
        toast(`Đã copy bảng ${list.length} lệnh WO thiếu WC (TSV) dán thẳng Excel!`);
      });
    }

    const exportWoXlsxBtn = bodyEl.querySelector('#s42-btn-export-wo-xlsx');
    if (exportWoXlsxBtn) {
      exportWoXlsxBtn.addEventListener('click', async () => {
        const list = (state.woDeepScan?.woOps || state.lastScan?.opsControl?.woOps)?.missingWcAlerts || [];
        if (list.length === 0) return toast('Chưa có dữ liệu WO thiếu WC để xuất Excel.');
        try {
          exportWoXlsxBtn.disabled = true;
          const XLSX = await loadSheetJsOnDemand();
          const rows = list.map((m, idx) => ({
            STT: idx + 1,
            'Mã WO': m.workOrderNumber,
            'Biển số': m.licensePlate,
            VIN: m.vin,
            'CVDV (họ tên đầy đủ)': m.cvdvFullName,
            'Trạng thái WO': m.settledLabel || m.woStatus || '',
            'Ngày quyết toán': m.settledAt ? new Date(m.settledAt).toLocaleDateString('vi-VN') : '',
            'Số hạng mục W': m.wCount || 0,
            'Chi tiết hạng mục W': m.wSummary || m.warrantyLabel || '',
            'Giá trị W ước tính': m.wTotalAmount ? Math.round(m.wTotalAmount) : 0,
            'Trạng thái WC':
              m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
                ? `Mới tạo nháp (${m.draftWcNumber || 'DRAFT'})`
                : 'Chưa tạo WC',
            'Hạn nộp 7 ngày': m.deadlineDate ? new Date(m.deadlineDate).toLocaleDateString('vi-VN') : '',
            'Còn lại (ngày)': m.remainingDays,
          }));
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'WO_Thieu_WC');
          const zaloGroups = buildMissingWcZaloGroups(list);
          if (zaloGroups.length > 0) {
            XLSX.utils.book_append_sheet(
              wb,
              XLSX.utils.json_to_sheet(
                zaloGroups.map((g) => ({
                  'CVDV (họ tên đầy đủ)': g.cvdvFullName,
                  'Số WO thiếu WC': g.count,
                  'Quá hạn >7d': g.overdueCount,
                  'Tin nhắn Zalo': g.zaloMessage,
                }))
              ),
              'NhacZalo_CVDV'
            );
          }
          XLSX.writeFile(wb, `S42001_WO_QuyetToan_ThieuWC_${new Date().toISOString().slice(0, 10)}.xlsx`);
          toast(`Đã xuất Excel ${list.length} lệnh WO quyết toán thiếu WC!`);
        } catch (err) {
          toast('Lỗi xuất Excel: ' + err.message);
        } finally {
          exportWoXlsxBtn.disabled = false;
        }
      });
    }

    const copyWoDiagBtn = bodyEl.querySelector('#s42-btn-copy-wo-diag');
    if (copyWoDiagBtn) {
      copyWoDiagBtn.addEventListener('click', async () => {
        if (!state.lastWoMissingDiagJson) return;
        await copyClipboard(state.lastWoMissingDiagJson);
        toast('Đã copy chẩn đoán WO (đã ẩn PII)! Anh dán gửi em nha.');
      });
    }

    // Tab 🚗 Kho xe mới & Xe đang đặt (Bán hàng DMS)
    bodyEl.querySelectorAll('.s42-veh-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vehSubTab = btn.getAttribute('data-vsub') || 'models';
        renderActiveTab();
      });
    });

    bodyEl.querySelectorAll('.s42-veh-pick-model').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vehModelFilter = btn.getAttribute('data-model') || 'ALL';
        state.vehSubTab = btn.getAttribute('data-target') || 'in_stock';
        renderActiveTab();
      });
    });

    const vehClearFilterBtn = bodyEl.querySelector('#s42-veh-clear-filter');
    if (vehClearFilterBtn) {
      vehClearFilterBtn.addEventListener('click', () => {
        state.vehModelFilter = 'ALL';
        state.vehSearchQuery = '';
        renderActiveTab();
      });
    }

    const vehSalesMonthSel = bodyEl.querySelector('#s42-veh-sales-month');
    if (vehSalesMonthSel) {
      vehSalesMonthSel.addEventListener('change', () => {
        state.vehSalesMonth = vehSalesMonthSel.value || state.vehSalesMonth;
        if (state.vehScan?.rawData) {
          state.vehScan.analysis = analyzeVehicleStock(
            state.vehScan.rawData,
            getEffectiveConfig(),
            new Date(),
            { salesMonth: state.vehSalesMonth }
          );
        }
        renderActiveTab();
      });
    }

    bodyEl.querySelectorAll('.s42-veh-sold-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vehSoldFilter = btn.getAttribute('data-sfilter') || 'ALL';
        renderActiveTab();
      });
    });

    const copyVehSoldTsvBtn = bodyEl.querySelector('#s42-btn-copy-veh-sold-tsv');
    if (copyVehSoldTsvBtn) {
      copyVehSoldTsvBtn.addEventListener('click', async () => {
        const ms = state.vehScan?.analysis?.monthlySales;
        if (!ms) return toast('Chưa có dữ liệu xuất bán tháng để copy.');
        await copyClipboard(ms.tsvText);
        toast(`Đã copy bảng TSV Xuất bán ${ms.monthLabel} (${ms.soldTotalCount} xe)!`);
      });
    }

    const vehModelFilterSel = bodyEl.querySelector('#s42-veh-model-filter');
    if (vehModelFilterSel) {
      vehModelFilterSel.addEventListener('change', () => {
        state.vehModelFilter = vehModelFilterSel.value || 'ALL';
        renderActiveTab();
      });
    }

    const vehSearchInp = bodyEl.querySelector('#s42-veh-search');
    if (vehSearchInp) {
      vehSearchInp.addEventListener('input', () => {
        state.vehSearchQuery = vehSearchInp.value || '';
        clearTimeout(vehSearchInp._t);
        vehSearchInp._t = setTimeout(() => {
          const curPos = vehSearchInp.selectionStart || 0;
          renderActiveTab();
          const nextInp = bodyEl.querySelector('#s42-veh-search');
          if (nextInp) {
            nextInp.focus();
            try {
              nextInp.setSelectionRange(curPos, curPos);
            } catch (_) {
              // bỏ qua
            }
          }
        }, 250);
      });
    }

    const scanVehBtn = bodyEl.querySelector('#s42-btn-scan-vehicles');
    if (scanVehBtn) {
      scanVehBtn.addEventListener('click', async () => {
        if (state.isScanningVehicles) return;
        const badEp = /^(exports|inventory\/adjustments)(\/|$)/i;
        const rawInvEp = bodyEl.querySelector('#s42-veh-ep-inv')?.value.trim() ?? state.vehInventoryEndpoint;
        const rawOrdEp = bodyEl.querySelector('#s42-veh-ep-ord')?.value.trim() ?? state.vehOrderEndpoint;
        const recEp = bodyEl.querySelector('#s42-veh-ep-rec')?.value.trim() ?? state.vehReceivableEndpoint;
        const rawSoldEp = bodyEl.querySelector('#s42-veh-ep-sold')?.value.trim() ?? state.vehSalesInvoiceEndpoint;
        state.vehInventoryEndpoint = badEp.test(rawInvEp) ? '' : rawInvEp;
        state.vehOrderEndpoint = badEp.test(rawOrdEp) ? '' : rawOrdEp;
        state.vehReceivableEndpoint = recEp;
        state.vehSalesInvoiceEndpoint = badEp.test(rawSoldEp) ? '' : rawSoldEp;
        state.isScanningVehicles = true;
        scanVehBtn.disabled = true;
        statusEl.textContent = 'Đang dò & quét Tồn kho xe mới, Xe đang đặt, Xuất hóa đơn/Xuất bán tháng & Công nợ...';
        try {
          const vRes = await scanVehicleStock({
            config: getEffectiveConfig(),
            customInventoryEndpoint: state.vehInventoryEndpoint,
            customOrderEndpoint: state.vehOrderEndpoint,
            customReceivableEndpoint: state.vehReceivableEndpoint,
            customSalesInvoiceEndpoint: state.vehSalesInvoiceEndpoint,
            salesMonth: state.vehSalesMonth,
            onProgress: (m) => {
              statusEl.textContent = m;
            },
          });
          state.vehScan = vRes;
          state.lastVehDiagJson = JSON.stringify(vRes.discovery?.diagnosticJson || {}, null, 2);
          if (vRes.discovery?.winningInventoryEndpoint) {
            state.vehInventoryEndpoint = vRes.discovery.winningInventoryEndpoint;
          }
          if (vRes.discovery?.winningOrderEndpoint) {
            state.vehOrderEndpoint = vRes.discovery.winningOrderEndpoint;
          }
          if (vRes.discovery?.winningReceivableEndpoint) {
            state.vehReceivableEndpoint = vRes.discovery.winningReceivableEndpoint;
          }
          if (vRes.discovery?.winningSalesInvoiceEndpoint) {
            state.vehSalesInvoiceEndpoint = vRes.discovery.winningSalesInvoiceEndpoint;
          }
          if (vRes.analysis && vRes.analysis.summary.totalAll === 0 && vRes.analysis.monthlySales?.soldTotalCount > 0) {
            state.vehSubTab = 'sold_month';
          }
          persistState();
          if (vRes.sessionExpired) {
            statusEl.textContent = 'Phiên DMS hết hạn (401) — hãy tải lại trang DMS rồi thử lại.';
            toast('Phiên DMS đã hết hạn, hãy tải lại trang DMS nha!');
          } else if (vRes.analysis) {
            const s = vRes.analysis.summary;
            const ms = vRes.analysis.monthlySales;
            const moneyTxt = s.totalValueVnd > 0 ? ` • Kho ${vehFmtVndShort(s.totalValueVnd)}` : '';
            const soldTxt = ms ? ` • Xuất bán ${ms.monthLabel}: ${ms.soldTotalCount} xe (HĐ ${ms.invoicedCount})` : '';
            statusEl.textContent = `Bán xe & Kho: Tổng ${s.totalAll} xe (Sẵn kho ${s.inStockCount} • Đang đặt ${s.onOrderCount}${moneyTxt})${soldTxt}.`;
            toast(`Quét xong: Kho ${s.totalAll} xe • Xuất bán ${ms?.monthLabel || ''}: ${ms?.soldTotalCount || 0} xe!`);
          } else {
            statusEl.textContent = 'Chưa thấy API Bán xe / Xuất HĐ / Kho xe — hãy mở trang Hóa đơn / Hợp đồng / Kho xe trên DMS rồi bấm Quét lại.';
            toast('Hãy mở trang Hóa đơn / Hợp đồng / Kho xe trên DMS rồi bấm Quét lại, hoặc Copy chẩn đoán API gửi em nha!');
          }
          renderActiveTab();
        } catch (err) {
          statusEl.textContent = 'Lỗi quét Kho xe & Xuất bán: ' + err.message;
          toast('Lỗi quét Kho xe & Xuất bán: ' + err.message);
        } finally {
          state.isScanningVehicles = false;
          const refreshedBtn = bodyEl.querySelector('#s42-btn-scan-vehicles');
          if (refreshedBtn) refreshedBtn.disabled = false;
        }
      });
    }

    const copyVehTsvBtn = bodyEl.querySelector('#s42-btn-copy-veh-tsv');
    if (copyVehTsvBtn) {
      copyVehTsvBtn.addEventListener('click', async () => {
        const analysis = state.vehScan?.analysis;
        if (!analysis) return toast('Chưa có dữ liệu Kho xe mới để copy.');
        await copyClipboard(analysis.tsvText);
        toast('Đã copy bảng tổng hợp Tồn kho xe mới (TSV) dán thẳng Excel!');
      });
    }

    const exportVehXlsxBtn = bodyEl.querySelector('#s42-btn-export-veh-xlsx');
    if (exportVehXlsxBtn) {
      exportVehXlsxBtn.addEventListener('click', async () => {
        const analysis = state.vehScan?.analysis;
        if (!analysis) return toast('Chưa có dữ liệu Kho xe mới để xuất Excel.');
        try {
          exportVehXlsxBtn.disabled = true;
          const XLSX = await loadSheetJsOnDemand();
          const sheets = buildVehicleStockExcelSheets(analysis);
          const wb = XLSX.utils.book_new();
          for (const sh of sheets) {
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sh.rows), sh.name);
          }
          XLSX.writeFile(wb, `S42001_TonKho_XeMoi_${new Date().toISOString().slice(0, 10)}.xlsx`);
          toast(`Đã xuất Excel Tồn kho xe mới (${analysis.summary.totalAll} xe)!`);
        } catch (err) {
          toast('Lỗi xuất Excel: ' + err.message);
        } finally {
          exportVehXlsxBtn.disabled = false;
        }
      });
    }

    const copyVehDiagBtn = bodyEl.querySelector('#s42-btn-copy-veh-diag');
    if (copyVehDiagBtn) {
      copyVehDiagBtn.addEventListener('click', async () => {
        if (!state.lastVehDiagJson) return;
        await copyClipboard(state.lastVehDiagJson);
        toast('Đã copy chẩn đoán API Xe mới (đã ẩn PII)! Anh dán gửi em nha.');
      });
    }

    // Tab 🚨 RSA chưa úp WT (Mở / Nháp / Bị trả về)
    const scanRsaBtn = bodyEl.querySelector('#s42-btn-scan-rsa');
    if (scanRsaBtn) {
      scanRsaBtn.addEventListener('click', () => runRsaMissingWtScan());
    }

    bodyEl.querySelectorAll('.s42-rsa-filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.rsaFilterType = btn.getAttribute('data-rfilter') || 'ALL';
        renderActiveTab();
      });
    });

    const rsaOnlyCompChk = bodyEl.querySelector('#s42-rsa-only-completed');
    if (rsaOnlyCompChk) {
      rsaOnlyCompChk.addEventListener('change', () => {
        state.rsaOnlyCompleted = rsaOnlyCompChk.checked;
        persistState();
        if (state.rsaScan) runRsaMissingWtScan();
      });
    }

    const rsaLookbackSel = bodyEl.querySelector('#s42-rsa-lookback');
    if (rsaLookbackSel) {
      rsaLookbackSel.addEventListener('change', () => {
        state.rsaLookbackDays = Number(rsaLookbackSel.value || 0);
        persistState();
        if (state.rsaScan) runRsaMissingWtScan();
      });
    }

    const rsaSearchInp = bodyEl.querySelector('#s42-rsa-search');
    if (rsaSearchInp) {
      rsaSearchInp.addEventListener('input', () => {
        state.rsaSearchQuery = rsaSearchInp.value || '';
        clearTimeout(rsaSearchInp._t);
        rsaSearchInp._t = setTimeout(() => {
          const curPos = rsaSearchInp.selectionStart || 0;
          renderActiveTab();
          const nextInp = bodyEl.querySelector('#s42-rsa-search');
          if (nextInp) {
            nextInp.focus();
            try {
              nextInp.setSelectionRange(curPos, curPos);
            } catch (_) {
              // bỏ qua
            }
          }
        }, 250);
      });
    }

    const copyRsaTsvBtn = bodyEl.querySelector('#s42-btn-copy-rsa-tsv');
    if (copyRsaTsvBtn) {
      copyRsaTsvBtn.addEventListener('click', async () => {
        const analysis = state.rsaScan?.analysis;
        if (!analysis) return toast('Chưa có dữ liệu RSA chưa úp WT để copy.');
        await copyClipboard(analysis.tsvText);
        toast(`Đã copy bảng TSV (${analysis.summary.missingTotal} hồ sơ RSA/WT) để dán Excel!`);
      });
    }

    const exportRsaXlsxBtn = bodyEl.querySelector('#s42-btn-export-rsa-xlsx');
    if (exportRsaXlsxBtn) {
      exportRsaXlsxBtn.addEventListener('click', async () => {
        const analysis = state.rsaScan?.analysis;
        if (!analysis) return toast('Chưa có dữ liệu RSA chưa úp WT để xuất Excel.');
        try {
          exportRsaXlsxBtn.disabled = true;
          const XLSX = await loadSheetJsOnDemand();
          const sheets = buildRsaMissingWtExcelSheets(analysis);
          const wb = XLSX.utils.book_new();
          for (const sh of sheets) {
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sh.rows), sh.name);
          }
          XLSX.writeFile(wb, `S42001_RSA_ChuaUp_WT_${new Date().toISOString().slice(0, 10)}.xlsx`);
          toast(`Đã xuất Excel RSA chưa úp WT (${analysis.summary.missingTotal} hồ sơ)!`);
        } catch (err) {
          toast('Lỗi xuất Excel: ' + err.message);
        } finally {
          exportRsaXlsxBtn.disabled = false;
        }
      });
    }

    const copyRsaDiagBtn = bodyEl.querySelector('#s42-btn-copy-rsa-diag');
    if (copyRsaDiagBtn) {
      copyRsaDiagBtn.addEventListener('click', async () => {
        if (!state.lastRsaDiagJson) return;
        await copyClipboard(state.lastRsaDiagJson);
        toast('Đã copy chẩn đoán API RSA (đã ẩn PII)! Anh dán gửi em nha.');
      });
    }

    bodyEl.querySelectorAll('.s42-parts-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.partsFilterType = btn.getAttribute('data-pt') || 'ALL';
        renderActiveTab();
      });
    });

    const scanPartsBtn = bodyEl.querySelector('#s42-btn-scan-parts');
    if (scanPartsBtn) {
      scanPartsBtn.addEventListener('click', async () => {
        scanPartsBtn.disabled = true;
        statusEl.textContent = 'Đang dò & quét đơn đặt hàng Phụ tùng (Thường / VOR / Urgent VOR)...';
        try {
          const pRes = await scanPartsOrders({
            config: getEffectiveConfig(),
            customOrderEndpoint: state.partsOrderEndpoint,
            customInventoryEndpoint: state.partsInventoryEndpoint,
            rawWoList: state.lastScan?.rawWoList || [],
            onProgress: (m) => {
              statusEl.textContent = m;
            },
          });
          state.partsScan = pRes;
          state.lastPartsDiagJson = JSON.stringify(pRes.discovery?.diagnosticJson || {}, null, 2);
          if (pRes.discovery?.winningOrderEndpoint) {
            state.partsOrderEndpoint = pRes.discovery.winningOrderEndpoint;
          }
          if (pRes.discovery?.winningInventoryEndpoint) {
            state.partsInventoryEndpoint = pRes.discovery.winningInventoryEndpoint;
          }
          persistState();
          if (pRes.audit) {
            statusEl.textContent = `Phụ tùng: ${pRes.audit.total} đơn (${pRes.audit.counts.red} đỏ, ${pRes.audit.counts.backorderOrOverdue} quá ETA/BO, ${pRes.audit.counts.receivedUninstalled} về kho chưa lắp).`;
            toast(`Quét xong ${pRes.audit.total} đơn Phụ tùng (${pRes.audit.counts.red} đơn cần xử lý)!`);
          } else if (pRes.discovery?.sessionExpired) {
            statusEl.textContent = 'Phiên DMS hết hạn (401) — hãy tải lại trang DMS rồi thử lại.';
            toast('Phiên DMS đã hết hạn, hãy tải lại trang DMS nha!');
          } else {
            statusEl.textContent = 'Chưa thấy API Đặt hàng Phụ tùng — hãy mở trang Đặt hàng Phụ tùng trên DMS rồi bấm Dò lại.';
            toast('Hãy mở trang Đặt hàng Phụ tùng trên DMS rồi bấm Dò lại, hoặc Copy chẩn đoán gửi em nha!');
          }
          renderActiveTab();
        } catch (err) {
          statusEl.textContent = 'Lỗi quét Phụ tùng: ' + err.message;
          toast('Lỗi quét Phụ tùng: ' + err.message);
        } finally {
          scanPartsBtn.disabled = false;
        }
      });
    }

    const copyPartsDiagBtn = bodyEl.querySelector('#s42-btn-copy-parts-diag');
    if (copyPartsDiagBtn) {
      copyPartsDiagBtn.addEventListener('click', async () => {
        if (!state.lastPartsDiagJson) return;
        await copyClipboard(state.lastPartsDiagJson);
        toast('Đã copy chẩn đoán API Phụ tùng (đã ẩn PII)! Anh dán gửi em nha.');
      });
    }

    // Open Media & DTR Viewer buttons
    bodyEl.querySelectorAll('.s42-open-media').forEach((btn) => {
      btn.addEventListener('click', () => {
        openMediaDrawer(btn.getAttribute('data-type'), btn.getAttribute('data-code'));
      });
    });

    // Zalo tab events
    const incYellow = bodyEl.querySelector('#s42-zalo-include-yellow');
    if (incYellow) {
      incYellow.addEventListener('change', () => {
        state.includeNeedPhotoInZalo = incYellow.checked;
        persistState();
        renderActiveTab();
      });
    }

    bodyEl.querySelectorAll('.s42-copy-cvdv-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = btn.getAttribute('data-idx');
        const ta = bodyEl.querySelector(`#s42-zalo-ta-${idx}`);
        if (ta) {
          await copyClipboard(ta.value);
          toast('Đã copy tin nhắn Zalo cho CVDV!');
        }
      });
    });

    const copyAllZalo = bodyEl.querySelector('#s42-copy-all-zalo');
    if (copyAllZalo) {
      copyAllZalo.addEventListener('click', async () => {
        const boxes = Array.from(bodyEl.querySelectorAll('.s42-zalo-box'));
        const joined = boxes.map((b) => b.value.trim()).filter(Boolean).join('\n\n---\n\n');
        if (!joined) return toast('Không có tin nhắn nào để copy.');
        await copyClipboard(joined);
        toast(`Đã copy toàn bộ ${boxes.length} tin nhắn Zalo!`);
      });
    }

    // Copy DMS Comment buttons
    bodyEl.querySelectorAll('.s42-copy-comment').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await copyClipboard(btn.getAttribute('data-text') || '');
        toast('Đã copy Comment trả về DMS!');
      });
    });

    // WT Google Maps km inline input
    bodyEl.querySelectorAll('.s42-km-input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const code = inp.getAttribute('data-code');
        const val = inp.value.trim();
        if (val === '') delete state.gmapsKmByCode[code];
        else state.gmapsKmByCode[code] = Number(val);
        persistState();
        recalculateWtByCode(code);
        renderActiveTab();
        toast(`Đã cập nhật km Google Maps cho ${code} và tính lại CPCH!`);
      });
    });

    // WT 9-item photo checklist
    bodyEl.querySelectorAll('.s42-wt-photo-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const code = chk.getAttribute('data-code');
        const pid = Number(chk.getAttribute('data-pid'));
        const current = new Set(state.checkedPhotosByCode[code] || []);
        if (chk.checked) current.add(pid);
        else current.delete(pid);
        state.checkedPhotosByCode[code] = Array.from(current).sort((a, b) => a - b);
        persistState();
        recalculateWtByCode(code);
        renderActiveTab();
      });
    });

    // Tier-2 history scan & self-learning memory controls
    const gotoT2Btn = bodyEl.querySelector('#s42-goto-tier2-tab');
    if (gotoT2Btn) {
      gotoT2Btn.addEventListener('click', () => {
        state.activeTab = 'tier2';
        renderActiveTab();
      });
    }

    const t2MonthsSel = bodyEl.querySelector('#s42-tier2-months');
    if (t2MonthsSel) {
      t2MonthsSel.addEventListener('change', () => {
        state.tier2ScanMonths = Number(t2MonthsSel.value) || 6;
        persistState();
      });
    }

    const scanT2Btn = bodyEl.querySelector('#s42-btn-scan-tier2');
    if (scanT2Btn) {
      scanT2Btn.addEventListener('click', async () => {
        const months = Number(bodyEl.querySelector('#s42-tier2-months')?.value || state.tier2ScanMonths || 6);
        state.tier2ScanMonths = months;
        scanT2Btn.disabled = true;
        statusEl.textContent = `Đang quét ${months} tháng lịch sử Cấp 2 trả về trên DMS...`;
        try {
          const t2Res = await scanTier2History({
            config: getEffectiveConfig(),
            months,
            onProgress: (m) => {
              statusEl.textContent = m;
            },
          });
          state.tier2Live = t2Res;
          // Tự động rút kinh nghiệm ngay vào Sổ tay ghi nhớ sau khi quét xong
          const learned = learnMemoriesFromTier2Events(t2Res.events || [], state.tier2Memories, getEffectiveConfig());
          state.tier2Memories = learned.memories;
          persistState();
          reapplyAllTier2Memories();
          statusEl.textContent = `Quét xong ${months} tháng: ${t2Res.totalRejectEvents} lượt Cấp 2 trả về (tự học thêm ${learned.addedCount} bài học mới, cập nhật ${learned.updatedCount}).`;
          toast(`Quét xong ${t2Res.totalRejectEvents} lượt Cấp 2 trả về • Đã tự học ${learned.addedCount} bài học mới!`);
          renderActiveTab();
        } catch (err) {
          statusEl.textContent = 'Lỗi quét lịch sử cấp 2: ' + err.message;
          toast('Lỗi quét cấp 2: ' + err.message);
        } finally {
          scanT2Btn.disabled = false;
        }
      });
    }

    const autoLearnBtn = bodyEl.querySelector('#s42-btn-autolearn-tier2');
    if (autoLearnBtn) {
      autoLearnBtn.addEventListener('click', () => {
        const events = state.tier2Live?.events || [];
        if (events.length === 0) return toast('Chưa có dữ liệu Cấp 2 trả về để rút kinh nghiệm.');
        const learned = learnMemoriesFromTier2Events(events, state.tier2Memories, getEffectiveConfig());
        state.tier2Memories = learned.memories;
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
        toast(`Đã rút kinh nghiệm: +${learned.addedCount} bài học mới, cập nhật ${learned.updatedCount} bài học!`);
      });
    }

    bodyEl.querySelectorAll('.s42-t2-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tier2FilterType = btn.getAttribute('data-ft') || 'ALL';
        renderActiveTab();
      });
    });

    // Ghim từng ca cấp 2 trả về cụ thể thành bài học ghi nhớ
    bodyEl.querySelectorAll('.s42-pin-event-mem').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-eidx'));
        const allEvs = state.tier2Live?.events || [];
        const filtered = state.tier2FilterType === 'ALL' ? allEvs : allEvs.filter((e) => e.entityType === state.tier2FilterType);
        const ev = filtered[idx];
        if (!ev) return;
        const newMem = createMemoryFromEvent(ev);
        state.tier2Memories = [newMem, ...(state.tier2Memories || [])];
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
        toast(`Đã lưu bài học từ ${ev.code} vào Sổ tay ghi nhớ nhắc lần sau!`);
      });
    });

    // Form thêm ghi nhớ thủ công
    const openAddMemBtn = bodyEl.querySelector('#s42-btn-open-add-mem');
    if (openAddMemBtn) {
      openAddMemBtn.addEventListener('click', () => {
        state.showAddMemoryForm = !state.showAddMemoryForm;
        renderActiveTab();
      });
    }

    const cancelAddMemBtn = bodyEl.querySelector('#s42-mem-cancel-new');
    if (cancelAddMemBtn) {
      cancelAddMemBtn.addEventListener('click', () => {
        state.showAddMemoryForm = false;
        renderActiveTab();
      });
    }

    const saveNewMemBtn = bodyEl.querySelector('#s42-mem-save-new');
    if (saveNewMemBtn) {
      saveNewMemBtn.addEventListener('click', () => {
        const title = bodyEl.querySelector('#s42-mem-title')?.value.trim() || '';
        const reminderText = bodyEl.querySelector('#s42-mem-reminder')?.value.trim() || '';
        const entityType = bodyEl.querySelector('#s42-mem-type')?.value || 'BOTH';
        const severity = bodyEl.querySelector('#s42-mem-severity')?.value || 'yellow';
        const alwaysRemind = Boolean(bodyEl.querySelector('#s42-mem-always')?.checked);
        const kwRaw = bodyEl.querySelector('#s42-mem-keywords')?.value || '';
        const keywords = kwRaw
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

        if (!title || !reminderText) {
          return toast('Hãy nhập Tên lỗi và Lời nhắc nhở trước khi lưu!');
        }
        const mem = createMemoryFromEvent(null, {
          title,
          reminderText,
          entityType,
          severity,
          keywords,
          alwaysRemind: alwaysRemind || keywords.length === 0,
        });
        state.tier2Memories = [mem, ...(state.tier2Memories || [])];
        state.showAddMemoryForm = false;
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
        toast('Đã lưu ghi nhớ mới! App sẽ tự động nhắc từ lần duyệt cấp 1 tiếp theo.');
      });
    }

    // Bật/Tắt, đổi mức 🟡/🔴 và Xóa từng bài học ghi nhớ
    bodyEl.querySelectorAll('.s42-mem-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        state.tier2Memories = (state.tier2Memories || []).map((m) =>
          m.id === id ? { ...m, enabled: m.enabled === false } : m
        );
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
      });
    });

    bodyEl.querySelectorAll('.s42-mem-severity-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        state.tier2Memories = (state.tier2Memories || []).map((m) =>
          m.id === id ? { ...m, severity: m.severity === 'red' ? 'yellow' : 'red' } : m
        );
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
        toast('Đã đổi mức nhắc & tự cập nhật bảng WC/WT!');
      });
    });

    bodyEl.querySelectorAll('.s42-mem-delete').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        state.tier2Memories = (state.tier2Memories || []).filter((m) => m.id !== id);
        persistState();
        reapplyAllTier2Memories();
        renderActiveTab();
        toast('Đã xóa bài học khỏi Sổ tay ghi nhớ.');
      });
    });

    // Sao lưu / Nhập JSON Sổ tay ghi nhớ
    const exportMemBtn = bodyEl.querySelector('#s42-btn-export-mem');
    if (exportMemBtn) {
      exportMemBtn.addEventListener('click', async () => {
        await copyClipboard(JSON.stringify(state.tier2Memories || [], null, 2));
        toast(`Đã copy sao lưu JSON (${(state.tier2Memories || []).length} bài học ghi nhớ)!`);
      });
    }

    const importMemBtn = bodyEl.querySelector('#s42-btn-import-mem');
    if (importMemBtn) {
      importMemBtn.addEventListener('click', () => {
        const pasted = window.prompt('Dán đoạn JSON Sổ tay ghi nhớ Cấp 2 đã sao lưu vào đây:');
        if (!pasted) return;
        try {
          const parsed = JSON.parse(pasted);
          if (!Array.isArray(parsed)) throw new Error('JSON phải là mảng bài học ghi nhớ');
          const byId = new Map((state.tier2Memories || []).map((m) => [m.id, m]));
          let added = 0;
          for (const item of parsed) {
            if (item && item.id && item.title && !byId.has(item.id)) {
              byId.set(item.id, item);
              added += 1;
            }
          }
          state.tier2Memories = Array.from(byId.values());
          persistState();
          reapplyAllTier2Memories();
          renderActiveTab();
          toast(`Đã nhập thành công ${added} bài học ghi nhớ mới!`);
        } catch (err) {
          toast('JSON không hợp lệ: ' + err.message);
        }
      });
    }

    // Config save
    const saveCfgBtn = bodyEl.querySelector('#s42-cfg-save');
    if (saveCfgBtn) {
      saveCfgBtn.addEventListener('click', () => {
        const a1Raw = bodyEl.querySelector('#s42-cfg-a1').value.trim();
        const pollRaw = Number(bodyEl.querySelector('#s42-cfg-poll').value) || 5;
        const woAgingRaw = Number(bodyEl.querySelector('#s42-cfg-wo-aging')?.value) || 5;
        const cutVorRaw = bodyEl.querySelector('#s42-cfg-cut-vor')?.value.trim() || '14:30';
        const cutUVorRaw = bodyEl.querySelector('#s42-cfg-cut-uvor')?.value.trim() || '15:30';
        const partsEpRaw = bodyEl.querySelector('#s42-cfg-parts-ep')?.value.trim() || '';
        const invEpRaw = bodyEl.querySelector('#s42-cfg-inv-ep')?.value.trim() || '';
        const holRaw = bodyEl.querySelector('#s42-cfg-holidays').value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const keyRaw = bodyEl.querySelector('#s42-cfg-gemini-key').value.trim();
        const modelRaw = bodyEl.querySelector('#s42-cfg-gemini-model').value;
        const gistTokRaw = bodyEl.querySelector('#s42-cfg-gist-token')?.value.trim() || '';
        const gistIdRaw = bodyEl.querySelector('#s42-cfg-gist-id')?.value.trim() || '';
        const syncChk = Boolean(bodyEl.querySelector('#s42-cfg-sync-enabled')?.checked);

        state.a1 = a1Raw !== '' ? Number(a1Raw) : null;
        state.autoPollMinutes = Math.max(1, Math.min(60, pollRaw));
        state.woAgingRedDays = Math.max(1, Math.min(60, woAgingRaw));
        state.partsCutoffVor = cutVorRaw;
        state.partsCutoffUrgentVor = cutUVorRaw;
        state.partsOrderEndpoint = partsEpRaw;
        state.partsInventoryEndpoint = invEpRaw;
        state.holidays = holRaw;
        state.geminiApiKey = keyRaw;
        state.geminiModel = modelRaw || 'gemini-3.5-flash-lite';
        state.githubGistToken = gistTokRaw;
        state.githubGistId = gistIdRaw;
        state.syncEnabled = syncChk;
        persistState();
        setupAutoPoll();

        if (state.lastScan) {
          for (const wt of state.lastScan.wtResults) {
            recalculateWtByCode(wt.code);
          }
        }
        toast('Đã lưu cấu hình cục bộ trên trình duyệt!');
      });
    }

    const syncNowBtn = bodyEl.querySelector('#s42-btn-sync-now');
    if (syncNowBtn) {
      syncNowBtn.addEventListener('click', async () => {
        const gistTokRaw = bodyEl.querySelector('#s42-cfg-gist-token')?.value.trim() || '';
        const gistIdRaw = bodyEl.querySelector('#s42-cfg-gist-id')?.value.trim() || '';
        const syncChk = Boolean(bodyEl.querySelector('#s42-cfg-sync-enabled')?.checked);
        state.githubGistToken = gistTokRaw;
        state.githubGistId = gistIdRaw;
        state.syncEnabled = syncChk;
        persistState();
        if (!state.lastScan) return toast('Hãy bấm "Quét chờ cấp 1" trước khi đồng bộ.');
        if (!state.githubGistToken) return toast('Hãy nhập GitHub Token (quyền gist) trước.');
        syncNowBtn.disabled = true;
        await syncScanToMobile(false);
        syncNowBtn.disabled = false;
      });
    }

    const copyMobileJsonBtn = bodyEl.querySelector('#s42-btn-copy-mobile-json');
    if (copyMobileJsonBtn) {
      copyMobileJsonBtn.addEventListener('click', async () => {
        if (!state.lastScan && !state.woDeepScan && !state.revScan && !state.vehScan) {
          return toast('Chưa có dữ liệu quét để copy.');
        }
        const payload = buildMobileSyncPayload(state.lastScan || { wcResults: [], wtResults: [] }, buildFullSyncOptions());
        await copyClipboard(JSON.stringify(payload));
        toast('Đã copy gói dữ liệu đầy đủ (6 phân hệ)! Dán vào mục Đồng bộ DMS trong App Quản trị XDV 3S.');
      });
    }

    const clearKeyBtn = bodyEl.querySelector('#s42-cfg-clear-key');
    if (clearKeyBtn) {
      clearKeyBtn.addEventListener('click', () => {
        state.geminiApiKey = '';
        persistState();
        renderActiveTab();
        toast('Đã xóa Gemini API Key khỏi trình duyệt.');
      });
    }

    // Step 0 Dump Sample button
    const dumpBtn = bodyEl.querySelector('#s42-btn-dump-sample');
    if (dumpBtn) {
      dumpBtn.addEventListener('click', async () => {
        dumpBtn.disabled = true;
        statusEl.textContent = 'Đang chạy dumpSample() Bước 0...';
        try {
          const rep = await dumpSample({
            baseUrl: CONFIG.api.baseUrl,
            onLog: (m) => {
              statusEl.textContent = m;
            },
          });
          state.lastDumpJson = JSON.stringify(rep, null, 2);
          renderActiveTab();
          toast('Xong dumpSample() – đã ẩn toàn bộ PII!');
        } catch (err) {
          statusEl.textContent = 'Lỗi dumpSample(): ' + err.message;
        } finally {
          dumpBtn.disabled = false;
        }
      });
    }

    const copyDumpBtn = bodyEl.querySelector('#s42-btn-copy-dump');
    if (copyDumpBtn) {
      copyDumpBtn.addEventListener('click', async () => {
        if (!state.lastDumpJson) return;
        await copyClipboard(state.lastDumpJson);
        toast('Đã copy JSON Schema Bước 0!');
      });
    }
  }

  async function runScan(mode = 'pending_l1', silent = false) {
    if (state.isScanning) return;
    state.isScanning = true;
    updateFabBadge();
    statusEl.textContent = mode === 'recent_5' ? 'Đang quét 5 WC + 5 WT gần nhất...' : 'Đang tự động kiểm tra lệnh chờ duyệt cấp 1...';

    try {
      const lastT2Time = state.tier2Live?.scannedAt ? new Date(state.tier2Live.scannedAt).getTime() : 0;
      const shouldAutoRefreshTier2 =
        mode === 'pending_l1' && (!lastT2Time || Number.isNaN(lastT2Time) || Date.now() - lastT2Time > 6 * 3600 * 1000);

      const res = await scanLevel1Queue({
        config: getEffectiveConfig(),
        mode,
        userInputs: {
          gmapsKmByCode: state.gmapsKmByCode,
          checkedPhotosByCode: state.checkedPhotosByCode,
          mediaDefectsByCode: state.mediaDefectsByCode,
          tier2Memories: state.tier2Memories,
          tier2Events: state.tier2Live?.events || [],
          partsAudit: state.partsScan?.audit || null,
          shouldAutoRefreshTier2,
          a1: state.a1,
        },
        onProgress: (msg) => {
          statusEl.textContent = msg;
        },
      });
      state.lastScan = res;
      if (res.tier2AutoScan) {
        state.tier2Live = res.tier2AutoScan;
      }
      if (Array.isArray(res.updatedTier2Memories) && res.updatedTier2Memories.length > 0) {
        state.tier2Memories = res.updatedTier2Memories;
        persistState();
      } else if (res.tier2AutoScan) {
        persistState();
      }
      if (state.syncEnabled && state.githubGistToken) {
        await syncScanToMobile(true);
      }
      const errNote = res.errors.length > 0 ? ` • ${res.errors.length} cảnh báo API` : '';
      statusEl.textContent = `Cập nhật lúc ${new Date().toLocaleTimeString('vi-VN')}: ${res.wcResults.length} WC + ${res.wtResults.length} WT${errNote}`;
      if (!silent) toast(`Đã kiểm tra xong: ${res.wcResults.length} WC & ${res.wtResults.length} WT`);
    } catch (err) {
      statusEl.textContent = 'Lỗi kết nối DMS: ' + err.message;
      if (!silent) toast('Lỗi quét DMS: ' + err.message);
    } finally {
      state.isScanning = false;
      updateFabBadge();
      if (state.activeMediaCode) renderMediaDrawer();
      else renderActiveTab();
    }
  }

  function setupAutoPoll() {
    if (state.pollTimerId) {
      clearInterval(state.pollTimerId);
      state.pollTimerId = null;
    }
    if (state.autoPollEnabled) {
      state.pollTimerId = setInterval(() => {
        if (!document.hidden) runScan('pending_l1', true);
      }, state.autoPollMinutes * 60 * 1000);
    }
  }

  // Static listeners
  fab.addEventListener('click', () => {
    overlay.style.display = 'flex';
    renderActiveTab();
    if (!state.lastScan && !state.isScanning) {
      runScan('pending_l1', false);
    }
  });

  overlay.querySelector('#s42-btn-close').addEventListener('click', () => {
    overlay.style.display = 'none';
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.style.display = 'none';
  });

  overlay.querySelectorAll('.s42-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMediaDrawer();
      state.activeTab = btn.getAttribute('data-tab');
      renderActiveTab();
    });
  });

  overlay.querySelector('#s42-btn-scan-l1').addEventListener('click', () => runScan('pending_l1', false));
  overlay.querySelector('#s42-btn-scan-wo-quick').addEventListener('click', () => runWoMissingWcDeepScan());
  overlay.querySelector('#s42-btn-scan-rsa-quick').addEventListener('click', () => runRsaMissingWtScan());
  overlay.querySelector('#s42-btn-scan-recent').addEventListener('click', () => runScan('recent_5', false));

  overlay.querySelector('#s42-autopoll-chk').addEventListener('change', (e) => {
    state.autoPollEnabled = e.target.checked;
    persistState();
    setupAutoPoll();
    toast(state.autoPollEnabled ? `Đã bật tự động quét mỗi ${state.autoPollMinutes} phút.` : 'Đã tắt tự động quét định kỳ.');
  });

  overlay.querySelector('#s42-btn-copy-tsv').addEventListener('click', async () => {
    if (!state.lastScan) return toast('Chưa có dữ liệu để copy.');
    const all = [...state.lastScan.wcResults, ...state.lastScan.wtResults];
    await copyClipboard(buildTsvTable(all));
    toast(`Đã copy bảng TSV (${all.length} dòng) để dán Excel/Zalo!`);
  });

  // Xuất Excel bằng SheetJS (chỉ tải & xuất khi người dùng chủ động bấm)
  overlay.querySelector('#s42-btn-export-xlsx').addEventListener('click', async () => {
    if (!state.lastScan) return toast('Chưa có dữ liệu để xuất Excel.');
    statusEl.textContent = 'Đang tạo file Excel...';
    try {
      const XLSX = await loadSheetJsOnDemand();
      const all = [...state.lastScan.wcResults, ...state.lastScan.wtResults];
      const rows = buildReportRows(all).map((r) => ({
        STT: r.stt,
        'Loại': r.type,
        'Mã đề xuất': r.code,
        'Mã WO': r.workOrderNumber,
        'Biển số': r.licensePlate,
        VIN: r.vin,
        'CVDV (họ tên đầy đủ)': r.cvdvFullName,
        'Số tiền đề xuất': r.proposedAmount,
        'Số tiền đúng (WT)': r.expectedAmount,
        'Hạn còn': r.remainingDays,
        'Kết luận': r.verdict,
        'Lỗi phát hiện': r.errorsText,
        'Cần chỉnh sửa': r.fixText,
        'Comment trả về DMS': r.returnComment,
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'CheckCap1');

      const zaloRows = groupMessagesByCvdv(all, { includeNeedPhoto: state.includeNeedPhotoInZalo }).map((g) => ({
        'CVDV (họ tên đầy đủ)': g.cvdvFullName,
        'Số đề xuất cần sửa': g.count,
        'Tin nhắn Zalo soạn sẵn': g.zaloMessage,
      }));
      if (zaloRows.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(zaloRows), 'NhanZaloCVDV');
      }

      XLSX.writeFile(wb, `S42001-CheckCap1-${new Date().toISOString().slice(0, 10)}.xlsx`);
      statusEl.textContent = 'Đã xuất file Excel thành công.';
      toast('Đã tải xuống file Excel!');
    } catch (err) {
      statusEl.textContent = 'Lỗi xuất Excel: ' + err.message;
      toast('Lỗi xuất Excel: ' + err.message);
    }
  });

  // Expose helper trên window
  window.dumpSample = (opts = {}) => dumpSample({ baseUrl: CONFIG.api.baseUrl, ...opts });
  window.__S42001_RUN_SCAN = (mode = 'pending_l1') => runScan(mode, false);

  // Tự động quét nhẹ ngay sau khi DMS tải xong (delay 2.5s để SPA DMS ổn định cookie)
  setupAutoPoll();
  setTimeout(() => {
    runScan('pending_l1', true);
  }, 2500);
}
