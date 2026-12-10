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
import { scanLevel1Queue, scanTier2History } from './scanner.js';
import { dumpSample } from './dump-sample.js';
import {
  QUICK_PHOTO_DEFECTS,
  applyManualMediaDefects,
  collectClaimMedia,
  fetchMediaBlobSmart,
  runGeminiImageInspection,
} from './media.js';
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
    aiReportsByCode: {},
    lastScan: null,
    tier2Live: null,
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
    return cloned;
  }

  function persistState() {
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
    const updated = applyManualMediaDefects(current, getManualMediaState(code));
    replaceEvalResult(entityType, code, updated);
    updateFabBadge();
    return updated;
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
          <div class="s42-head-title">Trợ lý duyệt cấp 1 (WC &amp; WT) – S42001 <span style="font-size:11px;background:#1464f4;padding:2px 7px;border-radius:999px;margin-left:4px;">v1.3.6</span></div>
          <div class="s42-head-sub">CHỈ ĐỌC (GET-only) • Tự động kiểm tra • Xem ảnh/video DTR inline • AI gợi ý • Copy Zalo theo CVDV</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button class="s42-btn ok" id="s42-btn-scan-l1" type="button">🔄 Quét chờ cấp 1</button>
          <button class="s42-btn" id="s42-btn-scan-recent" type="button" title="Chạy thử trên 5 WC &amp; 5 WT gần nhất để đối chiếu tay">🧪 Thử 5 WC + 5 WT</button>
          <button class="s42-btn" id="s42-btn-close" type="button">✕ Đóng</button>
        </div>
      </div>

      <div class="s42-toolbar">
        <div class="s42-tabs">
          <button class="s42-tab active" data-tab="zalo" type="button">💬 Nhắn CVDV (Zalo)</button>
          <button class="s42-tab" data-tab="wc" type="button">🛠️ WC (<span id="s42-cnt-wc">0</span>)</button>
          <button class="s42-tab" data-tab="wt" type="button">🚛 WT (<span id="s42-cnt-wt">0</span>)</button>
          <button class="s42-tab" data-tab="overview" type="button">📊 Tổng quan &amp; Bài học cấp 2</button>
          <button class="s42-tab" data-tab="config" type="button">⚙️ Cấu hình &amp; Bước 0</button>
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
    state.lastScan.wtResults[idx] = manualMedia ? applyManualMediaDefects(baseEval, manualMedia) : baseEval;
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
    const apiOrigin = new URL(apiBase).origin;
    const dtrId = evalRes?.record?.technicianReportId || evalRes?.record?.techReport?.id || null;
    const entries = [];
    const seen = new Set();
    const push = (label, url) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      entries.push({ label, url });
    };

    if (mediaItem.url) push('direct_url', mediaItem.url);
    for (const u of mediaItem.fallbackUrls || []) push('fallback_url', u);

    if (mediaItem.rawFileUrl) {
      const raw = String(mediaItem.rawFileUrl).trim();
      const slash = raw.startsWith('/') ? raw : `/${raw}`;
      push('rel_api_origin', `${apiOrigin}${slash}`);
      push('rel_api_base', `${apiBase}${raw.replace(/^\/+/, '')}`);
      push('rel_portal_origin', `${window.location.origin}${slash}`);
    }

    const fidRaw = mediaItem.fileId;
    if (fidRaw) {
      const fid = encodeURIComponent(fidRaw);
      const patternDefs = [
        ['files/{id}/presigned-url', `${apiBase}files/${fid}/presigned-url`],
        ['files/{id}/signed-url', `${apiBase}files/${fid}/signed-url`],
        ['files/{id}/url', `${apiBase}files/${fid}/url`],
        ['files/{id}/download', `${apiBase}files/${fid}/download`],
        ['files/{id}', `${apiBase}files/${fid}`],
        ['storage/files/{id}', `${apiBase}storage/files/${fid}`],
        ['storage/presigned-url?fileId', `${apiBase}storage/presigned-url?fileId=${fid}`],
        ['media/{id}', `${apiBase}media/${fid}`],
        ['attachments/{id}', `${apiBase}attachments/${fid}`],
      ];
      if (mediaItem.source === 'DTR' && dtrId) {
        const encDtr = encodeURIComponent(dtrId);
        patternDefs.push(
          ['dtr/{dtrId}/files/{id}', `${apiBase}detail-technician-reports/${encDtr}/files/${fid}`],
          ['dtr/files/{id}', `${apiBase}detail-technician-reports/files/${fid}`]
        );
      }

      // Ưu tiên endpoint đã thành công trước đó để chỉ tốn 1 request GET
      if (cachedWinningFilePattern) {
        const hit = patternDefs.find(([lbl]) => lbl === cachedWinningFilePattern);
        if (hit) push(hit[0], hit[1]);
      }
      for (const [lbl, u] of patternDefs) push(lbl, u);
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
      const r = await tryFetchBlobUrl(c.url);
      if (r.ok && (r.blobUrl || r.directUrl)) {
        if (c.label !== 'direct_url' && c.label !== 'fallback_url') {
          cachedWinningFilePattern = c.label;
        }
        if (r.blobUrl) mediaItem.resolvedBlobUrl = r.blobUrl;
        if (r.directUrl) mediaItem.resolvedUrl = r.directUrl;
        return { ok: true, blobUrl: r.blobUrl || null, directUrl: r.directUrl || null, tried };
      }
      tried.push(`${c.label}:${r.status}`);
    }
    return { ok: false, lastStatus: tried.length > 0 ? tried[tried.length - 1] : 'NO_URL', tried };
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
        tried: r.tried.slice(0, 8),
      });
      slotEl.style.background = '#1e293b';
      slotEl.style.color = '#cbd5e1';
      slotEl.innerHTML = `
        <div>🔒 Chưa đọc được file DTR</div>
        <div style="font-size:10px;color:#94a3b8;">Bấm "🔍 Copy chẩn đoán link ảnh" bên trên</div>
      `;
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

    // Tự động hydrate các file DTR/WT có fileId / rawFileUrl (chạy lần lượt 1 cái đầu để cache endpoint thắng, rồi chạy song song)
    const pendingSlots = Array.from(mediaDrawerEl.querySelectorAll('.s42-media-slot'))
      .map((slotEl) => {
        const idx = Number(slotEl.getAttribute('data-slot-midx'));
        const m = mediaItems[idx];
        return m && !m.url && (m.fileId || m.rawFileUrl) ? { slotEl, m, idx } : null;
      })
      .filter(Boolean);

    if (pendingSlots.length > 0) {
      (async () => {
        // Hydrate file đầu tiên trước để tìm và cache endpoint đúng của DMS
        const first = pendingSlots[0];
        await hydratePlaceholderSlot(first.slotEl, first.m, first.idx);
        // Sau đó hydrate các file còn lại theo nhóm 4
        const rest = pendingSlots.slice(1);
        for (let i = 0; i < rest.length; i += 4) {
          if (mediaDrawerEl.style.display === 'none') break;
          await Promise.all(rest.slice(i, i + 4).map((x) => hydratePlaceholderSlot(x.slotEl, x.m, x.idx)));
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
            (f) =>
              `<div style="margin-bottom:4px;"><span class="s42-pill ${f.severity === SEVERITY.RED ? 'red' : 'yellow'}">${esc(f.ruleId)}</span> ${esc(f.message)}${f.action ? `<br/><em>→ ${esc(f.action)}</em>` : ''}</div>`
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
            (f) =>
              `<div style="margin-bottom:4px;"><span class="s42-pill ${f.severity === SEVERITY.RED ? 'red' : 'yellow'}">${esc(f.ruleId)}</span> ${esc(f.message)}${f.action ? `<br/><em>→ ${esc(f.action)}</em>` : ''}</div>`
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

  function renderOverviewTab() {
    const stats = state.lastScan
      ? buildOverviewStats(state.lastScan.wcResults, state.lastScan.wtResults)
      : buildOverviewStats([], []);

    const seeded = CONFIG?.tier2Lessons?.seededCases || [];
    const liveLessons = state.tier2Live;

    return `
      <div class="s42-kpi-grid">
        <div class="s42-kpi"><div class="s42-kpi-label">WC chờ cấp 1</div><div class="s42-kpi-val">${stats.wc.total}</div><div style="font-size:11.5px;">🔴 ${stats.wc.notOk} • 🟡 ${stats.wc.needPhoto} • 🟢 ${stats.wc.ok}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">WT chờ cấp 1</div><div class="s42-kpi-val">${stats.wt.total}</div><div style="font-size:11.5px;">🔴 ${stats.wt.notOk} • 🟡 ${stats.wt.needPhoto} • 🟢 ${stats.wt.ok}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">Sắp quá hạn (≤ 1 ngày)</div><div class="s42-kpi-val" style="color:#c62828;">${stats.urgentCount}</div></div>
        <div class="s42-kpi"><div class="s42-kpi-label">Top lỗi phổ biến</div><div style="font-size:12px;margin-top:4px;">${stats.topRules.slice(0, 3).map((x) => `${esc(x.ruleId)} (${x.count})`).join(', ') || '--'}</div></div>
      </div>

      <div class="s42-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div>
            <strong>📚 Bài học cấp 2 – Quét lịch sử trả về / khóa (6 tháng)</strong>
            <div style="font-size:12px;color:#64748b;">Tự lọc comment cấp 2 / VF / BHTC / hậu kiểm và cảnh báo "Lỗi mới – cần bổ sung rule".</div>
          </div>
          <button class="s42-btn primary" id="s42-btn-scan-tier2" type="button">🔍 Quét 6 tháng lịch sử cấp 2</button>
        </div>

        ${
          liveLessons
            ? `<div class="s42-table-wrap" style="margin-bottom:12px;">
                <table class="s42-table">
                  <thead><tr><th>Nhóm lỗi</th><th>Số lần</th><th>Ví dụ mã WC/WT</th><th>CVDV</th><th>Comment gốc</th><th>Rule tương ứng</th></tr></thead>
                  <tbody>
                    ${liveLessons.rows
                      .map(
                        (r) =>
                          `<tr>
                            <td>${r.isNewRuleNeeded ? `<span class="s42-pill red">${esc(r.group)}</span>` : `<strong>${esc(r.group)}</strong>`}</td>
                            <td><strong>${r.count}</strong></td>
                            <td><code>${esc(r.examples.join(', '))}</code></td>
                            <td>${esc(r.cvdvs.join(', '))}</td>
                            <td style="font-size:11.5px;">${esc(r.rawComments.join(' | '))}</td>
                            <td><code>${esc(r.ruleId)}</code></td>
                          </tr>`
                      )
                      .join('') || '<tr><td colspan="6">Không tìm thấy lượt trả về cấp 2 nào trong 6 tháng gần nhất.</td></tr>'}
                  </tbody>
                </table>
              </div>`
            : ''
        }

        <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;">Bài học thực tế S42001 đã seed sẵn vào bộ rule:</div>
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
        <strong style="font-size:14px;">⚙️ Cấu hình đơn giá, tự động quét &amp; AI soi ảnh (lưu cục bộ trên trình duyệt)</strong>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:12px;">
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Đơn giá A1 từ km 11 (đ/km, trước VAT)</label>
            <input id="s42-cfg-a1" type="number" step="1000" min="0" value="${state.a1 !== null ? esc(state.a1) : ''}" placeholder="VD: 25000" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
          </div>
          <div>
            <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Chu kỳ tự động quét (phút)</label>
            <input id="s42-cfg-poll" type="number" step="1" min="1" max="60" value="${esc(state.autoPollMinutes)}" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px;" />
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
    overlay.querySelector('#s42-cnt-wc').textContent = String(wcCnt);
    overlay.querySelector('#s42-cnt-wt').textContent = String(wtCnt);

    overlay.querySelectorAll('.s42-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === state.activeTab);
    });

    if (state.activeTab === 'zalo') bodyEl.innerHTML = renderZaloTab();
    else if (state.activeTab === 'wc') bodyEl.innerHTML = renderWcTab();
    else if (state.activeTab === 'wt') bodyEl.innerHTML = renderWtTab();
    else if (state.activeTab === 'overview') bodyEl.innerHTML = renderOverviewTab();
    else if (state.activeTab === 'config') bodyEl.innerHTML = renderConfigTab();

    bindDynamicEvents();
  }

  async function syncScanToMobile(silent = false) {
    if (!state.lastScan || !state.githubGistToken) return;
    try {
      const payload = buildMobileSyncPayload(state.lastScan, {
        includeNeedPhoto: state.includeNeedPhotoInZalo,
      });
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

    // Tier-2 6-month history scan
    const scanT2Btn = bodyEl.querySelector('#s42-btn-scan-tier2');
    if (scanT2Btn) {
      scanT2Btn.addEventListener('click', async () => {
        scanT2Btn.disabled = true;
        statusEl.textContent = 'Đang quét 6 tháng lịch sử trả về cấp 2...';
        try {
          state.tier2Live = await scanTier2History({
            config: getEffectiveConfig(),
            onProgress: (m) => {
              statusEl.textContent = m;
            },
          });
          statusEl.textContent = `Quét xong lịch sử cấp 2 (${state.tier2Live.totalRejectEvents} lượt trả về/khóa).`;
          renderActiveTab();
        } catch (err) {
          statusEl.textContent = 'Lỗi quét lịch sử cấp 2: ' + err.message;
        } finally {
          scanT2Btn.disabled = false;
        }
      });
    }

    // Config save
    const saveCfgBtn = bodyEl.querySelector('#s42-cfg-save');
    if (saveCfgBtn) {
      saveCfgBtn.addEventListener('click', () => {
        const a1Raw = bodyEl.querySelector('#s42-cfg-a1').value.trim();
        const pollRaw = Number(bodyEl.querySelector('#s42-cfg-poll').value) || 5;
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
        if (!state.lastScan) return toast('Chưa có dữ liệu quét để copy.');
        const payload = buildMobileSyncPayload(state.lastScan, { includeNeedPhoto: state.includeNeedPhotoInZalo });
        await copyClipboard(JSON.stringify(payload));
        toast('Đã copy gói dữ liệu! Gửi qua Zalo Cloud của tôi rồi dán vào App Điện thoại.');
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
      const res = await scanLevel1Queue({
        config: getEffectiveConfig(),
        mode,
        userInputs: {
          gmapsKmByCode: state.gmapsKmByCode,
          checkedPhotosByCode: state.checkedPhotosByCode,
          mediaDefectsByCode: state.mediaDefectsByCode,
          a1: state.a1,
        },
        onProgress: (msg) => {
          statusEl.textContent = msg;
        },
      });
      state.lastScan = res;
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
