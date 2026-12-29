/**
 * Build script đóng gói các module thành Tampermonkey Userscript đơn file (zero dependencies).
 *
 * Đầu ra:
 * 1. dist/tro-ly-duyet-cap-1.user.js  (+ docs/tro-ly-duyet-cap-1.user.js)
 *    -> App chính tự động lấy dữ liệu DMS chờ duyệt cấp 1, check WC/WT & sinh tin nhắn Zalo theo CVDV.
 * 2. dist/step0-dump-sample.user.js   (+ docs/step0-dump-sample.user.js)
 *    -> Bản gọn nhẹ chỉ chạy Bước 0 dumpSample().
 * 3. dist/step0-console-snippet.js    (+ docs/step0-console-snippet.js)
 *    -> Dán nhanh vào DevTools Console.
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

function bundleFiles(relPaths) {
  const rulesJson = readText('config/rules.json').trim();
  const chunks = [`const CONFIG = ${rulesJson};`];
  for (const rel of relPaths) {
    chunks.push('', `// === ${rel} ===`, stripEsmSyntax(readText(rel)).trim());
  }
  return chunks.join('\n');
}

function buildMainUserscript() {
  const core = bundleFiles([
    'src/config.js',
    'src/api.js',
    'src/dump-sample.js',
    'src/normalize.js',
    'src/media.js',
    'src/rules_wc.js',
    'src/rules_wt.js',
    'src/tier2-memory.js',
    'src/ops-control.js',
    'src/parts-control.js',
    'src/revenue-report.js',
    'src/vehicle-stock.js',
    'src/rsa-control.js',
    'src/report.js',
    'src/sync.js',
    'src/scanner.js',
    'src/ui-panel.js',
  ]);

  return `// ==UserScript==
// @name         S42001 – Trợ lý Kiểm soát DMS & Duyệt cấp 1 (WC • WT • Phụ tùng VOR • WO • KPI)
// @namespace    https://github.com/NguyenTaiDuc97/tro-ly-duyet-cap-1-s42001
// @version      1.8.0
// @description  Trợ lý vận hành DMS toàn diện (CHỈ ĐỌC GET): Rà soát RSA cứu hộ chưa úp WT (mở/nháp/trả về), Tổng tồn kho xe mới & xe đang đặt, dò WO hạng mục W đã quyết toán chưa úp WC, Báo cáo Doanh thu hàng ngày, duyệt cấp 1 WC/WT, tự soi giống Cấp 2 trả về, kiểm soát đặt hàng Phụ tùng VOR, săn WCS, kho WC-13 & KPI CVDV.
// @author       XDV VinFast Huy Tiến Dũng Sa Đéc (S42001)
// @match        https://dealer-portal.vinfast.com/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

${core}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountLevel1Assistant(CONFIG));
  } else {
    mountLevel1Assistant(CONFIG);
  }
})();
`;
}

function buildStep0Userscript() {
  const core = bundleFiles(['src/config.js', 'src/api.js', 'src/dump-sample.js']);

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

  async function runDumpSample(opts = {}) {
    return dumpSample({
      baseUrl: CONFIG.api.baseUrl,
      maxConcurrency: CONFIG.api.maxConcurrency,
      ...opts,
    });
  }

  window.dumpSample = runDumpSample;
  window.__S42001_STEP0_CONFIG = CONFIG;
})();
`;
}

function buildConsoleSnippet() {
  const core = bundleFiles(['src/config.js', 'src/api.js', 'src/dump-sample.js']);

  return `/**
 * [Bước 0] Console Snippet – S42001 Trợ lý duyệt cấp 1
 * Dán vào F12 Console trên https://dealer-portal.vinfast.com rồi chạy:
 * const res = await window.dumpSample(); copy(JSON.stringify(res, null, 2));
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
    '%c[S42001 Bước 0] Đã nạp window.dumpSample() (CHỈ ĐỌC GET, ẩn PII). Chạy:\\n' +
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

const mainUserscript = buildMainUserscript();
const step0Userscript = buildStep0Userscript();
const snippetContent = buildConsoleSnippet();
const rulesContent = readText('config/rules.json');

fs.writeFileSync(path.join(distDir, 'tro-ly-duyet-cap-1.user.js'), mainUserscript, 'utf8');
fs.writeFileSync(path.join(distDir, 'step0-dump-sample.user.js'), step0Userscript, 'utf8');
fs.writeFileSync(path.join(distDir, 'step0-console-snippet.js'), snippetContent, 'utf8');

fs.writeFileSync(path.join(docsDir, 'tro-ly-duyet-cap-1.user.js'), mainUserscript, 'utf8');
fs.writeFileSync(path.join(docsDir, 'step0-dump-sample.user.js'), step0Userscript, 'utf8');
fs.writeFileSync(path.join(docsDir, 'step0-console-snippet.js'), snippetContent, 'utf8');
fs.writeFileSync(path.join(docsDir, 'rules.json'), rulesContent, 'utf8');

console.log('Built successfully:');
console.log(' - dist/tro-ly-duyet-cap-1.user.js');
console.log(' - docs/tro-ly-duyet-cap-1.user.js');
console.log(' - dist/step0-dump-sample.user.js');
console.log(' - docs/step0-dump-sample.user.js');
console.log(' - dist/step0-console-snippet.js');
console.log(' - docs/step0-console-snippet.js');
console.log(' - docs/rules.json');
