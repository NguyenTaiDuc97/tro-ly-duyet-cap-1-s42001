/**
 * Build script đóng gói các module thành 1 file Tampermonkey Userscript duy nhất (không cần bundler ngoài).
 *
 * Hiện tại (Bước 0):
 * - dist/step0-dump-sample.user.js  (cài trực tiếp vào Tampermonkey trên https://dealer-portal.vinfast.com/*)
 * - dist/step0-console-snippet.js   (dán trực tiếp vào DevTools Console trên tab DMS đã đăng nhập)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripEsmSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(async\s+)?(function|const|let|var|class)\b)/gm, '');
}

function buildCoreBundle() {
  const rulesJson = readText('config/rules.json').trim();
  const configSrc = stripEsmSyntax(readText('src/config.js')).trim();
  const apiSrc = stripEsmSyntax(readText('src/api.js')).trim();
  const dumpSrc = stripEsmSyntax(readText('src/dump-sample.js')).trim();

  return [
    `const CONFIG = ${rulesJson};`,
    '',
    '// === src/config.js ===',
    configSrc,
    '',
    '// === src/api.js ===',
    apiSrc,
    '',
    '// === src/dump-sample.js ===',
    dumpSrc,
  ].join('\n');
}

function buildStep0Userscript() {
  const core = buildCoreBundle();

  return `// ==UserScript==
// @name         [Bước 0] S42001 Trợ lý duyệt cấp 1 – Dump Sample DMS (Chỉ đọc)
// @namespace    https://github.com/NguyenTaiDuc97/tro-ly-duyet-cap-1-s42001
// @version      0.1.0-step0
// @description  Bước 0 khám phá schema WC/WT/WO/Asset/WCS trên VinFast Dealer Portal (CHỈ ĐỌC GET, ẩn PII).
// @author       XDV VinFast S42001
// @match        https://dealer-portal.vinfast.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

${core}

  // Expose window.dumpSample() để có thể gọi từ DevTools Console nếu muốn
  async function runDumpSample(opts = {}) {
    return dumpSample({
      baseUrl: CONFIG.api.baseUrl,
      maxConcurrency: CONFIG.api.maxConcurrency,
      ...opts,
    });
  }

  window.dumpSample = runDumpSample;
  window.__S42001_STEP0_CONFIG = CONFIG;

  // Tạo nút nổi nhỏ cho Bước 0 (không tự động gọi API cho tới khi người dùng bấm)
  function mountStep0Ui() {
    if (document.getElementById('s42001-step0-btn')) return;

    const btn = document.createElement('button');
    btn.id = 's42001-step0-btn';
    btn.type = 'button';
    btn.textContent = '🔎 Bước 0: Dump Sample';
    Object.assign(btn.style, {
      position: 'fixed',
      right: '18px',
      bottom: '18px',
      zIndex: '999999',
      padding: '10px 14px',
      borderRadius: '10px',
      border: 'none',
      background: '#1464f4',
      color: '#ffffff',
      fontSize: '13px',
      fontWeight: '600',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
      cursor: 'pointer',
    });

    const panel = document.createElement('div');
    panel.id = 's42001-step0-panel';
    Object.assign(panel.style, {
      display: 'none',
      position: 'fixed',
      right: '18px',
      bottom: '68px',
      width: 'min(760px, calc(100vw - 36px))',
      maxHeight: '80vh',
      zIndex: '999999',
      background: '#0f172a',
      color: '#e2e8f0',
      borderRadius: '12px',
      boxShadow: '0 14px 40px rgba(0,0,0,0.4)',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      overflow: 'hidden',
      border: '1px solid #334155',
    });

    panel.innerHTML = \`
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#1e293b;border-bottom:1px solid #334155;">
        <div>
          <div style="font-weight:700;font-size:14px;">Bước 0 – Khám phá dữ liệu DMS (S42001)</div>
          <div style="font-size:12px;color:#94a3b8;">Chỉ đọc GET • Dùng phiên đang đăng nhập • Tự động ẩn SĐT/CCCD/email/tên KH</div>
        </div>
        <button id="s42001-step0-close" type="button" style="background:transparent;border:none;color:#cbd5e1;font-size:18px;cursor:pointer;padding:4px 8px;">✕</button>
      </div>
      <div style="padding:12px 16px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;border-bottom:1px solid #1e293b;">
        <button id="s42001-step0-run" type="button" style="padding:7px 12px;border-radius:8px;border:none;background:#10b981;color:#fff;font-weight:600;cursor:pointer;font-size:13px;">▶ Chạy dumpSample()</button>
        <button id="s42001-step0-copy" type="button" disabled style="padding:7px 12px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#e2e8f0;cursor:pointer;font-size:13px;">📋 Copy JSON</button>
        <button id="s42001-step0-download" type="button" disabled style="padding:7px 12px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#e2e8f0;cursor:pointer;font-size:13px;">💾 Tải file JSON</button>
        <span id="s42001-step0-status" style="font-size:12px;color:#94a3b8;margin-left:auto;">Sẵn sàng</span>
      </div>
      <div style="padding:10px 16px;">
        <div id="s42001-step0-log" style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:#93c5fd;max-height:100px;overflow:auto;margin-bottom:8px;white-space:pre-wrap;"></div>
        <textarea id="s42001-step0-out" readonly placeholder="Bấm 'Chạy dumpSample()' để quét 3 WC + 3 WT và sinh schema..." style="width:100%;height:340px;box-sizing:border-box;background:#020617;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:10px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;resize:vertical;"></textarea>
      </div>
    \`;

    document.body.appendChild(btn);
    document.body.appendChild(panel);

    let lastJsonText = '';
    const logEl = panel.querySelector('#s42001-step0-log');
    const outEl = panel.querySelector('#s42001-step0-out');
    const statusEl = panel.querySelector('#s42001-step0-status');
    const runBtn = panel.querySelector('#s42001-step0-run');
    const copyBtn = panel.querySelector('#s42001-step0-copy');
    const downloadBtn = panel.querySelector('#s42001-step0-download');
    const closeBtn = panel.querySelector('#s42001-step0-close');

    btn.addEventListener('click', () => {
      panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    });

    closeBtn.addEventListener('click', () => {
      panel.style.display = 'none';
    });

    runBtn.addEventListener('click', async () => {
      runBtn.disabled = true;
      copyBtn.disabled = true;
      downloadBtn.disabled = true;
      logEl.textContent = '';
      outEl.value = '';
      statusEl.textContent = 'Đang chạy...';

      const appendLog = (msg) => {
        const line = \`[\${new Date().toLocaleTimeString('vi-VN')}] \${msg}\`;
        logEl.textContent += (logEl.textContent ? '\\n' : '') + line;
        logEl.scrollTop = logEl.scrollHeight;
      };

      try {
        const result = await runDumpSample({ onLog: appendLog });
        lastJsonText = JSON.stringify(result, null, 2);
        outEl.value = lastJsonText;
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
        const errCount = (result.errors || []).length;
        statusEl.textContent = errCount > 0 ? \`Xong (có \${errCount} cảnh báo/lỗi)\` : 'Hoàn tất – đã ẩn PII';
      } catch (err) {
        appendLog('LỖI: ' + (err && err.message ? err.message : String(err)));
        statusEl.textContent = 'Thất bại';
      } finally {
        runBtn.disabled = false;
      }
    });

    copyBtn.addEventListener('click', async () => {
      if (!lastJsonText) return;
      try {
        await navigator.clipboard.writeText(lastJsonText);
        statusEl.textContent = 'Đã copy JSON vào clipboard!';
      } catch (_) {
        outEl.select();
        document.execCommand('copy');
        statusEl.textContent = 'Đã copy JSON (fallback)!';
      }
    });

    // Chỉ tải file xuống khi người dùng chủ động bấm nút (Ràng buộc #4)
    downloadBtn.addEventListener('click', () => {
      if (!lastJsonText) return;
      const blob = new Blob([lastJsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = \`s42001-step0-schema-\${new Date().toISOString().slice(0, 10)}.json\`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      statusEl.textContent = 'Đã tải file JSON theo yêu cầu.';
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountStep0Ui);
  } else {
    mountStep0Ui();
  }
})();
`;
}

function buildConsoleSnippet() {
  const core = buildCoreBundle();

  return `/**
 * [Bước 0] Console Snippet – S42001 Trợ lý duyệt cấp 1
 *
 * Cách dùng nhanh (không cần cài Tampermonkey):
 * 1. Đăng nhập https://dealer-portal.vinfast.com bằng tài khoản của bạn.
 * 2. Nhấn F12 -> tab Console -> dán toàn bộ file này và nhấn Enter.
 * 3. Sau đó chạy: const res = await window.dumpSample(); copy(JSON.stringify(res, null, 2));
 */
