/**
 * Configuration constants & helpers.
 * Trong Node, đọc từ config/rules.json; khi build userscript, scripts/build.js nhúng CONFIG trực tiếp.
 */

export const MISSING_DATA_LABEL = 'KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay';

export const VERDICT = Object.freeze({
  OK: 'ĐỦ',
  NOT_OK: 'CHƯA ĐỦ',
  NEED_PHOTO: 'CẦN XEM ẢNH',
});

export const SEVERITY = Object.freeze({
  RED: 'RED',
  YELLOW: 'YELLOW',
  GREEN: 'GREEN',
  INFO: 'INFO',
});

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
