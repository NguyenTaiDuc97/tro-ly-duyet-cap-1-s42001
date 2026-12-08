/**
 * Configuration helper.
 * Trong môi trường Node, load trực tiếp từ config/rules.json.
 * Khi đóng gói userscript, scripts/build.js sẽ nhúng trực tiếp object CONFIG vào đầu file.
 */

export const MISSING_DATA_LABEL = 'KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay';

export const DEFAULT_API_CONFIG = Object.freeze({
  baseUrl: 'https://dealer-portal-api.vinfast.com/api/',
  pageLimit: 50,
  maxConcurrency: 5,
  readOnlyStrict: true,
});

export function normalizeBaseUrl(baseUrl) {
  const raw = String(baseUrl || DEFAULT_API_CONFIG.baseUrl).trim();
  return raw.endsWith('/') ? raw : `${raw}/`;
}