(function () {
  'use strict';

${core}

  window.dumpSample = function (opts = {}) {
    return dumpSample({
      baseUrl: CONFIG.api.baseUrl,
      maxConcurrency: CONFIG.api.maxConcurrency,
      ...opts,
    });
  };

  console.log(
    '%c[S42001 Bước 0] Đã nạp window.dumpSample() (CHỈ ĐỌC GET, ẩn PII). Chạy lệnh sau để lấy schema:\\n' +
      'const res = await window.dumpSample(); copy(JSON.stringify(res, null, 2));',
    'color:#10b981;font-weight:bold;'
  );
})();
`;
}

const distDir = path.join(ROOT, 'dist');
const docsDir = path.join(ROOT, 'docs');
fs.mkdirSync(distDir, { recursive: true });
fs.mkdirSync(docsDir, { recursive: true });

const userscriptContent = buildStep0Userscript();
const snippetContent = buildConsoleSnippet();
const rulesContent = readText('config/rules.json');

fs.writeFileSync(path.join(distDir, 'step0-dump-sample.user.js'), userscriptContent, 'utf8');
fs.writeFileSync(path.join(distDir, 'step0-console-snippet.js'), snippetContent, 'utf8');

// Đồng bộ sang docs/ để GitHub Pages hỗ trợ cài 1-click Tampermonkey & copy Console snippet
fs.writeFileSync(path.join(docsDir, 'step0-dump-sample.user.js'), userscriptContent, 'utf8');
fs.writeFileSync(path.join(docsDir, 'step0-console-snippet.js'), snippetContent, 'utf8');
fs.writeFileSync(path.join(docsDir, 'rules.json'), rulesContent, 'utf8');

console.log('Built successfully:');
console.log(' - dist/step0-dump-sample.user.js');
console.log(' - dist/step0-console-snippet.js');
console.log(' - docs/step0-dump-sample.user.js');
console.log(' - docs/step0-console-snippet.js');
console.log(' - docs/rules.json');
