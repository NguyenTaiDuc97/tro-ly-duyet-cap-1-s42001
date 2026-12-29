// ==UserScript==
// @name         S42001 – Trợ lý Kiểm soát DMS & Duyệt cấp 1 (WC • WT • Phụ tùng VOR • WO • KPI)
// @namespace    https://github.com/NguyenTaiDuc97/tro-ly-duyet-cap-1-s42001
// @version      1.8.1
// @description  Trợ lý vận hành DMS toàn diện (CHỈ ĐỌC GET): Rà soát RSA cứu hộ chưa úp WT, Kho xe mới & Xuất hóa đơn/Xuất bán tháng, dò WO hạng mục W chưa úp WC, Báo cáo Doanh thu ngày, duyệt cấp 1 WC/WT, tự soi giống Cấp 2 trả về, đặt hàng Phụ tùng VOR, săn WCS & KPI CVDV.
// @author       XDV VinFast Huy Tiến Dũng Sa Đéc (S42001)
// @match        https://dealer-portal.vinfast.com/*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

const CONFIG = {
  "_meta": {
    "version": "0.1.0-step0",
    "note": "Mọi ngưỡng, đơn giá và hệ số nằm tại đây để tự cập nhật khi VinFast đổi chính sách. Các mục null là CHỜ XÁC NHẬN từ QLV/XDV, tuyệt đối không tự đặt số."
  },
  "dealer": {
    "code": "S42001",
    "name": "XDV VinFast Huy Tiến Dũng Sa Đéc",
    "address": "48 QL80, Sa Đéc, Đồng Tháp",
    "googleMapsDestination": "VinFast Huy Tiến Dũng - Sa Đéc, 48 QL80, Sa Đéc",
    "qlv": "Trần Quốc Toản"
  },
  "api": {
    "baseUrl": "https://dealer-portal-api.vinfast.com/api/",
    "pageLimit": 50,
    "maxConcurrency": 5,
    "readOnlyStrict": true
  },
  "wc": {
    "policyReferences": [
      "VF_HM13.1 Quy trình hoạt động bảo hành TTVN",
      "Thông báo điều chỉnh VF_HM13.01 (06/05/2026, hiệu lực 07/05/2026)",
      "260415 Danh mục hậu kiểm bảo hành tại đại lý"
    ],
    "approvalThresholdVnd": 5000000,
    "approvalThresholdEffectiveFrom": "2026-05-07",
    "deadlines": {
      "firstSubmitDays": 7,
      "resubmitDays": 3,
      "maxRejectPerLevel": 3,
      "gddvApproveDays": 3,
      "urgentRemainingDays": 1,
      "onTimeTargetPercent": 95
    },
    "duplicateCheckWindowDays": 90,
    "partRetentionDays": {
      "default": 60,
      "battery12V": 30
    },
    "recallPartKeywords": [
      "pin lithium",
      "pin cao áp",
      "hv battery",
      "túi khí",
      "airbag",
      "động cơ",
      "motor",
      "pdu",
      "bộ sạc",
      "obc",
      "charger"
    ],
    "dtcRelatedKeywords": [
      "dtc",
      "mã lỗi",
      "chẩn đoán",
      "hệ thống điện",
      "pin",
      "bms",
      "ecu",
      "vcu",
      "cảm biến",
      "sensor",
      "cảnh báo lỗi"
    ],
    "commercialVehicleIndicators": [
      "gsm",
      "xanh sm",
      "biển vàng",
      "kinh doanh vận tải",
      "taxi",
      "dịch vụ"
    ],
    "postAudit": {
      "minSamplePercent": 5,
      "monthlyDeadlineDay": 26,
      "hoRejectRateTargetPercent": 1
    }
  },
  "wt": {
    "policyReferences": [
      "VF_HM57 Quy trình cứu hộ ô tô (đào tạo 08/2026)",
      "Check trước khi gửi đề xuất cứu hộ (WT) lên phê duyệt cấp 2 — S42001"
    ],
    "rsaCodeLength": 12,
    "rsaBackfillKeyword": "RSA tạo bù",
    "nearestDealerNotePattern": "+ĐL gần nhất",
    "kmTolerancePercent": 2,
    "costDiffToleranceVnd": 1000,
    "vatPercent": 8,
    "pricing": {
      "baseFee10KmVnd": 850000,
      "baseIncludedKm": 10,
      "extraKmUnitPriceVnd": null,
      "_extraKmUnitPriceNote": "A1 - CHỜ XÁC NHẬN từ QLV (không tự đặt số)",
      "maxPullFeeVnd": 1000000,
      "maxCraneFeeVnd": 3000000,
      "rollerUnitPriceVnd": 100000,
      "allowedExtraCosts": null,
      "_allowedExtraCostsNote": "CHỜ XÁC NHẬN danh mục chi phí phát sinh được phép tính",
      "disallowedExtraCostKeywords": [
        "câu bình",
        "kích bình có phí"
      ]
    },
    "multipliers": {
      "normal": 1,
      "peak": 1.5,
      "night": 2,
      "holiday": 2,
      "dispatch": 1.15
    },
    "timeWindows": {
      "peak": [
        ["07:00", "09:00"],
        ["16:00", "19:00"]
      ],
      "night": [
        ["21:00", "07:00"]
      ]
    },
    "holidays": null,
    "_holidaysNote": "CHỜ XÁC NHẬN danh sách ngày lễ áp dụng hệ số D = 2 (ví dụ YYYY-MM-DD)",
    "arrivalTime": {
      "effectiveFrom": "2026-03-04",
      "realtimeRsaAppFrom": "2026-06-04",
      "baseKm": 30,
      "baseMinutes": 60,
      "extraBlockKm": 10,
      "extraBlockMinutes": 10
    },
    "requiredAttachmentChecklist": [
      { "id": 1, "code": "VEHICLE_DOCS", "label": "Giấy tờ xe (xe GSM/biển vàng bắt buộc đăng ký xe)" },
      { "id": 2, "code": "RSA_INCIDENT", "label": "Ảnh sự vụ trên RSA (giờ tạo, mã RSA, xe, vị trí)" },
      { "id": 3, "code": "GMAPS_KM", "label": "Ảnh km Google Maps" },
      { "id": 4, "code": "ODO_PHOTO", "label": "Ảnh ODO (đúng ODO, không phải Trip A/B, rõ nét)" },
      { "id": 5, "code": "DEFECT_MEDIA", "label": "Ảnh/video hiện trạng lỗi (thấy đồng thời thông tin xe và lỗi)" },
      { "id": 6, "code": "TOWING_MEDIA", "label": "Ảnh/video thực hiện cứu hộ (xe nằm trên xe cứu hộ)" },
      { "id": 7, "code": "ARRIVAL_DEALER", "label": "Ảnh xe về tới xưởng thấy nhận diện XDV" },
      { "id": 8, "code": "HANDOVER_RECORD", "label": "Biên bản giao nhận đủ 3 chữ ký (KH – XDV – ĐV cứu hộ)" },
      { "id": 9, "code": "EXTRA_COST_PROOF", "label": "Ảnh công việc phát sinh chi phí (cẩu, kéo hầm, con lăn... nếu có)" }
    ]
  },
  "tier2Lessons": {
    "defaultScanMonths": 6,
    "keywordGroups": [
      { "group": "Sai loại hình bảo hành / chiến dịch", "keywords": ["sai loại hình", "chiến dịch", "fam", "bhtc"], "ruleId": "WC-03" },
      { "group": "Thiếu báo cáo DTC thời điểm lỗi", "keywords": ["dtc", "chẩn đoán", "mã lỗi", "xóa lỗi"], "ruleId": "WC-07" },
      { "group": "Ảnh / thông số ODO không đạt", "keywords": ["odo", "trip", "số km bảo hành"], "ruleId": "WT-05 / WC-10" },
      { "group": "Sai km / tính sai phần > 10 km", "keywords": ["km", ">10 km", "đường sửa", "đi vòng", "vị trí", "google maps"], "ruleId": "WT-02 / WT-07" },
      { "group": "Không đạt thời gian tiếp cận nhưng tính phụ phí", "keywords": ["thời gian tiếp cận", "điều phối", "cao điểm", "đêm", "phụ phí", "lùi giờ"], "ruleId": "WT-06 / WT-12" },
      { "group": "Chi phí con lăn nhập sai ô / sai quy cách", "keywords": ["con lăn", "nhập sai ô"], "ruleId": "WT-08" },
      { "group": "Chi phí câu bình / phát sinh không hợp lệ", "keywords": ["câu bình", "phát sinh", "cẩu", "kéo"], "ruleId": "WT-09" },
      { "group": "Thiếu ảnh / video / biên bản / chữ ký", "keywords": ["ảnh", "video", "biên bản", "chữ ký", "quyết toán", "bckt", "báo cáo kỹ thuật"], "ruleId": "WC-07 / WT-10 / WT-11" },
      { "group": "Sai mã CCC / mã phụ tùng / giờ công", "keywords": ["ccc", "mã phụ tùng", "giờ công", "stp"], "ruleId": "WC-05 / WC-06 / WC-11" },
      { "group": "Quá hạn nộp / nộp lại", "keywords": ["quá hạn", "khóa", "trễ hạn"], "ruleId": "WC-02" }
    ],
    "seededCases": [
      {
        "type": "WC",
        "codes": ["WC-S42001-26-11-17-39-0001", "WC-S42001-26-11-14-48-0001", "WC-S42001-26-11-14-07-0001"],
        "issue": "BHTC: sai loại hình bảo hành (càng chữ I thuộc chiến dịch, kẹt bảng kê WCS-26-11-0001)",
        "ruleId": "WC-03 / WC-15"
      },
      {
        "type": "WC",
        "codes": ["WC-S42001-26-27-26-0001"],
        "issue": "Bổ sung DTC thời điểm lỗi",
        "ruleId": "WC-07"
      },
      {
        "type": "WT",
        "codes": ["WT-26-10-0022", "WT-26-10-0036", "WT-26-09-0040", "WT-26-09-0035", "WT-26-09-0020", "WT-26-09-0018", "WT-26-09-0017", "WT-26-09-0013", "WT-26-08-0002"],
        "issue": "Không đạt thời gian tiếp cận nhưng vẫn tính phụ phí điều phối / cao điểm / đêm",
        "ruleId": "WT-06"
      },
      {
        "type": "WT",
        "codes": ["WT-26-10-0031", "WT-26-09-0047", "WT-26-09-0039", "WT-26-09-0009", "WT-26-11-0007"],
        "issue": "Tính sai tiền phần km thứ 11 trở đi / khai km cao hơn thực tế",
        "ruleId": "WT-02 / WT-07"
      },
      {
        "type": "WT",
        "codes": ["WT-26-09-0049"],
        "issue": "Km khai lệch lớn so với vị trí RSA, nghi sai vị trí (Tân Quới – Vĩnh Long vs Tân Long – Đồng Tháp)",
        "ruleId": "WT-02 / WT-03"
      },
      {
        "type": "WT",
        "codes": ["WT-26-09-0013"],
        "issue": "Chi phí con lăn nhập sai ô",
        "ruleId": "WT-08"
      },
      {
        "type": "WT",
        "codes": ["WT-26-08-0002"],
        "issue": "Bị từ chối chi phí câu bình",
        "ruleId": "WT-09"
      },
      {
        "type": "WT",
        "codes": ["WT-26-11-0030"],
        "issue": "Check số km bảo hành",
        "ruleId": "WT-05"
      },
      {
        "type": "WT",
        "codes": ["WT-26-12-0001", "WT-26-11-0040", "WT-26-11-0037"],
        "issue": "Ảnh ODO không đạt; lệch km > ±2%; lùi giờ không có bằng chứng khách đồng ý",
        "ruleId": "WT-05 / WT-02 / WT-06"
      }
    ]
  },
  "opsControl": {
    "woScanMaxPages": 4,
    "woMissingWcLookbackDays": 30,
    "woMissingWcWarnDays": 0,
    "woMissingWcUrgentRemainingDays": 2,
    "woMissingWcMaxHydrate": 100,
    "woAgingWarnDays": 3,
    "woAgingRedDays": 5,
    "woAgingCriticalDays": 10,
    "returnedUrgentRemainingDays": 1,
    "retentionLookbackDays": 90,
    "kpiDefaultDays": 30
  },
  "parts": {
    "customOrderEndpoint": "purchase-orders",
    "customInventoryEndpoint": "",
    "candidateOrderEndpoints": [
      "purchase-orders",
      "parts/orders",
      "part-orders",
      "spare-parts/orders",
      "inventory/purchase-orders",
      "orders/parts"
    ],
    "candidateInventoryEndpoints": [
      "parts/inventory",
      "inventory/parts",
      "spare-parts/inventory",
      "parts/stock"
    ],
    "statusCodeMap": {},
    "activeEtaWindowDays": 21,
    "cutoffTime": {
      "vor": "14:30",
      "urgentVor": "15:30",
      "stock": "16:30"
    },
    "maxWaitDays": {
      "urgentVor": 2,
      "vor": 4,
      "stock": 10
    },
    "receivedUninstalledWarnDays": 2,
    "receivedUninstalledRedDays": 4,
    "duplicateWindowDays": 14,
    "routineMaintenanceKeywords": [
      "lọc gió",
      "lọc điều hòa",
      "gạt mưa",
      "nước rửa kính",
      "dầu phanh",
      "nước làm mát",
      "bảo dưỡng định kỳ"
    ]
  },
  "revenueReport": {
    "titlePrefix": "BÁO CÁO DỊCH VỤ PHỤ TÙNG XE VINFAST SADEC",
    "defaultVatMode": "excl_tax",
    "vatRate": 0.08,
    "woScanMaxPages": 20,
    "monthlyTargets": {
      "visitsTotal": 600,
      "visitsWarranty": 250,
      "visitsUpdatePm": null,
      "visitsRepair": 300,
      "visitsBodyPaint": 50,
      "revTotal": 1570000000,
      "revWarranty": 600000000,
      "revWarrantyParts": 500000000,
      "revWarrantyLabor": 100000000,
      "revUpdatePm": null,
      "revRepair": 300000000,
      "revRepairParts": 160000000,
      "revRepairLabor": 140000000,
      "revBodyPaint": 630000000,
      "revBodyPaintParts": 460000000,
      "revBodyPaintLabor": 170000000,
      "revInternal": 30000000,
      "revAccessories": 10000000,
      "revTires": null,
      "revCarcare": null
    },
    "cvdvPresets": [
      { "key": "chanh", "matchKeywords": ["chánh", "chanh"], "displayLabel": "DT CVDV Chánh", "monthlyTarget": 500000000 },
      { "key": "y", "matchKeywords": [" ý", "như ý", "văn ý", "minh ý", "quốc ý"], "displayLabel": "DT CVDV Ý", "monthlyTarget": 400000000 },
      { "key": "hoang_phuc", "matchKeywords": ["hoàng phúc", "hoang phuc"], "displayLabel": "DT CVDV Nguyễn Hoàng Phúc", "monthlyTarget": 250000000 },
      { "key": "thien", "matchKeywords": ["thiện", "thien"], "displayLabel": "DT CVDV Thiện", "monthlyTarget": 250000000 },
      { "key": "duy", "matchKeywords": ["duy"], "displayLabel": "DT CVDV Duy", "monthlyTarget": 250000000 }
    ],
    "keywords": {
      "updatePm": ["update", "cập nhật phần mềm", "cap nhat phan mem", "phần mềm", "software", "nâng cấp pm", "update pm", "ota", "mhu", "tbox", "ecu flash"],
      "bodyPaint": ["đồng sơn", "dong son", "body", "paint", "b&p", "bp", "sơn ", "gò ", "nắn ", "vật tư sơn", "bảo hiểm", "tai nạn", "va chạm", "trầy xước", "đánh bóng thân"],
      "internal": ["nội bộ", "noi bo", "internal", "pdi", "demo", "xe trưng bày", "xe công ty"],
      "accessories": ["phụ kiện", "phu kien", "accessory", "thảm lót", "camera hành trình", "bệ bước", "ốp trang trí", "bọc ghế", "dán phim"],
      "tires": ["vỏ xe", "vo xe", "lốp xe", "lop xe", "lốp ", "tire", "tyre", "michelin", "bridgestone", "kumho", "hankook", "goodyear", "continental"],
      "carcare": ["carcare", "car care", "chăm sóc xe", "phủ gầm", "phủ ceramic", "ceramic", "vệ sinh khoang máy", "vệ sinh nội thất", "rửa xe cao cấp", "khử mùi"]
    }
  },
  "vehicleStock": {
    "customInventoryEndpoint": "",
    "customOrderEndpoint": "",
    "customReceivableEndpoint": "",
    "customSalesInvoiceEndpoint": "",
    "maxPages": 10,
    "candidateInventoryEndpoints": [
      "sales/vehicle-inventory",
      "sales/vehicles",
      "sales/inventory",
      "sales/stock",
      "vehicle-inventory",
      "vehicles/inventory",
      "vehicles/stock",
      "inventory/vehicles",
      "dealer-vehicles",
      "sales/dealer-vehicles",
      "vehicles"
    ],
    "candidateOrderEndpoints": [
      "sales/vehicle-orders",
      "sales/orders",
      "sales/dealer-orders",
      "sales/wholesale-orders",
      "sales/allocations",
      "vehicle-orders",
      "dealer-orders",
      "wholesale-orders",
      "vehicle-purchase-orders"
    ],
    "candidateReceivableEndpoints": [
      "sales/receivable-reconciliations",
      "receivable-reconciliations",
      "sales/reconciliations",
      "dealer/sales/receivable-reconciliations",
      "finance/receivable-reconciliations"
    ],
    "candidateSalesInvoiceEndpoints": [
      "sales/invoices",
      "sales-invoices",
      "vehicle-invoices",
      "car-invoices",
      "sales/deliveries",
      "vehicle-deliveries",
      "car-deliveries",
      "vehicle-handovers",
      "sales/handovers",
      "sales/retail-orders",
      "retail-orders",
      "customer-orders",
      "sales-orders",
      "sales/contracts",
      "vehicle-contracts",
      "invoices"
    ]
  },
  "rsaControl": {
    "customRsaEndpoint": "",
    "maxPages": 12,
    "wtMaxPages": 15,
    "agingRedDays": 5,
    "draftRedDays": 2,
    "lookbackDays": 60,
    "onlyCompletedRsa": true,
    "rsaPageUrl": "https://dealer-portal.vinfast.com/dealer/aftersales/rsa#rsaCreatedDatePreset=ALL&rsaDatePreset=ALL&rsaLimit=20&rsaPage=1",
    "candidateRsaEndpoints": [
      "rsa",
      "rsa/requests",
      "rsa-requests",
      "rsa/cases",
      "rsa-cases",
      "aftersales/rsa",
      "warranty/rsa",
      "roadside-assistance",
      "roadside-assistances",
      "rescue-requests",
      "towing-requests"
    ]
  }
};

// === src/config.js ===
/**
 * Configuration constants & helpers.
 * Trong Node, đọc từ config/rules.json; khi build userscript, scripts/build.js nhúng CONFIG trực tiếp.
 */
const MISSING_DATA_LABEL = 'KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay';
const VERDICT = Object.freeze({
  OK: 'ĐỦ',
  NOT_OK: 'CHƯA ĐỦ',
  NEED_PHOTO: 'CẦN XEM ẢNH',
});
const SEVERITY = Object.freeze({
  RED: 'RED',
  YELLOW: 'YELLOW',
  GREEN: 'GREEN',
  INFO: 'INFO',
});
const DEFAULT_API_CONFIG = Object.freeze({
  baseUrl: 'https://dealer-portal-api.vinfast.com/api/',
  pageLimit: 50,
  maxConcurrency: 5,
  readOnlyStrict: true,
});
function normalizeBaseUrl(baseUrl) {
  const raw = String(baseUrl || DEFAULT_API_CONFIG.baseUrl).trim();
  return raw.endsWith('/') ? raw : `${raw}/`;
}

// === src/api.js ===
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

const FORBIDDEN_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/**
 * Xây dựng URL đầy đủ kèm query string.
 */
function buildApiUrl(baseUrl, endpoint, query = {}) {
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
function extractList(payload) {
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

function apiSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Chạy các tác vụ bất đồng bộ với giới hạn song song (mặc định 5, tối đa 6) và tùy chọn giãn nhịp giữa các lần gọi.
 */
async function mapWithConcurrency(
  items,
  worker,
  concurrency = DEFAULT_API_CONFIG.maxConcurrency,
  delayMs = 0
) {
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
      if (delayMs > 0 && nextIndex < list.length) {
        await apiSleep(delayMs);
      }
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
 * Tạo DMS API client chỉ đọc (GET-only), có tự động chờ & thử lại khi DMS giới hạn tốc độ (HTTP 429).
 */
function createDmsClient(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl || DEFAULT_API_CONFIG.baseUrl);
  const defaultLimit = Number(options.pageLimit) || DEFAULT_API_CONFIG.pageLimit;
  const maxConcurrency = Math.max(1, Math.min(6, Number(options.maxConcurrency) || DEFAULT_API_CONFIG.maxConcurrency));
  const isCustomFetch = typeof options.fetchFn === 'function';
  const fetchFn = options.fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  const retry429Max = Number(options.retry429Max ?? 3);
  const retry429BaseDelayMs = Number(options.retry429BaseDelayMs ?? (isCustomFetch ? 10 : 2500));
  const defaultPageDelayMs = Number(options.pageDelayMs ?? (isCustomFetch ? 0 : 350));

  if (!fetchFn) {
    throw new Error('Không tìm thấy hàm fetch(). Hãy chạy trong trình duyệt hoặc truyền fetchFn khi test.');
  }

  async function get(endpoint, query = {}, reqOptions = {}) {
    const requestedMethod = String(reqOptions.method || 'GET').toUpperCase();
    if (requestedMethod !== 'GET' || FORBIDDEN_METHODS.has(requestedMethod)) {
      throw new Error(`VI PHẠM RÀNG BUỘC CHỈ ĐỌC: Không được phép gọi phương thức ${requestedMethod} lên DMS.`);
    }

    const url = buildApiUrl(baseUrl, endpoint, query);
    const maxAttempts = 1 + Math.max(0, Number(reqOptions.retry429Max ?? retry429Max));
    const onRateLimitWait = typeof reqOptions.onRateLimitWait === 'function' ? reqOptions.onRateLimitWait : null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const response = await fetchFn(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(reqOptions.headers || {}),
        },
        signal: reqOptions.signal,
      });

      if (response.status === 429 && attempt < maxAttempts) {
        let waitMs = retry429BaseDelayMs * Math.pow(2, attempt - 1);
        const retryAfterRaw =
          response.headers && typeof response.headers.get === 'function' ? response.headers.get('retry-after') : null;
        if (retryAfterRaw && /^\d+$/.test(String(retryAfterRaw).trim())) {
          const parsedSec = Number(String(retryAfterRaw).trim());
          if (parsedSec > 0 && parsedSec <= 30) {
            waitMs = isCustomFetch ? Math.min(waitMs, 50) : parsedSec * 1000;
          }
        }
        if (onRateLimitWait) {
          onRateLimitWait({ endpoint, attempt, maxAttempts: maxAttempts - 1, waitMs });
        }
        await apiSleep(waitMs);
        continue;
      }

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
  }

  /**
   * Phân trang toàn bộ danh sách cho tới khi hết dữ liệu, có giãn nhịp chống HTTP 429
   * và hỗ trợ trả về phần dữ liệu đã đọc được nếu DMS vẫn chặn 429 sau các lần thử lại.
   */
  async function getAllPages(endpoint, query = {}, opts = {}) {
    const limit = Number(opts.limit || query.limit || defaultLimit);
    const startPage = Number(opts.startPage || 1);
    const maxPages = opts.maxPages === undefined ? Infinity : Number(opts.maxPages);
    const pageDelayMs = Number(opts.pageDelayMs ?? defaultPageDelayMs);
    const stopOnRateLimit = Boolean(opts.stopOnRateLimit);
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const shouldStop = typeof opts.shouldStop === 'function' ? opts.shouldStop : null;

    const allItems = [];
    let page = startPage;
    let prevFingerprint = null;
    let lastMeta = null;
    let firstRawPayload = null;
    let rateLimited = false;

    while (page - startPage < maxPages) {
      if (page > startPage && pageDelayMs > 0) {
        await apiSleep(pageDelayMs);
      }
      let payload;
      try {
        payload = await get(endpoint, { ...query, page, limit }, opts);
      } catch (err) {
        if (err?.status === 429 && stopOnRateLimit && allItems.length > 0) {
          rateLimited = true;
          break;
        }
        throw err;
      }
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
      rateLimited,
    };
  }

  return {
    baseUrl,
    maxConcurrency,
    get,
    getAllPages,
    mapWithConcurrency: (items, worker, limit = maxConcurrency, delayMs = 0) =>
      mapWithConcurrency(items, worker, limit, delayMs),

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

// === src/dump-sample.js ===
/**
 * BƯỚC 0 – KHÁM PHÁ DỮ LIỆU DMS (dumpSample)
 *
 * Chức năng:
 * 1. Lấy 3 WC và 3 WT (mỗi loại cố gắng chọn đủ: 1 đã duyệt, 1 chờ cấp 1, 1 bị trả về).
 * 2. Lấy thêm 1 mẫu dữ liệu liên kết: WO, Báo cáo kỹ thuật, Asset (theo VIN), Bảng kê WCS.
 * 3. Sinh cây key / kiểu dữ liệu (schema tree) đã ẩn toàn bộ thông tin cá nhân (SĐT, CCCD, email, tên KH, địa chỉ, URL có token).
 * 4. Thống kê các giá trị enum trạng thái / loại hình / cấp duyệt thực tế để lập bảng mapping chính xác.
 *
 * Tuyệt đối CHỈ ĐỌC (GET), không tải file/ảnh.
 */

const PII_KEY_PATTERNS = [
  /phone/i,
  /mobile/i,
  /\btel\b/i,
  /telephone/i,
  /\bsdt\b/i,
  /hotline/i,
  /fax/i,
  /cccd/i,
  /cmnd/i,
  /idcard/i,
  /id_card/i,
  /identity/i,
  /citizen/i,
  /passport/i,
  /email/i,
  /address/i,
  /diachi/i,
  /dia_chi/i,
  /street/i,
  /bank/i,
  /accountnumber/i,
  /account_number/i,
  /taxcode/i,
  /tax_code/i,
  /\bmst\b/i,
  /customername/i,
  /customer_name/i,
  /ownername/i,
  /owner_name/i,
  /drivername/i,
  /driver_name/i,
  /contactname/i,
  /contact_name/i,
  /callername/i,
  /caller_name/i,
  /receivername/i,
  /receiver_name/i,
  /buyername/i,
  /buyer_name/i,
  /fullname/i,
  /full_name/i,
  /token/i,
  /secret/i,
  /password/i,
  /signature/i,
];

const PERSON_OR_NOTE_KEY_PATTERNS = [
  /advisorname/i,
  /advisor_name/i,
  /approvername/i,
  /approver_name/i,
  /createdby/i,
  /created_by/i,
  /updatedby/i,
  /updated_by/i,
  /username/i,
  /user_name/i,
  /technicianname/i,
  /technician_name/i,
  /comment/i,
  /note/i,
  /remark/i,
  /reason/i,
  /description/i,
  /customerrequest/i,
  /customer_request/i,
  /location/i,
  /pickup/i,
  /dropoff/i,
];

const SAFE_ENUM_KEY_PATTERNS = [
  /status$/i,
  /^status/i,
  /state$/i,
  /^state/i,
  /type$/i,
  /^type/i,
  /level$/i,
  /step$/i,
  /stage$/i,
  /action$/i,
  /role$/i,
  /category$/i,
  /currency$/i,
  /unit$/i,
  /method$/i,
  /source$/i,
  /mimetype/i,
  /contenttype/i,
  /filetype/i,
  /documenttype/i,
  /approval/i,
];

const VIN_KEY_PATTERN = /(^|_)vin$/i;
const PLATE_KEY_PATTERN = /(license_?plate|plate_?number|plateNo|bien_?so)/i;
const URL_KEY_PATTERN = /(url|link|href|path|src|fileUrl|attachmentUrl|downloadUrl)/i;

const VN_PHONE_REGEX = /(?:\+?84|0)(?:3|5|7|8|9)\d{7,8}\b/;
const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const ID_NUMBER_REGEX = /\b\d{9}\b|\b\d{12}\b/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DMY_DATE_REGEX = /^\d{1,2}\/\d{1,2}\/\d{4}/;
const URL_VALUE_REGEX = /^https?:\/\//i;
const VIN_VALUE_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/i;
function isPiiKey(key) {
  if (!key) return false;
  return PII_KEY_PATTERNS.some((re) => re.test(String(key)));
}
function isSafeEnumKey(key) {
  if (!key) return false;
  if (isPiiKey(key)) return false;
  if (/name$|comment|note|reason|description|date|time|at$|id$|url|path/i.test(String(key))) {
    return false;
  }
  return SAFE_ENUM_KEY_PATTERNS.some((re) => re.test(String(key)));
}
function containsSensitivePattern(text) {
  const s = String(text || '');
  return VN_PHONE_REGEX.test(s) || EMAIL_REGEX.test(s) || ID_NUMBER_REGEX.test(s);
}

/**
 * Ẩn dữ liệu cá nhân, chỉ giữ kiểu / khuôn dạng để lập mapping.
 */
function describeSafeValue(key, value) {
  if (value === null) return { type: 'null', sample: null };
  if (value === undefined) return { type: 'undefined', sample: undefined };

  const jsType = typeof value;
  if (jsType === 'boolean') return { type: 'boolean', sample: value };

  if (jsType === 'number') {
    if (isPiiKey(key)) return { type: 'number', sample: '[REDACTED_NUMBER]' };
    if (value > 1e12 && value < 2e13) return { type: 'number(epoch_ms)', sample: '<EPOCH_MS>' };
    if (isSafeEnumKey(key) && Number.isInteger(value) && value >= -10 && value <= 100) {
      return { type: 'number', sample: value, isEnum: true };
    }
    return { type: 'number', sample: Number.isInteger(value) ? '<int>' : '<float>' };
  }

  if (jsType !== 'string') {
    return { type: jsType, sample: `<${jsType}>` };
  }

  const trimmed = value.trim();
  if (trimmed === '') return { type: 'string', sample: '<empty>' };

  if (isPiiKey(key)) {
    return { type: 'string', sample: '[REDACTED_PII]' };
  }

  if (VIN_KEY_PATTERN.test(key) || VIN_VALUE_REGEX.test(trimmed)) {
    return { type: 'string(vin)', sample: `<VIN:${trimmed.length}>` };
  }

  if (PLATE_KEY_PATTERN.test(key)) {
    return { type: 'string(plate)', sample: `<PLATE:${trimmed.length}>` };
  }

  if (URL_KEY_PATTERN.test(key) || URL_VALUE_REGEX.test(trimmed)) {
    const extMatch = trimmed.split('?')[0].match(/(\.[a-z0-9]{2,5})$/i);
    return { type: 'string(url)', sample: extMatch ? `<URL ext=${extMatch[1].toLowerCase()}>` : '<URL>' };
  }

  if (ISO_DATETIME_REGEX.test(trimmed)) {
    return { type: 'string(iso_datetime)', sample: '<ISO_DATETIME>' };
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    return { type: 'string(date_ymd)', sample: '<YYYY-MM-DD>' };
  }

  if (DMY_DATE_REGEX.test(trimmed)) {
    return { type: 'string(date_dmy)', sample: '<DD/MM/YYYY>' };
  }

  if (containsSensitivePattern(trimmed)) {
    return { type: 'string', sample: '[REDACTED_PATTERN]' };
  }

  if (PERSON_OR_NOTE_KEY_PATTERNS.some((re) => re.test(String(key)))) {
    return { type: 'string', sample: `<TEXT len=${trimmed.length}>` };
  }

  if (isSafeEnumKey(key) && trimmed.length <= 60) {
    return { type: 'string', sample: trimmed, isEnum: true };
  }

  // Mã nghiệp vụ (WC-, WT-, WO-, RSA, FAM, CCC, mã phụ tùng) -> chỉ giữ pattern, không giữ số cụ thể nhạy cảm
  if (/^(WC|WT|WCS|WO|S42001)/i.test(trimmed)) {
    const prefix = trimmed.split('-').slice(0, 2).join('-');
    return { type: 'string(code)', sample: `${prefix}-*** (len=${trimmed.length})` };
  }

  return { type: 'string', sample: `<STRING len=${trimmed.length}>` };
}

/**
 * Hợp nhất schema từ nhiều mẫu JSON thành 1 cây key/kiểu dữ liệu duy nhất.
 */
function buildSchemaTree(samples, options = {}) {
  const maxDepth = Number(options.maxDepth || 8);
  const maxArrayScan = Number(options.maxArrayScan || 10);

  function mergeNode(target, key, value, depth) {
    if (!target) {
      target = { types: new Set(), count: 0 };
    }
    target.count += 1;

    if (value === null) {
      target.types.add('null');
      return target;
    }

    if (Array.isArray(value)) {
      target.types.add('array');
      target.minLen = target.minLen === undefined ? value.length : Math.min(target.minLen, value.length);
      target.maxLen = target.maxLen === undefined ? value.length : Math.max(target.maxLen, value.length);

      if (depth < maxDepth && value.length > 0) {
        const slice = value.slice(0, maxArrayScan);
        for (const item of slice) {
          target.items = mergeNode(target.items, `${key}[]`, item, depth + 1);
        }
      }
      return target;
    }

    if (typeof value === 'object') {
      target.types.add('object');
      if (depth < maxDepth) {
        if (!target.properties) target.properties = {};
        for (const [childKey, childVal] of Object.entries(value)) {
          target.properties[childKey] = mergeNode(target.properties[childKey], childKey, childVal, depth + 1);
        }
      }
      return target;
    }

    const desc = describeSafeValue(key, value);
    target.types.add(desc.type);
    if (desc.isEnum) {
      if (!target.enumSamples) target.enumSamples = new Set();
      if (target.enumSamples.size < 25) target.enumSamples.add(desc.sample);
    } else if (desc.sample !== undefined && desc.sample !== null) {
      if (!target.formats) target.formats = new Set();
      if (target.formats.size < 4) target.formats.add(String(desc.sample));
    }
    return target;
  }

  function finalizeNode(node, parentCount) {
    if (!node) return null;
    const types = Array.from(node.types).sort();
    const out = {
      type: types.length === 1 ? types[0] : types,
    };

    if (parentCount && node.count < parentCount) {
      out.presentIn = `${node.count}/${parentCount}`;
    }

    if (node.enumSamples && node.enumSamples.size > 0) {
      out.enumSamples = Array.from(node.enumSamples);
    } else if (node.formats && node.formats.size > 0) {
      const arr = Array.from(node.formats);
      out.format = arr.length === 1 ? arr[0] : arr;
    }

    if (node.types.has('array')) {
      out.arrayLength = { min: node.minLen ?? 0, max: node.maxLen ?? 0 };
      if (node.items) {
        out.items = finalizeNode(node.items, null);
      }
    }

    if (node.properties) {
      out.properties = {};
      const sortedKeys = Object.keys(node.properties).sort();
      for (const k of sortedKeys) {
        out.properties[k] = finalizeNode(node.properties[k], node.count);
      }
    }

    return out;
  }

  const validSamples = (samples || []).filter((s) => s !== undefined && s !== null);
  if (validSamples.length === 0) return null;

  let root = null;
  for (const sample of validSamples) {
    root = mergeNode(root, 'root', sample, 0);
  }
  return finalizeNode(root, validSamples.length);
}

/**
 * Gỡ wrapper { data: ... } của API detail nếu có, đồng thời ghi lại top-level keys.
 */
function unwrapDetail(payload) {
  if (!payload || typeof payload !== 'object') {
    return { topLevelKeys: [], record: payload };
  }
  const topLevelKeys = Object.keys(payload);
  if (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) {
    return { topLevelKeys, record: payload.data };
  }
  if (payload.item && typeof payload.item === 'object' && !Array.isArray(payload.item)) {
    return { topLevelKeys, record: payload.item };
  }
  return { topLevelKeys, record: payload };
}

/**
 * Trích xuất các chuỗi trạng thái / cấp duyệt trên 1 bản ghi để phân loại bucket.
 */
function collectStatusText(record) {
  if (!record || typeof record !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(record)) {
    if (v === null || v === undefined) continue;
    if (/status|state|level|step|stage|approval/i.test(k)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        parts.push(`${k}:${v}`);
      } else if (typeof v === 'object' && !Array.isArray(v)) {
        for (const [ck, cv] of Object.entries(v)) {
          if (typeof cv === 'string' || typeof cv === 'number') parts.push(`${k}.${ck}:${cv}`);
        }
      }
    }
  }
  if (Array.isArray(record.approvalHistory)) {
    for (const h of record.approvalHistory) {
      if (h && typeof h === 'object') {
        for (const [hk, hv] of Object.entries(h)) {
          if (/status|action|decision|level|step/i.test(hk) && (typeof hv === 'string' || typeof hv === 'number')) {
            parts.push(`hist.${hk}:${hv}`);
          }
        }
      }
    }
  }
  return parts.join(' | ').toLowerCase();
}

/**
 * Phân loại 1 bản ghi vào 1 trong 3 nhóm Bước 0:
 * - approved (đã duyệt)
 * - pendingLevel1 (chờ duyệt cấp 1)
 * - rejected (bị trả về / từ chối / khóa)
 */
function classifyRecordBucket(record) {
  const text = collectStatusText(record);
  if (!text) return 'other';

  const isRejected =
    /(reject|return|declin|rework|revision|locked|cancel|trả về|tra_ve|từ chối|tu_choi|khóa|khoa)/i.test(text);
  if (isRejected) return 'rejected';

  const isPendingL1 =
    /(pending.*(1|l1|tier1|level_?1|dealer|cap_?1)|waiting.*(1|l1|dealer|approval)|level_?1|tier_?1|cap_?1|cấp 1|chờ duyệt cấp 1|dealer_review|dealer_pending|submitted|in_review|pending_approval|waiting_approval)/i.test(
      text
    );
  if (isPendingL1) return 'pendingLevel1';

  const isApproved =
    /(approved|completed|settled|paid|closed|accepted|đã duyệt|da_duyet|hoàn thành|hoan_thanh)/i.test(text);
  if (isApproved) return 'approved';

  if (/pending|waiting|open|new|draft|chờ/i.test(text)) {
    return 'pendingLevel1';
  }

  return 'other';
}

/**
 * Chọn 3 mẫu tiêu biểu: 1 approved, 1 pendingLevel1, 1 rejected.
 * Nếu thiếu bucket nào, bù bằng các bản ghi có status khác biệt để luôn lấy đủ tối đa 3 mẫu đa dạng.
 */
function selectThreeSamples(items) {
  const buckets = {
    approved: null,
    pendingLevel1: null,
    rejected: null,
  };

  for (const item of items || []) {
    const bucket = classifyRecordBucket(item);
    if (bucket in buckets && !buckets[bucket]) {
      buckets[bucket] = item;
    }
    if (buckets.approved && buckets.pendingLevel1 && buckets.rejected) break;
  }

  const selected = [];
  const usedIds = new Set();
  const seenStatusTexts = new Set();

  const getKeyId = (item) => item?.id ?? item?._id ?? item?.claimNumber ?? item?.towingNumber ?? item?.code ?? JSON.stringify(item).slice(0, 80);

  for (const bucketName of ['approved', 'pendingLevel1', 'rejected']) {
    const rec = buckets[bucketName];
    if (rec) {
      const id = getKeyId(rec);
      if (!usedIds.has(id)) {
        usedIds.add(id);
        seenStatusTexts.add(collectStatusText(rec));
        selected.push({ bucket: bucketName, exactMatch: true, record: rec });
      }
    }
  }

  // Fallback: nếu thiếu bucket, lấy thêm mẫu có status khác nhau
  for (const item of items || []) {
    if (selected.length >= 3) break;
    const id = getKeyId(item);
    if (usedIds.has(id)) continue;
    const st = collectStatusText(item);
    if (!seenStatusTexts.has(st) || selected.length < 3) {
      usedIds.add(id);
      seenStatusTexts.add(st);
      selected.push({ bucket: 'fallback_diverse', exactMatch: false, record: item });
    }
  }

  return {
    selected,
    bucketCoverage: {
      approved: Boolean(buckets.approved),
      pendingLevel1: Boolean(buckets.pendingLevel1),
      rejected: Boolean(buckets.rejected),
    },
  };
}

/**
 * Thống kê toàn bộ giá trị enum của các trường status / type / level trên danh sách đã quét.
 */
function collectDistinctEnums(items) {
  const map = {};
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    for (const [key, value] of Object.entries(item)) {
      if (!isSafeEnumKey(key)) continue;
      if (value === null || value === undefined) continue;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
      if (typeof value === 'string' && (value.length > 60 || containsSensitivePattern(value))) continue;
      if (!map[key]) map[key] = new Set();
      if (map[key].size < 40) map[key].add(value);
    }
  }

  const out = {};
  for (const key of Object.keys(map).sort()) {
    out[key] = Array.from(map[key]);
  }
  return out;
}

/**
 * Tìm ID thực tế của một bản ghi WC/WT/WCS/WO để gọi endpoint detail.
 */
function pickRecordId(record) {
  if (!record || typeof record !== 'object') return null;
  for (const key of ['id', '_id', 'claimId', 'towingId', 'workOrderId', 'submissionId', 'uuid']) {
    if (record[key] !== undefined && record[key] !== null && String(record[key]).trim() !== '') {
      return record[key];
    }
  }
  return null;
}

/**
 * Tìm sâu 1 giá trị khớp danh sách tên key ưu tiên (dùng để lấy liên kết WO / BCKT / VIN).
 */
function findFirstField(obj, candidateKeys, maxDepth = 4) {
  const keySet = new Set(candidateKeys.map((k) => k.toLowerCase()));
  const queue = [{ node: obj, depth: 0 }];
  while (queue.length > 0) {
    const { node, depth } = queue.shift();
    if (!node || typeof node !== 'object' || depth > maxDepth) continue;
    if (Array.isArray(node)) {
      for (const el of node.slice(0, 5)) queue.push({ node: el, depth: depth + 1 });
      continue;
    }
    for (const [k, v] of Object.entries(node)) {
      if (keySet.has(k.toLowerCase()) && v !== null && v !== undefined && String(v).trim() !== '') {
        if (typeof v === 'string' || typeof v === 'number') return v;
      }
      if (v && typeof v === 'object') {
        queue.push({ node: v, depth: depth + 1 });
      }
    }
  }
  return null;
}

/**
 * Chạy Bước 0: dumpSample()
 *
 * @param {object} options
 * @param {object} [options.client] - DMS client tạo từ createDmsClient()
 * @param {string} [options.baseUrl] - Base URL API DMS
 * @param {Function} [options.fetchFn] - Fetch function (dùng cho unit test)
 * @param {number} [options.maxScanPages=5] - Số trang tối đa quét khi tìm đủ 3 bucket
 * @param {Function} [options.onLog] - Callback log tiến độ
 */
async function dumpSample(options = {}) {
  const client = options.client || createDmsClient({
    baseUrl: options.baseUrl,
    fetchFn: options.fetchFn,
    maxConcurrency: options.maxConcurrency || 5,
  });
  const maxScanPages = Number(options.maxScanPages || 5);
  const log = typeof options.onLog === 'function' ? options.onLog : (msg) => console.log(`[Step0] ${msg}`);
  const errors = [];

  async function inspectEntity(label, listFetcher, detailFetcher) {
    log(`Đang quét danh sách ${label} (tối đa ${maxScanPages} trang để tìm đủ 3 nhóm trạng thái)...`);
    let listRes;
    try {
      listRes = await listFetcher({
        maxPages: maxScanPages,
        shouldStop: ({ items }) => {
          const { bucketCoverage } = selectThreeSamples(items);
          return bucketCoverage.approved && bucketCoverage.pendingLevel1 && bucketCoverage.rejected;
        },
        onProgress: ({ page, totalCollected }) => {
          log(`${label}: đã đọc trang ${page} (${totalCollected} bản ghi)`);
        },
      });
    } catch (err) {
      errors.push({ step: `${label}_list`, message: err.message, status: err.status || null });
      return { error: err.message, status: err.status || null };
    }

    const items = listRes.items || [];
    const { selected, bucketCoverage } = selectThreeSamples(items);
    const distinctEnums = collectDistinctEnums(items);

    log(
      `${label}: chọn ${selected.length} mẫu (approved=${bucketCoverage.approved}, pendingLevel1=${bucketCoverage.pendingLevel1}, rejected=${bucketCoverage.rejected}). Đang tải chi tiết...`
    );

    const detailResults = await client.mapWithConcurrency(selected, async (entry) => {
      const id = pickRecordId(entry.record);
      if (!id) {
        errors.push({ step: `${label}_detail`, message: 'Không tìm thấy trường id trên bản ghi danh sách.' });
        return { bucket: entry.bucket, exactMatch: entry.exactMatch, detail: null, topLevelKeys: [] };
      }
      try {
        const raw = await detailFetcher(id);
        const unwrapped = unwrapDetail(raw);
        return {
          bucket: entry.bucket,
          exactMatch: entry.exactMatch,
          topLevelKeys: unwrapped.topLevelKeys,
          detail: unwrapped.record,
        };
      } catch (err) {
        errors.push({ step: `${label}_detail`, message: err.message, status: err.status || null });
        return { bucket: entry.bucket, exactMatch: entry.exactMatch, detail: null, error: err.message };
      }
    });

    const detailRecords = detailResults.map((r) => r.detail).filter(Boolean);

    return {
      listMeta: {
        scannedCount: items.length,
        pagesFetched: listRes.pagesFetched,
        listPayloadShape: listRes.lastMeta?.shape || 'unknown',
        rawTopLevelKeys: listRes.firstRawPayload && typeof listRes.firstRawPayload === 'object'
          ? Object.keys(listRes.firstRawPayload)
          : [],
        paginationInfo: {
          total: listRes.lastMeta?.total ?? null,
          totalPages: listRes.lastMeta?.totalPages ?? null,
          limit: listRes.lastMeta?.limit ?? null,
        },
        distinctEnums,
      },
      selectedBuckets: bucketCoverage,
      sampleBucketsDetail: detailResults.map((r) => ({
        bucket: r.bucket,
        exactMatch: r.exactMatch,
        detailLoaded: Boolean(r.detail),
        detailWrapperKeys: r.topLevelKeys || [],
        error: r.error || null,
      })),
      listItemSchema: buildSchemaTree(selected.map((s) => s.record)),
      detailSchema: buildSchemaTree(detailRecords),
      _rawDetailsForLinking: detailRecords,
    };
  }

  const wc = await inspectEntity(
    'WC (warranty/claims)',
    (opts) => client.getAllWarrantyClaims({}, opts),
    (id) => client.getWarrantyClaimDetail(id)
  );

  const wt = await inspectEntity(
    'WT (warranty/towings)',
    (opts) => client.getAllTowings({}, opts),
    (id) => client.getTowingDetail(id)
  );

  // Khám phá 1 mẫu cho các endpoint liên kết (WO, BCKT, Asset, WCS)
  const linked = {
    workOrder: null,
    technicianReport: null,
    asset: null,
    claimSubmission: null,
  };

  const allDetails = [
    ...(wc._rawDetailsForLinking || []),
    ...(wt._rawDetailsForLinking || []),
  ];

  // 1. Work Order liên kết
  const sampleWoId = findFirstField(allDetails, ['workOrderId', 'woId', 'work_order_id']);
  const sampleWoNumber = findFirstField(allDetails, ['workOrderNumber', 'woNumber', 'work_order_number']);
  if (sampleWoId || sampleWoNumber) {
    try {
      log('Đang kiểm tra 1 mẫu Work Order liên kết...');
      if (sampleWoId) {
        const raw = await client.getWorkOrderDetail(sampleWoId);
        const unwrapped = unwrapDetail(raw);
        linked.workOrder = {
          source: 'work-orders/{id}',
          topLevelKeys: unwrapped.topLevelKeys,
          schema: buildSchemaTree([unwrapped.record]),
        };
      } else {
        const raw = await client.getWorkOrders({ search: sampleWoNumber, limit: 5 });
        const parsed = extractList(raw);
        linked.workOrder = {
          source: 'work-orders?search=',
          listShape: parsed.shape,
          schema: buildSchemaTree(parsed.items.slice(0, 1)),
        };
      }
    } catch (err) {
      errors.push({ step: 'linked_workOrder', message: err.message, status: err.status || null });
    }
  }

  // 2. Báo cáo kỹ thuật (DTR) liên kết
  let sampleTechReportId = findFirstField(wc._rawDetailsForLinking || [], [
    'dealerTechnicianReportId',
    'detailTechnicianReportId',
    'detailTechnicalReportId',
    'technicianReportId',
    'techReportId',
    'technicalReportId',
    'bcktId',
  ]);
  if (!sampleTechReportId) {
    for (const d of wc._rawDetailsForLinking || []) {
      if (d?.detailTechnicalReport?.id) {
        sampleTechReportId = d.detailTechnicalReport.id;
        break;
      }
    }
  }
  if (sampleTechReportId) {
    try {
      log(`Đang kiểm tra 1 mẫu Báo cáo kỹ thuật DTR (${sampleTechReportId})...`);
      const raw = await client.getTechnicianReportDetail(sampleTechReportId);
      const unwrapped = unwrapDetail(raw);
      linked.technicianReport = {
        source: 'detail-technician-reports/{id}',
        topLevelKeys: unwrapped.topLevelKeys,
        schema: buildSchemaTree([unwrapped.record]),
      };
    } catch (err) {
      errors.push({ step: 'linked_technicianReport', message: err.message, status: err.status || null });
    }
  } else {
    linked.technicianReport = { note: 'Chưa thấy key dealerTechnicianReportId trong 3 WC mẫu.' };
  }

  // 3. Asset theo VIN
  const sampleVin = findFirstField(allDetails, ['vin', 'vehicleVin', 'chassisNumber']);
  if (sampleVin && typeof sampleVin === 'string') {
    try {
      log('Đang kiểm tra 1 mẫu Asset theo VIN...');
      const raw = await client.getAssetsByVin(sampleVin);
      const parsed = extractList(raw);
      const unwrapped = parsed.items.length > 0 ? parsed.items.slice(0, 1) : [unwrapDetail(raw).record];
      linked.asset = {
        source: 'assets?search=VIN',
        listShape: parsed.shape,
        schema: buildSchemaTree(unwrapped),
      };
    } catch (err) {
      errors.push({ step: 'linked_asset', message: err.message, status: err.status || null });
    }
  }

  // 4. Bảng kê WCS
  try {
    log('Đang kiểm tra 1 mẫu Bảng kê WCS (warranty/claim-submissions)...');
    const rawList = await client.getClaimSubmissionsPage({ page: 1, limit: 5 });
    const parsed = extractList(rawList);
    const firstWcs = parsed.items[0] || null;
    let detailSchema = null;
    let detailTopKeys = [];
    if (firstWcs) {
      const wcsId = pickRecordId(firstWcs);
      if (wcsId) {
        const rawDetail = await client.getClaimSubmissionDetail(wcsId);
        const unwrapped = unwrapDetail(rawDetail);
        detailTopKeys = unwrapped.topLevelKeys;
        detailSchema = buildSchemaTree([unwrapped.record]);
      }
    }
    linked.claimSubmission = {
      source: 'warranty/claim-submissions',
      listShape: parsed.shape,
      scannedCount: parsed.items.length,
      distinctEnums: collectDistinctEnums(parsed.items),
      listItemSchema: buildSchemaTree(parsed.items.slice(0, 2)),
      detailTopLevelKeys: detailTopKeys,
      detailSchema,
    };
  } catch (err) {
    errors.push({ step: 'linked_claimSubmission', message: err.message, status: err.status || null });
  }

  // Xóa dữ liệu thô tạm trước khi trả ra báo cáo
  delete wc._rawDetailsForLinking;
  delete wt._rawDetailsForLinking;

  const report = {
    meta: {
      project: 'tro-ly-duyet-cap-1-s42001',
      dealerCode: 'S42001',
      step: 'Step 0 - Data Discovery (dumpSample)',
      generatedAt: new Date().toISOString(),
      apiBase: client.baseUrl,
      readOnlyGetOnly: true,
      piiRedacted: true,
    },
    wc,
    wt,
    linked,
    errors,
  };

  log('Hoàn tất dumpSample() Bước 0! Toàn bộ dữ liệu nhạy cảm đã được ẩn.');
  return report;
}

// === src/normalize.js ===
/**
 * Bộ chuẩn hóa dữ liệu DMS (đã ánh xạ theo JSON thực tế của VinFast S42001 từ Bước 0 dumpSample).
 *
 * Nguyên tắc:
 * - Ưu tiên chính xác các key thật của VinFast DMS (warrantyClaimNumber, dealerTechnicianReportId,
 *   detailTechnicalReport.id, wtCode, rsaNumber, rsaCreatedDate, rescuerArrivalTime, distanceTraveled,
 *   documents[].sourceUrl, approvalDetails[], ...), vẫn giữ fallback linh hoạt.
 * - Không bao giờ viết tắt họ tên CVDV.
 * - Trường không đọc được trả về null để Rule Engine ghi rõ "KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay".
 */
function pickFirst(obj, paths) {
  if (!obj || typeof obj !== 'object') return null;
  for (const path of paths) {
    const parts = path.split('.');
    let cur = obj;
    let found = true;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && part in cur && cur[part] !== undefined && cur[part] !== null && cur[part] !== '') {
        cur = cur[part];
      } else {
        found = false;
        break;
      }
    }
    if (found) return cur;
  }
  return null;
}
function toNumberOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[^\d.,-]/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}
function toDateOrNull(val) {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === 'number') {
    const d = new Date(val > 1e12 ? val : val * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(val).trim();
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (dmy) {
    const [, dd, mm, yyyy, hh = '00', mi = '00'] = dmy;
    const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Chuẩn hóa lịch sử duyệt:
 * - WC dùng `approvalHistory[]` ({ action, approvalSequence, approverName, createdAt, reason, status, submittedByName })
 * - WT dùng `approvalDetails[]` ({ actionBy, actionSource, actionTimestamp, approvalLevel, approvalSequence, approvedBy, newStatus, previousStatus, remarks })
 */
function normalizeApprovalHistory(rawRecord) {
  const arr =
    pickFirst(rawRecord, [
      'approvalHistory',
      'approvalDetails',
      'approvalHistories',
      'approval_history',
      'histories',
      'history',
    ]) || [];
  if (!Array.isArray(arr)) return [];

  return arr.map((h) => ({
    actor:
      pickFirst(h, ['approverName', 'approvedBy', 'actionBy', 'submittedByName', 'actorName', 'userName', 'createdByName']) ||
      null,
    level: pickFirst(h, ['approvalLevel', 'approvalSequence', 'level', 'step', 'stage', 'tier']) ?? null,
    action: String(pickFirst(h, ['action', 'newStatus', 'status', 'decision', 'type']) || '').trim(),
    status: String(pickFirst(h, ['newStatus', 'status']) || '').trim(),
    previousStatus: pickFirst(h, ['previousStatus']) || null,
    comment: String(pickFirst(h, ['reason', 'remarks', 'comment', 'note', 'rejectReason', 'returnReason']) || '').trim(),
    timestamp: toDateOrNull(pickFirst(h, ['actionTimestamp', 'createdAt', 'updatedAt', 'actionDate', 'timestamp'])),
    raw: h,
  }));
}

/**
 * Kiểm tra xem 1 bản ghi WC/WT có đang ở trạng thái CHỜ DUYỆT CẤP 1 hay không.
 * Enum thật trên VinFast DMS: "PENDING_LEVEL_1_APPROVAL" (cấp 2 là "PENDING_LEVEL_2_APPROVAL").
 */
function isPendingLevel1(rawRecord) {
  if (!rawRecord || typeof rawRecord !== 'object') return false;

  const primaryStatus = String(
    pickFirst(rawRecord, ['status', 'claimStatus', 'towingStatus', 'approvalStatus', 'state']) || ''
  ).trim();
  const upper = primaryStatus.toUpperCase();

  // Khớp trực tiếp enum thật của VinFast DMS
  if (upper === 'PENDING_LEVEL_1_APPROVAL') return true;
  if (
    upper === 'PENDING_LEVEL_2_APPROVAL' ||
    upper === 'PENDING_LEVEL_3_APPROVAL' ||
    upper === 'APPROVED' ||
    upper === 'DRAFT' ||
    upper === 'CANCELLED' ||
    upper === 'CLOSED' ||
    upper === 'LEVEL_1_RETURNED' ||
    upper === 'LEVEL_2_RETURNED'
  ) {
    return false;
  }

  const levelVal = pickFirst(rawRecord, ['currentApprovalLevel', 'approvalLevel', 'currentLevel', 'level', 'tier']);
  const joined = primaryStatus.toLowerCase();

  if (/(approved|completed|paid|settled|closed|cancelled|canceled|locked|draft|returned|rejected|nháp|đã duyệt|hoàn thành|đã hủy|khóa)/i.test(joined)) {
    return false;
  }
  if (/(level_?2|tier_?2|cap_?2|cấp 2|vinfast_review|vf_pending|ho_review|pending_vf|waiting_vf)/i.test(joined)) {
    return false;
  }
  if (levelVal !== null && /^(2|3|l2|tier_?2|level_?2|vf|ho)$/i.test(String(levelVal).trim())) {
    return false;
  }

  if (
    /(pending.*(1|l1|tier_?1|level_?1|dealer|cap_?1)|waiting.*(1|l1|dealer|approval)|dealer_review|dealer_pending|cap_?1|cấp 1|chờ duyệt cấp 1|pending_approval|waiting_approval)/i.test(
      joined
    )
  ) {
    return true;
  }

  if (/(pending|waiting|chờ duyệt)/i.test(joined)) {
    if (levelVal === null || /^(1|l1|tier_?1|level_?1|dealer)$/i.test(String(levelVal).trim())) {
      return true;
    }
  }

  return false;
}

/**
 * Chuẩn hóa danh sách file đính kèm trên WC / WT / DTR.
 */
function normalizeAttachments(rawRecord, techReport = null) {
  const buckets = [
    pickFirst(rawRecord, ['documents']),
    pickFirst(rawRecord, ['attachments']),
    pickFirst(rawRecord, ['files']),
    pickFirst(rawRecord, ['images']),
    pickFirst(rawRecord, ['media']),
    techReport ? pickFirst(techReport, ['documents', 'attachments', 'files', 'images', 'media']) : null,
  ];

  const list = [];
  for (const b of buckets) {
    if (Array.isArray(b)) {
      for (const item of b) {
        if (!item) continue;
        if (typeof item === 'string') {
          list.push({ name: item.split('/').pop().split('?')[0], docType: '', category: '', mimeType: '', url: item });
        } else if (typeof item === 'object') {
          list.push({
            name: String(pickFirst(item, ['fileName', 'name', 'originalName', 'title', 'label']) || ''),
            docType: String(pickFirst(item, ['docType', 'documentType', 'category', 'type', 'attachmentType']) || ''),
            category: String(pickFirst(item, ['docType', 'category', 'documentType', 'type', 'group', 'fieldName']) || ''),
            mimeType: String(pickFirst(item, ['mimeType', 'contentType', 'fileType']) || ''),
            fileId: pickFirst(item, ['fileId', 'id']) || null,
            url: String(pickFirst(item, ['sourceUrl', 'documentUrl', 'url', 'fileUrl', 'downloadUrl', 'path', 'link']) || ''),
          });
        }
      }
    }
  }
  return list;
}

/**
 * Chuẩn hóa 1 Đề xuất bảo hành (WC) theo đúng schema thật của VinFast DMS S42001.
 */
function normalizeWcRecord(rawWc, context = {}) {
  const wo = context.workOrder || rawWc.workOrder || null;
  const asset = context.asset || rawWc.asset || rawWc.vehicle || null;
  const techReport = context.technicianReport || rawWc.technicianReport || null;

  const id = pickFirst(rawWc, ['id', '_id', 'claimId']);
  const code =
    pickFirst(rawWc, ['warrantyClaimNumber', 'claimNumber', 'code', 'number']) ||
    (id ? String(id) : MISSING_DATA_LABEL);
  const workOrderId = pickFirst(rawWc, ['workOrderId', 'woId', 'workOrder.id']);
  const workOrderNumber =
    pickFirst(wo, ['workOrderNumber', 'number', 'code']) ||
    pickFirst(rawWc, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) ||
    MISSING_DATA_LABEL;

  // Giữ nguyên họ tên đầy đủ CVDV (không bao giờ viết tắt)
  const cvdvFullName =
    pickFirst(wo, ['assignedServiceAdvisorName', 'serviceAdvisorName', 'advisorName']) ||
    pickFirst(rawWc, [
      'assignedServiceAdvisorName',
      'submittedByName',
      'createdByName',
      'responsibleUserName',
      'serviceAdvisorName',
      'updatedByName',
    ]) ||
    MISSING_DATA_LABEL;

  const vin =
    pickFirst(rawWc, ['vin', 'vehicleVin']) ||
    pickFirst(wo, ['vin']) ||
    pickFirst(asset, ['vinNumber', 'vin']) ||
    MISSING_DATA_LABEL;

  const licensePlate =
    pickFirst(wo, ['licensePlate']) ||
    pickFirst(rawWc, ['licensePlate', 'plateNumber']) ||
    pickFirst(asset, ['licensePlate']) ||
    MISSING_DATA_LABEL;

  const totalAmount = toNumberOrNull(
    pickFirst(rawWc, [
      'totalRequestedAmountInclTax',
      'totalRequestedAmountExclTax',
      'totalAmount',
      'totalClaimAmount',
      'claimAmount',
      'grandTotal',
      'amount',
    ])
  );
  const totalAmountExclTax = toNumberOrNull(pickFirst(rawWc, ['totalRequestedAmountExclTax']));

  const warrantyType = String(pickFirst(rawWc, ['warrantyType', 'claimType', 'type']) || '').trim();
  const requestType = String(pickFirst(rawWc, ['requestType', 'typeOfWarranty']) || '').trim();
  const warrantyTypeLabelVi = String(pickFirst(rawWc, ['warrantyTypeLabels.labelVi', 'requestTypeLabels.labelVi']) || '').trim();
  const claimType = [warrantyType, requestType, warrantyTypeLabelVi].filter(Boolean).join(' / ');

  const workOrderLineItems = pickFirst(rawWc, ['workOrderLineItems', 'laborLineItems', 'labors']) || [];
  const partLineItems = pickFirst(rawWc, ['partLineItems', 'parts', 'claimParts']) || [];

  // Tìm FAM / Campaign No trên WC hoặc trên line items hoặc trên WO
  const lineCampaigns = [];
  if (Array.isArray(workOrderLineItems)) {
    for (const li of workOrderLineItems) {
      if (Array.isArray(li?.campaigns)) {
        for (const c of li.campaigns) lineCampaigns.push(c);
      }
    }
  }
  const famNo =
    pickFirst(rawWc, ['serviceCampaignNo', 'famNo', 'famNumber', 'campaignCode', 'campaignNo']) ||
    (lineCampaigns[0]?.campaignNumber || null) ||
    pickFirst(asset, ['famNo', 'activeCampaignCode']) ||
    null;

  const woNotAppliedCampaigns = Array.isArray(wo?.notAppliedProductServiceCampaignItem)
    ? wo.notAppliedProductServiceCampaignItem
    : [];
  const openCampaigns = [
    ...lineCampaigns,
    ...(Array.isArray(rawWc.openCampaigns) ? rawWc.openCampaigns : []),
    ...(Array.isArray(asset?.openCampaigns) ? asset.openCampaigns : []),
    ...woNotAppliedCampaigns.map((idStr) => ({ pscId: idStr, notAppliedOnWo: true })),
  ];

  const mainPartCode =
    pickFirst(rawWc, ['mainPartName', 'mainPart', 'mainPartCode', 'causalPartCode', 'primaryPartCode']) || null;
  const mainLaborCode =
    pickFirst(rawWc, ['mainServiceName', 'mainService', 'mainLaborCode', 'primaryLaborCode']) || null;

  const cccParts = [
    pickFirst(rawWc, ['failureCode1']),
    pickFirst(rawWc, ['failureCode2']),
    pickFirst(rawWc, ['failureCode3']),
    pickFirst(rawWc, ['conditionCode']),
  ].filter(Boolean);
  const cccCode =
    cccParts.length > 0
      ? cccParts.join('-')
      : pickFirst(rawWc, ['cccCode', 'ccc', 'causalCode', 'symptomCode']) || null;

  const odoWc = toNumberOrNull(pickFirst(rawWc, ['currentOdo', 'odo', 'mileage']));
  const odoWo = toNumberOrNull(pickFirst(wo, ['currentOdo', 'odo', 'mileage']));
  const previousOdo = toNumberOrNull(
    pickFirst(wo, ['lastMaintenanceMileage']) ?? pickFirst(asset, ['previousOdo', 'lastOdo']) ?? context.previousOdo
  );

  const serviceEndTime = toDateOrNull(
    pickFirst(wo, ['serviceEndTime', 'invoicedDate', 'readyForInvoicingTime']) ||
    pickFirst(rawWc, ['serviceEndTime', 'repairCompletedDate', 'repairOrderOpenedAt'])
  );

  const submittedAt = toDateOrNull(
    pickFirst(rawWc, ['submitedAt', 'submittedAt', 'submittedDate', 'createdAt'])
  );
  const returnedAt = toDateOrNull(pickFirst(rawWc, ['returnedAt']));

  const warrantyStartDate = toDateOrNull(
    pickFirst(rawWc, ['warrantyStartDate']) || pickFirst(wo, ['warrantyStartDate']) || pickFirst(asset, ['warrantyStartDate'])
  );
  const warrantyEndDate = toDateOrNull(
    pickFirst(rawWc, ['warrantyExpirationDate', 'warrantyEndDate']) ||
    pickFirst(wo, ['warrantyEndDate']) ||
    pickFirst(asset, ['warrantyEndDate'])
  );
  const warrantyExpirationMileage = toNumberOrNull(pickFirst(rawWc, ['warrantyExpirationMileage']));

  // Key DTR thật trên VinFast DMS: dealerTechnicianReportId & detailTechnicalReport.id
  const technicianReportId =
    pickFirst(rawWc, [
      'dealerTechnicianReportId',
      'detailTechnicalReport.id',
      'detailTechnicianReportId',
      'technicianReportId',
      'techReportId',
    ]) || null;
  const dtrNumber = pickFirst(rawWc, ['detailTechnicalReport.dtrNumber']) || null;

  const wcsCode =
    pickFirst(rawWc, ['linkedWcsNumber', 'claimSubmissionNumber', 'submissionNumber', 'wcsNumber']) ||
    context.wcsCode ||
    null;

  const customerRequest = String(
    pickFirst(wo, ['customerRequest']) ||
    pickFirst(rawWc, ['damageVerification', 'customerRequest', 'dealerResponseToVf', 'description']) ||
    ''
  ).trim();

  const dtcCodes =
    pickFirst(techReport, ['dtcCodes', 'dtcs', 'faultCodes', 'dtcCode']) ||
    pickFirst(rawWc, ['dtcCodes', 'dtcs', 'faultCodes']) ||
    [];

  const isGsm = Boolean(wo?.isGsm);
  const vehicleUsageText = [
    isGsm ? 'GSM' : '',
    pickFirst(wo, ['usage']),
    pickFirst(asset, ['usage', 'usageType']),
    licensePlate,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    entityType: 'WC',
    id,
    code,
    status: String(pickFirst(rawWc, ['status', 'claimStatus']) || ''),
    workOrderId,
    workOrderNumber,
    cvdvFullName,
    vin,
    licensePlate,
    totalAmount,
    totalAmountExclTax,
    warrantyType,
    requestType,
    claimType,
    famNo,
    openCampaigns,
    mainPartCode,
    mainLaborCode,
    cccCode,
    partLineItems: Array.isArray(partLineItems) ? partLineItems : [],
    workOrderLineItems: Array.isArray(workOrderLineItems) ? workOrderLineItems : [],
    woLineItems: Array.isArray(wo?.lineItems) ? wo.lineItems : [],
    odoWc,
    odoWo,
    previousOdo,
    serviceEndTime,
    submittedAt,
    returnedAt,
    recordReopen: rawWc.recordReopen || null,
    recordUnlock: rawWc.recordUnlock || null,
    isResubmissionLocked: Boolean(rawWc.isResubmissionLocked || rawWc.recordUnlock?.isLocked),
    isAudit: Boolean(rawWc.isAudit),
    warrantyStartDate,
    warrantyEndDate,
    warrantyExpirationMileage,
    technicianReportId,
    dtrNumber,
    hasTechnicianReport: Boolean(techReport || technicianReportId),
    techReport,
    attachments: normalizeAttachments(rawWc, techReport),
    approvalHistory: normalizeApprovalHistory(rawWc),
    wcsCode,
    customerRequest,
    dtcCodes: Array.isArray(dtcCodes) ? dtcCodes : dtcCodes ? [String(dtcCodes)] : [],
    isGsm,
    vehicleUsageText,
    raw: rawWc,
  };
}

/**
 * Chuẩn hóa 1 Đề xuất cứu hộ (WT) theo đúng schema thật của VinFast DMS S42001.
 */
function normalizeWtRecord(rawWt, context = {}) {
  const listItem = context.listItem || {};
  const wo = context.workOrder || rawWt.workOrder || null;
  const asset = context.asset || rawWt.asset || rawWt.vehicle || null;

  const id = pickFirst(rawWt, ['id', '_id', 'towingId']) || pickFirst(listItem, ['id']);
  const code =
    pickFirst(rawWt, ['wtCode', 'towingNumber', 'claimNumber', 'code', 'number']) ||
    pickFirst(listItem, ['wtCode']) ||
    (id ? String(id) : MISSING_DATA_LABEL);
  const workOrderId = pickFirst(rawWt, ['workOrderId', 'woId', 'workOrder.id']);
  const workOrderNumber =
    pickFirst(wo, ['workOrderNumber', 'number', 'code']) ||
    pickFirst(rawWt, ['workOrderNumber', 'woNumber']) ||
    MISSING_DATA_LABEL;

  // Tìm người nộp từ approvalDetails[] (actionBy khi chuyển sang PENDING_LEVEL_1_APPROVAL hoặc bước đầu)
  const approvalDetailsArr = Array.isArray(rawWt.approvalDetails) ? rawWt.approvalDetails : [];
  const submitStep =
    approvalDetailsArr.find((a) => a && a.newStatus === 'PENDING_LEVEL_1_APPROVAL' && a.actionBy && a.actionSource !== 'System') ||
    approvalDetailsArr.find((a) => a && a.actionBy && a.actionSource !== 'System');
  const submitterFromHistory = submitStep ? submitStep.actionBy : null;

  // Giữ nguyên họ tên đầy đủ CVDV (trên list WT là submittedBy, trên detail là approvalDetails.actionBy / userName / updatedByName)
  const cvdvFullName =
    pickFirst(wo, ['assignedServiceAdvisorName']) ||
    pickFirst(listItem, ['submittedBy']) ||
    pickFirst(rawWt, ['submittedBy', 'assignedServiceAdvisorName', 'createdByName']) ||
    submitterFromHistory ||
    pickFirst(rawWt, ['userName', 'updatedByName']) ||
    MISSING_DATA_LABEL;

  const vin =
    pickFirst(rawWt, ['vin', 'vehicleVin']) ||
    pickFirst(wo, ['vin']) ||
    pickFirst(asset, ['vinNumber', 'vin']) ||
    MISSING_DATA_LABEL;

  const licensePlate =
    pickFirst(rawWt, ['plateNumber', 'licensePlate']) ||
    pickFirst(wo, ['licensePlate']) ||
    MISSING_DATA_LABEL;

  const plateMatchesAsset = rawWt.plateMatchesAsset !== undefined ? Boolean(rawWt.plateMatchesAsset) : null;

  const rsaCode =
    String(pickFirst(rawWt, ['rsaNumber', 'rsaCode', 'rsaCaseNumber', 'caseCode']) || '').trim() || null;
  const rsaCreatedAt = toDateOrNull(
    pickFirst(rawWt, ['rsaCreatedDate', 'rsaCreatedAt', 'rsaCreatedTime', 'rsaStartTime'])
  );
  const chvArrivedAt = toDateOrNull(
    pickFirst(rawWt, ['rescuerArrivalTime', 'arrivedAt', 'arrivalTime', 'chvArrivedAt'])
  );

  const kmApp = toNumberOrNull(pickFirst(rawWt, ['kmApp', 'appKm', 'rsaKm', 'rsaDistance']));
  const kmDms = toNumberOrNull(
    pickFirst(rawWt, ['distanceTraveled', 'kmDms', 'dmsKm', 'distance', 'towingDistance', 'billableKm', 'km'])
  );

  const locationLat = pickFirst(rawWt, ['latitude', 'lat', 'pickupLat']);
  const locationLng = pickFirst(rawWt, ['longitude', 'lng', 'lon', 'pickupLng']);
  const locationAddress = String(
    pickFirst(rawWt, ['customerAddress', 'location', 'pickupLocation', 'pickupAddress', 'incidentAddress', 'address']) || ''
  ).trim();
  const locationForMaps =
    locationLat !== null && locationLng !== null
      ? `${locationLat},${locationLng}`
      : locationAddress || null;

  const totalAmount = toNumberOrNull(
    pickFirst(rawWt, ['totalProposedAmount', 'totalAmountBeforeTax', 'subTotal', 'totalAmount', 'totalCost', 'amount'])
  );

  const rescueCostUnder10km = toNumberOrNull(pickFirst(rawWt, ['rescueCostUnder10km'])) || 0;
  const rescueCostOver10km = toNumberOrNull(pickFirst(rawWt, ['rescueCostOver10km'])) || 0;
  const pullFee = toNumberOrNull(pickFirst(rawWt, ['towingCost', 'pullFee', 'winchFee', 'pullingCost'])) || 0;
  const craneFee = toNumberOrNull(pickFirst(rawWt, ['craneCost', 'craneFee'])) || 0;
  const rollerFee = toNumberOrNull(pickFirst(rawWt, ['rollerCost', 'rollerFee', 'dollyFee'])) || 0;
  const rollerCount =
    toNumberOrNull(pickFirst(rawWt, ['rollerCount', 'rollerQty', 'dollyCount'])) ??
    (rollerFee > 0 ? Math.round(rollerFee / 100000) : 0);
  const tollFee = toNumberOrNull(pickFirst(rawWt, ['tollCost', 'tollFee', 'ferryFee'])) || 0;
  const batteryJumpFee = toNumberOrNull(pickFirst(rawWt, ['jumpStartFee', 'batteryJumpFee', 'cauBinhFee'])) || 0;

  const peakHourSurcharge = toNumberOrNull(pickFirst(rawWt, ['peakHourSurcharge'])) || 0;
  const nightSurcharge = toNumberOrNull(pickFirst(rawWt, ['nightSurcharge'])) || 0;
  const rescueCostHoliday = toNumberOrNull(pickFirst(rawWt, ['rescueCostHoliday'])) || 0;
  const dispatchSurcharge = toNumberOrNull(pickFirst(rawWt, ['dispatchSurcharge'])) || 0;

  const costNote = String(
    pickFirst(rawWt, ['dealerNote', 'dealerResponseToVf', 'costNote', 'cpchNote', 'note']) || ''
  ).trim();
  const towingReason = String(
    pickFirst(rawWt, ['causeOfRescue', 'towingReason', 'rescueReason', 'reason']) || ''
  ).trim();
  const customerNote = String(
    pickFirst(rawWt, ['vinfastAgentNote', 'customerNote', 'customerRemark']) || ''
  ).trim();

  const odoWt = toNumberOrNull(pickFirst(rawWt, ['odoMeter', 'odo', 'currentOdo', 'mileage']));
  const odoWo = toNumberOrNull(pickFirst(wo, ['currentOdo', 'odo', 'mileage']));
  const previousOdo = toNumberOrNull(
    pickFirst(wo, ['lastMaintenanceMileage']) ?? pickFirst(asset, ['previousOdo', 'lastOdo']) ?? context.previousOdo
  );

  const submittedAt = toDateOrNull(pickFirst(rawWt, ['submitAt', 'submittedAt', 'createdAt']));
  const warrantyStartDate = toDateOrNull(pickFirst(rawWt, ['warrantyStartDate']));
  const warrantyEndDate = toDateOrNull(pickFirst(rawWt, ['warrantyExpirationDate', 'warrantyEndDate']));
  const warrantyExpirationMileage = toNumberOrNull(pickFirst(rawWt, ['warrantyExpirationMileage']));

  const isRescueBatteryDead = Boolean(rawWt.isRescueBatteryDead);
  const isRescue12VBattery = Boolean(rawWt.isRescue12VBattery);
  const purposeOfUse = String(pickFirst(rawWt, ['purposeOfUse']) || '').trim();
  const isGsm = Boolean(wo?.isGsm) || /gsm|taxi|kinh doanh|dịch vụ|c/i.test(purposeOfUse);

  const vehicleUsageText = [
    wo?.isGsm ? 'GSM' : '',
    purposeOfUse,
    pickFirst(wo, ['usage']),
    licensePlate,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    entityType: 'WT',
    id,
    code,
    status: String(pickFirst(rawWt, ['status', 'towingStatus']) || ''),
    method: String(pickFirst(rawWt, ['method']) || ''),
    workOrderId,
    workOrderNumber,
    cvdvFullName,
    vin,
    licensePlate,
    plateMatchesAsset,
    rsaCode,
    rsaCreatedAt,
    chvArrivedAt,
    kmApp,
    kmDms,
    locationAddress,
    locationForMaps,
    totalAmount,
    rescueCostUnder10km,
    rescueCostOver10km,
    pullFee,
    craneFee,
    rollerFee,
    rollerCount,
    tollFee,
    batteryJumpFee,
    peakHourSurcharge,
    nightSurcharge,
    rescueCostHoliday,
    dispatchSurcharge,
    costNote,
    towingReason,
    customerNote,
    solutionRescue: String(pickFirst(rawWt, ['solutionRescue']) || '').trim(),
    isRescueBatteryDead,
    isRescue12VBattery,
    purposeOfUse,
    isGsm,
    odoWt,
    odoWo,
    previousOdo,
    submittedAt,
    warrantyStartDate,
    warrantyEndDate,
    warrantyExpirationMileage,
    isSubmissionLocked: Boolean(rawWt.isSubmissionLocked || rawWt.recordUnlock?.isLocked),
    recordReopen: rawWt.recordReopen || null,
    recordUnlock: rawWt.recordUnlock || null,
    attachments: normalizeAttachments(rawWt),
    approvalHistory: normalizeApprovalHistory(rawWt),
    vehicleUsageText,
    raw: rawWt,
  };
}

// === src/media.js ===
/**
 * Module quản lý Ảnh/Video trong WC, DTR (Báo cáo kỹ thuật) & WT:
 * 1. Quét sâu (recursive) toàn bộ ảnh/video/PDF trong WC, WT và DTR (giữ nguyên tên ô/mục gốc).
 * 2. Danh sách Quick-Tick lỗi ảnh/video phổ biến -> tự động cộng thẳng vào Comment DMS & tin nhắn Zalo.
 * 3. Tùy chọn "AI soi ảnh (Gemini API)" bằng API key người dùng tự nhập (lưu localStorage).
 *    Theo mục 8: kết quả AI CHỈ mang tính 🟡 gợi ý, tuyệt đối không tự kết luận ĐỦ.
 */

const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)(\?|$)/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|avi|m4v|3gp)(\?|$)/i;
const PDF_EXT_RE = /\.pdf(\?|$)/i;
const URL_RE = /^https?:\/\//i;
const QUICK_PHOTO_DEFECTS = Object.freeze({
  WC: [
    {
      id: 'wc_missing_dtc_photo',
      ruleId: 'WC-07',
      label: 'Thiếu / mờ báo cáo DTC tại thời điểm lỗi (trước xóa lỗi, có VIN & ngày giờ)',
      fixText: 'Bổ sung file/ảnh đọc lỗi DTC lúc chưa xóa lỗi (nhớ thấy rõ số VIN với ngày giờ) giúp a nha.',
    },
    {
      id: 'wc_blurry_defect_media',
      ruleId: 'WC-07',
      label: 'Ảnh/video hiện tượng lỗi mờ hoặc không thấy đồng thời thông tin xe',
      fixText: 'Chụp/quay lại hiện tượng lỗi cho rõ nét, thấy được biển số hoặc VIN xe giúp a nha.',
    },
    {
      id: 'wc_missing_settlement_sign',
      ruleId: 'WC-07',
      label: 'Quyết toán thiếu chữ ký khách hàng hoặc đại lý',
      fixText: 'Quyết toán còn thiếu chữ ký khách hàng/đại lý, bổ sung ký đủ rồi up lại nha.',
    },
    {
      id: 'wc_missing_dtr_after_photo',
      ruleId: 'WC-08',
      label: 'DTR thiếu ảnh hạng mục sau thay thế / ảnh phiên bản phần mềm sau cập nhật',
      fixText: 'Bổ sung thêm ảnh sau khi thay thế hoặc ảnh phiên bản phần mềm sau cập nhật lên DTR giúp a nha.',
    },
    {
      id: 'wc_bad_odo_photo',
      ruleId: 'WC-10',
      label: 'Ảnh ODO mờ / chụp nhầm Trip A-B / không khớp WO',
      fixText: 'Chụp lại ảnh ODO cho rõ nha (lưu ý đúng ODO chứ không phải Trip A/B, khớp với số trên WO).',
    },
  ],
  WT: [
    {
      id: 'wt_bad_odo_photo',
      ruleId: 'WT-05',
      label: 'Ảnh ODO không đạt (mờ / chụp Trip A-B / sai số ODO)',
      fixText: 'Chụp lại ảnh ODO cho rõ nha (đúng số ODO chứ không phải Trip A/B, khớp WO với biên bản).',
    },
    {
      id: 'wt_missing_3_signatures',
      ruleId: 'WT-11',
      label: 'Biên bản giao nhận thiếu đủ 3 chữ ký (KH – XDV – ĐV cứu hộ)',
      fixText: 'Biên bản giao nhận chưa đủ 3 chữ ký (khách hàng, XDV với cứu hộ), bổ sung đủ rồi up lại nha.',
    },
    {
      id: 'wt_missing_rsa_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh sự vụ RSA (giờ tạo, mã RSA, xe, vị trí)',
      fixText: 'Bổ sung ảnh sự vụ trên app RSA thấy rõ giờ tạo, mã RSA, thông tin xe với vị trí nha.',
    },
    {
      id: 'wt_missing_gmaps_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh tuyến km Google Maps ngắn nhất',
      fixText: 'Chụp bổ sung ảnh đo km tuyến ngắn nhất trên Google Maps về xưởng giúp a nha.',
    },
    {
      id: 'wt_missing_defect_media',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh/video hiện trạng lỗi thấy đồng thời xe và lỗi',
      fixText: 'Bổ sung ảnh/video hiện trạng lỗi thấy được thông tin xe với lỗi giúp a nha.',
    },
    {
      id: 'wt_missing_towing_arrival_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh xe trên xe cứu hộ hoặc ảnh về tới xưởng thấy nhận diện XDV',
      fixText: 'Bổ sung ảnh xe nằm trên xe cứu hộ với ảnh xe về tới xưởng thấy bảng hiệu xưởng mình nha.',
    },
    {
      id: 'wt_missing_extra_cost_proof',
      ruleId: 'WT-09',
      label: 'Thiếu ảnh chứng minh chi phí phát sinh (cẩu, kéo hầm, con lăn...)',
      fixText: 'Bổ sung ảnh chứng minh chi phí phát sinh (cẩu/kéo/con lăn thấy rõ xe) giúp a nha.',
    },
    {
      id: 'wt_missing_delay_proof',
      ruleId: 'WT-06',
      label: 'Khách hẹn lùi giờ nhưng thiếu bằng chứng khách đồng ý (tin nhắn / ghi âm)',
      fixText: 'Khách hẹn lùi giờ thì chụp tin nhắn hoặc file ghi âm khách đồng ý up lên nha, không có thì bỏ hết phụ phí ra.',
    },
    {
      id: 'wt_missing_vehicle_reg',
      ruleId: 'WT-10',
      label: 'Thiếu giấy tờ xe / ảnh đăng ký xe (bắt buộc với xe GSM, biển vàng)',
      fixText: 'Bổ sung ảnh giấy tờ/đăng ký xe nha (xe GSM với biển vàng bắt buộc phải có đăng ký xe).',
    },
  ],
});
const WT_DOC_TYPE_LABELS = Object.freeze({
  vehicleRegistrationImages: '(1) Giấy tờ / Đăng ký xe',
  rsaIncidentImages: '(2) Ảnh sự vụ RSA',
  googleMapsImages: '(3) Ảnh km Google Maps',
  odoImages: '(4) Ảnh ODO',
  faultConditionImages: '(5) Ảnh/video hiện trạng lỗi',
  rescueSceneImages: '(6) Ảnh/video thực hiện cứu hộ',
  vehicleAtWorkshopImages: '(7) Ảnh xe về tới xưởng (nhận diện XDV)',
  handoverReportImages: '(8) Biên bản giao nhận',
  additionalCostImages: '(9) Ảnh công việc phát sinh chi phí',
});
const DTR_SECTION_LABELS = Object.freeze({
  odoImageFiles: 'Ảnh ODO (DTR)',
  newPartSerialNumberFiles: 'Ảnh QR / Serial phụ tùng mới (DTR)',
  oldPartSerialNumberFiles: 'Ảnh QR / Serial phụ tùng cũ (DTR)',
  oldPartSoftwareDamageFiles: 'Ảnh hư hỏng / Phần mềm cũ (DTR)',
  newPartSoftwareFiles: 'Ảnh sau thay thế / Phần mềm mới (DTR)',
  dtcFiles: 'Báo cáo chẩn đoán DTC (DTR)',
  diagnosticFiles: 'File chẩn đoán / DTC (DTR)',
  vinImageFiles: 'Ảnh số VIN / Biển số (DTR)',
  symptomFiles: 'Ảnh / Video hiện tượng lỗi (DTR)',
  videoFiles: 'Video hiện tượng lỗi (DTR)',
  afterRepairFiles: 'Ảnh sau sửa chữa (DTR)',
  finalResultFiles: 'Ảnh / Video kết quả sau sửa chữa (DTR)',
  reusablePartImageFiles: 'Ảnh phụ tùng tái sử dụng (DTR)',
  vehicleRegistrationFiles: 'Ảnh giấy tờ / Đăng ký xe (DTR)',
  accidentOrFloodFiles: 'Ảnh xác minh không tai nạn / ngập nước (DTR)',
  damageDetailFiles: 'Ảnh chi tiết hư hỏng (DTR)',
  damageOverviewFiles: 'Ảnh / Video tổng quan hư hỏng (DTR)',
  settlementFiles: 'Quyết toán / Biên bản (DTR)',
});
function detectMediaKind(url, mimeType = '', name = '') {
  const mime = String(mimeType || '').toLowerCase();
  const target = `${name || ''} ${url || ''}`;
  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(target)) return 'image';
  if (mime.startsWith('video/') || VIDEO_EXT_RE.test(target)) return 'video';
  if (mime.includes('pdf') || PDF_EXT_RE.test(target)) return 'pdf';
  return 'file';
}

function formatSectionLabel(rawCategory, pathKey) {
  const cat = String(rawCategory || '').trim();
  if (cat && WT_DOC_TYPE_LABELS[cat]) return WT_DOC_TYPE_LABELS[cat];
  if (cat && DTR_SECTION_LABELS[cat]) return DTR_SECTION_LABELS[cat];

  const path = String(pathKey || '').trim();
  const lastSeg = path.split('.').pop();
  if (lastSeg && DTR_SECTION_LABELS[lastSeg]) return DTR_SECTION_LABELS[lastSeg];
  if (lastSeg && WT_DOC_TYPE_LABELS[lastSeg]) return WT_DOC_TYPE_LABELS[lastSeg];

  return cat || path || 'Đính kèm chung';
}

function describeRawFileUrlShape(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val !== 'string') return typeof val;
  const s = val.trim();
  if (!s) return 'empty';
  if (/^https?:\/\//i.test(s)) return 'http';
  if (s.startsWith('/')) {
    const segs = s.split('/').filter(Boolean).slice(0, 3).join('/');
    return `relative:/${segs}`;
  }
  const segs = s.split('/').filter(Boolean).slice(0, 2).join('/');
  return `path:${segs}`;
}

/**
 * Quét đệ quy toàn bộ ảnh/video/file trong 1 object JSON (WC, WT hoặc DTR).
 * Ưu tiên URL đã ký (presignedUrl / signedUrl / previewUrl / url / downloadUrl) trước sourceUrl gốc.
 */
function extractMediaItems(rawObject, sourceLabel = 'WC', maxDepth = 6) {
  if (!rawObject || typeof rawObject !== 'object') return [];

  const found = [];
  const seenKeys = new Set();

  function addItem({
    url,
    rawFileUrl = '',
    rawFileUrlShape = 'none',
    fallbackUrls = [],
    fileId,
    recordItemId = null,
    sourceRepairMediaFileId = null,
    name,
    category,
    mimeType,
    section,
    rawKeys = [],
  }) {
    const cleanUrl = String(url || '').trim();
    const cleanFileId = String(fileId || '').trim();
    const cleanRawFileUrl = String(rawFileUrl || '').trim();
    if (!cleanUrl && !cleanFileId && !cleanRawFileUrl) return;

    const dedupeKey = cleanUrl || (cleanFileId ? `fileId:${cleanFileId}` : `raw:${cleanRawFileUrl}`);
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const fileName = String(
      name || (cleanUrl ? cleanUrl.split('/').pop().split('?')[0] : '') || cleanFileId || 'file'
    ).trim();
    const kind = detectMediaKind(cleanUrl || cleanRawFileUrl, mimeType, fileName);

    found.push({
      id: `${sourceLabel}_${found.length + 1}`,
      source: sourceLabel,
      docType: String(category || '').trim(),
      section: formatSectionLabel(category, section),
      rawSection: String(section || ''),
      name: fileName,
      fileId: cleanFileId || null,
      recordItemId: recordItemId || null,
      sourceRepairMediaFileId: sourceRepairMediaFileId || null,
      mimeType: String(mimeType || ''),
      kind,
      url: cleanUrl,
      rawFileUrl: cleanRawFileUrl,
      rawFileUrlShape,
      fallbackUrls: Array.from(new Set(fallbackUrls.filter((u) => u && u !== cleanUrl))),
      rawKeys,
    });
  }

  function walk(node, pathKey, depth) {
    if (!node || depth > maxDepth) return;

    if (typeof node === 'string') {
      if (
        URL_RE.test(node) &&
        (IMAGE_EXT_RE.test(node) ||
          VIDEO_EXT_RE.test(node) ||
          PDF_EXT_RE.test(node) ||
          /(file|image|video|photo|media|attach|doc|upload|source|s3|cdn|storage)/i.test(pathKey))
      ) {
        addItem({ url: node, section: pathKey });
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el, pathKey, depth + 1);
      }
      return;
    }

    if (typeof node === 'object') {
      // Ưu tiên URL có chữ ký / preview trước sourceUrl thô (tránh S3 403)
      const urlFields = [
        node.presignedUrl,
        node.signedUrl,
        node.previewUrl,
        node.viewUrl,
        node.downloadUrl,
        node.thumbnailUrl,
        node.fileUrl,
        node.documentUrl,
        node.url,
        node.mediaUrl,
        node.imageUrl,
        node.videoUrl,
        node.src,
        node.link,
        node.sourceUrl,
        typeof node.filePath === 'string' && URL_RE.test(node.filePath) ? node.filePath : null,
      ].filter((u) => typeof u === 'string' && URL_RE.test(u.trim()));

      const rawRelativeCandidate = [node.fileUrl, node.url, node.filePath, node.path, node.sourceUrl].find(
        (u) => typeof u === 'string' && u.trim() && !URL_RE.test(u.trim())
      );

      const candidateUrl = urlFields[0] || '';
      const candidateFileId = node.fileId || ((node.docType || node.fileName || node.mimeType) && node.id ? node.id : null);
      const hasFileMeta = Boolean(
        candidateUrl ||
          rawRelativeCandidate ||
          (candidateFileId && (node.fileName || node.mimeType || node.docType || node.fieldCode))
      );

      if (hasFileMeta) {
        addItem({
          url: candidateUrl,
          rawFileUrl: rawRelativeCandidate || '',
          rawFileUrlShape: 'fileUrl' in node ? describeRawFileUrlShape(node.fileUrl) : 'none',
          fallbackUrls: urlFields.slice(1),
          fileId: candidateFileId,
          recordItemId: node.id || null,
          sourceRepairMediaFileId: node.sourceRepairMediaFileId || null,
          name: node.fileName || node.originalName || node.name || node.title || '',
          category: node.docType || node.fieldCode || node.category || node.documentType || node.attachmentType || node.groupName || node.fieldName || node.type || '',
          mimeType: node.mimeType || node.contentType || node.fileType || '',
          section: pathKey,
          rawKeys: Object.keys(node),
        });
        // Đã thu thập đối tượng file này rồi, không cần duyệt lặp các URL con bên trong nó
        return;
      }

      for (const [k, v] of Object.entries(node)) {
        if (!v || typeof v === 'number' || typeof v === 'boolean') continue;
        if (k === 'approvalHistory' || k === 'approvalDetails' || k === 'partLineItems' || k === 'workOrderLineItems') continue;
        const nextPath = pathKey ? `${pathKey}.${k}` : k;
        walk(v, nextPath, depth + 1);
      }
    }
  }

  walk(rawObject, '', 0);
  return found;
}

/**
 * Gom toàn bộ media của 1 đề xuất (WC + DTR hoặc WT) và thống kê số lượng ảnh/video/PDF.
 */
function collectClaimMedia(evalResult) {
  if (!evalResult) return { items: [], summary: { total: 0, images: 0, videos: 0, pdfs: 0, bySource: {} } };

  const items = [];
  const seen = new Set();
  const pushUnique = (list) => {
    for (const it of list) {
      const k = it.url || (it.fileId ? `fileId:${it.fileId}` : it.id);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(it);
    }
  };

  if (evalResult.entityType === 'WC') {
    if (evalResult.record?.techReport) {
      pushUnique(extractMediaItems(evalResult.record.techReport, 'DTR'));
    }
    if (evalResult.record?.raw) {
      pushUnique(extractMediaItems(evalResult.record.raw, 'WC'));
    }
  } else {
    if (evalResult.record?.raw) {
      pushUnique(extractMediaItems(evalResult.record.raw, 'WT'));
    }
  }

  const bySource = {};
  let images = 0;
  let videos = 0;
  let pdfs = 0;
  for (const it of items) {
    bySource[it.source] = (bySource[it.source] || 0) + 1;
    if (it.kind === 'image') images += 1;
    else if (it.kind === 'video') videos += 1;
    else if (it.kind === 'pdf') pdfs += 1;
  }

  return {
    items,
    summary: {
      total: items.length,
      images,
      videos,
      pdfs,
      bySource,
    },
  };
}

/**
 * Cộng các lỗi ảnh/video người duyệt đã tick tay (hoặc chọn từ gợi ý AI) vào kết quả đánh giá
 * để tự động cập nhật Kết luận, Comment trả về DMS và Tin nhắn Zalo cho CVDV.
 */
function applyManualMediaDefects(evalResult, manualState = {}) {
  if (!evalResult) return evalResult;

  const defectIds = Array.isArray(manualState.defectIds) ? manualState.defectIds : [];
  const customNotes = Array.isArray(manualState.customNotes) ? manualState.customNotes.filter(Boolean) : [];
  const freeNote = String(manualState.freeNote || '').trim();

  // Loại bỏ các finding manual cũ trước khi gắn lại để tránh nhân đôi
  const baseFindings = (evalResult.findings || []).filter((f) => !f.isManualMedia);
  const catalog = QUICK_PHOTO_DEFECTS[evalResult.entityType] || [];
  const addedFindings = [];

  for (const id of defectIds) {
    const def = catalog.find((c) => c.id === id);
    if (!def) continue;
    addedFindings.push({
      ruleId: def.ruleId,
      severity: SEVERITY.RED,
      message: `[Kiểm tra ảnh/DTR] ${def.label}`,
      action: def.fixText,
      commentItem: def.fixText,
      isManualMedia: true,
    });
  }

  for (const note of customNotes) {
    addedFindings.push({
      ruleId: evalResult.entityType === 'WC' ? 'WC-07' : 'WT-10',
      severity: SEVERITY.RED,
      message: `[Kiểm tra ảnh/DTR] ${note}`,
      action: note,
      commentItem: note,
      isManualMedia: true,
    });
  }

  if (freeNote) {
    addedFindings.push({
      ruleId: evalResult.entityType === 'WC' ? 'WC-07' : 'WT-10',
      severity: SEVERITY.RED,
      message: `[Ghi chú duyệt ảnh] ${freeNote}`,
      action: freeNote,
      commentItem: freeNote,
      isManualMedia: true,
    });
  }

  const findings = [...baseFindings, ...addedFindings];
  const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
  const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
  const verdict = hasRed ? VERDICT.NOT_OK : hasYellow ? VERDICT.NEED_PHOTO : VERDICT.OK;

  return {
    ...evalResult,
    findings,
    verdict,
  };
}

/**
 * Tạo prompt chuẩn yêu cầu Gemini soi ảnh WC/DTR hoặc WT và trả JSON có cấu trúc.
 * Kết quả AI chỉ là gợi ý cảnh báo 🟡, tuyệt đối không tự kết luận ĐỦ.
 */
function buildGeminiInspectionPrompt(evalResult, inspectedImages = []) {
  const rec = evalResult.record || {};
  const odoExpected = rec.odoWo ?? rec.odoWc ?? rec.odoWt ?? 'Chưa rõ';
  const listDesc = inspectedImages.map((img, i) => `Ảnh ${i + 1}: [${img.source} / ${img.section}] ${img.name}`).join('\n');

  const memoryHints = Array.isArray(evalResult.tier2Reminders) && evalResult.tier2Reminders.length > 0
    ? `\nBÀI HỌC CẤP 2 S42001 ĐÃ GHI NHỚ (đặc biệt soi kỹ các lỗi này để không bị trả về cấp 2 lần nữa):\n${evalResult.tier2Reminders
        .slice(0, 5)
        .map((m, i) => `- (${i + 1}) ${m.title}: ${m.reminderText}`)
        .join('\n')}`
    : '';

  if (evalResult.entityType === 'WT') {
    return `Bạn là chuyên viên bảo hành VinFast hỗ trợ kiểm tra nhanh ảnh đính kèm Đề xuất cứu hộ (WT) cho XDV S42001.
Thông tin đối chiếu:
- Mã WT: ${evalResult.code} | Biển số: ${evalResult.licensePlate} | VIN: ${evalResult.vin}
- ODO trên WO/WT: ${odoExpected} km | Km DMS khai: ${rec.kmDms ?? 'Chưa rõ'} km | Mã RSA: ${rec.rsaCode || 'Chưa rõ'}
Danh sách ảnh gửi kèm:
${listDesc}${memoryHints}

Hãy kiểm tra kỹ các ảnh và CHỈ trả về JSON hợp lệ (không thêm văn bản ngoài JSON) theo đúng cấu trúc:
{
  "summary": "Tóm tắt ngắn gọn các ảnh nhìn thấy (1-2 câu tiếng Việt)",
  "odoReadFromPhoto": "Số ODO đọc được hoặc null nếu không thấy ảnh ODO",
  "isTripInsteadOfOdo": false,
  "signaturesCount": null,
  "warnings": [
    {
      "ruleId": "WT-05|WT-10|WT-11|WT-09|WT-06|MEM-C2",
      "issue": "Mô tả ngắn vấn đề nghi ngờ thấy trong ảnh",
      "suggestedFix": "Câu hướng dẫn sửa ngắn gọn để nhắc CVDV"
    }
  ]
}
Ưu tiên soi: (1) Ảnh ODO có bị mờ hay chụp nhầm Trip A/B không, số ODO có khớp ${odoExpected} không; (2) Biên bản giao nhận có đủ 3 chữ ký (KH - XDV - ĐV cứu hộ) không; (3) Ảnh sự vụ RSA / ảnh Google Maps / ảnh xe nằm trên xe cứu hộ / ảnh nhận diện XDV có thiếu hay mờ không. Không tự kết luận ĐỦ.`;
  }

  return `Bạn là chuyên viên bảo hành VinFast hỗ trợ kiểm tra nhanh ảnh/PDF đính kèm Đề xuất bảo hành (WC) & Báo cáo kỹ thuật (DTR) cho XDV S42001.
Thông tin đối chiếu:
- Mã WC: ${evalResult.code} | Biển số: ${evalResult.licensePlate} | VIN: ${evalResult.vin}
- Loại hình: ${rec.claimType || 'Chưa rõ'} | ODO trên WO/WC: ${odoExpected} km
Danh sách file gửi kèm:
${listDesc}${memoryHints}

Hãy kiểm tra kỹ các ảnh/PDF và CHỈ trả về JSON hợp lệ (không thêm văn bản ngoài JSON) theo đúng cấu trúc:
{
  "summary": "Tóm tắt ngắn gọn các ảnh/PDF nhìn thấy trong WC/DTR (1-2 câu tiếng Việt)",
  "odoReadFromPhoto": "Số ODO đọc được hoặc null nếu không thấy",
  "isTripInsteadOfOdo": false,
  "dtcPhotoHasVinAndDate": null,
  "signaturesCount": null,
  "warnings": [
    {
      "ruleId": "WC-07|WC-08|WC-10|MEM-C2",
      "issue": "Mô tả ngắn vấn đề nghi ngờ thấy trong ảnh/DTR",
      "suggestedFix": "Câu hướng dẫn sửa ngắn gọn để nhắc CVDV"
    }
  ]
}
Ưu tiên soi: (1) File/ảnh báo cáo DTC có thấy rõ mã lỗi, VIN và ngày giờ không; (2) Ảnh ODO có mờ hay chụp Trip A/B không; (3) Quyết toán có đủ chữ ký khách hàng và đại lý không; (4) Ảnh hiện tượng có mờ hoặc thiếu thông tin xe không. Không tự kết luận ĐỦ.`;
}

/**
 * Parse phản hồi JSON từ Gemini API, luôn gắn nhãn 🟡 AI gợi ý (không tự kết luận ĐỦ).
 */
function parseGeminiInspectionResponse(apiResponse) {
  const rawText =
    apiResponse?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('\n')
      .trim() || '';

  if (!rawText) {
    throw new Error('Gemini không trả về nội dung phân tích.');
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } else {
      throw new Error('Không đọc được JSON từ phản hồi AI.');
    }
  }

  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings
        .filter((w) => w && (w.issue || w.suggestedFix))
        .map((w) => ({
          ruleId: String(w.ruleId || 'AI-CHECK'),
          severity: SEVERITY.YELLOW, // Bắt buộc luôn là 🟡 gợi ý theo mục 8
          issue: String(w.issue || '').trim(),
          suggestedFix: String(w.suggestedFix || w.issue || '').trim(),
        }))
    : [];

  return {
    advisoryOnly: true,
    severityLabel: '🟡 Gợi ý AI – người duyệt xác nhận (không tự kết luận ĐỦ)',
    summary: String(parsed.summary || '').trim(),
    odoReadFromPhoto: parsed.odoReadFromPhoto ?? null,
    isTripInsteadOfOdo: Boolean(parsed.isTripInsteadOfOdo),
    dtcPhotoHasVinAndDate: parsed.dtcPhotoHasVinAndDate ?? null,
    signaturesCount: parsed.signaturesCount ?? null,
    warnings,
  };
}

function getGmXhrFn() {
  if (typeof GM_xmlhttpRequest === 'function') return GM_xmlhttpRequest;
  if (typeof globalThis.GM_xmlhttpRequest === 'function') return globalThis.GM_xmlhttpRequest;
  if (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function') return GM.xmlHttpRequest.bind(GM);
  if (typeof globalThis.GM !== 'undefined' && typeof globalThis.GM.xmlHttpRequest === 'function') {
    return globalThis.GM.xmlHttpRequest.bind(globalThis.GM);
  }
  return null;
}

function parseContentTypeFromHeaders(rawHeaders = '') {
  const m = String(rawHeaders || '').match(/^content-type:\s*([^\r\n;]+)/im);
  return m ? m[1].trim().toLowerCase() : '';
}

function fetchBlobViaGmXhr(url, isVinfast = false) {
  const gmXhr = getGmXhrFn();
  if (!gmXhr) return Promise.reject(new Error('Không có GM_xmlhttpRequest'));
  return new Promise((resolve, reject) => {
    try {
      gmXhr({
        method: 'GET',
        url,
        responseType: 'blob',
        anonymous: !isVinfast,
        timeout: 25000,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 300 && resp.response) {
            const ct = parseContentTypeFromHeaders(resp.responseHeaders);
            if (resp.response instanceof Blob) {
              resolve(resp.response);
            } else {
              resolve(new Blob([resp.response], { type: ct || 'application/octet-stream' }));
            }
          } else {
            reject(new Error(`GM_XHR HTTP ${resp.status || 'ERR'}`));
          }
        },
        onerror: () => reject(new Error('GM_XHR network error')),
        ontimeout: () => reject(new Error('GM_XHR timeout')),
      });
    } catch (err) {
      reject(err);
    }
  });
}

function isVinfastHost(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'vinfast.com' || h.endsWith('.vinfast.com');
  } catch (_) {
    return false;
  }
}

/**
 * Đọc dữ liệu Blob từ URL ảnh/PDF DMS hoặc kho lưu trữ S3/CDN (CHỈ ĐỌC GET).
 * 1. blob: URL -> fetch nội bộ.
 * 2. S3/CDN ngoài vinfast.com -> thử fetch(credentials: 'omit') trước (tránh lỗi CORS wildcard + credentials).
 * 3. Nếu trình duyệt vẫn chặn CORS -> tự động dùng GM_xmlhttpRequest (hỗ trợ cả Stay iOS và Tampermonkey).
 */
async function fetchMediaBlobSmart(url) {
  const strUrl = String(url || '').trim();
  if (!strUrl) throw new Error('URL rỗng');

  if (strUrl.startsWith('blob:')) {
    const res = await fetch(strUrl, { method: 'GET' });
    if (!res.ok) throw new Error(`Blob HTTP ${res.status}`);
    return res.blob();
  }

  const vinfast = isVinfastHost(strUrl);
  const fetchModes = vinfast ? ['include', 'omit'] : ['omit'];
  let lastErr = null;

  for (const cred of fetchModes) {
    try {
      const res = await fetch(strUrl, { method: 'GET', credentials: cred });
      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 0) return blob;
        lastErr = new Error('EMPTY_BLOB');
      } else {
        lastErr = new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      lastErr = err;
    }
  }

  // Fallback qua GM_xmlhttpRequest khi kho ảnh S3/CDN chặn CORS của Safari/Chrome
  if (getGmXhrFn()) {
    try {
      const blob = await fetchBlobViaGmXhr(strUrl, vinfast);
      if (blob && blob.size > 0) return blob;
    } catch (gmErr) {
      lastErr = gmErr;
    }
  }

  throw lastErr || new Error('Không đọc được dữ liệu file');
}

/**
 * Chuyển 1 URL ảnh hoặc PDF DMS (bao gồm blob: URL và S3 signed URL) sang base64 trong bộ nhớ trình duyệt (không tải xuống máy).
 */
async function fetchImageAsBase64InBrowser(url, maxDim = 1280) {
  const blob = await fetchMediaBlobSmart(url);
  const isPdf = (blob.type || '').toLowerCase().includes('pdf') || /\.pdf(\?|$)/i.test(String(url || ''));

  if (!isPdf && typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      return { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] };
    } catch (_) {
      // Fallback sang FileReader nếu browser không hỗ trợ bitmap định dạng này
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const parts = dataUrl.split(',');
      resolve({ mimeType: blob.type || (isPdf ? 'application/pdf' : 'image/jpeg'), data: parts[1] || '' });
    };
    reader.onerror = () => reject(new Error('Không chuyển được file sang base64'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Gọi Gemini API để soi tối đa 6 ảnh/PDF (kể cả báo cáo DTC PDF trên DTR) được chọn của 1 đề xuất WC/DTR hoặc WT.
 */
async function runGeminiImageInspection({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  evalResult,
  imageItems,
  maxImages = 6,
  fetchFn = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null,
  imageToBase64Fn = fetchImageAsBase64InBrowser,
}) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('Chưa nhập Gemini API Key. Hãy nhập key của anh ở tab ⚙️ Cấu hình.');
  }
  if (!fetchFn) {
    throw new Error('Thiếu hàm fetch() để gọi Gemini API.');
  }

  const inspectable = (imageItems || [])
    .filter((it) => (it.kind === 'image' || it.kind === 'pdf') && Boolean(it.resolvedBlobUrl || it.resolvedUrl || it.url))
    .slice(0, maxImages);
  if (inspectable.length === 0) {
    throw new Error('Không có ảnh hoặc PDF nào tải được dữ liệu để AI phân tích.');
  }

  const encodedParts = [];
  const loadedItems = [];
  const skipped = [];

  for (const img of inspectable) {
    const targetUrl = img.resolvedBlobUrl || img.resolvedUrl || img.url;
    try {
      const b64 = await imageToBase64Fn(targetUrl);
      if (b64 && b64.data) {
        encodedParts.push({ inline_data: { mime_type: b64.mimeType, data: b64.data } });
        loadedItems.push(img);
      }
    } catch (err) {
      skipped.push({ name: img.name, reason: err.message });
    }
  }

  if (loadedItems.length === 0) {
    const detail = skipped[0]?.reason ? ` (${skipped[0].reason})` : '';
    throw new Error(`Trình duyệt không đọc được dữ liệu ảnh từ DMS${detail}. Hãy cập nhật Userscript v1.3.6 (bật quyền GM_xmlhttpRequest trong Stay) hoặc xem trực tiếp trên lưới ảnh.`);
  }

  const promptText = buildGeminiInspectionPrompt(evalResult, loadedItems);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  // Truyền key qua header x-goog-api-key theo chuẩn mới của Google AI Studio (hỗ trợ cả key AQ. mới và AIza cũ)
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: promptText }, ...encodedParts],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API lỗi HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`);
  }

  const data = await response.json();
  const parsed = parseGeminiInspectionResponse(data);
  return {
    ...parsed,
    inspectedCount: loadedItems.length,
    skipped,
  };
}

// === src/rules_wc.js ===
/**
 * Rule Engine – Đề xuất bảo hành ô tô (WC: WC-01 .. WC-15)
 *
 * Căn cứ:
 * - VF_HM13.1 Quy trình hoạt động bảo hành TTVN
 * - Thông báo điều chỉnh VF_HM13.01 (06/05/2026, hiệu lực 07/05/2026)
 * - 260415 Danh mục hậu kiểm bảo hành tại đại lý
 */

const MS_PER_DAY = 86400000;

/**
 * WC-01: Phân quyền phê duyệt theo ngưỡng 5.000.000đ (hiệu lực 07/05/2026).
 */
function getWcApprovalAuthority(totalAmount, config = {}) {
  const threshold = Number(config?.wc?.approvalThresholdVnd ?? 5000000);
  if (totalAmount === null || totalAmount === undefined || !Number.isFinite(Number(totalAmount))) {
    return {
      label: MISSING_DATA_LABEL,
      requiresVfApproval: null,
      threshold,
    };
  }
  const amount = Number(totalAmount);
  if (amount >= threshold) {
    return {
      label: 'Thẩm định – VF duyệt',
      requiresVfApproval: true,
      threshold,
    };
  }
  return {
    label: 'GĐDV phê duyệt',
    requiresVfApproval: false,
    threshold,
  };
}

/**
 * WC-02: Tính thời hạn nộp lần đầu (≤ 7 ngày từ ngày hoàn thành LSC)
 * hoặc nộp lại (≤ 3 ngày từ ngày bị trả về), đếm số lần trả về mỗi cấp (tối đa 3).
 */
function calcWcDeadline(
  { serviceEndTime, lastReturnedAt, referenceDate = new Date(), rejectCountAtCurrentLevel = 0 },
  config = {}
) {
  const firstDays = Number(config?.wc?.deadlines?.firstSubmitDays ?? 7);
  const resubmitDays = Number(config?.wc?.deadlines?.resubmitDays ?? 3);
  const maxReject = Number(config?.wc?.deadlines?.maxRejectPerLevel ?? 3);
  const urgentThreshold = Number(config?.wc?.deadlines?.urgentRemainingDays ?? 1);

  const isResubmit = Boolean(lastReturnedAt);
  const baseDate = isResubmit ? new Date(lastReturnedAt) : serviceEndTime ? new Date(serviceEndTime) : null;

  if (!baseDate || Number.isNaN(baseDate.getTime())) {
    return {
      mode: isResubmit ? 'resubmit' : 'first',
      limitDays: isResubmit ? resubmitDays : firstDays,
      elapsedDays: null,
      remainingDays: null,
      isExpired: false,
      isUrgent: false,
      rejectCount: rejectCountAtCurrentLevel,
      exceededMaxReject: rejectCountAtCurrentLevel >= maxReject,
      deadlineDate: null,
    };
  }

  const ref = new Date(referenceDate);
  const limitDays = isResubmit ? resubmitDays : firstDays;
  const elapsedDays = Math.floor((ref.getTime() - baseDate.getTime()) / MS_PER_DAY);
  const remainingDays = limitDays - elapsedDays;
  const deadlineDate = new Date(baseDate.getTime() + limitDays * MS_PER_DAY);

  return {
    mode: isResubmit ? 'resubmit' : 'first',
    limitDays,
    elapsedDays,
    remainingDays,
    isExpired: remainingDays < 0,
    isUrgent: remainingDays >= 0 && remainingDays <= urgentThreshold,
    rejectCount: rejectCountAtCurrentLevel,
    exceededMaxReject: rejectCountAtCurrentLevel >= maxReject,
    deadlineDate,
  };
}

function isCampaignType(claimType) {
  return /(chiến dịch|chien_?dich|campaign|recall|cải tiến|cai_?tien|service_?campaign|continuous_?improvement|con_?improve|fam)/i.test(
    String(claimType || '')
  );
}

function isOtherWarrantyType(claimType) {
  if (!claimType) return false;
  if (isCampaignType(claimType)) return false;
  return /(bảo hành khác|bao_?hanh_?khac|other|normal|standard|cust_?veh|customer_?vehicle|regular|warranty)/i.test(
    String(claimType)
  );
}

function isSupport50Type(claimType) {
  return /(50%|hỗ trợ 50|ho_?tro_?50|goodwill|support_?50)/i.test(String(claimType || ''));
}

function hasAttachmentMatching(attachments, regex) {
  return (attachments || []).some((a) => regex.test(`${a.name || ''} ${a.docType || ''} ${a.category || ''} ${a.url || ''}`));
}

/**
 * Đánh giá toàn bộ 15 rule WC-01 .. WC-15 cho 1 đề xuất bảo hành đã chuẩn hóa.
 */
function evaluateWcClaim(wc, context = {}, config = {}) {
  const findings = [];
  const add = (ruleId, severity, message, action = '', commentItem = '') => {
    findings.push({ ruleId, severity, message, action, commentItem: commentItem || action });
  };

  // WC-01: Phân quyền 5 triệu
  const authority = getWcApprovalAuthority(wc.totalAmount, config);
  if (authority.requiresVfApproval === null) {
    add('WC-01', SEVERITY.YELLOW, `Số tiền đề xuất: ${MISSING_DATA_LABEL}.`, 'Kiểm tra lại tổng tiền WC để xác định phân quyền duyệt.');
  } else if (authority.requiresVfApproval) {
    add('WC-01', SEVERITY.INFO, `${authority.label} (≥ ${authority.threshold.toLocaleString('vi-VN')}đ).`, 'Xuất bảng đối chiếu riêng (LSC/WC – CVDV – vấn đề cần đối chiếu).');
  } else {
    add('WC-01', SEVERITY.INFO, `${authority.label} (< ${authority.threshold.toLocaleString('vi-VN')}đ).`);
  }

  // WC-02: Thời hạn 7 ngày / 3 ngày & số lần trả về (ưu tiên dữ liệu trực tiếp từ recordReopen của DMS)
  const returnEvents = (wc.approvalHistory || []).filter((h) =>
    /(return|reject|trả về|từ chối|rework)/i.test(`${h.action} ${h.status || ''} ${h.comment}`)
  );
  const lastReturnedAt = wc.returnedAt || (returnEvents.length > 0 ? returnEvents[returnEvents.length - 1].timestamp : null);
  const rejectCount =
    wc.recordReopen && typeof wc.recordReopen.level1ReturnCount === 'number'
      ? Math.max(wc.recordReopen.level1ReturnCount, returnEvents.length)
      : returnEvents.length;

  const deadline = calcWcDeadline(
    {
      serviceEndTime: wc.serviceEndTime,
      lastReturnedAt,
      referenceDate: context.now || new Date(),
      rejectCountAtCurrentLevel: rejectCount,
    },
    config
  );

  if (wc.isResubmissionLocked) {
    add(
      'WC-02',
      SEVERITY.RED,
      'Đề xuất đang bị KHÓA nộp lại trên DMS (isResubmissionLocked).',
      'Kiểm tra yêu cầu mở khóa (recordUnlock) trước khi xử lý.',
      'Đề xuất đang bị khóa nộp lại trên DMS.'
    );
  }

  if (deadline.remainingDays === null) {
    add('WC-02', SEVERITY.YELLOW, `Ngày hoàn thành LSC / ngày trả về: ${MISSING_DATA_LABEL}.`, 'Kiểm tra hạn nộp 7 ngày (lần đầu) hoặc 3 ngày (nộp lại) trên DMS.');
  } else if (deadline.isExpired) {
    add(
      'WC-02',
      SEVERITY.RED,
      `Quá hạn ${Math.abs(deadline.remainingDays)} ngày (${deadline.mode === 'resubmit' ? 'nộp lại ≤ 3 ngày, nguy cơ bị khóa' : 'nộp lần đầu ≤ 7 ngày'}).`,
      'Kiểm tra tình trạng khóa trên DMS và xử lý giải trình/nộp gấp.',
      `Hồ sơ bị trễ hạn ${Math.abs(deadline.remainingDays)} ngày rồi (quy định ${deadline.limitDays} ngày), check gấp kẻo bị khóa nha.`
    );
  } else if (deadline.isUrgent) {
    add(
      'WC-02',
      SEVERITY.YELLOW,
      `Sắp quá hạn: còn ${deadline.remainingDays} ngày (${deadline.mode === 'resubmit' ? 'nộp lại' : 'nộp lần đầu'}).`,
      'Ưu tiên rà soát và xử lý trong ngày.'
    );
  }

  if (deadline.exceededMaxReject) {
    add(
      'WC-02',
      SEVERITY.RED,
      `Đã bị trả về ${deadline.rejectCount} lần (mỗi cấp tối đa 3 lần trả về).`,
      'Kiểm tra kỹ toàn bộ hồ sơ trước khi gửi lại để tránh bị khóa vĩnh viễn.',
      `Hồ sơ bị trả về ${deadline.rejectCount} lần rồi, check kỹ hết lại nha kẻo nộp sai lần nữa bị khóa luôn đó.`
    );
  }

  // WC-03: Đúng loại hình bảo hành (bài học càng chữ I)
  const directCampaigns = (wc.openCampaigns || []).filter((c) => !c.notAppliedOnWo);
  const woUnappliedCampaigns = (wc.openCampaigns || []).filter((c) => c.notAppliedOnWo);
  const hasDirectCampaign = Boolean(wc.famNo) || directCampaigns.length > 0;

  if (hasDirectCampaign && !isCampaignType(wc.claimType)) {
    const campaignLabel =
      wc.famNo || directCampaigns[0]?.campaignNumber || directCampaigns[0]?.code || directCampaigns[0]?.name || 'chiến dịch mở';
    add(
      'WC-03',
      SEVERITY.RED,
      `Xe có chiến dịch / FAM No (${campaignLabel}) nhưng chọn loại hình "${wc.claimType || MISSING_DATA_LABEL}" thay vì loại hình chiến dịch.`,
      'Đổi loại hình bảo hành sang Bảo hành chiến dịch và làm BCKT theo đúng bản tin chiến dịch.',
      `Xe này có chiến dịch (${campaignLabel}), đổi qua loại hình Chiến dịch rồi làm BCKT theo bản tin giúp a nha.`
    );
  } else if (woUnappliedCampaigns.length > 0 && !isCampaignType(wc.claimType)) {
    add(
      'WC-03',
      SEVERITY.YELLOW,
      `Xe có ${woUnappliedCampaigns.length} chiến dịch chưa áp dụng trên WO (notAppliedProductServiceCampaignItem).`,
      'Check xem lỗi này có nằm trong chiến dịch đang mở không nha, có thì phải chọn loại hình Chiến dịch.'
    );
  } else if (!wc.claimType) {
    add('WC-03', SEVERITY.YELLOW, `Loại hình bảo hành: ${MISSING_DATA_LABEL}.`, 'Kiểm tra loại hình bảo hành và đối chiếu FAM No / chiến dịch của VIN.');
  }

  // WC-04: Một đề xuất = một hư hỏng
  const distinctRepairTypes = new Set(
    (wc.workOrderLineItems || [])
      .map((l) => l.warrantyType || l.claimType || l.repairType)
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase())
  );
  if (distinctRepairTypes.size > 1) {
    add(
      'WC-04',
      SEVERITY.RED,
      `Phát hiện ${distinctRepairTypes.size} loại hình/nhóm công việc trộn trong cùng 1 WC.`,
      'Tách mỗi hư hỏng độc lập hoặc mỗi loại hình bảo hành thành 1 đề xuất WC riêng.',
      'Hồ sơ đang gộp nhiều loại hình/lỗi chung 1 WC, tách riêng mỗi lỗi 1 WC giúp a nha.'
    );
  }

  // WC-05: Mã phụ tùng chính & mã công việc chính
  if (!wc.mainPartCode && (wc.partLineItems || []).length > 0) {
    add(
      'WC-05',
      SEVERITY.RED,
      'Thiếu mã phụ tùng chính (causal/main part code) dù đề xuất có phụ tùng.',
      'Chọn đúng mã phụ tùng hư hỏng chính trên WC.',
      'Chọn bổ sung đúng mã phụ tùng chính giúp a nha.'
    );
  }
  if (!wc.mainLaborCode && (wc.workOrderLineItems || []).length > 0) {
    add(
      'WC-05',
      SEVERITY.RED,
      'Thiếu mã công việc chính (main labor code).',
      'Chọn đúng mã công việc chính tương ứng phụ tùng thay/sửa.',
      'Chọn bổ sung đúng mã công việc chính giúp a nha.'
    );
  }

  // WC-06: Mã CCC
  if (!wc.cccCode) {
    add(
      'WC-06',
      SEVERITY.YELLOW,
      `Mã CCC: ${MISSING_DATA_LABEL} hoặc chưa điền.`,
      'Check lại mã CCC cho khớp hiện tượng trên WO với BCKT nha.'
    );
  }

  // WC-07 & WC-08: Hồ sơ đính kèm (Bảo hành khác vs Chiến dịch)
  const attachments = wc.attachments || [];
  const hasDtcKeywordText = `${wc.customerRequest || ''} ${wc.claimType || ''} ${JSON.stringify(wc.partLineItems || [])} ${JSON.stringify(wc.workOrderLineItems || [])}`.toLowerCase();
  const dtcKeywords = config?.wc?.dtcRelatedKeywords || ['dtc', 'mã lỗi', 'điện', 'pin', 'bms', 'ecu', 'vcu', 'cảm biến'];
  const isDtcRelated =
    (wc.dtcCodes && wc.dtcCodes.length > 0) ||
    Boolean(wc.techReport?.hasDtc) ||
    dtcKeywords.some((kw) => hasDtcKeywordText.includes(String(kw).toLowerCase()));

  const hasDtcAttachment =
    Boolean(wc.hasDtcReportAttached) ||
    hasAttachmentMatching(attachments, /(dtc|chẩn đoán|chan_?doan|diagnos|scan|fault_?report)/i);
  const hasBcktAttachment =
    wc.hasTechnicianReport ||
    hasAttachmentMatching(attachments, /(bckt|kỹ thuật|ky_?thuat|tech_?report|technical)/i);

  if (isCampaignType(wc.claimType)) {
    // WC-08: Bảo hành chiến dịch
    if (attachments.length === 0) {
      add(
        'WC-08',
        SEVERITY.RED,
        'Bảo hành chiến dịch chưa có file đính kèm (quyết toán có chữ ký, ảnh sau điều chỉnh/cập nhật phần mềm).',
        'Đính kèm quyết toán có chữ ký, ảnh hạng mục sau điều chỉnh và ảnh phụ tùng mới (nếu có).',
        'Thiếu hồ sơ chiến dịch (quyết toán đủ chữ ký, ảnh sau thay thế/cập nhật phần mềm), up bổ sung giúp a nha.'
      );
    } else {
      add(
        'WC-08',
        SEVERITY.YELLOW,
        `Chiến dịch có ${attachments.length} file đính kèm – cần xem ảnh kiểm tra quyết toán có chữ ký & ảnh sau điều chỉnh.`,
        'Mở xem ảnh xác nhận đủ chữ ký và ảnh phiên bản phần mềm / sau thay thế.'
      );
    }
  } else {
    // WC-07: Bảo hành khác
    if (!hasBcktAttachment) {
      add(
        'WC-07',
        SEVERITY.RED,
        'Thiếu Báo cáo kỹ thuật (BCKT) đính kèm.',
        'Lập và đính kèm đầy đủ Báo cáo kỹ thuật (BCKT) trước khi duyệt.',
        'Thiếu Báo cáo kỹ thuật (DTR/BCKT), tạo rồi đính kèm lên giúp a nha.'
      );
    }
    if (isDtcRelated && !hasDtcAttachment) {
      add(
        'WC-07',
        SEVERITY.RED,
        'Lỗi liên quan hệ thống điện / pin / có mã DTC nhưng thiếu Báo cáo DTC đọc tại thời điểm lỗi.',
        'Đính kèm báo cáo/ảnh chẩn đoán DTC đọc tại thời điểm lỗi (trước khi xóa lỗi), thấy rõ VIN và ngày giờ.',
        'Thiếu file đọc lỗi DTC lúc chưa xóa lỗi (nhớ có đủ VIN với ngày giờ), up bổ sung lên giúp a nha.'
      );
    }
    if (attachments.length === 0) {
      add(
        'WC-07',
        SEVERITY.RED,
        'Không tìm thấy ảnh/video hiện tượng hoặc quyết toán đính kèm.',
        'Bổ sung quyết toán có chữ ký KH + ĐL và ảnh/video hiện tượng thấy thông tin xe.',
        'Chưa thấy ảnh/video hiện tượng với quyết toán đủ chữ ký, up bổ sung lên giúp a nha.'
      );
    } else {
      add(
        'WC-07',
        SEVERITY.YELLOW,
        `Có ${attachments.length} file đính kèm – cần người duyệt xem chất lượng ảnh/video và chữ ký quyết toán.`,
        'Kiểm tra tay: quyết toán đủ chữ ký KH + ĐL, ảnh/video rõ nét thấy thông tin xe.'
      );
    }
  }

  // WC-09: Xe còn hạn bảo hành & xe dịch vụ
  if (wc.serviceEndTime && wc.warrantyStartDate && wc.warrantyEndDate) {
    if (wc.serviceEndTime < wc.warrantyStartDate || wc.serviceEndTime > wc.warrantyEndDate) {
      add(
        'WC-09',
        SEVERITY.RED,
        `Ngày hoàn thành sửa chữa (${wc.serviceEndTime.toISOString().slice(0, 10)}) nằm ngoài hạn bảo hành (${wc.warrantyStartDate.toISOString().slice(0, 10)} – ${wc.warrantyEndDate.toISOString().slice(0, 10)}).`,
        'Kiểm tra lại hạn bảo hành của xe/phụ tùng hoặc chuyển sang hình thức phù hợp.',
        'Xe này hết hạn bảo hành rồi, check lại ngày bảo hành giúp a nha.'
      );
    }
  } else {
    add('WC-09', SEVERITY.YELLOW, `Thời hạn bảo hành (warrantyStartDate/EndDate): ${MISSING_DATA_LABEL}.`, 'Kiểm tra tay hạn bảo hành & giới hạn km trên hồ sơ xe.');
  }

  const activeOdoForWarranty = wc.odoWc ?? wc.odoWo;
  if (
    activeOdoForWarranty !== null &&
    wc.warrantyExpirationMileage !== null &&
    wc.warrantyExpirationMileage > 0 &&
    activeOdoForWarranty > wc.warrantyExpirationMileage
  ) {
    add(
      'WC-09',
      SEVERITY.RED,
      `Số ODO (${activeOdoForWarranty.toLocaleString('vi-VN')} km) vượt giới hạn bảo hành (${wc.warrantyExpirationMileage.toLocaleString('vi-VN')} km).`,
      'Kiểm tra lại điều kiện bảo hành theo km của xe/phụ tùng.',
      `Số km (${activeOdoForWarranty.toLocaleString('vi-VN')} km) vượt quá giới hạn bảo hành (${wc.warrantyExpirationMileage.toLocaleString('vi-VN')} km) rồi, check lại giúp a nha.`
    );
  }

  const commercialKeywords = config?.wc?.commercialVehicleIndicators || ['gsm', 'xanh sm', 'biển vàng', 'taxi', 'dịch vụ'];
  const usageLower = String(wc.vehicleUsageText || '').toLowerCase();
  if (wc.isGsm || commercialKeywords.some((kw) => usageLower.includes(kw))) {
    add(
      'WC-09',
      SEVERITY.YELLOW,
      'Phát hiện xe dịch vụ (GSM / biển vàng / kinh doanh).',
      'Đối chiếu điều kiện bảo hành riêng dành cho xe dịch vụ trước khi duyệt.'
    );
  }

  // WC-10: Trùng khớp ODO / WO / không tụt ODO
  if (wc.odoWc !== null && wc.odoWo !== null && wc.odoWc !== wc.odoWo) {
    add(
      'WC-10',
      SEVERITY.RED,
      `ODO trên WC (${wc.odoWc} km) không khớp ODO trên WO (${wc.odoWo} km).`,
      `Đồng bộ lại số ODO giữa WC, WO và quyết toán (${wc.odoWo} km).`,
      `Số ODO trên WC (${wc.odoWc}) đang lệch với WO (${wc.odoWo}), sửa lại cho khớp giúp a nha.`
    );
  }
  const activeOdo = wc.odoWc ?? wc.odoWo;
  if (activeOdo !== null && wc.previousOdo !== null && activeOdo < wc.previousOdo) {
    add(
      'WC-10',
      SEVERITY.RED,
      `ODO hiện tại (${activeOdo} km) nhỏ hơn ODO lần vào xưởng trước (${wc.previousOdo} km).`,
      'Kiểm tra lại ảnh ODO thực tế và sửa đúng số ODO.',
      `Số ODO (${activeOdo} km) đang nhỏ hơn lần vào xưởng trước (${wc.previousOdo} km), check lại ảnh ODO rồi sửa lại nha.`
    );
  }

  // WC-11: Giờ công vs STP
  add(
    'WC-11',
    SEVERITY.YELLOW,
    'Chưa có bảng định mức STP tự động.',
    'Đối chiếu giờ công trên WC với định mức STP của VinFast.'
  );

  // WC-12: Trùng lặp cùng VIN + mã phụ tùng chính trong 90 ngày
  const dupWindowDays = Number(config?.wc?.duplicateCheckWindowDays ?? 90);
  if (Array.isArray(context.historicalWcs) && wc.vin && wc.vin !== MISSING_DATA_LABEL && wc.mainPartCode) {
    const refTime = (wc.serviceEndTime || wc.submittedAt || new Date()).getTime();
    const dup = context.historicalWcs.find((other) => {
      if (!other || other.code === wc.code) return false;
      if (String(other.vin || '').toUpperCase() !== String(wc.vin).toUpperCase()) return false;
      if (String(other.mainPartCode || '').toUpperCase() !== String(wc.mainPartCode).toUpperCase()) return false;
      const otherTime = (other.serviceEndTime || other.submittedAt)?.getTime();
      if (!otherTime) return false;
      const diffDays = Math.abs(refTime - otherTime) / MS_PER_DAY;
      return diffDays <= dupWindowDays;
    });
    if (dup) {
      add(
        'WC-12',
        SEVERITY.YELLOW,
        `Nghi sửa lặp / trùng đề xuất với ${dup.code} (cùng VIN & mã phụ tùng chính ${wc.mainPartCode} trong ${dupWindowDays} ngày).`,
        'Kiểm tra lịch sử sửa chữa, đảm bảo không nộp trùng hoặc cần giải trình sửa lặp.'
      );
    }
  }

  // WC-13: Phụ tùng thu hồi & thời gian lưu kho
  const recallKeywords = config?.wc?.recallPartKeywords || ['pin lithium', 'túi khí', 'động cơ', 'pdu', 'bộ sạc'];
  const partsBlob = JSON.stringify(wc.partLineItems || []).toLowerCase() + ' ' + String(wc.mainPartCode || '').toLowerCase();
  if (recallKeywords.some((kw) => partsBlob.includes(kw))) {
    add(
      'WC-13',
      SEVERITY.INFO,
      'Phụ tùng diện thu hồi (pin lithium / túi khí / động cơ / PDU / bộ sạc).',
      'Lưu kho nguyên trạng, KHÔNG HỦY, chờ VinFast thu hồi.'
    );
  } else if (/(ắc quy|ac quy|12v|battery 12v)/i.test(partsBlob)) {
    add('WC-13', SEVERITY.INFO, 'Ắc quy 12V: lưu kho tối thiểu 30 ngày kể từ ngày đề xuất được duyệt.');
  } else {
    add('WC-13', SEVERITY.INFO, 'Phụ tùng thường: lưu kho tối thiểu 60 ngày kể từ ngày đề xuất được duyệt.');
  }

  // WC-14: Hỗ trợ 50% (kiểm tra billClassification thật của DMS: phụ tùng 'C', công 'W')
  if (isSupport50Type(wc.claimType)) {
    const badParts = (wc.partLineItems || []).filter((p) => {
      const bc = p.billClassification || p.billingType;
      return bc && String(bc).toUpperCase() !== 'C';
    });
    const badLabors = (wc.workOrderLineItems || []).filter((l) => {
      const bc = l.billClassification || l.billingType;
      return (bc && String(bc).toUpperCase() !== 'W') || (l.laborName && !/all labors/i.test(l.laborName));
    });
    if (badParts.length > 0 || badLabors.length > 0) {
      add(
        'WC-14',
        SEVERITY.RED,
        'Đề xuất Hỗ trợ 50% sai hình thức hạch toán phụ tùng/giờ công.',
        'Phụ tùng mở LSC hình thức C; giờ công chọn "All Labors" hình thức W và điền đúng chi phí.',
        'Hỗ trợ 50%: sửa phụ tùng sang hình thức C và giờ công sang "All Labors" hình thức W.'
      );
    }
  }

  // WC-15: Đang nằm trong bảng kê WCS
  if (wc.wcsCode) {
    add(
      'WC-15',
      SEVERITY.YELLOW,
      `WC đang nằm trong bảng kê ${wc.wcsCode} – bị trả về lúc này sẽ gây kẹt xuất bảng kê.`,
      'Kiểm tra thật kỹ trước khi duyệt/trả về.'
    );
  }

  const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
  const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
  const verdict = hasRed ? VERDICT.NOT_OK : hasYellow ? VERDICT.NEED_PHOTO : VERDICT.OK;

  return {
    entityType: 'WC',
    code: wc.code,
    workOrderNumber: wc.workOrderNumber,
    licensePlate: wc.licensePlate,
    vin: wc.vin,
    cvdvFullName: wc.cvdvFullName,
    proposedAmount: wc.totalAmount,
    expectedAmount: null,
    authority,
    deadline,
    verdict,
    findings,
    record: wc,
  };
}

// === src/rules_wt.js ===
/**
 * Rule Engine – Đề xuất chi phí cứu hộ (WT: WT-01 .. WT-12)
 *
 * Căn cứ:
 * - VF_HM57 Quy trình cứu hộ ô tô (đào tạo 08/2026)
 * - Check trước khi gửi đề xuất cứu hộ (WT) lên phê duyệt cấp 2 — S42001
 */

/**
 * WT-06: Tính thời gian tiếp cận cho phép (phút).
 * Chính sách từ 04/03/2026:
 * - 60 phút cho 30 km đầu
 * - Cộng 10 phút cho mỗi 10 km tiếp theo (làm tròn lên theo từng block 10 km).
 * Ví dụ: 30 km -> 60p; 35 km -> 70p; 42 km -> 80p; 105 km -> 140p.
 */
function calcAllowedArrivalMinutes(km, config = {}) {
  const baseKm = Number(config?.wt?.arrivalTime?.baseKm ?? 30);
  const baseMinutes = Number(config?.wt?.arrivalTime?.baseMinutes ?? 60);
  const extraBlockKm = Number(config?.wt?.arrivalTime?.extraBlockKm ?? 10);
  const extraBlockMinutes = Number(config?.wt?.arrivalTime?.extraBlockMinutes ?? 10);

  const dist = Number(km);
  if (!Number.isFinite(dist) || dist <= baseKm) return baseMinutes;
  const blocks = Math.ceil((dist - baseKm) / extraBlockKm);
  return baseMinutes + blocks * extraBlockMinutes;
}

/**
 * WT-02: So sánh km DMS khai so với km Google Maps (1 chiều, tuyến ngắn nhất).
 * - Lệch dương > +2% -> RED (phải sửa về B = Math.round(gmapsKm))
 * - Lệch âm < -2% -> YELLOW (cảnh báo nhẹ, không chặn vì cấp 2 duyệt theo km thực tế)
 * - Trong khoảng ±2% -> GREEN
 */
function compareKm(gmapsKm, dmsKm, tolerancePercent = 2) {
  const ref = Number(gmapsKm);
  const claimed = Number(dmsKm);
  if (!Number.isFinite(ref) || ref <= 0 || !Number.isFinite(claimed)) {
    return {
      status: 'MISSING',
      severity: SEVERITY.YELLOW,
      diffPercent: null,
      recommendedB: Number.isFinite(ref) && ref > 0 ? Math.round(ref) : null,
    };
  }

  const diffPercent = ((claimed - ref) / ref) * 100;
  const recommendedB = Math.round(ref);

  if (diffPercent > tolerancePercent) {
    return {
      status: 'OVER_CLAIMED',
      severity: SEVERITY.RED,
      diffPercent,
      recommendedB,
    };
  }
  if (diffPercent < -tolerancePercent) {
    return {
      status: 'UNDER_CLAIMED',
      severity: SEVERITY.YELLOW,
      diffPercent,
      recommendedB,
    };
  }
  return {
    status: 'OK',
    severity: SEVERITY.GREEN,
    diffPercent,
    recommendedB,
  };
}

/**
 * WT-12: Xác định hệ số khung giờ D theo mốc thời gian chứng minh:
 * - Ngày lễ: D = 2
 * - Ban đêm (21:00 – 07:00): D = 2
 * - Cao điểm (07:00 – 09:00, 16:00 – 19:00): D = 1.5
 * - Bình thường: D = 1
 */
function determineTimeMultiplier(dateInput, config = {}) {
  if (!dateInput) return { D: 1, label: 'Bình thường' };
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return { D: 1, label: 'Bình thường' };

  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const holidays = Array.isArray(config?.wt?.holidays) ? config.wt.holidays : [];
  if (holidays.includes(ymd)) {
    return { D: Number(config?.wt?.multipliers?.holiday ?? 2), label: 'Ngày lễ' };
  }

  const minutes = d.getHours() * 60 + d.getMinutes();
  // Đêm: 21:00 (1260) -> 07:00 (420)
  if (minutes >= 21 * 60 || minutes < 7 * 60) {
    return { D: Number(config?.wt?.multipliers?.night ?? 2), label: 'Ban đêm (21h–07h)' };
  }
  // Cao điểm: 07:00–09:00 (420..540) hoặc 16:00–19:00 (960..1140)
  if ((minutes >= 7 * 60 && minutes < 9 * 60) || (minutes >= 16 * 60 && minutes < 19 * 60)) {
    return { D: Number(config?.wt?.multipliers?.peak ?? 1.5), label: 'Cao điểm' };
  }
  return { D: Number(config?.wt?.multipliers?.normal ?? 1), label: 'Bình thường' };
}

/**
 * WT-07: Tính công thức CPCH trước VAT 8%:
 * CPCH = (A + A1 × max(0, B - 10) + C) × D × E
 * Trong đó:
 * - A = 850.000đ cho 10 km đầu
 * - B = km tính phí làm tròn đến số nguyên gần nhất
 * - C = kéo xe (≤ 1tr) + cẩu (≤ 3tr) + con lăn (100k/cái) + vé cầu đường/phà (trước VAT)
 * - Nếu KHÔNG đạt thời gian tiếp cận (arrivalPassed === false) -> bắt buộc D = 1, E = 1 (kể cả giờ đêm/lễ).
 */
function calcCpch(
  {
    km,
    a1,
    pullFee = 0,
    craneFee = 0,
    rollerCount = 0,
    tollFee = 0,
    otherAllowedC = 0,
    D = 1,
    E = 1,
    arrivalPassed = true,
  },
  config = {}
) {
  const A = Number(config?.wt?.pricing?.baseFee10KmVnd ?? 850000);
  const baseKm = Number(config?.wt?.pricing?.baseIncludedKm ?? 10);
  const rollerUnit = Number(config?.wt?.pricing?.rollerUnitPriceVnd ?? 100000);

  const B = Math.round(Number(km));
  if (!Number.isFinite(B) || B < 0) {
    return { cpch: null, missingA1: false, effectiveD: 1, effectiveE: 1, breakdown: null };
  }

  const extraKm = Math.max(0, B - baseKm);
  const effectiveA1 = a1 !== undefined && a1 !== null && a1 !== '' ? Number(a1) : config?.wt?.pricing?.extraKmUnitPriceVnd;

  const effectiveD = arrivalPassed ? Number(D || 1) : 1;
  const effectiveE = arrivalPassed ? Number(E || 1) : 1;

  if (extraKm > 0 && (effectiveA1 === null || effectiveA1 === undefined || !Number.isFinite(Number(effectiveA1)))) {
    return {
      cpch: null,
      missingA1: true,
      B,
      extraKm,
      effectiveD,
      effectiveE,
      breakdown: null,
    };
  }

  const extraKmCost = extraKm > 0 ? extraKm * Number(effectiveA1) : 0;
  const rollerCost = Math.max(0, Number(rollerCount) || 0) * rollerUnit;
  const C =
    Math.max(0, Number(pullFee) || 0) +
    Math.max(0, Number(craneFee) || 0) +
    rollerCost +
    Math.max(0, Number(tollFee) || 0) +
    Math.max(0, Number(otherAllowedC) || 0);

  const subtotal = A + extraKmCost + C;
  const cpch = Math.round(subtotal * effectiveD * effectiveE);

  // Sinh mẫu ghi chú CPCH chuẩn (WT-08)
  const parts = [`${Math.round(A / 1000)}k (10km đầu)`];
  if (extraKm > 0) parts.push(`${Math.round(extraKmCost / 1000)}k (${extraKm}km vượt × ${Math.round(Number(effectiveA1) / 1000)}k)`);
  if (tollFee > 0) parts.push(`${Math.round(tollFee / 1000)}k (vé chưa VAT)`);
  if (pullFee > 0) parts.push(`${Math.round(pullFee / 1000)}k (kéo xe)`);
  if (craneFee > 0) parts.push(`${Math.round(craneFee / 1000)}k (cẩu xe)`);
  if (rollerCount > 0) parts.push(`${Math.round(rollerCost / 1000)}k (${rollerCount} con lăn)`);

  let noteFormula = `CPCH = ${parts.join(' + ')}`;
  if (effectiveD > 1 || effectiveE > 1) {
    noteFormula = `CPCH = (${parts.join(' + ')})`;
    if (effectiveD > 1) noteFormula += ` × ${effectiveD}`;
    if (effectiveE > 1) noteFormula += ` × ${effectiveE}`;
  }

  return {
    cpch,
    missingA1: false,
    B,
    extraKm,
    A,
    A1: extraKm > 0 ? Number(effectiveA1) : 0,
    extraKmCost,
    C,
    subtotal,
    effectiveD,
    effectiveE,
    noteFormula,
  };
}

/**
 * Mục 5.2: Tạo link Google Maps chỉ đường ngắn nhất từ vị trí RSA về XDV S42001.
 */
function buildGoogleMapsUrl(origin, config = {}) {
  const dest = config?.dealer?.googleMapsDestination || 'VinFast Huy Tiến Dũng - Sa Đéc, 48 QL80, Sa Đéc';
  const cleanOrigin = encodeURIComponent(String(origin || '').trim() || 'Đồng Tháp');
  const cleanDest = encodeURIComponent(dest);
  return `https://www.google.com/maps/dir/${cleanOrigin}/${cleanDest}/?hl=vi`;
}
function formatDateTimeVi(dateInput) {
  if (!dateInput) return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
  } catch (_) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
function formatDurationVi(minutes) {
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m)) return '--';
  const abs = Math.abs(m);
  if (abs >= 1440) {
    const days = Math.floor(abs / 1440);
    const hours = Math.round((abs % 1440) / 60);
    const dayStr = hours > 0 ? `~${days} ngày ${hours} giờ` : `~${days} ngày`;
    return `${abs.toLocaleString('vi-VN')} phút (${dayStr})`;
  }
  if (abs >= 120) {
    const hours = Math.floor(abs / 60);
    const rem = abs % 60;
    return `${abs} phút (${hours}g${rem > 0 ? `${rem}p` : ''})`;
  }
  return `${abs} phút`;
}

/**
 * Đánh giá toàn bộ 12 rule WT-01 .. WT-12 cho 1 đề xuất cứu hộ đã chuẩn hóa.
 */
function evaluateWtClaim(wt, context = {}, config = {}) {
  const findings = [];
  const add = (ruleId, severity, message, action = '', commentItem = '') => {
    findings.push({ ruleId, severity, message, action, commentItem: commentItem || action });
  };

  const manualGmapsKm = context.gmapsKm !== undefined && context.gmapsKm !== null && context.gmapsKm !== ''
    ? Number(context.gmapsKm)
    : null;
  const gmapsUrl = buildGoogleMapsUrl(wt.locationForMaps, config);

  // WT-01: Mã RSA 12 ký tự & RSA tạo bù
  const expectedRsaLen = Number(config?.wt?.rsaCodeLength ?? 12);
  if (!wt.rsaCode) {
    add('WT-01', SEVERITY.RED, `Mã RSA: ${MISSING_DATA_LABEL}.`, 'Bổ sung mã RSA (12 ký tự) khớp VIN và biển số.', 'Thiếu mã RSA (12 ký tự), bổ sung đúng mã khớp VIN với biển số nha.');
  } else if (wt.rsaCode.length !== expectedRsaLen) {
    add(
      'WT-01',
      SEVERITY.RED,
      `Mã RSA "${wt.rsaCode}" có ${wt.rsaCode.length} ký tự (chuẩn ${expectedRsaLen} ký tự).`,
      'Kiểm tra và nhập đúng mã RSA 12 ký tự khớp VIN và biển số.',
      `Mã RSA "${wt.rsaCode}" bị sai số ký tự (chuẩn 12 ký tự), check sửa lại cho khớp xe nha.`
    );
  }
  if (wt.plateMatchesAsset === false) {
    add(
      'WT-01',
      SEVERITY.RED,
      'Biển số xe trên WT KHÔNG khớp hồ sơ xe trên hệ thống (plateMatchesAsset = false).',
      'Kiểm tra và chỉnh lại biển số / VIN khớp đúng hồ sơ xe.',
      'Biển số xe trên WT đang lệch với hồ sơ xe (VIN), check sửa lại giúp a nha.'
    );
  }
  if (/tạo bù|tao_?bu|backfill/i.test(`${wt.costNote} ${wt.towingReason} ${wt.customerNote}`)) {
    if (!/rsa tạo bù/i.test(wt.customerNote || '')) {
      add(
        'WT-01',
        SEVERITY.RED,
        'RSA tạo bù nhưng ô "Khách hàng ghi chú" thiếu từ khóa "RSA tạo bù".',
        'Bổ sung đúng cụm từ "RSA tạo bù" vào ô Khách hàng ghi chú và đính kèm ảnh CSKH VF xác nhận.',
        'RSA tạo bù thì ghi rõ chữ "RSA tạo bù" vô ô Khách hàng ghi chú với kèm ảnh CSKH VinFast xác nhận nha.'
      );
    }
  }

  // WT-02: So sánh km (Google Maps vs DMS)
  const kmTolerance = Number(config?.wt?.kmTolerancePercent ?? 2);
  const kmCheck = compareKm(manualGmapsKm, wt.kmDms, kmTolerance);
  if (manualGmapsKm === null) {
    add(
      'WT-02',
      SEVERITY.YELLOW,
      `Chưa nhập km Google Maps (DMS đang khai ${wt.kmDms ?? MISSING_DATA_LABEL} km${wt.kmApp !== null ? `, App ${wt.kmApp} km` : ''}).`,
      'Bấm link Google Maps để đo quãng đường ngắn nhất 1 chiều và nhập vào ô km Google Maps.'
    );
  } else if (kmCheck.status === 'OVER_CLAIMED') {
    add(
      'WT-02',
      SEVERITY.RED,
      `Km khai DMS (${wt.kmDms} km) cao hơn Google Maps (${manualGmapsKm} km) là +${kmCheck.diffPercent.toFixed(1)}% (vượt ±${kmTolerance}%).`,
      `Sửa km tính phí thành B = ${kmCheck.recommendedB} km (không chấp nhận lý do đường sửa/đi vòng).`,
      `Đo Google Maps có ${manualGmapsKm} km mà WT đang khai ${wt.kmDms} km, sửa lại thành ${kmCheck.recommendedB} km rồi tính lại tiền cứu hộ giúp a nha (cấp 2 không duyệt lý do đi vòng đâu).`
    );
  } else if (kmCheck.status === 'UNDER_CLAIMED') {
    add(
      'WT-02',
      SEVERITY.YELLOW,
      `Km DMS (${wt.kmDms} km) thấp hơn Google Maps (${manualGmapsKm} km) ${kmCheck.diffPercent.toFixed(1)}% (chỉ cảnh báo, không chặn).`,
      'Đối chiếu biên bản giao nhận (cấp 2 vẫn duyệt theo km thực tế).'
    );
  } else if (kmCheck.status === 'OK') {
    add('WT-02', SEVERITY.GREEN, `Km hợp lệ: DMS ${wt.kmDms} km vs Google Maps ${manualGmapsKm} km (lệch ${kmCheck.diffPercent.toFixed(1)}%).`);
  }

  // WT-03: Vị trí RSA / ĐL gần nhất
  if (wt.kmApp !== null && manualGmapsKm !== null && Math.abs(wt.kmApp - manualGmapsKm) / Math.max(1, manualGmapsKm) > 0.35) {
    add(
      'WT-03',
      SEVERITY.YELLOW,
      `Km App (${wt.kmApp} km) lệch lớn so với Google Maps (${manualGmapsKm} km) – nghi sai vị trí/trùng tên xã.`,
      'Xác minh lại vị trí RSA thực tế (tránh nhầm tỉnh/xã trùng tên như Tân Quới – Vĩnh Long vs Tân Long – Đồng Tháp).'
    );
  }
  if (/đl khác gần hơn|đại lý gần hơn/i.test(`${wt.towingReason} ${wt.costNote}`) && !/\+đl gần nhất/i.test(wt.towingReason || '')) {
    add(
      'WT-03',
      SEVERITY.RED,
      'Có đại lý gần hơn nhưng ô "Nguyên nhân cứu hộ" thiếu ghi chú "+ĐL gần nhất x km".',
      'Bổ sung "+ĐL gần nhất x km" vào ô Nguyên nhân cứu hộ.',
      'Có đại lý khác gần hơn thì ghi thêm "+ĐL gần nhất x km" vô ô Nguyên nhân cứu hộ nha.'
    );
  }

  // WT-04: Phạm vi miễn phí (GSM / biển vàng) – tận dụng boolean thật isRescueBatteryDead & isRescue12VBattery
  const commercialKeywords = config?.wc?.commercialVehicleIndicators || ['gsm', 'xanh sm', 'biển vàng', 'taxi', 'doanh nghiệp'];
  const isCommercial =
    Boolean(wt.isGsm) || commercialKeywords.some((kw) => String(wt.vehicleUsageText || '').toLowerCase().includes(kw));
  const isBatteryOrJumpCause =
    Boolean(wt.isRescueBatteryDead) ||
    Boolean(wt.isRescue12VBattery) ||
    /(hết pin|het_?pin|kích bình|kich_?binh|câu bình|12v)/i.test(`${wt.towingReason} ${wt.costNote}`);
  if (isCommercial && isBatteryOrJumpCause) {
    add(
      'WT-04',
      SEVERITY.RED,
      'Xe GSM / biển vàng doanh nghiệp KHÔNG được áp dụng miễn phí kích bình 12V và kéo xe hết pin.',
      'Kiểm tra đăng ký xe (chỉ trừ xe biển trắng cho khách thuê); không duyệt miễn phí nếu là xe dịch vụ/biển vàng.',
      'Xe GSM/biển vàng doanh nghiệp không được miễn phí kéo hết pin với kích bình 12V, check lại đăng ký xe giúp a nha.'
    );
  }

  // WT-05: ODO khớp WO & không nhỏ hơn lần vào xưởng trước
  if (wt.odoWt !== null && wt.odoWo !== null && wt.odoWt !== wt.odoWo) {
    add(
      'WT-05',
      SEVERITY.RED,
      `ODO trên WT (${wt.odoWt} km) không khớp ODO trên WO (${wt.odoWo} km).`,
      `Sửa lại ODO khớp với ảnh ODO thực tế và WO (${wt.odoWo} km).`,
      `Số ODO trên WT (${wt.odoWt}) lệch với WO (${wt.odoWo}), sửa lại cho khớp ảnh ODO giúp a nha.`
    );
  }
  const activeOdo = wt.odoWt ?? wt.odoWo;
  if (activeOdo !== null && wt.previousOdo !== null && activeOdo < wt.previousOdo) {
    add(
      'WT-05',
      SEVERITY.RED,
      `ODO (${activeOdo} km) nhỏ hơn ODO lần vào xưởng trước (${wt.previousOdo} km).`,
      'Kiểm tra lại ảnh ODO (đảm bảo không chụp nhầm Trip A/B).',
      `Số ODO (${activeOdo} km) nhỏ hơn lần vào xưởng trước (${wt.previousOdo} km), check lại ảnh ODO kẻo chụp nhầm Trip A/B nha.`
    );
  }

  // WT-06 & WT-12: Thời gian tiếp cận & phụ phí D, E
  const kmForArrival = manualGmapsKm ?? wt.kmDms ?? wt.kmApp;
  const allowedMinutes = kmForArrival !== null ? calcAllowedArrivalMinutes(kmForArrival, config) : null;
  let actualMinutes = context.arrivalMinutes !== undefined && context.arrivalMinutes !== null ? Number(context.arrivalMinutes) : null;
  if (actualMinutes === null && wt.rsaCreatedAt && wt.chvArrivedAt) {
    actualMinutes = Math.round((wt.chvArrivedAt.getTime() - wt.rsaCreatedAt.getTime()) / 60000);
  }

  const rsaTimeText = formatDateTimeVi(wt.rsaCreatedAt);
  const chvTimeText = formatDateTimeVi(wt.chvArrivedAt);
  const timePairText = rsaTimeText && chvTimeText ? ` (RSA tạo ${rsaTimeText} → CHV tới ${chvTimeText})` : '';

  const claimedSurcharges = [];
  if (wt.dispatchSurcharge > 0) claimedSurcharges.push('điều phối');
  if (wt.peakHourSurcharge > 0) claimedSurcharges.push('cao điểm');
  if (wt.nightSurcharge > 0) claimedSurcharges.push('ban đêm');
  if (wt.rescueCostHoliday > 0) claimedSurcharges.push('ngày lễ');

  let arrivalPassed = true;
  if (actualMinutes === null || allowedMinutes === null) {
    add(
      'WT-06',
      SEVERITY.YELLOW,
      `Thời gian tiếp cận (giờ tạo RSA / giờ CHV tới nơi): ${MISSING_DATA_LABEL}.`,
      'Kiểm tra tay giờ tạo RSA và giờ CHV tới nơi trên ảnh sự vụ RSA App.'
    );
  } else if (actualMinutes < 0) {
    arrivalPassed = false;
    const surchargeNote = claimedSurcharges.length > 0 ? ` Đang tính phụ phí (${claimedSurcharges.join(', ')}).` : '';
    add(
      'WT-06',
      SEVERITY.YELLOW,
      `Giờ CHV tới sớm hơn giờ tạo RSA ${formatDurationVi(actualMinutes)}${timePairText} – nghi RSA tạo bù hoặc nhập ngược ngày/giờ trên DMS.${surchargeNote}`,
      'Đối chiếu ảnh sự vụ RSA App; nếu là RSA tạo bù cần ghi "RSA tạo bù" + ảnh CSKH VF xác nhận.'
    );
  } else if (actualMinutes > allowedMinutes) {
    const hasDelayProof = Boolean(context.hasCustomerDelayProof);
    if (!hasDelayProof) {
      arrivalPassed = false;
      const isAbnormalGap = actualMinutes >= 1440;
      const durText = formatDurationVi(actualMinutes);

      if (claimedSurcharges.length > 0) {
        add(
          'WT-06',
          SEVERITY.RED,
          `CHV tới nơi sau ${durText} > ${allowedMinutes} phút cho phép (quãng ${kmForArrival} km)${timePairText} nhưng vẫn tính phụ phí (${claimedSurcharges.join(', ')})${isAbnormalGap ? ' – chênh lệch ≥ 24h, nghi nhập nhầm ngày/giờ trên DMS' : ''}.`,
          isAbnormalGap
            ? `Kiểm tra lại ngày/giờ tạo RSA & CHV tới trên DMS; nếu thực tế trễ giờ thì bỏ toàn bộ phụ phí (${claimedSurcharges.join(', ')}) hoặc bổ sung bằng chứng khách đồng ý lùi giờ.`
            : `Bỏ toàn bộ phụ phí (${claimedSurcharges.join(', ')}) (D = 1, E = 1), hoặc bổ sung bằng chứng khách đồng ý lùi giờ.`,
          isAbnormalGap
            ? `Giờ tạo RSA với giờ CHV tới đang lệch tận ${durText} mà còn tính phụ phí ${claimedSurcharges.join(', ')}, check lại xem có nhập nhầm ngày không nha, còn nếu tới trễ thật thì bỏ phụ phí ra giúp a.`
            : `CHV tới trễ ${actualMinutes} phút (quy định ${allowedMinutes} phút) mà vẫn tính phụ phí ${claimedSurcharges.join(', ')}, bỏ phụ phí ra giúp a nha (nếu khách hẹn lùi giờ thì chụp tin nhắn đính kèm lên).`
        );
      } else if (isAbnormalGap) {
        add(
          'WT-06',
          SEVERITY.YELLOW,
          `Thời gian tiếp cận trên DMS lệch bất thường: ${durText}${timePairText}. Đề xuất hiện KHÔNG tính phụ phí nào – nghi nhập nhầm ngày/giờ trên DMS hoặc RSA tạo bù.`,
          'Đối chiếu giờ tạo RSA & giờ CHV tới trên ảnh RSA App (nếu DMS nhập nhầm ngày/giờ thì chỉnh lại cho khớp).'
        );
      } else {
        add(
          'WT-06',
          SEVERITY.GREEN,
          `CHV tới nơi sau ${durText} > ${allowedMinutes} phút cho phép${timePairText}, nhưng đề xuất đã KHÔNG tính phụ phí nào (D = 1, E = 1) → hợp lệ.`
        );
      }
    } else {
      add('WT-06', SEVERITY.GREEN, `Khách hẹn lùi giờ có bằng chứng (${actualMinutes}p vs ${allowedMinutes}p)${timePairText}.`);
    }
  } else {
    add('WT-06', SEVERITY.GREEN, `Đạt thời gian tiếp cận (${actualMinutes}/${allowedMinutes} phút)${timePairText}.`);
  }

  // WT-07: Công thức CPCH
  const timeInfo = context.overrideD
    ? { D: Number(context.overrideD), label: 'Tùy chỉnh' }
    : determineTimeMultiplier(wt.rsaCreatedAt || wt.chvArrivedAt, config);
  const requestedE = context.overrideE !== undefined ? Number(context.overrideE) : Number(config?.wt?.multipliers?.dispatch ?? 1.15);

  const kmForCost = manualGmapsKm ?? wt.kmDms;
  const cpchResult =
    kmForCost !== null
      ? calcCpch(
          {
            km: kmForCost,
            a1: context.a1,
            pullFee: wt.pullFee,
            craneFee: wt.craneFee,
            rollerCount: wt.rollerCount,
            tollFee: wt.tollFee,
            D: timeInfo.D,
            E: requestedE,
            arrivalPassed,
          },
          config
        )
      : { cpch: null, missingA1: false };

  if (wt.pullFee > Number(config?.wt?.pricing?.maxPullFeeVnd ?? 1000000)) {
    add('WT-07', SEVERITY.RED, `Phí kéo xe (${wt.pullFee.toLocaleString('vi-VN')}đ) vượt mức tối đa 1.000.000đ.`, 'Giảm phí kéo xe ≤ 1.000.000đ.', 'Phí kéo xe đang quá mức tối đa 1 triệu, chỉnh lại ≤ 1 triệu giúp a nha.');
  }
  if (wt.craneFee > Number(config?.wt?.pricing?.maxCraneFeeVnd ?? 3000000)) {
    add('WT-07', SEVERITY.RED, `Phí cẩu xe (${wt.craneFee.toLocaleString('vi-VN')}đ) vượt mức tối đa 3.000.000đ.`, 'Giảm phí cẩu xe ≤ 3.000.000đ.', 'Phí cẩu xe đang quá mức tối đa 3 triệu, chỉnh lại ≤ 3 triệu giúp a nha.');
  }

  if (cpchResult.missingA1) {
    add(
      'WT-07',
      SEVERITY.YELLOW,
      `Quãng đường B = ${cpchResult.B} km (> 10 km) nhưng chưa cấu hình đơn giá A1 trong rules.json / tab Cấu hình.`,
      'Nhập đơn giá A1 (đ/km từ km thứ 11) ở tab Cấu hình để app tự tính lại CPCH.'
    );
  } else if (cpchResult.cpch !== null && wt.totalAmount !== null) {
    const costTolerance = Number(config?.wt?.costDiffToleranceVnd ?? 1000);
    const diff = Math.abs(wt.totalAmount - cpchResult.cpch);
    if (diff > costTolerance) {
      add(
        'WT-07',
        SEVERITY.RED,
        `Số tiền XDV đề xuất (${wt.totalAmount.toLocaleString('vi-VN')}đ) lệch ${diff.toLocaleString('vi-VN')}đ so với CPCH tính đúng (${cpchResult.cpch.toLocaleString('vi-VN')}đ trước VAT).`,
        `Sửa lại tổng CPCH trước VAT thành ${cpchResult.cpch.toLocaleString('vi-VN')}đ (${cpchResult.noteFormula}).`,
        `Tiền cứu hộ trước VAT đang khai ${wt.totalAmount.toLocaleString('vi-VN')}đ, tính đúng là ${cpchResult.cpch.toLocaleString('vi-VN')}đ (${cpchResult.noteFormula}), sửa lại giúp a nha.`
      );
    }
  }

  // WT-08: Ghi chú CPCH & nhập đúng ô
  if (!wt.costNote) {
    add(
      'WT-08',
      SEVERITY.YELLOW,
      'Ô ghi chú đại lý (dealerNote) đang trống – kiểm tra xem đã ghi công thức CPCH theo mẫu chuẩn chưa.',
      `Mẫu chuẩn: ${cpchResult.noteFormula || 'CPCH = 850k (10km đầu) + ...'}.`
    );
  }
  if (/con lăn/i.test(wt.costNote) && wt.rollerCount === 0 && wt.rollerFee === 0) {
    add(
      'WT-08',
      SEVERITY.RED,
      'Ghi chú có nhắc con lăn nhưng ô chi phí con lăn đang bằng 0 (nghi nhập sai ô như ca WT-26-09-0013).',
      'Kiểm tra và nhập chi phí con lăn (100.000đ/cái) vào đúng ô Con lăn.',
      'Tiền con lăn (100k/cái) đang nhập sai ô, nhập lại vô đúng ô Con lăn giúp a nha.'
    );
  }

  // WT-09: Chi phí phát sinh không hợp lệ (câu bình)
  const disallowedKeywords = config?.wt?.pricing?.disallowedExtraCostKeywords || ['câu bình'];
  if (wt.batteryJumpFee > 0 || disallowedKeywords.some((kw) => `${wt.costNote} ${wt.towingReason}`.toLowerCase().includes(kw))) {
    add(
      'WT-09',
      SEVERITY.RED,
      'Có khoản chi phí câu bình (không nằm trong danh mục được phép, dễ bị cấp 2 từ chối như ca WT-26-08-0002).',
      'Loại bỏ chi phí câu bình khỏi đề xuất WT.',
      'Bỏ khoản câu bình ra giúp a nha, khoản này cấp 2 không duyệt đâu.'
    );
  }

  // WT-10 & WT-11: Kiểm tra tự động từng ô docType thật của VinFast DMS + checklist 9 mục ảnh/video
  const attachments = wt.attachments || [];
  const fileCount = attachments.length;
  const checkedPhotoIds = Array.isArray(context.checkedPhotoIds) ? context.checkedPhotoIds : [];
  if (fileCount === 0) {
    add(
      'WT-10',
      SEVERITY.RED,
      'Không đọc được file ảnh/video đính kèm nào trên WT (cần đủ 9 mục bắt buộc).',
      'Bổ sung đủ 9 mục ảnh/video và biên bản giao nhận đủ 3 chữ ký (KH – XDV – ĐV cứu hộ).',
      'Chưa thấy up ảnh/video cứu hộ với biên bản giao nhận đủ 3 chữ ký, up bổ sung lên giúp a nha.'
    );
  } else {
    const presentDocTypes = new Set(attachments.map((a) => a.docType).filter(Boolean));
    if (presentDocTypes.size > 0) {
      const coreSlots = [
        ['vehicleRegistrationImages', 'Giấy tờ / Đăng ký xe'],
        ['odoImages', 'Ảnh ODO'],
        ['faultConditionImages', 'Ảnh/video hiện trạng lỗi'],
        ['rescueSceneImages', 'Ảnh/video thực hiện cứu hộ'],
        ['vehicleAtWorkshopImages', 'Ảnh xe về tới xưởng (nhận diện XDV)'],
        ['handoverReportImages', 'Biên bản giao nhận (đủ 3 chữ ký)'],
      ];
      const missingSlots = coreSlots.filter(([k]) => !presentDocTypes.has(k)).map(([, label]) => label);
      if (missingSlots.length > 0) {
        add(
          'WT-10',
          SEVERITY.RED,
          `Thiếu ảnh/video ở ${missingSlots.length} mục bắt buộc trên DMS: ${missingSlots.join(', ')}.`,
          `Bổ sung ảnh/video cho các mục còn thiếu: ${missingSlots.join(', ')}.`,
          `Còn thiếu: ${missingSlots.join(', ')}, up bổ sung lên giúp a nha.`
        );
      }
    }
    if (checkedPhotoIds.length < 9) {
      add(
        'WT-10',
        SEVERITY.YELLOW,
        `Đọc được ${fileCount} file đính kèm (đã tick ${checkedPhotoIds.length}/9 mục ảnh/video bắt buộc & 3 chữ ký biên bản giao nhận).`,
        'Mở xem ảnh xác nhận rõ nét, đúng ODO (không phải Trip), biên bản đủ 3 chữ ký (KH – XDV – ĐV cứu hộ).'
      );
    }
  }

  const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
  const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
  const verdict = hasRed ? VERDICT.NOT_OK : hasYellow ? VERDICT.NEED_PHOTO : VERDICT.OK;

  return {
    entityType: 'WT',
    code: wt.code,
    workOrderNumber: wt.workOrderNumber,
    licensePlate: wt.licensePlate,
    vin: wt.vin,
    cvdvFullName: wt.cvdvFullName,
    proposedAmount: wt.totalAmount,
    expectedAmount: cpchResult.cpch,
    cpchResult,
    kmCheck,
    allowedMinutes,
    actualMinutes,
    arrivalPassed,
    gmapsUrl,
    manualGmapsKm,
    deadline: null,
    verdict,
    findings,
    record: wt,
  };
}

// === src/tier2-memory.js ===
/**
 * Module "🧠 Tự soi giống Cấp 2 trả về & Sổ tay ghi nhớ" (Tier-2 Return Memory & Reminder Engine)
 *
 * Chức năng:
 * 1. Trích xuất toàn bộ lượt Cấp 2 / HO / BHTC / Hậu kiểm trả về hoặc khóa từ WC (approvalHistory) & WT (approvalDetails).
 * 2. Tự động rút kinh nghiệm (Auto-Learn) từ lịch sử cấp 2 trả về (chạy ngầm luôn khi quét chờ cấp 1 hoặc khi bấm quét thủ công).
 * 3. Chỉ nhắc KHI hồ sơ đang chờ cấp 1 THẬT SỰ có dấu hiệu sai / rủi ro giống các lần bị Cấp 2 trả về (không spam nhắc chung chung).
 * 4. Ngôn ngữ nhắc tự nhiên, gần gũi, nối thẳng vào bảng WC/WT, tin nhắn Zalo nhắc CVDV và prompt AI soi ảnh Gemini.
 */

// Các từ khóa quá chung chung không dùng một mình để tự kích hoạt cảnh báo (tránh báo oan trên hồ sơ sạch)
const GENERIC_STOP_KEYWORDS = new Set([
  'ảnh', 'video', 'file', 'km', 'hồ sơ', 'xe', 'lỗi', 'dtr', 'bckt', 'wc', 'wt', 'wo',
]);

/**
 * Bộ bài học kinh nghiệm thực tế S42001 đã bị cấp 2 trả về (khởi tạo mặc định).
 * Không bật alwaysRemind tràn lan – chỉ tự kích hoạt khi hồ sơ đang chờ cấp 1 có dấu hiệu sai tương tự.
 */
function createDefaultSeededMemories() {
  return [
    {
      id: 'seed_wc_campaign_cang_i',
      source: 'seed',
      entityType: 'WC',
      title: 'Sai loại hình bảo hành (như vụ càng chữ I)',
      triggerRuleIds: ['WC-03'],
      keywords: ['càng chữ i', 'cang chu i', 'chiến dịch cải tiến', 'fam'],
      alwaysRemind: false,
      reminderText: 'Xe thuộc chiến dịch (như mấy ca càng chữ I đợt trước) phải chọn loại hình Chiến dịch với làm BCKT theo bản tin nha, để bảo hành khác là bị cấp 2 hậu kiểm trả về kẹt bảng kê đó.',
      severity: 'yellow',
      enabled: true,
      hitCount: 3,
      examples: ['WC-S42001-26-11-17-39-0001', 'WC-S42001-26-11-14-48-0001', 'WC-S42001-26-11-14-07-0001'],
      cvdvs: [],
      sampleComments: ['BHTC: sai loại hình bảo hành'],
      ruleId: 'WC-03',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'seed_wc_dtc_time_of_fault',
      source: 'seed',
      entityType: 'WC',
      title: 'Thiếu báo cáo DTC tại thời điểm lỗi',
      triggerRuleIds: ['WC-07'],
      keywords: ['thiếu báo cáo dtc', 'chưa có dtc'],
      alwaysRemind: false,
      reminderText: 'Lỗi có mã DTC nhớ đính kèm file đọc lỗi DTC lúc chưa xóa lỗi (thấy rõ VIN với ngày giờ) nha, đợt trước bị cấp 2 trả về lỗi này rồi.',
      severity: 'yellow',
      enabled: true,
      hitCount: 1,
      examples: ['WC-S42001-26-27-26-0001'],
      cvdvs: [],
      sampleComments: ['Bổ sung DTC thời điểm lỗi'],
      ruleId: 'WC-07',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'seed_wt_late_no_surcharge',
      source: 'seed',
      entityType: 'WT',
      title: 'CHV tới trễ nhưng vẫn tính phụ phí',
      triggerRuleIds: ['WT-06'],
      keywords: ['hẹn lùi giờ', 'lùi giờ', 'khách hẹn'],
      alwaysRemind: false,
      reminderText: 'Ca nào CHV tới trễ giờ quy định thì bỏ hết phụ phí (điều phối, cao điểm, đêm, lễ) nha, trừ khi có ảnh tin nhắn/ghi âm khách đồng ý lùi giờ – lỗi này S42001 từng bị cấp 2 trả về khóa tới 9 ca rồi.',
      severity: 'yellow',
      enabled: true,
      hitCount: 9,
      examples: ['WT-26-10-0022', 'WT-26-10-0036', 'WT-26-09-0040', 'WT-26-09-0035'],
      cvdvs: [],
      sampleComments: ['Không đạt thời gian tiếp cận nhưng vẫn tính phụ phí điều phối / cao điểm / đêm'],
      ruleId: 'WT-06',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'seed_wt_km_gmaps_shortest',
      source: 'seed',
      entityType: 'WT',
      title: 'Khai km cao hơn Google Maps / nhầm địa chỉ xã',
      triggerRuleIds: ['WT-02', 'WT-03', 'WT-07'],
      keywords: ['đi vòng', 'đường sửa', 'sửa đường', 'cầu hư', 'lộ hư', 'tân quới', 'tân long'],
      alwaysRemind: false,
      reminderText: 'Đo lại Google Maps tuyến ngắn nhất 1 chiều rồi chốt đúng số km nha, cấp 2 không chấp nhận lý do đi vòng/đường sửa đâu (kiểm tra luôn địa chỉ kẻo nhầm xã trùng tên như Tân Quới Vĩnh Long với Tân Long Đồng Tháp).',
      severity: 'yellow',
      enabled: true,
      hitCount: 6,
      examples: ['WT-26-10-0031', 'WT-26-09-0039', 'WT-26-09-0049', 'WT-26-11-0007'],
      cvdvs: [],
      sampleComments: ['Tính sai tiền phần km thứ 11 trở đi / khai km cao hơn thực tế'],
      ruleId: 'WT-02 / WT-07',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'seed_wt_roller_jump_odo',
      source: 'seed',
      entityType: 'WT',
      title: 'Con lăn nhập sai ô / tính phí câu bình / ảnh ODO không đạt',
      triggerRuleIds: ['WT-05', 'WT-08', 'WT-09'],
      keywords: ['con lăn', 'câu bình', 'kích bình'],
      alwaysRemind: false,
      reminderText: 'Con lăn (100k/cái) nhớ nhập đúng ô Con lăn có ảnh kèm theo, bỏ khoản câu bình ra nha (cấp 2 từ chối đó), với soi kỹ ảnh ODO kẻo chụp nhầm Trip A/B.',
      severity: 'yellow',
      enabled: true,
      hitCount: 4,
      examples: ['WT-26-09-0013', 'WT-26-08-0002', 'WT-26-12-0001', 'WT-26-11-0040'],
      cvdvs: [],
      sampleComments: ['Chi phí con lăn nhập sai ô', 'Bị từ chối chi phí câu bình', 'Ảnh ODO không đạt'],
      ruleId: 'WT-05 / WT-08 / WT-09',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];
}

/**
 * Kiểm tra 1 bản ghi danh sách WC thô từ DMS có dấu hiệu từng bị Cấp 2 trả về / hậu kiểm / khóa không.
 */
function isWcTier2Candidate(raw, cutoffDate = null) {
  if (!raw || typeof raw !== 'object') return false;
  if (cutoffDate) {
    const dtStr = raw.updatedAt || raw.submitedAt || raw.submittedAt || raw.createdAt || raw.claimDate;
    if (dtStr) {
      const dt = new Date(dtStr);
      if (!Number.isNaN(dt.getTime()) && dt < cutoffDate) return false;
    }
  }
  const status = String(raw.status || raw.claimStatus || raw.approvalStatus || '').toUpperCase();
  if (/(LEVEL_?2_RETURN|LEVEL_?2_REJECT|REJECT|RETURN|DECLIN|LOCK|CANCEL|TRẢ VỀ|TỪ CHỐI|KHÓA)/i.test(status)) {
    return true;
  }
  if (Number(raw.isResubmissionLocked || 0) > 0 || raw.isResubmissionLocked === true) return true;
  if (Number(raw.isAudit || 0) > 0 || raw.isAudit === true) return true;
  if (raw.reason && String(raw.reason).trim()) return true;
  if (Number(raw.approvalSequence || 0) >= 2 && status !== 'APPROVED') return true;
  return false;
}

/**
 * Kiểm tra 1 bản ghi danh sách WT thô từ DMS có dấu hiệu từng bị Cấp 2 trả về / khóa không.
 */
function isWtTier2Candidate(raw, cutoffDate = null) {
  if (!raw || typeof raw !== 'object') return false;
  if (cutoffDate) {
    const dtStr = raw.updatedAt || raw.submitAt || raw.submittedAt || raw.createdAt;
    if (dtStr) {
      const dt = new Date(dtStr);
      if (!Number.isNaN(dt.getTime()) && dt < cutoffDate) return false;
    }
  }
  const status = String(raw.status || raw.towingStatus || raw.approvalStatus || '').toUpperCase();
  if (status === 'LEVEL_2_RETURNED') return true;
  if (Number(raw.level2ReturnCount || 0) > 0) return true;
  if (Boolean(raw.isSubmissionLocked)) return true;
  if (/(LEVEL_?2|REJECT|LOCK|TRẢ VỀ|TỪ CHỐI|KHÓA)/i.test(status)) return true;
  return false;
}

/**
 * Kiểm tra 1 mục trong lịch sử duyệt (WC approvalHistory hoặc WT approvalDetails) có phải là lượt Cấp 2 trả về / từ chối / hậu kiểm không.
 */
function isTier2RejectionHistoryItem(h, rec = {}) {
  if (!h || typeof h !== 'object') return false;

  const levelStr = String(h.level ?? '').toLowerCase();
  const actorStr = String(h.actor ?? '').toLowerCase();
  const actionStr = String(h.action ?? '').toLowerCase();
  const statusStr = String(h.status ?? '').toLowerCase();
  const prevStatusStr = String(h.previousStatus ?? '').toLowerCase();
  const commentStr = String(h.comment ?? '').toLowerCase();
  const recStatusStr = String(rec.status ?? '').toLowerCase();

  if (/level_?2_(return|reject)|tier_?2_(return|reject)|audit_(return|reject)/i.test(`${actionStr} ${statusStr}`)) {
    return true;
  }

  const isRejectAction = /(reject|return|declin|lock|cancel|trả về|từ chối|khóa|hậu kiểm)/i.test(
    `${actionStr} ${statusStr}`
  );
  if (!isRejectAction) return false;

  const isExplicitLevel1 =
    (/level_?1_return/i.test(`${actionStr} ${statusStr}`) || levelStr === '1') &&
    !/(bhtc|hậu kiểm|hau_?kiem|vinfast|vf\b|ho\b|cấp 2)/i.test(`${actorStr} ${commentStr}`);
  if (isExplicitLevel1) return false;

  const isLevel2Context =
    /^(2|3|l2|tier_?2|level_?2)$/i.test(levelStr.trim()) ||
    /pending_level_2|level_?2/i.test(prevStatusStr) ||
    /(2|l2|tier_?2|level_?2|vf|vinfast|bhtc|hậu kiểm|hau_?kiem|\bho\b|cấp 2|cap_?2)/i.test(
      `${levelStr} ${actorStr} ${commentStr} ${statusStr}`
    ) ||
    Boolean(rec.isAudit) ||
    Boolean(rec.isResubmissionLocked) ||
    Boolean(rec.isSubmissionLocked) ||
    /locked|khóa/i.test(recStatusStr);

  return isLevel2Context;
}

/**
 * Tìm nhóm lỗi tương ứng theo bộ từ khóa trong config.tier2Lessons.keywordGroups.
 */
function matchTier2KeywordGroup(comment, config = {}) {
  const keywordGroups = config?.tier2Lessons?.keywordGroups || [];
  const lower = String(comment || '').toLowerCase();
  for (const grp of keywordGroups) {
    if ((grp.keywords || []).some((kw) => lower.includes(String(kw).toLowerCase()))) {
      return grp;
    }
  }
  return null;
}

/**
 * Gợi ý từ khóa đặc thù (lọc bỏ từ quá chung chung) từ comment cấp 2 + tên phụ tùng/nguyên nhân cứu hộ.
 */
function suggestKeywordsFromEvent(ev, matchedGroup = null) {
  const kws = new Set();
  const addSafe = (raw) => {
    const k = String(raw || '').trim().toLowerCase();
    if (k.length >= 3 && !GENERIC_STOP_KEYWORDS.has(k)) kws.add(k);
  };

  if (matchedGroup && Array.isArray(matchedGroup.keywords)) {
    for (const k of matchedGroup.keywords.slice(0, 6)) addSafe(k);
  }
  const partOrCause = String(ev.contextHint || '').trim();
  if (partOrCause && partOrCause.length >= 3 && partOrCause.length <= 45) {
    addSafe(partOrCause);
  }
  const domainHints = [
    'càng chữ i', 'dtc', 'trip', 'con lăn', 'câu bình', 'kích bình', 'chiến dịch', 'fam',
    'phụ phí', 'điều phối', 'cao điểm', 'ban đêm', 'ngày lễ', 'biên bản', 'chữ ký', 'quyết toán',
    'google maps', 'biển vàng', 'gsm', 'đăng ký xe', 'serial', 'qr',
    'giờ công', 'stp', 'ccc', 'quá hạn', 'hết hạn', 'tạo bù', 'lùi giờ', 'đi vòng', 'đường sửa', '12v',
  ];
  const lowerComment = String(ev.comment || '').toLowerCase();
  for (const h of domainHints) {
    if (lowerComment.includes(h)) addSafe(h);
  }
  return Array.from(kws).slice(0, 8);
}

function parseRuleIds(ruleIdStr) {
  return String(ruleIdStr || '')
    .toUpperCase()
    .match(/\b(?:WC|WT)-\d{2}\b/g) || [];
}

/**
 * Quét & trích xuất toàn bộ các ca bị Cấp 2 trả về / từ chối / hậu kiểm / khóa
 * từ danh sách WC + WT đã chuẩn hóa.
 */
function extractTier2ReturnEvents(normalizedRecords, config = {}) {
  const events = [];
  const bucketMap = new Map();
  const unmatchedNewErrors = [];

  for (const rec of normalizedRecords || []) {
    if (!rec) continue;
    const history = Array.isArray(rec.approvalHistory) ? rec.approvalHistory : [];
    const matchedHistory = history.filter((h) => isTier2RejectionHistoryItem(h, rec));

    if (matchedHistory.length === 0) {
      const statusUpper = String(rec.status || '').toUpperCase();
      const raw = rec.raw || {};
      const l2ReturnCount = Number(raw.level2ReturnCount || 0);
      const hasFallbackSignal =
        statusUpper === 'LEVEL_2_RETURNED' ||
        l2ReturnCount > 0 ||
        Boolean(rec.isAudit) ||
        Boolean(rec.isResubmissionLocked) ||
        Boolean(rec.isSubmissionLocked) ||
        /locked|khóa/i.test(statusUpper);

      if (hasFallbackSignal) {
        const fallbackComment =
          String(
            raw.reason ||
              raw.cancellationReason ||
              raw.dealerResponseToVf ||
              (rec.isAudit ? 'Hồ sơ bị hậu kiểm (BHTC / Audit) – mở DMS xem chi tiết comment' : '') ||
              (l2ReturnCount > 0 ? `Đã từng bị cấp 2 trả về ${l2ReturnCount} lần (kiểm tra comment trên DMS)` : '') ||
              'Đề xuất bị cấp 2 trả về / khóa (chưa đọc được comment gốc)'
          ).trim();
        matchedHistory.push({
          actor: 'VinFast Cấp 2 / Hệ thống',
          level: 2,
          action: statusUpper || 'LEVEL_2_RETURNED',
          comment: fallbackComment,
          timestamp: rec.returnedAt || rec.submittedAt || (raw.updatedAt ? new Date(raw.updatedAt) : null),
        });
      }
    }

    const contextHint =
      rec.entityType === 'WC'
        ? rec.mainPartCode || rec.claimType || ''
        : rec.towingReason || rec.solutionRescue || '';

    for (const ev of matchedHistory) {
      const comment = String(ev.comment || '').trim() || '(Không có comment)';
      const matchedGroup = matchTier2KeywordGroup(comment, config);
      const groupName = matchedGroup ? matchedGroup.group : '⚠️ Lỗi mới – cần bổ sung rule';
      const ruleId = matchedGroup ? matchedGroup.ruleId : 'CHƯA CÓ RULE – cần lưu ghi nhớ';
      const isNewRuleNeeded = !matchedGroup;

      const eventObj = {
        id: `${rec.code}_${ev.timestamp ? new Date(ev.timestamp).getTime() : events.length}`,
        entityType: rec.entityType,
        code: rec.code,
        workOrderNumber: rec.workOrderNumber || '',
        licensePlate: rec.licensePlate || '',
        vin: rec.vin || '',
        cvdvFullName: rec.cvdvFullName || '',
        actor: ev.actor || 'Cấp 2 (VinFast)',
        action: ev.action || 'LEVEL_2_RETURNED',
        comment,
        timestamp: ev.timestamp ? new Date(ev.timestamp).toISOString() : null,
        group: groupName,
        ruleId,
        triggerRuleIds: parseRuleIds(ruleId),
        isNewRuleNeeded,
        contextHint,
        suggestedKeywords: suggestKeywordsFromEvent({ comment, contextHint }, matchedGroup),
      };
      events.push(eventObj);

      if (isNewRuleNeeded) {
        unmatchedNewErrors.push({
          code: rec.code,
          type: rec.entityType,
          cvdvFullName: rec.cvdvFullName,
          comment,
        });
      }

      if (!bucketMap.has(groupName)) {
        bucketMap.set(groupName, {
          group: groupName,
          ruleId,
          count: 0,
          examples: [],
          cvdvs: new Set(),
          rawComments: [],
          isNewRuleNeeded,
        });
      }
      const entry = bucketMap.get(groupName);
      entry.count += 1;
      if (entry.examples.length < 6 && !entry.examples.includes(rec.code)) entry.examples.push(rec.code);
      if (rec.cvdvFullName) entry.cvdvs.add(rec.cvdvFullName);
      if (entry.rawComments.length < 6 && !entry.rawComments.includes(comment)) entry.rawComments.push(comment);
    }
  }

  events.sort((a, b) => {
    const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return tb - ta;
  });

  const rows = Array.from(bucketMap.values())
    .map((e) => ({
      group: e.group,
      count: e.count,
      examples: e.examples,
      cvdvs: Array.from(e.cvdvs),
      rawComments: e.rawComments,
      ruleId: e.ruleId,
      isNewRuleNeeded: e.isNewRuleNeeded,
    }))
    .sort((a, b) => Number(b.isNewRuleNeeded) - Number(a.isNewRuleNeeded) || b.count - a.count);

  return {
    scannedAt: new Date().toISOString(),
    totalRejectEvents: events.length,
    events,
    rows,
    unmatchedNewErrors,
  };
}

function slugifyMemoryKey(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
}

/**
 * Tự động rút kinh nghiệm từ danh sách lượt cấp 2 trả về và gộp vào Sổ tay ghi nhớ hiện có.
 * - Không bật alwaysRemind tràn lan cho bài học tự học (chỉ nhắc khi thật sự khớp lỗi/phụ tùng/nguyên nhân).
 * - Không ghi đè ghi nhớ thủ công hoặc trạng thái bật/tắt người dùng đã chọn.
 */
function learnMemoriesFromTier2Events(events, existingMemories = [], config = {}) {
  const list = Array.isArray(existingMemories) ? existingMemories.map((m) => ({ ...m })) : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  let addedCount = 0;
  let updatedCount = 0;

  const grouped = new Map();
  for (const ev of events || []) {
    const keyBase = ev.isNewRuleNeeded
      ? `auto_new_${ev.entityType}_${slugifyMemoryKey(ev.comment.slice(0, 48))}`
      : `auto_grp_${ev.entityType}_${slugifyMemoryKey(ev.group)}`;

    if (!grouped.has(keyBase)) {
      grouped.set(keyBase, {
        id: keyBase,
        entityType: ev.entityType || 'BOTH',
        title: ev.isNewRuleNeeded
          ? `${ev.comment.slice(0, 72)}${ev.comment.length > 72 ? '…' : ''}`
          : ev.group,
        ruleId: ev.ruleId || 'MEM-C2',
        triggerRuleIds: new Set(ev.triggerRuleIds || parseRuleIds(ev.ruleId)),
        isNewRuleNeeded: Boolean(ev.isNewRuleNeeded),
        keywords: new Set(ev.suggestedKeywords || []),
        examples: new Set(),
        cvdvs: new Set(),
        sampleComments: new Set(),
        count: 0,
      });
    }
    const g = grouped.get(keyBase);
    g.count += 1;
    if (ev.code) g.examples.add(ev.code);
    if (ev.cvdvFullName) g.cvdvs.add(ev.cvdvFullName);
    if (ev.comment) g.sampleComments.add(ev.comment);
    for (const kw of ev.suggestedKeywords || []) g.keywords.add(kw);
    for (const rId of ev.triggerRuleIds || parseRuleIds(ev.ruleId)) g.triggerRuleIds.add(rId);
  }

  const nowIso = new Date().toISOString();

  for (const g of grouped.values()) {
    const examples = Array.from(g.examples).slice(0, 6);
    const cvdvs = Array.from(g.cvdvs).slice(0, 8);
    const sampleComments = Array.from(g.sampleComments).slice(0, 4);
    const keywords = Array.from(g.keywords).slice(0, 8);
    const triggerRuleIds = Array.from(g.triggerRuleIds);

    if (byId.has(g.id)) {
      const existing = byId.get(g.id);
      existing.hitCount = Math.max(Number(existing.hitCount || 0), g.count);
      existing.examples = Array.from(new Set([...(existing.examples || []), ...examples])).slice(0, 6);
      existing.cvdvs = Array.from(new Set([...(existing.cvdvs || []), ...cvdvs])).slice(0, 8);
      existing.sampleComments = Array.from(new Set([...(existing.sampleComments || []), ...sampleComments])).slice(0, 4);
      existing.triggerRuleIds = Array.from(new Set([...(existing.triggerRuleIds || []), ...triggerRuleIds]));
      if (!existing.keywords || existing.keywords.length === 0) {
        existing.keywords = keywords;
      }
      existing.updatedAt = nowIso;
      updatedCount += 1;
    } else {
      const firstComment = sampleComments[0] || g.title;
      const firstEx = examples[0] ? ` (như ca ${examples[0]})` : '';
      const reminderText = `Đợt trước bị cấp 2 trả về lỗi này${firstEx}: "${firstComment}", check sửa kỹ lại giúp a để khỏi rớt cấp 2 nha.`;

      const mem = {
        id: g.id,
        source: 'auto',
        entityType: g.entityType,
        title: g.title,
        triggerRuleIds,
        keywords,
        alwaysRemind: false,
        reminderText,
        severity: 'yellow',
        enabled: true,
        hitCount: g.count,
        examples,
        cvdvs,
        sampleComments,
        ruleId: g.ruleId,
        updatedAt: nowIso,
      };
      list.unshift(mem);
      byId.set(mem.id, mem);
      addedCount += 1;
    }
  }

  return {
    memories: list,
    addedCount,
    updatedCount,
  };
}

/**
 * Tạo 1 mục ghi nhớ thủ công hoặc ghim từ 1 ca cấp 2 trả về cụ thể.
 */
function createMemoryFromEvent(ev, overrides = {}) {
  const id = overrides.id || `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const keywords = Array.isArray(overrides.keywords)
    ? overrides.keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
    : ev?.suggestedKeywords || [];
  const comment = String(ev?.comment || '').trim();
  const title =
    String(overrides.title || '').trim() ||
    (ev?.group && !ev.isNewRuleNeeded ? ev.group : comment.slice(0, 75) || 'Bài học cấp 2 mới');
  const reminderText =
    String(overrides.reminderText || '').trim() ||
    (comment ? `Lỗi này giống ca ${ev?.code || 'đợt trước'} bị cấp 2 trả về ("${comment}"), check kỹ lại giúp a nha.` : title);

  return {
    id,
    source: 'manual',
    entityType: overrides.entityType || ev?.entityType || 'BOTH',
    title,
    triggerRuleIds: Array.isArray(overrides.triggerRuleIds)
      ? overrides.triggerRuleIds
      : ev?.triggerRuleIds || parseRuleIds(ev?.ruleId),
    keywords,
    alwaysRemind: overrides.alwaysRemind !== undefined ? Boolean(overrides.alwaysRemind) : false,
    reminderText,
    severity: overrides.severity === 'red' ? 'red' : 'yellow',
    enabled: true,
    hitCount: Number(overrides.hitCount || 1),
    examples: ev?.code ? [ev.code] : [],
    cvdvs: ev?.cvdvFullName ? [ev.cvdvFullName] : [],
    sampleComments: comment ? [comment] : [],
    ruleId: ev?.ruleId || 'MEM-C2',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Gom văn bản nội dung thật của hồ sơ (phụ tùng, công việc, yêu cầu KH, nguyên nhân cứu hộ, ghi chú)
 * để so khớp chính xác với các lỗi từng bị cấp 2 trả về.
 */
function buildClaimContentText(evalResult) {
  const rec = evalResult?.record || {};
  const parts = [
    rec.claimType,
    rec.warrantyType,
    rec.requestType,
    rec.famNo,
    rec.mainPartCode,
    rec.mainLaborCode,
    rec.cccCode,
    rec.customerRequest,
    rec.towingReason,
    rec.costNote,
    rec.customerNote,
    rec.solutionRescue,
    rec.locationAddress,
    rec.vehicleUsageText,
    rec.isRescueBatteryDead ? 'hết pin' : '',
    rec.isRescue12VBattery ? 'kích bình 12v' : '',
    ...(Array.isArray(rec.dtcCodes) ? rec.dtcCodes : []),
    ...(Array.isArray(rec.partLineItems) ? rec.partLineItems.map((p) => `${p.partCode || ''} ${p.partName || ''}`) : []),
    ...(Array.isArray(rec.workOrderLineItems) ? rec.workOrderLineItems.map((l) => `${l.laborCode || ''} ${l.laborName || ''}`) : []),
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

/**
 * Soi thông minh: CHỈ khớp khi hồ sơ đang chờ cấp 1 THẬT SỰ có dấu hiệu sai / rủi ro giống các lần bị Cấp 2 trả về:
 * 1. Đang bị lỗi (RED/YELLOW) trùng đúng rule mà cấp 2 từng trả về (VD: WC-03, WC-07, WT-02, WT-06, WT-08, WT-09).
 * 2. Hoặc khớp từ khóa đặc thù trên nội dung hồ sơ (VD: càng chữ I, câu bình, con lăn, đi vòng, đường sửa, tên phụ tùng từng rớt cấp 2).
 * 3. Hoặc người duyệt chủ động tick "Luôn nhắc" ở ghi nhớ thủ công.
 */
function matchMemoriesForClaim(evalResult, memories = []) {
  if (!evalResult || !Array.isArray(memories) || memories.length === 0) return [];
  const type = evalResult.entityType;
  const contentHaystack = buildClaimContentText(evalResult);
  const cvdvLower = String(evalResult.cvdvFullName || '').trim().toLowerCase();

  // Lấy danh sách ruleId đang bị lỗi thật (RED) hoặc cảnh báo cụ thể (trừ WC-11 STP chung chung & WT-10 đếm ảnh chung)
  const activeRedRuleIds = new Set(
    (evalResult.findings || [])
      .filter((f) => !f.isTier2Memory && f.severity === SEVERITY.RED)
      .map((f) => String(f.ruleId || '').toUpperCase())
  );
  const activeSpecificYellowRuleIds = new Set(
    (evalResult.findings || [])
      .filter(
        (f) =>
          !f.isTier2Memory &&
          f.severity === SEVERITY.YELLOW &&
          !/KHÔNG ĐỌC ĐƯỢC/i.test(String(f.message || '')) &&
          !['WC-11', 'WC-06', 'WC-07', 'WC-08', 'WC-09', 'WT-02', 'WT-10'].includes(String(f.ruleId || '').toUpperCase())
      )
      .map((f) => String(f.ruleId || '').toUpperCase())
  );

  const matched = [];
  for (const mem of memories) {
    if (!mem || mem.enabled === false) continue;
    const memType = String(mem.entityType || 'BOTH').toUpperCase();
    if (memType !== 'BOTH' && memType !== type) continue;

    const triggerRules = Array.isArray(mem.triggerRuleIds) && mem.triggerRuleIds.length > 0
      ? mem.triggerRuleIds.map((r) => String(r).toUpperCase())
      : parseRuleIds(mem.ruleId);

    const hitRedRules = triggerRules.filter((r) => activeRedRuleIds.has(r));
    const hitYellowRules = triggerRules.filter((r) => activeSpecificYellowRuleIds.has(r));

    const kws = Array.isArray(mem.keywords)
      ? mem.keywords
          .map((k) => String(k).trim().toLowerCase())
          .filter((k) => k.length >= 2 && !GENERIC_STOP_KEYWORDS.has(k))
      : [];
    const hitKeywords = kws.filter((kw) => contentHaystack.includes(kw));

    // Kiểm tra đặc biệt cho bài học Càng chữ I / Chiến dịch: nếu đã chọn đúng Chiến dịch rồi thì không cần nhắc nữa
    if (mem.id === 'seed_wc_campaign_cang_i') {
      const claimTypeLower = String(evalResult.record?.claimType || '').toLowerCase();
      if (/chiến dịch|campaign|continuous_improvement|con_improve/i.test(claimTypeLower)) {
        continue;
      }
    }

    // Kiểm tra đặc biệt cho bài học DTC: chỉ kích hoạt khi lỗi WC-07 thật sự liên quan DTC (không gắn nhầm vào thiếu DTR hay thiếu ảnh chung)
    if (mem.id === 'seed_wc_dtc_time_of_fault') {
      const hasDtcFinding = (evalResult.findings || []).some(
        (f) =>
          !f.isTier2Memory &&
          String(f.ruleId || '').toUpperCase() === 'WC-07' &&
          /\bdtc\b|chẩn đoán/i.test(`${f.message || ''} ${f.action || ''}`)
      );
      if (!hasDtcFinding && hitKeywords.length === 0) {
        continue;
      }
    }

    const isCvdvRepeat =
      Boolean(cvdvLower) &&
      Array.isArray(mem.cvdvs) &&
      mem.cvdvs.some((name) => String(name || '').trim().toLowerCase() === cvdvLower);

    const isMatched =
      Boolean(mem.alwaysRemind) ||
      hitRedRules.length > 0 ||
      hitYellowRules.length > 0 ||
      hitKeywords.length > 0;

    if (!isMatched) continue;

    let matchReason = '';
    if (hitRedRules.length > 0) {
      matchReason = `trùng lỗi ${hitRedRules.join(', ')} từng bị cấp 2 trả về`;
    } else if (hitKeywords.length > 0) {
      matchReason = `có "${hitKeywords.slice(0, 2).join(', ')}" giống ca cấp 2 trả về`;
    } else if (hitYellowRules.length > 0) {
      matchReason = `nghi giống lỗi ${hitYellowRules.join(', ')} từng bị cấp 2 trả về`;
    } else {
      matchReason = 'ghi nhớ anh đã ghim luôn nhắc';
    }
    if (isCvdvRepeat) {
      matchReason += ` (${evalResult.cvdvFullName} từng gặp)`;
    }

    const exStr = (mem.examples || []).length > 0 ? mem.examples[0] : '';
    const zaloHint = exStr
      ? `Lỗi này giống ca ${exStr} đợt trước bị cấp 2 trả về: ${mem.reminderText}`
      : mem.reminderText;

    matched.push({
      memoryId: mem.id,
      title: mem.title,
      reminderText: mem.reminderText,
      zaloHint,
      severity: mem.severity === 'red' ? SEVERITY.RED : SEVERITY.YELLOW,
      hitCount: Number(mem.hitCount || 1),
      examples: mem.examples || [],
      sampleComments: mem.sampleComments || [],
      ruleId: mem.ruleId || 'MEM-C2',
      matchedRuleIds: [...hitRedRules, ...hitYellowRules],
      matchReason,
    });
  }

  return matched;
}

/**
 * Gắn lời nhắc tự động khi hồ sơ đang chờ cấp 1 có dấu hiệu giống Cấp 2 trả về.
 * - Idempotent (gọi nhiều lần không nhân đôi finding).
 * - Ghi nhớ mức 🟡 nhắc nổi bật trên bảng & màn hình xem ảnh (và nối ghi chú nhỏ vào Zalo nếu khớp cùng lỗi đỏ).
 * - Ghi nhớ mức 🔴 tự chặn và đưa thẳng vào Comment trả về DMS & tin nhắn Zalo.
 */
function applyTier2MemoryReminders(evalResult, memories = []) {
  if (!evalResult) return evalResult;

  const baseFindings = (evalResult.findings || []).filter((f) => !f.isTier2Memory);
  const baseEval = { ...evalResult, findings: baseFindings };
  const matched = matchMemoriesForClaim(baseEval, memories);

  const addedFindings = matched.map((m) => {
    const exTag = m.examples[0] ? ` (VD đợt trước: ${m.examples[0]}, từng rớt ${m.hitCount} lần)` : '';
    return {
      ruleId: 'MEM-C2',
      severity: m.severity,
      message: `Giống lỗi cấp 2 trả về${exTag} – ${m.reminderText}`,
      action: m.reminderText,
      commentItem: m.severity === SEVERITY.RED ? m.zaloHint : '',
      isTier2Memory: true,
      memoryId: m.memoryId,
    };
  });

  const findings = [...baseFindings, ...addedFindings];
  const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
  const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
  const verdict = hasRed ? VERDICT.NOT_OK : hasYellow ? VERDICT.NEED_PHOTO : VERDICT.OK;

  return {
    ...evalResult,
    findings,
    verdict,
    tier2Reminders: matched,
  };
}

// === src/ops-control.js ===
/**
 * Module Kiểm soát Vận hành DMS toàn diện – XDV VinFast S42001 (CHỈ ĐỌC – GET ONLY).
 *
 * Giai đoạn 1 & Giai đoạn 3:
 * 1. Đếm ngược 3 ngày cho WC/WT đang BỊ TRẢ VỀ (chống khóa tự động + đếm số lần trả về /3).
 * 2. Săn WO bảo hành đã hoàn thành nhưng QUÊN TẠO WC (trước hạn 7 ngày WC-02) & Xe nằm xưởng lâu ngày (WIP Aging).
 * 3. Soát WC/WT đã duyệt (APPROVED) nhưng CHƯA LÊN BẢNG KÊ thanh toán (WCS/WTS) + cảnh báo kẹt bảng kê.
 * 4. Sổ theo dõi Kho phụ tùng thu hồi & lưu kho hậu kiểm (WC-13: thu hồi cấm hủy / ắc quy 12V 30 ngày / thường 60 ngày).
 * 5. Bảng KPI giao ban theo HỌ TÊN ĐẦY ĐỦ từng CVDV + tỷ lệ duyệt cấp 1 đúng hạn 3 ngày (mục tiêu >= 95%).
 * 6. Màn hình "☀️ Việc gấp hôm nay" & tin nhắn Zalo giao việc sáng tự nhiên.
 */


const OPS_MS_PER_DAY = 24 * 60 * 60 * 1000;

function opsStartOfDay(dt) {
  const d = new Date(dt);
  d.setHours(0, 0, 0, 0);
  return d;
}

function opsDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  return Math.floor((opsStartOfDay(toDt).getTime() - opsStartOfDay(fromDt).getTime()) / OPS_MS_PER_DAY);
}

function opsAddDays(dt, days) {
  const d = new Date(dt);
  d.setDate(d.getDate() + days);
  return d;
}

function opsFmtDateShort(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function opsFmtDateFull(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function opsFmtMoneyShort(n) {
  const v = toNumberOrNull(n);
  if (v === null) return '';
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}

function extractCvdvName(raw, type = 'WC') {
  const candidates =
    type === 'WO'
      ? [
          'assignedServiceAdvisorName',
          'serviceAdvisorName',
          'serviceAdvisor.fullName',
          'serviceAdvisor.name',
          'advisorName',
          'createdByName',
        ]
      : type === 'WT'
      ? [
          'submittedBy',
          'submittedByName',
          'assignedServiceAdvisorName',
          'serviceAdvisorName',
          'createdByName',
          'updatedByName',
        ]
      : [
          'assignedServiceAdvisorName',
          'serviceAdvisorName',
          'submittedByName',
          'createdByName',
          'updatedByName',
        ];
  const val = pickFirst(raw, candidates);
  if (!val || typeof val !== 'string' || !val.trim()) return MISSING_DATA_LABEL;
  return val.trim();
}

function isReturnedStatus(status) {
  const s = String(status || '').toUpperCase();
  return /(LEVEL_?1_RETURN|LEVEL_?2_RETURN|RETURNED|REJECTED|NEED_REVISION|TRẢ VỀ)/i.test(s);
}

function isLockedRecord(raw) {
  const s = String(raw?.status || '').toUpperCase();
  return (
    Boolean(raw?.isResubmissionLocked) ||
    Boolean(raw?.isSubmissionLocked) ||
    Boolean(raw?.recordUnlock?.isLocked) ||
    /LOCKED|KHÓA/i.test(s)
  );
}

/**
 * 1A. Quét toàn bộ WC & WT đang bị trả về (Cấp 1 / Cấp 2) hoặc bị khóa
 * để đếm ngược hạn 3 ngày nộp lại & số lần bị trả về (tối đa 3 lần/cấp).
 */
function analyzeReturnedWatchlist(rawWcList = [], rawWtList = [], config = {}, nowInput = new Date()) {
  const now = toDateOrNull(nowInput) || new Date();
  const resubmitDays = Number(config?.wc?.deadlines?.resubmitDays ?? 3);
  const maxReject = Number(config?.wc?.deadlines?.maxRejectPerLevel ?? 3);
  const urgentRemaining = Number(config?.opsControl?.returnedUrgentRemainingDays ?? 1);

  const items = [];

  const pushRecord = (raw, entityType) => {
    if (!raw || typeof raw !== 'object') return;
    const status = String(raw.status || raw.claimStatus || raw.towingStatus || '').toUpperCase();
    const locked = isLockedRecord(raw);
    const returned = isReturnedStatus(status);
    if (!returned && !locked) return;
    if (/CANCELLED|APPROVED/i.test(status) && !locked) return;

    const code =
      pickFirst(raw, entityType === 'WT' ? ['wtCode', 'towingNumber', 'code'] : ['warrantyClaimNumber', 'claimNumber', 'code']) ||
      String(raw.id || MISSING_DATA_LABEL);
    const woNumber = pickFirst(raw, ['workOrderNumber', 'woNumber']) || '';
    const plate = pickFirst(raw, ['plateNumber', 'licensePlate', 'vehiclePlate']) || '';
    const vin = pickFirst(raw, ['vin', 'vehicleVin']) || '';
    const cvdvFullName = extractCvdvName(raw, entityType);
    const amount = toNumberOrNull(
      pickFirst(
        raw,
        entityType === 'WT'
          ? ['totalProposedAmount', 'totalAmount']
          : ['totalRequestedAmountInclTax', 'totalRequestedAmountExclTax', 'totalAmount']
      )
    );

    const returnedAt = toDateOrNull(pickFirst(raw, ['returnedAt', 'resubmissionLockedTime', 'updatedAt']));
    const deadlineDate =
      toDateOrNull(pickFirst(raw, ['recordReopen.resubmitDeadline', 'resubmitDeadline'])) ||
      (returnedAt ? opsAddDays(returnedAt, resubmitDays) : null);

    const daysElapsed = returnedAt ? opsDiffDays(returnedAt, now) : null;
    const remainingDays = deadlineDate ? opsDiffDays(now, deadlineDate) : null;

    const isLevel2 = /LEVEL_?2/i.test(status) || Number(raw.level2ReturnCount || 0) > 0;
    const returnCount = Number(
      pickFirst(raw, [
        isLevel2 ? 'level2ReturnCount' : 'recordReopen.level1ReturnCount',
        'level1ReturnCount',
        'returnCount',
      ]) || (returned ? 1 : 0)
    );
    const reason = String(pickFirst(raw, ['reason', 'returnReason', 'remarks', 'cancellationReason']) || '').trim();

    let severity = SEVERITY.YELLOW;
    if (locked || (remainingDays !== null && remainingDays <= urgentRemaining) || returnCount >= maxReject - 1) {
      severity = SEVERITY.RED;
    }

    items.push({
      entityType,
      code,
      workOrderNumber: woNumber,
      licensePlate: plate,
      vin,
      cvdvFullName,
      status,
      levelLabel: isLevel2 ? 'Cấp 2 trả về' : 'Cấp 1 trả về',
      isLocked: locked,
      amount,
      returnedAt: returnedAt ? returnedAt.toISOString() : null,
      deadlineDate: deadlineDate ? deadlineDate.toISOString() : null,
      daysElapsed,
      remainingDays,
      returnCount,
      maxReject,
      reason,
      severity,
    });
  };

  for (const r of rawWcList || []) pushRecord(r, 'WC');
  for (const r of rawWtList || []) pushRecord(r, 'WT');

  items.sort((a, b) => {
    if (a.isLocked !== b.isLocked) return a.isLocked ? -1 : 1;
    const ra = a.remainingDays ?? 99;
    const rb = b.remainingDays ?? 99;
    return ra - rb;
  });

  // Gom tin nhắn Zalo tự nhiên nhắc từng CVDV nộp lại trước khi bị khóa 3 ngày
  const byCvdvMap = new Map();
  for (const it of items) {
    if (!byCvdvMap.has(it.cvdvFullName)) byCvdvMap.set(it.cvdvFullName, []);
    byCvdvMap.get(it.cvdvFullName).push(it);
  }
  const zaloByCvdv = [];
  for (const [cvdvFullName, list] of byCvdvMap.entries()) {
    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`Có ${list.length} hồ sơ bị trả về sắp chạm hạn 3 ngày (chưa rõ tên CVDV, check lại giúp a):`);
    } else {
      lines.push(`${cvdvFullName} ơi, sửa nộp lại gấp dùm a ${list.length === 1 ? 'hồ sơ bị trả về này' : `${list.length} hồ sơ bị trả về này`} kẻo quá 3 ngày DMS khóa nha:`);
    }
    list.forEach((it, idx) => {
      const meta = [it.licensePlate, it.workOrderNumber ? `WO ${it.workOrderNumber}` : ''].filter(Boolean).join(' - ');
      const metaTxt = meta ? ` (${meta})` : '';
      let deadlineTxt = '';
      if (it.isLocked) {
        deadlineTxt = 'đã bị khóa rồi, làm đề nghị mở khóa sớm giúp a';
      } else if (it.remainingDays !== null && it.remainingDays < 0) {
        deadlineTxt = `quá hạn ${Math.abs(it.remainingDays)} ngày rồi, kiểm tra liền kẻo khóa`;
      } else if (it.remainingDays === 0) {
        deadlineTxt = 'hôm nay là hạn cuối 3 ngày rồi, nộp lại liền trong ngày nha';
      } else if (it.remainingDays !== null) {
        deadlineTxt = `còn ${it.remainingDays} ngày (hạn ${opsFmtDateShort(it.deadlineDate)})`;
      } else {
        deadlineTxt = 'check hạn nộp lại trên DMS nha';
      }
      const turnWarn = it.returnCount >= maxReject - 1 ? `, đã trả về ${it.returnCount}/${maxReject} lần nên soát thật kỹ trước khi nộp` : '';
      const reasonTxt = it.reason ? ` (${it.reason})` : '';
      lines.push(`${idx + 1}. ${it.code}${metaTxt}: ${it.levelLabel}, ${deadlineTxt}${turnWarn}${reasonTxt}.`);
    });
    lines.push('Nộp lại xong nhắn a vào duyệt liền nha!');
    zaloByCvdv.push({ cvdvFullName, count: list.length, zaloMessage: lines.join('\n') });
  }

  return {
    total: items.length,
    lockedCount: items.filter((i) => i.isLocked).length,
    urgentCount: items.filter((i) => !i.isLocked && i.remainingDays !== null && i.remainingDays <= urgentRemaining).length,
    items,
    zaloByCvdv,
  };
}
function isWoSettled(raw) {
  const s = String(raw?.status || raw?.workOrderStatus || '').toUpperCase();
  if (/(CANCEL|VOID|DELETED|HỦY)/i.test(s)) {
    return { isSettled: false, isStrictlyInvoiced: false, cancelled: true, closed: true, settledAt: null, label: 'Đã hủy' };
  }

  const invDt = toDateOrNull(pickFirst(raw, ['invoicedDate', 'invoiceDate', 'settledAt', 'paidAt', 'settlementDate']));
  const endDt = toDateOrNull(pickFirst(raw, ['serviceEndTime', 'completedAt', 'closedAt']));

  const isInvoicedStatus = /(INVOICED|SETTLED|PAID|QUYẾT TOÁN|ĐÃ QUYẾT TOÁN|XUẤT HÓA ĐƠN)/i.test(s);
  const isClosedStatus = /(CLOSED|COMPLETED|FINISHED|DONE|ĐÓNG|HOÀN THÀNH)/i.test(s);

  if (invDt || isInvoicedStatus) {
    return {
      isSettled: true,
      isStrictlyInvoiced: true,
      cancelled: false,
      closed: true,
      settledAt: invDt || endDt || toDateOrNull(raw?.updatedAt),
      label: 'Đã quyết toán',
    };
  }

  if (isClosedStatus) {
    return {
      isSettled: true,
      isStrictlyInvoiced: false,
      cancelled: false,
      closed: true,
      settledAt: endDt || toDateOrNull(raw?.updatedAt),
      label: 'Đã hoàn thành / đóng lệnh',
    };
  }

  return {
    isSettled: false,
    isStrictlyInvoiced: false,
    cancelled: false,
    closed: false,
    settledAt: null,
    label: s || 'Đang mở',
  };
}

function isWoClosedOrCancelled(raw) {
  const info = isWoSettled(raw);
  return { closed: info.closed, cancelled: info.cancelled };
}
function hasWoLineItemDetails(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const arrayKeys = [
    'lineItems',
    'workOrderLineItems',
    'partLineItems',
    'laborItems',
    'parts',
    'services',
    'materialItems',
    'spareParts',
    'jobs',
  ];
  return arrayKeys.some((k) => Array.isArray(raw[k]) && raw[k].length > 0);
}

function opsIsBillClassWarranty(bcRaw) {
  const bc = String(bcRaw || '').trim().toUpperCase();
  if (!bc) return false;
  if (
    bc === 'W' ||
    bc === 'WARRANTY' ||
    bc === 'CAMPAIGN' ||
    bc === 'RECALL' ||
    bc === 'BẢO HÀNH' ||
    bc === 'BAO HANH' ||
    bc === 'GOODWILL'
  ) {
    return true;
  }
  if (/^W[\s\-_/:(]/.test(bc)) return true;
  return false;
}

/**
 * Trích xuất chính xác các dòng hạng mục W (Bảo hành / Chiến dịch) trong chi tiết WO
 * (gồm cả Công lao động & Phụ tùng).
 */
function extractWoWarrantyWItems(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      hasWItems: false,
      hasLineDetails: false,
      wItems: [],
      wCount: 0,
      wTotalAmount: 0,
      wSummary: '',
      isCampaign: false,
      matchedBy: 'NONE',
    };
  }

  const laborSources = [
    ...(Array.isArray(raw.workOrderLineItems) ? raw.workOrderLineItems : []),
    ...(Array.isArray(raw.lineItems) ? raw.lineItems : []),
    ...(Array.isArray(raw.laborItems) ? raw.laborItems : []),
    ...(Array.isArray(raw.services) ? raw.services : []),
    ...(Array.isArray(raw.jobs) ? raw.jobs : []),
  ];
  const partSources = [
    ...(Array.isArray(raw.partLineItems) ? raw.partLineItems : []),
    ...(Array.isArray(raw.parts) ? raw.parts : []),
    ...(Array.isArray(raw.materialItems) ? raw.materialItems : []),
    ...(Array.isArray(raw.spareParts) ? raw.spareParts : []),
  ];

  const hasLineDetails = laborSources.length > 0 || partSources.length > 0;
  const wItems = [];
  const seenKeys = new Set();
  let isCampaign = false;

  const inspectList = (list, kind) => {
    for (const li of list) {
      if (!li || typeof li !== 'object') continue;
      const st = String(li.status || li.lineStatus || '').toUpperCase();
      if (/(CANCEL|VOID|DELETED|REJECT|HỦY)/i.test(st)) continue;

      const bcRaw = pickFirst(li, [
        'billClassification',
        'billingClassification',
        'billType',
        'paymentType',
        'payType',
        'chargeType',
        'billingType',
        'payerType',
        'accountType',
        'claimType',
        'warrantyType',
      ]);
      const bc = String(bcRaw || '').trim().toUpperCase();
      const hasCampaign = Array.isArray(li.campaigns) && li.campaigns.length > 0;
      const isW = opsIsBillClassWarranty(bc) || hasCampaign || li.isWarranty === true || li.isWarrantyItem === true;
      if (!isW) continue;

      const code = String(
        pickFirst(li, kind === 'PT' ? ['partCode', 'productCode', 'code', 'sku'] : ['laborCode', 'serviceCode', 'code']) || ''
      ).trim();
      const name = String(
        pickFirst(
          li,
          kind === 'PT'
            ? ['partName', 'productName', 'name', 'description']
            : ['laborName', 'serviceName', 'name', 'description', 'pscName']
        ) || ''
      ).trim();
      const dedupeKey = `${kind}:${li.id || ''}:${code.toUpperCase()}:${name.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const campaignNumber = hasCampaign
        ? String(li.campaigns[0]?.campaignNumber || li.campaigns[0]?.code || 'FAM').trim()
        : '';
      if (hasCampaign || bc === 'CAMPAIGN' || bc === 'RECALL') isCampaign = true;

      const amount =
        toNumberOrNull(
          pickFirst(li, [
            'amountInclTax',
            'totalInclTax',
            'totalAmountInclTax',
            'amountAfterDiscount',
            'amountExclTax',
            'totalAmount',
            'amount',
          ])
        ) || 0;

      wItems.push({
        kind,
        code,
        name: name || code || (kind === 'PT' ? 'Phụ tùng bảo hành' : 'Công việc bảo hành'),
        billClassification: bc || (hasCampaign ? 'W (Chiến dịch)' : 'W'),
        campaignNumber,
        amount,
      });
    }
  };

  inspectList(laborSources, 'CLĐ');
  inspectList(partSources, 'PT');

  const wTotalAmount = wItems.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  const previewNames = wItems
    .slice(0, 2)
    .map((x) => `${x.kind === 'PT' ? '[PT] ' : ''}${x.name}`)
    .join('; ');
  const extraCount = wItems.length > 2 ? ` (+${wItems.length - 2} mục)` : '';
  const wSummary = wItems.length > 0 ? `${wItems.length} hạng mục W: ${previewNames}${extraCount}` : '';

  return {
    hasWItems: wItems.length > 0,
    hasLineDetails,
    wItems,
    wCount: wItems.length,
    wTotalAmount,
    wSummary,
    isCampaign,
    matchedBy: wItems.length > 0 ? 'LINE_ITEM_W' : 'NONE',
  };
}

function detectWoWarrantyIndicator(raw) {
  const wInfo = extractWoWarrantyWItems(raw);
  if (wInfo.hasWItems) {
    const firstCamp = wInfo.wItems.find((x) => x.campaignNumber);
    const label = wInfo.isCampaign
      ? `Chiến dịch (${firstCamp?.campaignNumber || 'FAM'}) • ${wInfo.wCount} mục W`
      : `Hạng mục W (${wInfo.wCount} mục)`;
    return { isWarranty: true, label, wInfo, matchedBy: 'LINE_ITEM_W' };
  }

  // Nếu đã có đầy đủ chi tiết dòng mà KHÔNG có bất kỳ dòng nào phân loại W -> không báo nhầm từ tiêu đề
  if (wInfo.hasLineDetails) {
    return { isWarranty: false, label: '', wInfo, matchedBy: 'NONE' };
  }

  const metaText = [
    raw?.workType,
    raw?.orderType,
    raw?.serviceType,
    raw?.repairType,
    raw?.billClassification,
    raw?.paymentType,
    raw?.warrantyType,
    raw?.serviceCampaignNo,
  ]
    .filter(Boolean)
    .join(' ');

  if (/(warranty|bảo hành|campaign|chiến dịch|recall|fam)/i.test(metaText) || opsIsBillClassWarranty(raw?.billClassification)) {
    return {
      isWarranty: true,
      label: /campaign|chiến dịch|recall|fam/i.test(metaText) ? 'Chiến dịch (tiêu đề WO)' : 'Lệnh Bảo hành (chưa tải dòng W)',
      wInfo,
      matchedBy: 'WO_HEADER',
    };
  }

  if (raw?.isWarranty === true || raw?.hasWarranty === true) {
    return { isWarranty: true, label: 'Lệnh Bảo hành (chưa tải dòng W)', wInfo, matchedBy: 'WO_HEADER' };
  }

  return { isWarranty: false, label: '', wInfo, matchedBy: 'NONE' };
}

function classifyWoAgingReason(raw) {
  const s = String(raw?.status || raw?.workOrderStatus || '').toUpperCase();
  const txt = [
    s,
    raw?.subStatus,
    raw?.holdReason,
    raw?.note,
    raw?.remark,
    raw?.customerRequest,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (raw?.serviceEndTime && !raw?.invoicedDate) {
    return { code: 'DONE_UNCLOSED', label: 'Đã xong sửa chữa nhưng chưa đóng lệnh / xuất HĐ' };
  }
  if (/(wait.*part|chờ phụ tùng|vor|backorder|thiếu phụ tùng|đặt hàng)/i.test(txt)) {
    return { code: 'WAIT_PARTS', label: 'Đang chờ phụ tùng (VOR/BO)' };
  }
  if (/(wait.*warranty|dtr|bảo hành|chờ duyệt|approval|vf)/i.test(txt)) {
    return { code: 'WAIT_WARRANTY', label: 'Đang chờ duyệt bảo hành / DTR' };
  }
  if (/(insurance|bảo hiểm|giám định)/i.test(txt)) {
    return { code: 'WAIT_INSURANCE', label: 'Đang chờ bảo hiểm / thanh toán' };
  }
  return { code: 'OPEN_LONG', label: 'Đang mở lâu trên DMS (cần check tiến độ)' };
}

/**
 * Tạo danh sách tin nhắn Zalo gom theo HỌ TÊN ĐẦY ĐỦ từng CVDV nhắc úp hồ sơ WC
 * cho các lệnh WO có hạng mục W đã quyết toán.
 */
function buildMissingWcZaloGroups(missingWcAlerts = []) {
  const byCvdv = new Map();
  for (const m of missingWcAlerts || []) {
    const name = m.cvdvFullName || MISSING_DATA_LABEL;
    if (!byCvdv.has(name)) byCvdv.set(name, []);
    byCvdv.get(name).push(m);
  }

  const groups = [];
  for (const [cvdvFullName, list] of byCvdv.entries()) {
    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`Có ${list.length} lệnh WO hạng mục W đã quyết toán nhưng chưa úp WC (chưa rõ tên CVDV, anh em check lại giúp a nha):`);
    } else {
      lines.push(`${cvdvFullName} ơi, mấy lệnh WO bảo hành (hạng mục W) này đã quyết toán rồi mà chưa thấy úp hồ sơ WC lên duyệt, làm sớm dùm a kẻo quá hạn 7 ngày nha:`);
    }

    list.forEach((m, idx) => {
      const dlTxt =
        m.remainingDays < 0
          ? `đã quá hạn 7 ngày mất ${Math.abs(m.remainingDays)} ngày rồi`
          : m.remainingDays === 0
          ? 'hôm nay là hạn chót 7 ngày rồi'
          : `còn ${m.remainingDays} ngày trước hạn 7 ngày (hạn ${opsFmtDateShort(m.deadlineDate)})`;
      const wcStateTxt =
        m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
          ? `mới tạo WC nháp (${m.draftWcNumber || 'DRAFT'}) chưa bấm nộp lên duyệt`
          : 'chưa tạo hồ sơ WC trên DMS';
      const itemTxt = m.wSummary ? ` • ${m.wSummary}` : ` • ${m.warrantyLabel}`;
      const settledTxt = m.settledAt ? `quyết toán ${opsFmtDateShort(m.settledAt)}` : `xong ${m.daysSinceCompleted} ngày trước`;
      lines.push(`${idx + 1}. ${m.workOrderNumber} (${m.licensePlate}): ${settledTxt}${itemTxt} — ${wcStateTxt}, ${dlTxt}.`);
    });

    lines.push('Úp xong nhắn a vào kiểm duyệt liền nha!');
    groups.push({
      cvdvFullName,
      count: list.length,
      overdueCount: list.filter((x) => x.remainingDays < 0).length,
      draftCount: list.filter((x) => x.wcUploadStatus === 'DRAFT_NOT_SUBMITTED').length,
      zaloMessage: lines.join('\n'),
    });
  }

  return groups;
}

/**
 * Xuất bảng TSV để copy dán trực tiếp Excel / Google Sheet cho danh sách WO quyết toán thiếu WC.
 */
function buildMissingWcTsv(missingWcAlerts = []) {
  const headers = [
    'STT',
    'Mã WO',
    'Biển số',
    'VIN',
    'CVDV (họ tên đầy đủ)',
    'Trạng thái WO',
    'Ngày quyết toán',
    'Số hạng mục W',
    'Chi tiết hạng mục W',
    'Giá trị W ước tính',
    'Trạng thái WC',
    'Hạn nộp 7 ngày',
    'Còn lại (ngày)',
  ];
  const sanitize = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const rows = [headers.join('\t')];
  (missingWcAlerts || []).forEach((m, idx) => {
    const wcStatusLabel =
      m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
        ? `Mới tạo nháp (${m.draftWcNumber || 'DRAFT'})`
        : 'Chưa tạo WC';
    rows.push(
      [
        idx + 1,
        m.workOrderNumber,
        m.licensePlate,
        m.vin,
        m.cvdvFullName,
        m.settledLabel || m.woStatus || '',
        opsFmtDateFull(m.settledAt || m.completedAt),
        m.wCount || 0,
        m.wSummary || m.warrantyLabel || '',
        m.wTotalAmount ? Math.round(m.wTotalAmount) : '',
        wcStatusLabel,
        opsFmtDateFull(m.deadlineDate),
        m.remainingDays,
      ]
        .map(sanitize)
        .join('\t')
    );
  });
  return rows.join('\n');
}

/**
 * 1B. Săn WO có hạng mục W (bảo hành) trạng thái đã quyết toán / hoàn thành
 * nhưng CHƯA úp hồ sơ bảo hành lên WC (hoặc mới để bản nháp DRAFT, trước hạn 7 ngày WC-02)
 * & Liệt kê xe nằm xưởng lâu ngày (WIP Aging).
 */
function analyzeWorkOrdersOps(rawWoList = [], rawWcList = [], config = {}, nowInput = new Date(), options = {}) {
  const now = toDateOrNull(nowInput) || new Date();
  const firstSubmitDays = Number(config?.wc?.deadlines?.firstSubmitDays ?? 7);
  const lookbackDays = Number(options.lookbackDays ?? config?.opsControl?.woMissingWcLookbackDays ?? 30);
  const missingWarnDays = Number(options.minDays ?? config?.opsControl?.woMissingWcWarnDays ?? 0);
  const missingUrgentRemaining = Number(config?.opsControl?.woMissingWcUrgentRemainingDays ?? 2);
  const agingWarnDays = Number(config?.opsControl?.woAgingWarnDays ?? 3);
  const agingRedDays = Number(config?.opsControl?.woAgingRedDays ?? 5);
  const agingCriticalDays = Number(config?.opsControl?.woAgingCriticalDays ?? 10);
  const strictlyInvoicedOnly = Boolean(options.settledOnly);

  // Tách rõ: WO đã nộp WC thật (không tính CANCELLED và không tính DRAFT) vs WO chỉ mới tạo bản nháp DRAFT
  const submittedWoNumbers = new Set();
  const submittedWoIds = new Set();
  const draftWcByWoNumber = new Map();
  const draftWcByWoId = new Map();

  for (const wc of rawWcList || []) {
    const st = String(wc?.status || '').toUpperCase();
    if (/CANCELLED|VOID|DELETED/i.test(st)) continue;
    const woNo = pickFirst(wc, ['workOrderNumber', 'woNumber']);
    const woId = pickFirst(wc, ['workOrderId', 'woId']);
    const isDraft = /^DRAFT$/i.test(st) || /NHÁP/i.test(st);
    if (isDraft) {
      if (woNo && !draftWcByWoNumber.has(String(woNo).trim().toUpperCase())) {
        draftWcByWoNumber.set(String(woNo).trim().toUpperCase(), wc);
      }
      if (woId && !draftWcByWoId.has(String(woId).trim())) {
        draftWcByWoId.set(String(woId).trim(), wc);
      }
      continue;
    }
    if (woNo) submittedWoNumbers.add(String(woNo).trim().toUpperCase());
    if (woId) submittedWoIds.add(String(woId).trim());
  }

  const missingWcAlerts = [];
  const agingWos = [];
  let hydratedWoCount = 0;
  let settledWoCheckedCount = 0;
  let unhydratedSettledCount = 0;

  for (const wo of rawWoList || []) {
    if (!wo || typeof wo !== 'object') continue;
    const woNumber = String(pickFirst(wo, ['workOrderNumber', 'woNumber', 'code']) || '').trim();
    const woId = wo.id ? String(wo.id).trim() : '';
    const plate = String(pickFirst(wo, ['licensePlate', 'plateNumber', 'vehiclePlate']) || '').trim();
    const vin = String(pickFirst(wo, ['vin', 'vehicleVin']) || '').trim();
    const cvdvFullName = extractCvdvName(wo, 'WO');
    const status = String(wo.status || wo.workOrderStatus || '').toUpperCase();
    const settledInfo = isWoSettled(wo);
    if (settledInfo.cancelled) continue;

    const lineLoaded = hasWoLineItemDetails(wo);
    if (lineLoaded) hydratedWoCount += 1;

    const openedAt = toDateOrNull(pickFirst(wo, ['repairOrderOpenedAt', 'openedAt', 'createdAt']));
    const completedAt = settledInfo.settledAt || toDateOrNull(pickFirst(wo, ['invoicedDate', 'serviceEndTime', 'completedAt', 'closedAt']));
    const hasSubmittedWc =
      (woNumber && submittedWoNumbers.has(woNumber.toUpperCase())) ||
      (woId && submittedWoIds.has(woId));
    const draftWc =
      (!hasSubmittedWc && woNumber ? draftWcByWoNumber.get(woNumber.toUpperCase()) : null) ||
      (!hasSubmittedWc && woId ? draftWcByWoId.get(woId) : null) ||
      null;

    const isEligibleSettled = strictlyInvoicedOnly ? settledInfo.isStrictlyInvoiced : settledInfo.isSettled;

    if (isEligibleSettled) {
      settledWoCheckedCount += 1;
      if (!lineLoaded && !hasSubmittedWc) unhydratedSettledCount += 1;
    }

    // (1) Săn WO có hạng mục W (bảo hành) đã quyết toán / hoàn thành nhưng chưa úp hồ sơ WC lên duyệt
    const warrantyInfo = detectWoWarrantyIndicator(wo);
    if (warrantyInfo.isWarranty && !hasSubmittedWc && isEligibleSettled) {
      const baseDt = completedAt || toDateOrNull(wo.updatedAt);
      const daysSinceCompleted = baseDt ? opsDiffDays(baseDt, now) : null;
      if (daysSinceCompleted !== null && daysSinceCompleted >= missingWarnDays && daysSinceCompleted <= lookbackDays) {
        const deadlineDate = opsAddDays(baseDt, firstSubmitDays);
        const remainingDays = opsDiffDays(now, deadlineDate);
        const severity = remainingDays <= missingUrgentRemaining ? SEVERITY.RED : SEVERITY.YELLOW;
        const wInfo = warrantyInfo.wInfo || {};
        const draftWcNumber = draftWc
          ? String(pickFirst(draftWc, ['warrantyClaimNumber', 'claimNumber', 'code']) || draftWc.id || 'DRAFT')
          : null;
        missingWcAlerts.push({
          woId,
          workOrderNumber: woNumber || woId || MISSING_DATA_LABEL,
          licensePlate: plate || MISSING_DATA_LABEL,
          vin: vin || MISSING_DATA_LABEL,
          cvdvFullName,
          woStatus: status,
          settledLabel: settledInfo.label,
          isStrictlyInvoiced: settledInfo.isStrictlyInvoiced,
          warrantyLabel: warrantyInfo.label,
          matchedBy: warrantyInfo.matchedBy,
          wItems: wInfo.wItems || [],
          wCount: wInfo.wCount || 0,
          wTotalAmount: wInfo.wTotalAmount || 0,
          wSummary: wInfo.wSummary || '',
          isCampaign: Boolean(wInfo.isCampaign),
          wcUploadStatus: draftWc ? 'DRAFT_NOT_SUBMITTED' : 'NO_WC',
          draftWcNumber,
          settledAt: baseDt.toISOString(),
          completedAt: baseDt.toISOString(),
          deadlineDate: deadlineDate.toISOString(),
          daysSinceCompleted,
          remainingDays,
          isOverdue: remainingDays < 0,
          severity,
          customerRequest: String(wo.customerRequest || '').trim().slice(0, 100),
        });
      }
    }

    // (2) Xe nằm xưởng lâu ngày (WO đang mở)
    if (!settledInfo.closed && openedAt) {
      const openDays = opsDiffDays(openedAt, now);
      if (openDays !== null && openDays >= agingWarnDays) {
        const reason = classifyWoAgingReason(wo);
        const severity = openDays >= agingRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
        agingWos.push({
          workOrderNumber: woNumber || woId || MISSING_DATA_LABEL,
          licensePlate: plate || MISSING_DATA_LABEL,
          vin: vin || MISSING_DATA_LABEL,
          cvdvFullName,
          status,
          openedAt: openedAt.toISOString(),
          openDays,
          isCritical: openDays >= agingCriticalDays,
          reasonCode: reason.code,
          reasonLabel: reason.label,
          severity,
          customerRequest: String(wo.customerRequest || '').trim().slice(0, 100),
        });
      }
    }
  }

  missingWcAlerts.sort((a, b) => a.remainingDays - b.remainingDays);
  agingWos.sort((a, b) => b.openDays - a.openDays);

  // Gom tin nhắn Zalo tự nhiên nhắc từng CVDV về WO quên lên WC & xe nằm xưởng lâu
  const cvdvBucket = new Map();
  const ensure = (name) => {
    if (!cvdvBucket.has(name)) cvdvBucket.set(name, { missing: [], aging: [] });
    return cvdvBucket.get(name);
  };
  for (const m of missingWcAlerts) ensure(m.cvdvFullName).missing.push(m);
  for (const a of agingWos.filter((x) => x.severity === SEVERITY.RED)) ensure(a.cvdvFullName).aging.push(a);

  const zaloByCvdv = [];
  for (const [cvdvFullName, grp] of cvdvBucket.entries()) {
    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push('Mấy lệnh WO này chưa rõ tên CVDV, anh em check lại giúp a nha:');
    } else {
      lines.push(`${cvdvFullName} ơi, check xử lý dùm a mấy lệnh WO này nha:`);
    }
    let idx = 1;
    for (const m of grp.missing) {
      const dlTxt =
        m.remainingDays < 0
          ? `quá hạn 7 ngày mất ${Math.abs(m.remainingDays)} ngày rồi`
          : m.remainingDays === 0
          ? 'hôm nay là hạn chót 7 ngày rồi'
          : `còn ${m.remainingDays} ngày trước hạn 7 ngày (hạn ${opsFmtDateShort(m.deadlineDate)})`;
      const wcStateTxt =
        m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
          ? `mới tạo WC nháp (${m.draftWcNumber || 'DRAFT'}) chưa nộp lên duyệt`
          : 'chưa thấy úp lên WC';
      const detailTxt = m.wSummary || m.warrantyLabel;
      lines.push(
        `${idx++}. WO ${m.workOrderNumber} (${m.licensePlate}): ${detailTxt}, ${m.settledLabel.toLowerCase()} ${m.daysSinceCompleted} ngày trước mà ${wcStateTxt}, làm liền kẻo trễ (${dlTxt}).`
      );
    }
    for (const a of grp.aging) {
      lines.push(`${idx++}. WO ${a.workOrderNumber} (${a.licensePlate}): xe mở lệnh ${a.openDays} ngày rồi (${a.reasonLabel}), cập nhật tiến độ hoặc đóng lệnh giúp a nha.`);
    }
    lines.push('Xong báo lại a nắm nha!');
    zaloByCvdv.push({
      cvdvFullName,
      missingCount: grp.missing.length,
      agingCount: grp.aging.length,
      zaloMessage: lines.join('\n'),
    });
  }

  return {
    scannedWoCount: (rawWoList || []).length,
    hydratedWoCount,
    settledWoCheckedCount,
    unhydratedSettledCount,
    noWcCount: missingWcAlerts.filter((x) => x.wcUploadStatus === 'NO_WC').length,
    draftOnlyWcCount: missingWcAlerts.filter((x) => x.wcUploadStatus === 'DRAFT_NOT_SUBMITTED').length,
    overdueWcCount: missingWcAlerts.filter((x) => x.isOverdue).length,
    totalMissingWAmount: missingWcAlerts.reduce((s, x) => s + (Number(x.wTotalAmount) || 0), 0),
    missingWcAlerts,
    missingWcZaloByCvdv: buildMissingWcZaloGroups(missingWcAlerts),
    agingWos,
    zaloByCvdv,
  };
}

/**
 * 1C. Soát WC & WT đã APPROVED nhưng chưa gom vào bảng kê thanh toán (WCS / WTS)
 * & cảnh báo WC đang nằm trong bảng kê nhưng bị hậu kiểm / trả về.
 */
function analyzeUnbilledApproved(rawWcList = [], rawWtList = []) {
  const unbilledWc = [];
  const unbilledWt = [];
  const atRiskWcs = [];

  for (const wc of rawWcList || []) {
    if (!wc || typeof wc !== 'object') continue;
    const status = String(wc.status || '').toUpperCase();
    const code = pickFirst(wc, ['warrantyClaimNumber', 'claimNumber', 'code']) || String(wc.id || '');
    const wcsNumber = pickFirst(wc, ['linkedWcsNumber', 'wcsNumber']);
    const wcsId = pickFirst(wc, ['linkedWcsId', 'wcsId']);
    const amount = toNumberOrNull(pickFirst(wc, ['totalRequestedAmountInclTax', 'totalRequestedAmountExclTax'])) || 0;
    const cvdvFullName = extractCvdvName(wc, 'WC');
    const approvedAt = toDateOrNull(pickFirst(wc, ['approvedDate', 'updatedAt']));

    if (status === 'APPROVED' && !wcsNumber && !wcsId) {
      unbilledWc.push({
        entityType: 'WC',
        code,
        workOrderNumber: pickFirst(wc, ['workOrderNumber']) || '',
        vin: pickFirst(wc, ['vin']) || '',
        cvdvFullName,
        amount,
        approvedAt: approvedAt ? approvedAt.toISOString() : null,
      });
    }

    if ((wcsNumber || wcsId) && (Boolean(wc.isAudit) || isReturnedStatus(status) || isLockedRecord(wc))) {
      atRiskWcs.push({
        code,
        wcsNumber: wcsNumber || String(wcsId),
        status,
        isAudit: Boolean(wc.isAudit),
        cvdvFullName,
        amount,
      });
    }
  }

  for (const wt of rawWtList || []) {
    if (!wt || typeof wt !== 'object') continue;
    const status = String(wt.status || '').toUpperCase();
    const code = pickFirst(wt, ['wtCode', 'towingNumber', 'code']) || String(wt.id || '');
    const wtsCode = pickFirst(wt, ['linkedWtsCode', 'wtsCode']);
    const wtsId = pickFirst(wt, ['linkedWtsId', 'wtsId']);
    const amount = toNumberOrNull(pickFirst(wt, ['totalProposedAmount', 'totalAmount'])) || 0;
    const cvdvFullName = extractCvdvName(wt, 'WT');
    const approvedAt = toDateOrNull(pickFirst(wt, ['approvedAt', 'level2ApprovedAt', 'updatedAt']));

    if (status === 'APPROVED' && !wtsCode && !wtsId) {
      unbilledWt.push({
        entityType: 'WT',
        code,
        licensePlate: pickFirst(wt, ['plateNumber', 'licensePlate']) || '',
        vin: pickFirst(wt, ['vin']) || '',
        cvdvFullName,
        amount,
        approvedAt: approvedAt ? approvedAt.toISOString() : null,
      });
    }
  }

  const totalUnbilledWcVnd = unbilledWc.reduce((sum, x) => sum + x.amount, 0);
  const totalUnbilledWtVnd = unbilledWt.reduce((sum, x) => sum + x.amount, 0);

  const lines = [];
  if (unbilledWc.length > 0 || unbilledWt.length > 0 || atRiskWcs.length > 0) {
    lines.push('Nhờ bộ phận Bảo hành / Kế toán soát bảng kê thanh toán S42001 giúp a nha:');
    if (unbilledWc.length > 0) {
      lines.push(`- Đang có ${unbilledWc.length} WC đã duyệt (tổng ${opsFmtMoneyShort(totalUnbilledWcVnd)}) chưa gom vào bảng kê WCS.`);
    }
    if (unbilledWt.length > 0) {
      lines.push(`- Đang có ${unbilledWt.length} WT đã duyệt (tổng ${opsFmtMoneyShort(totalUnbilledWtVnd)}) chưa gom vào bảng kê WTS.`);
    }
    if (atRiskWcs.length > 0) {
      lines.push(`- Chú ý có ${atRiskWcs.length} WC đang nằm trong bảng kê (${atRiskWcs.map((x) => `${x.code} ở ${x.wcsNumber}`).slice(0, 3).join(', ')}) bị hậu kiểm/trả về, check sớm kẻo kẹt xuất bảng kê nha!`);
    }
  }

  return {
    unbilledWc,
    unbilledWt,
    atRiskWcs,
    totalUnbilledWcVnd,
    totalUnbilledWtVnd,
    totalUnbilledVnd: totalUnbilledWcVnd + totalUnbilledWtVnd,
    zaloMessage: lines.join('\n'),
  };
}

/**
 * 3A. Sổ theo dõi Kho phụ tùng thu hồi & Lưu kho hậu kiểm (WC-13).
 * - Pin lithium/cao áp, túi khí, động cơ, PDU, bộ sạc: Cấm hủy, chờ VinFast thu hồi.
 * - Ắc quy 12V: lưu tối thiểu 30 ngày từ ngày duyệt.
 * - Phụ tùng khác: lưu tối thiểu 60 ngày từ ngày duyệt.
 */
function analyzeRetentionParts(rawWcList = [], config = {}, nowInput = new Date()) {
  const now = toDateOrNull(nowInput) || new Date();
  const lookbackDays = Number(config?.opsControl?.retentionLookbackDays ?? 90);
  const defaultHoldDays = Number(config?.wc?.partRetentionDays?.default ?? 60);
  const battery12VHoldDays = Number(config?.wc?.partRetentionDays?.battery12V ?? 30);
  const recallKeywords = (config?.wc?.recallPartKeywords || [
    'pin lithium', 'pin cao áp', 'hv battery', 'túi khí', 'airbag', 'động cơ', 'motor', 'pdu', 'bộ sạc', 'obc', 'charger',
  ]).map((k) => String(k).toLowerCase());

  const items = [];
  for (const wc of rawWcList || []) {
    if (!wc || typeof wc !== 'object') continue;
    const status = String(wc.status || '').toUpperCase();
    if (status !== 'APPROVED') continue;

    const approvedAt = toDateOrNull(pickFirst(wc, ['approvedDate', 'updatedAt', 'createdAt']));
    if (!approvedAt) continue;
    const daysSinceApproved = opsDiffDays(approvedAt, now);
    if (daysSinceApproved === null || daysSinceApproved > lookbackDays) continue;

    const code = pickFirst(wc, ['warrantyClaimNumber', 'claimNumber', 'code']) || String(wc.id || '');
    const partNames = [
      wc.mainPartName,
      wc.mainPart,
      ...(Array.isArray(wc.partLineItems) ? wc.partLineItems.map((p) => p.partName || p.partCode) : []),
      wc.requestType,
    ]
      .filter(Boolean)
      .join(' | ');
    const hay = partNames.toLowerCase();

    const isRecall =
      String(wc.requestType || '').toUpperCase() === 'HV_BATTERY' ||
      recallKeywords.some((kw) => hay.includes(kw));
    const isBattery12V = !isRecall && /(ắc quy|ac quy|12v|bình 12v)/i.test(hay);

    let category = 'STANDARD_60D';
    let categoryLabel = `Lưu tối thiểu ${defaultHoldDays} ngày`;
    let holdDays = defaultHoldDays;
    let holdUntilDate = opsAddDays(approvedAt, defaultHoldDays);
    let remainingHoldDays = opsDiffDays(now, holdUntilDate);

    if (isRecall) {
      category = 'RECALL_HOLD';
      categoryLabel = '🔴 Cấm hủy – Chờ VinFast thu hồi';
      holdDays = null;
      holdUntilDate = null;
      remainingHoldDays = null;
    } else if (isBattery12V) {
      category = 'BATTERY_12V';
      categoryLabel = `🟡 Ắc quy 12V – Lưu ${battery12VHoldDays} ngày`;
      holdDays = battery12VHoldDays;
      holdUntilDate = opsAddDays(approvedAt, battery12VHoldDays);
      remainingHoldDays = opsDiffDays(now, holdUntilDate);
    }

    const inHoldPeriod = isRecall || (remainingHoldDays !== null && remainingHoldDays > 0);
    if (!inHoldPeriod && daysSinceApproved > defaultHoldDays + 15) continue;

    items.push({
      code,
      workOrderNumber: pickFirst(wc, ['workOrderNumber']) || '',
      vin: pickFirst(wc, ['vin']) || '',
      cvdvFullName: extractCvdvName(wc, 'WC'),
      partSummary: wc.mainPartName || (Array.isArray(wc.partLineItems) && wc.partLineItems[0]?.partName) || wc.requestType || 'Phụ tùng bảo hành',
      approvedAt: approvedAt.toISOString(),
      approvedDateText: opsFmtDateFull(approvedAt),
      category,
      categoryLabel,
      holdDays,
      holdUntilDate: holdUntilDate ? holdUntilDate.toISOString() : null,
      holdUntilText: holdUntilDate ? opsFmtDateFull(holdUntilDate) : 'Chờ lệnh thu hồi VF',
      remainingHoldDays,
      inHoldPeriod,
    });
  }

  items.sort((a, b) => {
    const order = { RECALL_HOLD: 0, BATTERY_12V: 1, STANDARD_60D: 2 };
    if (order[a.category] !== order[b.category]) return order[a.category] - order[b.category];
    return (a.remainingHoldDays ?? -1) - (b.remainingHoldDays ?? -1);
  });

  return {
    total: items.length,
    recallCount: items.filter((x) => x.category === 'RECALL_HOLD').length,
    battery12VCount: items.filter((x) => x.category === 'BATTERY_12V' && x.inHoldPeriod).length,
    standardHoldCount: items.filter((x) => x.category === 'STANDARD_60D' && x.inHoldPeriod).length,
    readyToDisposeCount: items.filter((x) => !x.inHoldPeriod).length,
    items,
  };
}

/**
 * 3B. Bảng KPI giao ban theo HỌ TÊN ĐẦY ĐỦ từng CVDV + tỷ lệ duyệt cấp 1 đúng hạn 3 ngày (KPI >= 95%).
 */
function buildCvdvKpiBoard({
  rawWcList = [],
  rawWtList = [],
  wcResults = [],
  wtResults = [],
  tier2Events = [],
  missingWcAlerts = [],
  config = {},
  nowInput = new Date(),
  days = null,
} = {}) {
  const now = toDateOrNull(nowInput) || new Date();
  const windowDays = Number(days || config?.opsControl?.kpiDefaultDays || 30);
  const cutoff = new Date(now.getTime() - windowDays * OPS_MS_PER_DAY);
  const gddvDays = Number(config?.wc?.deadlines?.gddvApproveDays ?? 3);
  const onTimeTarget = Number(config?.wc?.deadlines?.onTimeTargetPercent ?? 95);
  const hoTarget = Number(config?.wc?.postAudit?.hoRejectRateTargetPercent ?? 1);

  const byCvdv = new Map();
  const getRow = (name) => {
    const key = String(name || MISSING_DATA_LABEL).trim() || MISSING_DATA_LABEL;
    if (!byCvdv.has(key)) {
      byCvdv.set(key, {
        cvdvFullName: key,
        wcCount: 0,
        wtCount: 0,
        totalClaims: 0,
        l1ReturnedCount: 0,
        l2ReturnedCount: 0,
        currentPendingRed: 0,
        missingWcCount: 0,
        issueCounts: new Map(),
      });
    }
    return byCvdv.get(key);
  };

  let onTimeChecked = 0;
  let onTimePassed = 0;

  const processRaw = (raw, type) => {
    if (!raw || typeof raw !== 'object') return;
    const dt = toDateOrNull(pickFirst(raw, ['createdAt', 'submitedAt', 'submitAt', 'updatedAt']));
    if (dt && dt < cutoff) return;
    const status = String(raw.status || '').toUpperCase();
    if (/DRAFT|CANCELLED/i.test(status)) return;

    const row = getRow(extractCvdvName(raw, type));
    if (type === 'WC') row.wcCount += 1;
    else row.wtCount += 1;
    row.totalClaims += 1;

    if (/LEVEL_?1_RETURN/i.test(status)) row.l1ReturnedCount += 1;
    if (/LEVEL_?2_RETURN/i.test(status) || Number(raw.level2ReturnCount || 0) > 0 || Boolean(raw.isAudit)) {
      row.l2ReturnedCount += 1;
    }

    // Kiểm tra KPI duyệt cấp 1 đúng hạn 3 ngày (khi có cả mốc tạo/nộp và mốc duyệt cấp 1)
    const startDt = toDateOrNull(pickFirst(raw, ['submitedAt', 'submitAt', 'createdAt']));
    const l1ApprovedDt = toDateOrNull(pickFirst(raw, ['level1ApprovedAt', 'approvedDate']));
    if (startDt && l1ApprovedDt && l1ApprovedDt >= startDt) {
      onTimeChecked += 1;
      const diff = (l1ApprovedDt.getTime() - startDt.getTime()) / OPS_MS_PER_DAY;
      if (diff <= gddvDays) onTimePassed += 1;
    }
  };

  for (const r of rawWcList || []) processRaw(r, 'WC');
  for (const r of rawWtList || []) processRaw(r, 'WT');

  // Cộng thêm số ca lỗi đỏ đang chờ cấp 1 hiện tại + top lỗi
  for (const res of [...(wcResults || []), ...(wtResults || [])]) {
    const row = getRow(res.cvdvFullName);
    if (res.verdict === VERDICT.NOT_OK) {
      row.currentPendingRed += 1;
      for (const f of (res.findings || []).filter((x) => x.severity === SEVERITY.RED && !x.isTier2Memory)) {
        const key = f.ruleId || 'Lỗi khác';
        row.issueCounts.set(key, (row.issueCounts.get(key) || 0) + 1);
      }
    }
  }

  // Cộng lịch sử cấp 2 trả về trong khoảng thời gian windowDays
  for (const ev of tier2Events || []) {
    const evDt = toDateOrNull(ev.at);
    if (evDt && evDt < cutoff) continue;
    const row = getRow(ev.cvdvFullName);
    const key = ev.group || ev.ruleId || 'Cấp 2 trả về';
    row.issueCounts.set(key, (row.issueCounts.get(key) || 0) + 1);
  }

  for (const m of missingWcAlerts || []) {
    const row = getRow(m.cvdvFullName);
    row.missingWcCount += 1;
  }

  const rows = [...byCvdv.values()]
    .map((r) => {
      const l2Rate = r.totalClaims > 0 ? Number(((r.l2ReturnedCount / r.totalClaims) * 100).toFixed(1)) : 0;
      const topIssues = [...r.issueCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([k, cnt]) => `${k} (${cnt})`);
      return {
        cvdvFullName: r.cvdvFullName,
        wcCount: r.wcCount,
        wtCount: r.wtCount,
        totalClaims: r.totalClaims,
        l1ReturnedCount: r.l1ReturnedCount,
        l2ReturnedCount: r.l2ReturnedCount,
        l2RejectRatePercent: l2Rate,
        exceedsHoTarget: l2Rate > hoTarget,
        currentPendingRed: r.currentPendingRed,
        missingWcCount: r.missingWcCount,
        topIssues,
      };
    })
    .sort((a, b) => b.l2ReturnedCount - a.l2ReturnedCount || b.currentPendingRed - a.currentPendingRed || b.totalClaims - a.totalClaims);

  const dealerTotalClaims = rows.reduce((s, r) => s + r.totalClaims, 0);
  const dealerTotalL2Returned = rows.reduce((s, r) => s + r.l2ReturnedCount, 0);
  const dealerL2RatePercent =
    dealerTotalClaims > 0 ? Number(((dealerTotalL2Returned / dealerTotalClaims) * 100).toFixed(2)) : 0;
  const onTimeApprovePercent =
    onTimeChecked > 0 ? Number(((onTimePassed / onTimeChecked) * 100).toFixed(1)) : null;

  return {
    windowDays,
    dealerTotalClaims,
    dealerTotalL2Returned,
    dealerL2RatePercent,
    hoTargetPercent: hoTarget,
    onTimeChecked,
    onTimePassed,
    onTimeApprovePercent,
    onTimeTargetPercent: onTimeTarget,
    rows,
  };
}

/**
 * 1D. Màn hình "☀️ Việc gấp hôm nay" (Morning Briefing 30 giây) + 1 nút Copy giao việc sáng tự nhiên.
 */
function buildMorningBriefing({
  wcResults = [],
  wtResults = [],
  returnedWatch = null,
  woOps = null,
  unbilled = null,
  partsAudit = null,
  nowInput = new Date(),
} = {}) {
  const now = toDateOrNull(nowInput) || new Date();
  const pendingAll = [...(wcResults || []), ...(wtResults || [])];
  const pendingUrgent = pendingAll.filter(
    (r) => r.deadline && r.deadline.remainingDays !== null && r.deadline.remainingDays <= 1
  );
  const pendingRed = pendingAll.filter((r) => r.verdict === VERDICT.NOT_OK);

  const returnedUrgent = (returnedWatch?.items || []).filter(
    (x) => x.isLocked || (x.remainingDays !== null && x.remainingDays <= 1)
  );
  const missingWcUrgent = (woOps?.missingWcAlerts || []).filter((x) => x.severity === SEVERITY.RED);
  const agingRed = (woOps?.agingWos || []).filter((x) => x.severity === SEVERITY.RED);
  const partsRed = (partsAudit?.items || []).filter((x) => x.severity === SEVERITY.RED);

  // Soạn 1 bản giao việc sáng tổng hợp ngắn gọn, tự nhiên cho QLV gửi nhóm xưởng
  const summaryLines = [`Chào anh em S42001, sáng nay (${opsFmtDateShort(now)}) ưu tiên xử lý gấp mấy đầu việc này giúp a nha:`];
  let sectionNo = 1;

  if (returnedUrgent.length > 0) {
    summaryLines.push(`${sectionNo++}. Hồ sơ bị trả về sắp bị khóa 3 ngày (${returnedUrgent.length} ca):`);
    returnedUrgent.slice(0, 5).forEach((x) => {
      const dl = x.isLocked ? 'đã khóa' : x.remainingDays <= 0 ? 'hạn chót hôm nay' : `còn ${x.remainingDays} ngày`;
      summaryLines.push(`   - ${x.code} (${x.cvdvFullName}): ${x.levelLabel}, ${dl}.`);
    });
  }

  if (pendingRed.length > 0 || pendingUrgent.length > 0) {
    summaryLines.push(`${sectionNo++}. Duyệt cấp 1 WC/WT: có ${pendingAll.length} hồ sơ đang chờ (${pendingRed.length} ca cần CVDV sửa lại, ${pendingUrgent.length} ca còn <= 1 ngày).`);
  }

  if (missingWcUrgent.length > 0 || (woOps?.missingWcAlerts?.length || 0) > 0) {
    const list = woOps?.missingWcAlerts || [];
    summaryLines.push(`${sectionNo++}. Lệnh WO bảo hành đã xong nhưng chưa lên WC (${list.length} lệnh):`);
    list.slice(0, 5).forEach((m) => {
      summaryLines.push(`   - WO ${m.workOrderNumber} (${m.licensePlate} - ${m.cvdvFullName}): xong ${m.daysSinceCompleted} ngày rồi, còn ${m.remainingDays} ngày trước hạn 7 ngày.`);
    });
  }

  if (agingRed.length > 0) {
    summaryLines.push(`${sectionNo++}. Xe nằm xưởng mở lệnh lâu >= 5 ngày (${agingRed.length} xe):`);
    agingRed.slice(0, 5).forEach((a) => {
      summaryLines.push(`   - WO ${a.workOrderNumber} (${a.licensePlate} - ${a.cvdvFullName}): mở ${a.openDays} ngày (${a.reasonLabel}).`);
    });
  }

  if (partsRed.length > 0) {
    summaryLines.push(`${sectionNo++}. Đặt hàng phụ tùng Thường / VOR / Urgent VOR cần xử lý (${partsRed.length} đơn):`);
    partsRed.slice(0, 5).forEach((p) => {
      summaryLines.push(`   - ${p.orderNumber} [${p.orderTypeLabel}]: ${p.topIssue}`);
    });
  }

  if ((unbilled?.unbilledWc?.length || 0) + (unbilled?.unbilledWt?.length || 0) > 0) {
    summaryLines.push(
      `${sectionNo++}. Bảng kê thanh toán: còn ${unbilled.unbilledWc.length} WC + ${unbilled.unbilledWt.length} WT đã duyệt chưa gom WCS/WTS (tổng ${opsFmtMoneyShort(unbilled.totalUnbilledVnd)}).`
    );
  }

  if (sectionNo === 1) {
    summaryLines.push('- Sáng nay xưởng mình sạch đẹp, chưa có đầu việc gấp nào bị quá hạn nha anh em!');
  } else {
    summaryLines.push('Anh em làm tới đâu báo lại trên nhóm để a theo dõi duyệt kịp tiến độ nha!');
  }

  return {
    generatedAt: now.toISOString(),
    counts: {
      pendingTotal: pendingAll.length,
      pendingRed: pendingRed.length,
      pendingUrgent: pendingUrgent.length,
      returnedTotal: returnedWatch?.total || 0,
      returnedUrgent: returnedUrgent.length,
      missingWcTotal: woOps?.missingWcAlerts?.length || 0,
      missingWcUrgent: missingWcUrgent.length,
      agingRedCount: agingRed.length,
      partsRedCount: partsRed.length,
      unbilledCount: (unbilled?.unbilledWc?.length || 0) + (unbilled?.unbilledWt?.length || 0),
    },
    morningZaloMessage: summaryLines.join('\n'),
  };
}

// === src/parts-control.js ===
/**
 * Module Giai đoạn 2: Kiểm soát Đặt hàng Phụ tùng (Đơn thường – VOR – Urgent VOR – Tồn kho)
 * & Bộ dò API Phụ tùng (CHỈ ĐỌC – GET ONLY, không chỉnh sửa request DMS).
 *
 * Rules:
 * - PT-01: Sai loại đơn VOR / Urgent VOR (thiếu WO đang mở, thiếu VIN, hoặc đặt hàng bảo dưỡng thường bằng VOR/Urgent VOR).
 * - PT-02: Đặt trùng mã phụ tùng trên cùng 1 VIN / WO trong 14 ngày.
 * - PT-03: Kho S42001 đang còn tồn kho nhưng vẫn đặt đơn khẩn VOR / Urgent VOR.
 * - PT-04: Đơn Nháp / Chờ duyệt sắp chạm hoặc quá giờ cut-off đặt hàng trong ngày.
 * - PT-05: Đơn VOR / Urgent VOR quá ETA hoặc Backorder treo lâu → gom danh sách hối kho VinFast & báo khách.
 * - PT-06: Hàng đã về kho XDV quá 2–4 ngày nhưng WO chưa xuất lắp / chưa hẹn khách → nhắc đích danh CVDV.
 */




const PARTS_MS_PER_DAY = 24 * 60 * 60 * 1000;

function partsStartOfDay(dt) {
  const d = new Date(dt);
  d.setHours(0, 0, 0, 0);
  return d;
}

function partsDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  return Math.floor((partsStartOfDay(toDt).getTime() - partsStartOfDay(fromDt).getTime()) / PARTS_MS_PER_DAY);
}

function partsFmtDateShort(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function parseCutoffMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Đọc thụ động (100% read-only) các đường dẫn API DMS mà trình duyệt đã tải
 * thông qua Performance Resource Timing API — không can thiệp fetch/XHR của DMS.
 */
function collectObservedDmsApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return { allPaths: [], partOrderCandidates: [], inventoryCandidates: [] };
  }

  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  const seen = new Set();
  const entries = performance.getEntriesByType('resource') || [];
  for (const e of entries) {
    const name = String(e?.name || '');
    if (!name.startsWith(baseOrigin)) continue;
    try {
      const u = new URL(name);
      if (!u.pathname.startsWith(basePathPrefix)) continue;
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) continue;
      // Bỏ qua các endpoint chi tiết có UUID để giữ endpoint danh sách
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) seen.add(cleanRel);
    } catch (_) {
      // bỏ qua URL lỗi
    }
  }

  const allPaths = [...seen].sort();
  const partOrderCandidates = allPaths.filter(
    (p) => /(part|spare|purchase|order|po\b|vor|requisition|procurement)/i.test(p) && !/(work-order|warranty\/claim|towing|files\/)/i.test(p)
  );
  const inventoryCandidates = allPaths.filter(
    (p) => /(inventory|stock|warehouse|on-?hand)/i.test(p) && !/(work-order|warranty\/claim|towing|files\/)/i.test(p)
  );

  return { allPaths, partOrderCandidates, inventoryCandidates };
}

/**
 * Bước 0 cho Phụ tùng: tự dò endpoint Đặt hàng phụ tùng & Tồn kho trên DMS (CHỈ ĐỌC GET).
 * Dừng ngay khi gặp HTTP 401 để bảo vệ phiên đăng nhập DMS.
 */
async function discoverPartsApi({
  client,
  config = {},
  customOrderEndpoint = '',
  customInventoryEndpoint = '',
  onProgress = () => {},
} = {}) {
  const observed = collectObservedDmsApiPaths(config?.api?.baseUrl);

  const orderPool = [
    String(customOrderEndpoint || '').trim(),
    String(config?.parts?.customOrderEndpoint || '').trim(),
    ...observed.partOrderCandidates,
    ...(config?.parts?.candidateOrderEndpoints || []),
  ]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);

  const invPool = [
    String(customInventoryEndpoint || '').trim(),
    String(config?.parts?.customInventoryEndpoint || '').trim(),
    ...observed.inventoryCandidates,
    ...(config?.parts?.candidateInventoryEndpoints || []),
  ]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);

  const uniqueOrderPool = [...new Set(orderPool)];
  const uniqueInvPool = [...new Set(invPool)];

  const triedOrders = [];
  let winningOrderEndpoint = null;
  let orderItems = [];
  let orderRawSample = null;
  let sessionExpired = false;

  for (const ep of uniqueOrderPool) {
    if (sessionExpired) break;
    onProgress(`Đang dò API đơn phụ tùng: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { page: 1, limit: 30 });
      const parsed = extractList(payload);
      triedOrders.push({ endpoint: ep, status: 200, itemCount: parsed.items.length, shape: parsed.shape });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningOrderEndpoint = ep;
        orderItems = parsed.items;
        orderRawSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedOrders.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
      if (st === 401) {
        sessionExpired = true;
        break;
      }
    }
  }

  const triedInventory = [];
  let winningInventoryEndpoint = null;
  let inventoryItems = [];
  let inventoryRawSample = null;

  for (const ep of uniqueInvPool) {
    if (sessionExpired) break;
    onProgress(`Đang dò API tồn kho: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { page: 1, limit: 50 });
      const parsed = extractList(payload);
      triedInventory.push({ endpoint: ep, status: 200, itemCount: parsed.items.length, shape: parsed.shape });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningInventoryEndpoint = ep;
        inventoryItems = parsed.items;
        inventoryRawSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedInventory.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
      if (st === 401) {
        sessionExpired = true;
        break;
      }
    }
  }

  // Đọc thử 1 đơn chi tiết (CHỈ ĐỌC GET) để lấy schema mục items[] bên trong đơn PO
  let orderDetailSampleSchema = null;
  if (winningOrderEndpoint && !sessionExpired && orderItems.length > 0 && orderItems[0]?.id) {
    try {
      const detailPayload = await client.get(`${winningOrderEndpoint}/${encodeURIComponent(orderItems[0].id)}`);
      const detailRec = unwrapDetail(detailPayload).record;
      if (detailRec) orderDetailSampleSchema = buildSchemaTree([detailRec]);
    } catch (_) {
      // Không bắt buộc nếu endpoint không hỗ trợ detail
    }
  }

  return {
    discoveredAt: new Date().toISOString(),
    sessionExpired,
    winningOrderEndpoint,
    winningInventoryEndpoint,
    observedDmsApiPaths: observed.allPaths,
    triedOrders,
    triedInventory,
    orderItems,
    inventoryItems,
    diagnosticJson: {
      dealerCode: config?.dealer?.code || 'S42001',
      winningOrderEndpoint,
      winningInventoryEndpoint,
      observedDmsApiPaths: observed.allPaths,
      triedOrders,
      triedInventory,
      orderDistinctEnums: orderItems.length > 0 ? collectDistinctEnums(orderItems) : {},
      orderSampleSchema: orderRawSample ? buildSchemaTree(orderRawSample) : null,
      orderDetailSampleSchema,
      inventorySampleSchema: inventoryRawSample ? buildSchemaTree(inventoryRawSample) : null,
    },
  };
}

/**
 * Chuẩn hóa loại đơn đặt hàng phụ tùng: URGENT_VOR | VOR | STOCK | OTHER.
 * Hỗ trợ đầy đủ mã SAP/VinFast DMS thật: ZVOR (VOR), ZVOP (Đơn thường), ZVOU/ZUVO/ZVUR (Urgent VOR) & purchaseOrderCategory (STOCK / CUSTOMER).
 */
function classifyPartOrderType(rawTypeText, categoryText = '', deliveryPriority = '') {
  const s = String(rawTypeText || '').trim().toUpperCase();
  const cat = String(categoryText || '').trim().toUpperCase();
  const prio = String(deliveryPriority || '').trim().toUpperCase();

  if (/(ZVOU|ZUVO|ZUVR|ZVUR|URGENT[\s_-]*VOR|UREN[\s_-]*VOR|U-?VOR|EMERGENCY|KHẨN|URGENT)/i.test(`${s} ${prio}`)) {
    return { code: 'URGENT_VOR', label: s ? `Urgent VOR (${s})` : 'Urgent VOR' };
  }
  if (/(^ZVOR$|\bVOR\b|VEHICLE[\s_-]*OFF[\s_-]*ROAD)/i.test(s)) {
    return { code: 'VOR', label: s === 'ZVOR' ? 'VOR (ZVOR)' : 'VOR' };
  }
  if (/(^ZVOP$|^ZSTO$|^ZSTD$|^ZNOR$|STOCK|NORMAL|STANDARD|REGULAR|ROUTINE|THƯỜNG|DỰ TRỮ|TỒN KHO|REPLENISH)/i.test(s)) {
    return { code: 'STOCK', label: s === 'ZVOP' ? 'Đơn thường (ZVOP)' : 'Đơn thường' };
  }
  if (cat === 'CUSTOMER') {
    return { code: 'VOR', label: s ? `Đơn theo xe (${s})` : 'VOR (Theo xe)' };
  }
  if (cat === 'STOCK') {
    return { code: 'STOCK', label: s ? `Đơn thường (${s})` : 'Đơn thường' };
  }
  if (!s) return { code: 'OTHER', label: 'Chưa rõ loại đơn' };
  return { code: 'OTHER', label: String(rawTypeText).trim() };
}

/**
 * Chuẩn hóa trạng thái đơn đặt hàng phụ tùng.
 * Hỗ trợ cả chữ (DRAFT/ORDERED/RECEIVED...) và bảng map mã số status của DMS (`config.parts.statusCodeMap`).
 */
function classifyPartOrderStatus(rawStatus, raw = {}, config = {}) {
  if (raw?.cancelledDate || raw?.cancelledReason) return 'CANCELLED';

  const rawStr = String(rawStatus ?? '').trim();
  const customMap = config?.parts?.statusCodeMap || {};
  const mapped = customMap[rawStr] || customMap[rawStr.toUpperCase()];
  const s = String(mapped || rawStr).trim().toUpperCase();

  if (/(CANCEL|VOID|REJECT|DELETED|HỦY|TỪ CHỐI)/i.test(s)) return 'CANCELLED';
  if (/(RECEIVED|DELIVERED|COMPLETED|GRN|IN_STOCK|ARRIVED|CLOSED|ĐÃ NHẬN|ĐÃ NHẬP|HOÀN THÀNH)/i.test(s)) return 'RECEIVED';
  if (/(BACKORDER|BACK_ORDER|\bBO\b|OUT_OF_STOCK|SHORTAGE|CHỜ HÀNG|THIẾU HÀNG)/i.test(s)) return 'BACKORDER';
  if (/(DRAFT|NEW|CREATED|NHÁP)/i.test(s)) return 'DRAFT';
  if (/(PENDING|WAIT.*APPROV|SUBMITTED|CHỜ DUYỆT)/i.test(s)) return 'PENDING_APPROVAL';
  return 'ORDERED';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chuẩn hóa 1 bản ghi đơn đặt hàng phụ tùng từ JSON thô của DMS (`purchase-orders`).
 */
function normalizePartOrderRecord(raw, config = {}) {
  if (!raw || typeof raw !== 'object') return null;

  // Ưu tiên `purchaseNumber` (VD: S42001PO26121210) — tránh rơi xuống UUID dài `id`
  const orderNumber = String(
    pickFirst(raw, [
      'purchaseNumber',
      'orderNumber',
      'poNumber',
      'purchaseOrderNumber',
      'partOrderNumber',
      'code',
      'number',
      'id',
    ]) || MISSING_DATA_LABEL
  ).trim();
  const isUuidFallback = UUID_RE.test(orderNumber);

  const rawType = pickFirst(raw, [
    'salesOrderType',
    'orderType',
    'purchaseOrderType',
    'partOrderType',
    'type',
    'priority',
    'orderTypeLabel',
  ]);
  const orderCategory = String(pickFirst(raw, ['purchaseOrderCategory', 'orderCategory']) || '').trim().toUpperCase();
  const deliveryPriority = String(pickFirst(raw, ['deliveryPriority']) || '').trim();
  const typeInfo = classifyPartOrderType(rawType, orderCategory, deliveryPriority);

  const rawStatus = String(
    pickFirst(raw, ['status', 'orderStatus', 'poStatus', 'deliveryStatus', 'approvalStatus']) ?? ''
  ).trim();
  const statusIsNumericCode = /^\d+$/.test(rawStatus) && !config?.parts?.statusCodeMap?.[rawStatus];
  const statusGroup = classifyPartOrderStatus(rawStatus, raw, config);

  const workOrderNumber = String(
    pickFirst(raw, [
      'referenceWorkOrderNumber',
      'workOrderNumber',
      'woNumber',
      'repairOrderNumber',
      'workOrder.workOrderNumber',
    ]) || ''
  ).trim();
  const vin = String(pickFirst(raw, ['vin', 'vehicleVin', 'asset.vin', 'workOrder.vin']) || '').trim().toUpperCase();
  const licensePlate = String(
    pickFirst(raw, ['licensePlate', 'plateNumber', 'vehiclePlate', 'workOrder.licensePlate']) || ''
  ).trim();

  // Tách rạch ròi Người tạo đơn PO (Phụ tùng) vs CVDV phụ trách xe
  const orderCreatorName = String(pickFirst(raw, ['createdByName', 'updatedByName', 'requestedByName']) || '').trim();
  const explicitCvdv = String(
    pickFirst(raw, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'workOrder.assignedServiceAdvisorName',
      'advisorName',
    ]) || ''
  ).trim();

  const createdAt = toDateOrNull(pickFirst(raw, ['createdAt', 'orderDate', 'orderedAt', 'submittedAt']));
  const etaDate = toDateOrNull(
    pickFirst(raw, ['expectedDeliveryDate', 'requestDeliveryDate', 'etaDate', 'estimatedDeliveryDate', 'eta', 'promisedDate'])
  );
  const receivedAt = toDateOrNull(
    pickFirst(raw, ['receivedAt', 'deliveredAt', 'grnDate', 'goodsReceivedDate', 'actualDeliveryDate'])
  );

  const rawLines =
    pickFirst(raw, ['items', 'orderItems', 'lineItems', 'partOrderItems', 'parts', 'details']) || [];
  const items = Array.isArray(rawLines) && rawLines.length > 0
    ? rawLines.map((li) => ({
        partCode: String(pickFirst(li, ['partCode', 'partNumber', 'sku', 'productCode', 'code']) || '').trim().toUpperCase(),
        partName: String(pickFirst(li, ['partName', 'productName', 'name', 'description']) || '').trim(),
        orderedQty: toNumberOrNull(pickFirst(li, ['orderedQty', 'quantity', 'qty', 'requestedQuantity'])) || 1,
        receivedQty: toNumberOrNull(pickFirst(li, ['receivedQty', 'deliveredQty', 'grnQty'])) || 0,
        backorderQty: toNumberOrNull(pickFirst(li, ['backorderQty', 'boQty', 'remainingQty'])) || 0,
        etaDate: toDateOrNull(pickFirst(li, ['etaDate', 'expectedDeliveryDate', 'eta'])) || etaDate,
        lineStatus: String(pickFirst(li, ['status', 'deliveryStatus']) || '').toUpperCase(),
      }))
    : pickFirst(raw, ['partCode', 'partNumber', 'sku'])
    ? [
        {
          partCode: String(pickFirst(raw, ['partCode', 'partNumber', 'sku'])).trim().toUpperCase(),
          partName: String(pickFirst(raw, ['partName', 'productName', 'name']) || '').trim(),
          orderedQty: toNumberOrNull(pickFirst(raw, ['orderedQty', 'quantity', 'qty'])) || 1,
          receivedQty: toNumberOrNull(pickFirst(raw, ['receivedQty', 'deliveredQty'])) || 0,
          backorderQty: toNumberOrNull(pickFirst(raw, ['backorderQty', 'boQty'])) || 0,
          etaDate,
          lineStatus: rawStatus.toUpperCase(),
        },
      ]
    : [];

  return {
    id: raw.id || orderNumber,
    orderNumber,
    isUuidFallback,
    orderType: typeInfo.code,
    orderTypeLabel: typeInfo.label,
    salesOrderType: String(rawType || '').trim().toUpperCase(),
    orderCategory,
    deliveryPriority,
    rawStatus,
    statusIsNumericCode,
    statusGroup,
    workOrderNumber,
    vin,
    licensePlate,
    orderCreatorName: orderCreatorName || MISSING_DATA_LABEL,
    cvdvFullName: explicitCvdv || '',
    createdAt,
    etaDate,
    receivedAt,
    items,
    totalOrderQuantity: toNumberOrNull(pickFirst(raw, ['totalOrderQuantity', 'totalQuantity'])),
    totalAmount: toNumberOrNull(
      pickFirst(raw, ['estimatedWholesalesAmount', 'totalRetailBasePrice', 'totalAmount', 'totalPrice', 'grandTotal'])
    ),
    note: String(pickFirst(raw, ['description', 'note', 'remarks', 'dealerNote']) || '').trim(),
    raw,
  };
}

/**
 * Xây map tồn kho theo mã phụ tùng (partCode -> availableQty) từ danh sách tồn kho DMS.
 */
function buildInventoryStockMap(rawInventoryList = []) {
  const map = new Map();
  for (const row of rawInventoryList || []) {
    if (!row || typeof row !== 'object') continue;
    const code = String(pickFirst(row, ['partCode', 'partNumber', 'sku', 'productCode', 'code']) || '')
      .trim()
      .toUpperCase();
    if (!code) continue;
    const qty =
      toNumberOrNull(
        pickFirst(row, ['availableQuantity', 'availableQty', 'onHandQty', 'stockQty', 'quantity', 'qty'])
      ) || 0;
    map.set(code, (map.get(code) || 0) + qty);
  }
  return map;
}

/**
 * Đánh giá toàn bộ danh sách đơn đặt hàng phụ tùng theo bộ rule PT-01..PT-06
 * & sinh tin nhắn Zalo tự nhiên cho Bộ phận Phụ tùng + từng CVDV.
 */
function evaluatePartOrders(rawOrders = [], context = {}, config = {}, nowInput = new Date()) {
  const now = toDateOrNull(nowInput) || new Date();
  const partsCfg = config?.parts || {};
  const maxWait = {
    URGENT_VOR: Number(partsCfg?.maxWaitDays?.urgentVor ?? 2),
    VOR: Number(partsCfg?.maxWaitDays?.vor ?? 4),
    STOCK: Number(partsCfg?.maxWaitDays?.stock ?? 10),
    OTHER: Number(partsCfg?.maxWaitDays?.stock ?? 10),
  };
  const receivedWarnDays = Number(partsCfg?.receivedUninstalledWarnDays ?? 2);
  const receivedRedDays = Number(partsCfg?.receivedUninstalledRedDays ?? 4);
  const dupWindowDays = Number(partsCfg?.duplicateWindowDays ?? 14);
  const routineKeywords = (partsCfg?.routineMaintenanceKeywords || [
    'lọc gió', 'lọc điều hòa', 'gạt mưa', 'nước rửa kính', 'dầu phanh', 'nước làm mát',
  ]).map((k) => String(k).toLowerCase());

  const woByNumber = new Map();
  for (const wo of context.rawWoList || []) {
    const no = String(pickFirst(wo, ['workOrderNumber', 'woNumber', 'code']) || '').trim().toUpperCase();
    if (no) woByNumber.set(no, wo);
  }
  const stockMap =
    context.inventoryMap instanceof Map
      ? context.inventoryMap
      : buildInventoryStockMap(context.rawInventoryList || []);

  const activeEtaWindowDays = Number(partsCfg?.activeEtaWindowDays ?? 21);

  const orders = (rawOrders || [])
    .map((r) => (r && r.statusGroup && r.orderTypeLabel && Array.isArray(r.items) ? r : normalizePartOrderRecord(r, config)))
    .filter(Boolean)
    .map((ord) => {
      // Làm giàu biển số / VIN / họ tên đầy đủ CVDV thật từ lệnh sửa chữa liên kết (referenceWorkOrderNumber)
      const linkedWo = ord.workOrderNumber ? woByNumber.get(ord.workOrderNumber.toUpperCase()) : null;
      if (!linkedWo) return ord;
      const woPlate = String(pickFirst(linkedWo, ['licensePlate', 'plateNumber', 'vehiclePlate']) || '').trim();
      const woVin = String(pickFirst(linkedWo, ['vin', 'vehicleVin']) || '').trim().toUpperCase();
      const woCvdv = String(
        pickFirst(linkedWo, ['assignedServiceAdvisorName', 'serviceAdvisorName', 'advisorName']) || ''
      ).trim();
      return {
        ...ord,
        licensePlate: ord.licensePlate || woPlate,
        vin: ord.vin || woVin,
        cvdvFullName: ord.cvdvFullName || woCvdv,
      };
    });

  // Lập index phát hiện đặt trùng mã PT trên cùng VIN hoặc WO trong 14 ngày (PT-02)
  const dupGroups = new Map();
  for (const ord of orders) {
    if (ord.statusGroup === 'CANCELLED') continue;
    const entityKey = ord.vin || (ord.workOrderNumber ? `WO:${ord.workOrderNumber.toUpperCase()}` : '');
    if (!entityKey) continue;
    for (const li of ord.items) {
      if (!li.partCode) continue;
      const key = `${entityKey}::${li.partCode}`;
      if (!dupGroups.has(key)) dupGroups.set(key, []);
      dupGroups.get(key).push(ord);
    }
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const cutoffMins = {
    URGENT_VOR: parseCutoffMinutes(partsCfg?.cutoffTime?.urgentVor || '15:30'),
    VOR: parseCutoffMinutes(partsCfg?.cutoffTime?.vor || '14:30'),
    STOCK: parseCutoffMinutes(partsCfg?.cutoffTime?.stock || '16:30'),
  };

  const results = [];
  for (const ord of orders) {
    if (ord.statusGroup === 'CANCELLED') continue;
    const findings = [];
    const add = (ruleId, severity, message, action, target = 'PARTS') => {
      findings.push({ ruleId, severity, message, action, target });
    };

    const isVorFamily = ord.orderType === 'VOR' || ord.orderType === 'URGENT_VOR';
    const linkedWo = ord.workOrderNumber ? woByNumber.get(ord.workOrderNumber.toUpperCase()) : null;
    const linkedWoStatus = String(linkedWo?.status || linkedWo?.workOrderStatus || '').toUpperCase();
    const linkedWoClosed = Boolean(
      linkedWo && (/(CLOSED|COMPLETED|INVOICED|CANCEL|ĐÓNG|HOÀN THÀNH)/i.test(linkedWoStatus) || linkedWo.invoicedDate)
    );
    const waitDays = ord.createdAt ? partsDiffDays(ord.createdAt, now) : null;
    const overdueEtaDays = ord.etaDate ? partsDiffDays(ord.etaDate, now) : null;
    // Nếu status của DMS là mã số chưa ánh xạ ("2", "3"...) và WO đã đóng hoặc đơn cũ hơn activeEtaWindowDays → coi là đơn lịch sử đã xử lý để tránh báo đỏ oan
    const isLikelyHistoricalFulfilled =
      Boolean(ord.statusIsNumericCode) &&
      (linkedWoClosed ||
        (overdueEtaDays !== null && overdueEtaDays > activeEtaWindowDays) ||
        (waitDays !== null && waitDays > activeEtaWindowDays));

    // PT-01: Kiểm soát đúng loại đơn VOR / Urgent VOR
    if (isVorFamily && !isLikelyHistoricalFulfilled) {
      if (!ord.workOrderNumber) {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} nhưng thiếu mã lệnh sửa chữa (WO).`,
          `Đơn ${ord.orderNumber} (${ord.orderTypeLabel}) bắt buộc gắn đúng mã WO xe đang nằm xưởng nha, không gắn WO là dễ bị hãng phạt đó.`
        );
      } else if (linkedWo && linkedWoClosed && !ord.statusIsNumericCode && ord.statusGroup !== 'RECEIVED') {
        add(
          'PT-01',
          SEVERITY.RED,
          `Đơn ${ord.orderTypeLabel} gắn WO ${ord.workOrderNumber} nhưng WO này đã đóng (${linkedWoStatus || 'INVOICED'}).`,
          `WO ${ord.workOrderNumber} đã đóng rồi mà vẫn đang treo đơn ${ord.orderNumber} (${ord.orderTypeLabel}), check lại kẻo đặt nhầm nha.`
        );
      }

      const routineHits = ord.items.filter((li) =>
        routineKeywords.some((kw) => `${li.partName} ${ord.note}`.toLowerCase().includes(kw))
      );
      if (routineHits.length > 0) {
        add(
          'PT-01',
          SEVERITY.YELLOW,
          `Đơn ${ord.orderTypeLabel} có mã nghi hàng bảo dưỡng thường (${routineHits.map((x) => x.partName || x.partCode).slice(0, 2).join(', ')}).`,
          `Soát lại mấy mã bảo dưỡng thường trên đơn ${ord.orderNumber} (${ord.orderTypeLabel}) xem có thật sự xe nằm xưởng không nha, tránh bị cắt hỗ trợ VOR.`
        );
      }
    }

    // PT-02: Đặt trùng mã phụ tùng trên cùng VIN/WO trong 14 ngày
    const entityKey = ord.vin || (ord.workOrderNumber ? `WO:${ord.workOrderNumber.toUpperCase()}` : '');
    if (entityKey && !isLikelyHistoricalFulfilled) {
      for (const li of ord.items) {
        if (!li.partCode) continue;
        const siblings = (dupGroups.get(`${entityKey}::${li.partCode}`) || []).filter((other) => {
          if (other.orderNumber === ord.orderNumber) return false;
          if (!ord.createdAt || !other.createdAt) return true;
          return Math.abs(partsDiffDays(ord.createdAt, other.createdAt) ?? 0) <= dupWindowDays;
        });
        if (siblings.length > 0) {
          add(
            'PT-02',
            SEVERITY.RED,
            `Đặt trùng mã ${li.partCode}${li.partName ? ` (${li.partName})` : ''} với đơn ${siblings[0].orderNumber} trên cùng xe.`,
            `Mã ${li.partCode} đang bị đặt trùng giữa đơn ${ord.orderNumber} với đơn ${siblings[0].orderNumber}, check hủy bớt 1 đơn giúp a kẻo dư tồn kho nha.`
          );
          break;
        }
      }
    }

    // PT-03: Kho S42001 đang có tồn nhưng vẫn đặt VOR / Urgent VOR
    if (isVorFamily && ord.statusGroup !== 'RECEIVED' && !isLikelyHistoricalFulfilled && stockMap.size > 0) {
      const inStockParts = ord.items.filter((li) => li.partCode && (stockMap.get(li.partCode) || 0) > 0);
      if (inStockParts.length > 0) {
        const desc = inStockParts
          .slice(0, 2)
          .map((p) => `${p.partCode} (tồn ${stockMap.get(p.partCode)})`)
          .join(', ');
        add(
          'PT-03',
          SEVERITY.RED,
          `Kho S42001 đang còn tồn ${desc} nhưng lại đặt đơn ${ord.orderTypeLabel}.`,
          `Kho mình đang còn tồn ${desc}, check lấy hàng kho ra lắp trước chứ đừng đẩy đơn ${ord.orderNumber} (${ord.orderTypeLabel}) nha.`
        );
      }
    }

    // PT-04: Sắp trễ / quá giờ cut-off trong ngày cho đơn Nháp / Chờ duyệt
    if (ord.statusGroup === 'DRAFT' || ord.statusGroup === 'PENDING_APPROVAL') {
      const cut = cutoffMins[ord.orderType] ?? cutoffMins.STOCK;
      if (cut !== null) {
        const minsLeft = cut - nowMinutes;
        if (minsLeft <= 60) {
          const cutText =
            ord.orderType === 'URGENT_VOR'
              ? partsCfg?.cutoffTime?.urgentVor || '15:30'
              : ord.orderType === 'VOR'
              ? partsCfg?.cutoffTime?.vor || '14:30'
              : partsCfg?.cutoffTime?.stock || '16:30';
          const sev = minsLeft <= 15 ? SEVERITY.RED : SEVERITY.YELLOW;
          const timeMsg = minsLeft < 0 ? `đã quá giờ cut-off ${cutText}` : `chỉ còn ${minsLeft} phút tới giờ cut-off ${cutText}`;
          add(
            'PT-04',
            sev,
            `Đơn ${ord.orderTypeLabel} vẫn đang ${ord.statusGroup === 'DRAFT' ? 'Nháp' : 'Chờ duyệt'} (${timeMsg}).`,
            `Duyệt đẩy đơn ${ord.orderNumber} (${ord.orderTypeLabel}) lên hãng liền kẻo trễ giờ cut-off ${cutText} bị dời giao thêm 1 ngày nha.`
          );
        }
      }
    }

    // PT-05: Quá ETA hoặc Backorder treo lâu (chỉ báo đơn đang hoạt động, bỏ qua đơn lịch sử đã đóng/quá cũ khi status là mã số)
    if ((ord.statusGroup === 'ORDERED' || ord.statusGroup === 'BACKORDER') && !isLikelyHistoricalFulfilled) {
      const limitDays = maxWait[ord.orderType] ?? 4;
      const isBackorder =
        ord.statusGroup === 'BACKORDER' ||
        ord.items.some((li) => li.backorderQty > 0 || /BACKORDER|\bBO\b/i.test(li.lineStatus));

      if (overdueEtaDays !== null && overdueEtaDays > 0) {
        const cvdvNote = ord.cvdvFullName ? ` và báo ${ord.cvdvFullName} gọi cập nhật khách` : '';
        add(
          'PT-05',
          SEVERITY.RED,
          `Quá hạn ETA ${overdueEtaDays} ngày (ETA ${partsFmtDateShort(ord.etaDate)}).`,
          `Check tiến độ đơn ${ord.orderNumber} (${ord.orderTypeLabel}, quá ETA ${overdueEtaDays} ngày) với kho hãng${cvdvNote} nha.`,
          isVorFamily || ord.workOrderNumber ? 'BOTH' : 'PARTS'
        );
      } else if (isBackorder || (!ord.statusIsNumericCode && waitDays !== null && waitDays > limitDays)) {
        const reason = isBackorder
          ? `đang Backorder (chờ hàng hãng${waitDays !== null ? `, mở ${waitDays} ngày` : ''})`
          : `đã đặt ${waitDays} ngày (> ngưỡng ${limitDays} ngày) chưa thấy hàng về`;
        add(
          'PT-05',
          SEVERITY.RED,
          `${reason}.`,
          `Check lại tiến độ đơn ${ord.orderNumber} (${ord.orderTypeLabel}, ${reason}) với kho hãng giúp a nha.`,
          isVorFamily || ord.workOrderNumber ? 'BOTH' : 'PARTS'
        );
      }
    }

    // PT-06: Hàng đã về kho XDV nhưng quá 2–4 ngày chưa lắp / chưa đóng WO
    if (ord.statusGroup === 'RECEIVED' && ord.receivedAt && (!linkedWo || !linkedWoClosed)) {
      const daysInStock = partsDiffDays(ord.receivedAt, now);
      if (daysInStock !== null && daysInStock >= receivedWarnDays && (ord.workOrderNumber || ord.vin)) {
        const sev = daysInStock >= receivedRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
        const carRef = ord.licensePlate || ord.workOrderNumber || ord.vin;
        add(
          'PT-06',
          sev,
          `Hàng đã về kho ${daysInStock} ngày (từ ${partsFmtDateShort(ord.receivedAt)}) nhưng WO ${ord.workOrderNumber || '--'} chưa đóng/chưa xuất lắp.`,
          `Đơn ${ord.orderNumber} (${carRef}) về kho ${daysInStock} ngày rồi, gọi hẹn khách vô lắp sớm kẻo tồn kho với kéo dài ngày lưu xưởng nha.`,
          'CVDV'
        );
      }
    }

    const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
    const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
    const severity = hasRed ? SEVERITY.RED : hasYellow ? SEVERITY.YELLOW : SEVERITY.GREEN;

    results.push({
      ...ord,
      waitDays,
      overdueEtaDays,
      isLikelyHistoricalFulfilled,
      severity,
      findings,
      topIssue: findings[0]?.message || (isLikelyHistoricalFulfilled ? 'Đơn cũ / WO đã đóng' : 'Đang đúng tiến độ'),
    });
  }

  results.sort((a, b) => {
    const rank = { RED: 0, YELLOW: 1, GREEN: 2 };
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
    const typeRank = { URGENT_VOR: 0, VOR: 1, STOCK: 2, OTHER: 3 };
    return (typeRank[a.orderType] ?? 9) - (typeRank[b.orderType] ?? 9);
  });

  // Gom tin nhắn Zalo cho Bộ phận Phụ tùng (dùng mã đơn hàng gọn đẹp như S42001PO26121210)
  const partsTeamIssues = results.filter((r) =>
    r.findings.some((f) => (f.target === 'PARTS' || f.target === 'BOTH') && f.severity === SEVERITY.RED)
  );
  const partsLines = [];
  if (partsTeamIssues.length > 0) {
    partsLines.push(`Bộ phận Phụ tùng ơi, check xử lý dùm a ${partsTeamIssues.length} đơn đặt hàng này nha:`);
    partsTeamIssues.slice(0, 12).forEach((ord, idx) => {
      const meta = [
        ord.orderTypeLabel,
        ord.licensePlate || (ord.workOrderNumber ? `WO ${ord.workOrderNumber}` : ''),
      ]
        .filter(Boolean)
        .join(' - ');
      const act = ord.findings.find((f) => f.severity === SEVERITY.RED)?.action || ord.topIssue;
      partsLines.push(`${idx + 1}. Đơn ${ord.orderNumber}${meta ? ` (${meta})` : ''}: ${act}`);
    });
    if (partsTeamIssues.length > 12) {
      partsLines.push(`(...và còn ${partsTeamIssues.length - 12} đơn nữa trong bảng Phụ tùng)`);
    }
    partsLines.push('Check xong báo lại a để cập nhật cho CVDV với khách nha!');
  }

  // Gom tin nhắn Zalo cho từng CVDV (CHỈ các đơn theo xe VOR/Urgent VOR/có WO có họ tên CVDV thật, KHÔNG gán nhầm đơn STOCK vào nhân viên Phụ tùng)
  const cvdvMap = new Map();
  for (const ord of results) {
    const isCustomerCarOrder = ord.orderType === 'VOR' || ord.orderType === 'URGENT_VOR' || Boolean(ord.workOrderNumber || ord.licensePlate || ord.vin);
    if (!isCustomerCarOrder) continue;
    const cvdvFindings = ord.findings.filter(
      (f) => (f.target === 'CVDV' || f.target === 'BOTH') && (f.severity === SEVERITY.RED || f.ruleId === 'PT-06')
    );
    if (cvdvFindings.length === 0) continue;
    const name = ord.cvdvFullName || MISSING_DATA_LABEL;
    if (!cvdvMap.has(name)) cvdvMap.set(name, []);
    cvdvMap.get(name).push({ ord, findings: cvdvFindings });
  }

  const zaloByCvdv = [];
  for (const [cvdvFullName, entries] of cvdvMap.entries()) {
    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`Mấy đơn phụ tùng theo xe này đang chậm / cần hẹn khách (anh em CVDV phụ trách nhận xử lý giúp a nha):`);
    } else {
      lines.push(`${cvdvFullName} ơi, check phụ tùng mấy đơn này để báo khách giúp a nha:`);
    }
    entries.slice(0, 10).forEach(({ ord, findings }, idx) => {
      const carMeta = [ord.licensePlate, ord.workOrderNumber ? `WO ${ord.workOrderNumber}` : ''].filter(Boolean).join(' - ');
      const partTxt = ord.items[0]?.partName || ord.items[0]?.partCode || (ord.totalOrderQuantity ? `${ord.totalOrderQuantity} món` : '');
      const header = `Đơn ${ord.orderNumber}${carMeta ? ` (${carMeta})` : ''}${partTxt ? ` - ${partTxt}` : ''}`;
      const f = findings[0];
      if (f.ruleId === 'PT-06') {
        lines.push(`${idx + 1}. ${header}: hàng về kho mấy ngày rồi, gọi hẹn khách vô lắp sớm giúp a nha.`);
      } else {
        const cleanMsg = String(f.message || '').replace(/\.$/, '');
        lines.push(`${idx + 1}. ${header}: ${ord.orderTypeLabel} đang ${cleanMsg.toLowerCase()}, gọi báo trước cho khách yên tâm kẻo khách gọi tổng đài nha.`);
      }
    });
    if (entries.length > 10) {
      lines.push(`(...và còn ${entries.length - 10} đơn nữa trong bảng Phụ tùng)`);
    }
    lines.push('Gọi khách xong nhắn lại a nắm nha!');
    zaloByCvdv.push({ cvdvFullName, count: entries.length, zaloMessage: lines.join('\n') });
  }

  return {
    scannedAt: now.toISOString(),
    total: results.length,
    hasUnmappedNumericStatus: results.some((r) => r.statusIsNumericCode),
    byType: {
      URGENT_VOR: results.filter((r) => r.orderType === 'URGENT_VOR').length,
      VOR: results.filter((r) => r.orderType === 'VOR').length,
      STOCK: results.filter((r) => r.orderType === 'STOCK').length,
      OTHER: results.filter((r) => r.orderType === 'OTHER').length,
    },
    counts: {
      red: results.filter((r) => r.severity === SEVERITY.RED).length,
      yellow: results.filter((r) => r.severity === SEVERITY.YELLOW).length,
      green: results.filter((r) => r.severity === SEVERITY.GREEN).length,
      backorderOrOverdue: results.filter((r) => r.findings.some((f) => f.ruleId === 'PT-05')).length,
      receivedUninstalled: results.filter((r) => r.findings.some((f) => f.ruleId === 'PT-06')).length,
      wrongTypeOrDup: results.filter((r) => r.findings.some((f) => ['PT-01', 'PT-02', 'PT-03'].includes(f.ruleId))).length,
    },
    items: results,
    zaloForPartsTeam: partsLines.join('\n'),
    zaloByCvdv,
  };
}

// === src/revenue-report.js ===
/**
 * Module Báo cáo Doanh thu Dịch vụ Phụ tùng Hàng ngày – XDV VinFast Sa Đéc (S42001)
 * CHỈ ĐỌC (GET-only) từ dữ liệu Lệnh sửa chữa (work-orders) trên DMS.
 *
 * Cấu trúc 7 cột chuẩn theo bảng mẫu S42001:
 *   XDV XE VINFAST | TỔNG PS TRONG NGÀY | LUỸ KẾ T.<tháng> | CHỈ TIÊU T.<tháng> | % THỰC HIỆN | LUỸ KẾ <năm> | Đầu kì
 *
 * Đầy đủ 4 nhóm:
 *   1. Lượt xe vào XDV (1. Bảo hành + Trong đó Update PM · 2. SC · 3. ĐS)
 *   2. Doanh thu DVPT (1. BH [1.1 PT, 1.2 CLĐ, Trong đó Update PM] · 2. SC [2.1 PT, 2.2 CLĐ] · 3. ĐS [3.1 PT & VT sơn, 3.2 CLĐ] · 4. Nội bộ)
 *   3. Doanh thu Phụ kiện · Vỏ xe · Carcare
 *   4. Doanh thu theo từng CVDV (HỌ TÊN ĐẦY ĐỦ từ DMS, không nhầm 3 anh Phúc)
 */


function revToYmd(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function revFormatDateVi(ymdStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymdStr || '').trim());
  if (!m) return String(ymdStr || '');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function revFmtInt(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '-';
  const rounded = Math.round(Number(n));
  if (rounded === 0) return '-';
  return rounded.toLocaleString('vi-VN');
}

function revFmtPct(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) return '--';
  return `${pct.toFixed(2).replace('.', ',')}%`;
}

function revStripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function revMatchesAny(haystackLower, keywords = []) {
  if (!haystackLower || !Array.isArray(keywords)) return false;
  return keywords.some((kw) => {
    const k = String(kw || '').toLowerCase();
    return k && haystackLower.includes(k);
  });
}

function revPickMoney(obj, vatMode = 'excl_tax', vatRate = 0.08, keysExcl = [], keysIncl = [], strictKeysOnly = false) {
  if (!obj || typeof obj !== 'object') return null;
  const exclList = strictKeysOnly
    ? keysExcl
    : [
        ...keysExcl,
        'amountExclTax',
        'amountBeforeTax',
        'amountAfterDiscount',
        'netAmount',
        'totalExclTax',
        'totalAmountExclTax',
        'subTotal',
        'subtotal',
      ];
  const inclList = strictKeysOnly
    ? keysIncl
    : [
        ...keysIncl,
        'amountInclTax',
        'totalInclTax',
        'totalAmountInclTax',
        'grandTotal',
        'totalAmount',
        'amount',
        'totalPrice',
      ];
  const excl = toNumberOrNull(pickFirst(obj, exclList));
  const incl = toNumberOrNull(pickFirst(obj, inclList));

  if (vatMode === 'incl_tax') {
    if (incl !== null) return incl;
    if (excl !== null) return Math.round(excl * (1 + vatRate));
    return null;
  }
  // Mặc định trước VAT (excl_tax)
  if (excl !== null) return excl;
  if (incl !== null) {
    const taxAmt = toNumberOrNull(pickFirst(obj, ['taxAmount', 'vatAmount', 'totalTaxAmount']));
    if (taxAmt !== null && !strictKeysOnly && incl >= taxAmt) return incl - taxAmt;
    return Math.round(incl / (1 + vatRate));
  }
  return null;
}

function revDetectBucketFromText(text, billClass, kwCfg) {
  const bc = String(billClass || '').trim().toUpperCase();
  const hay = String(text || '').toLowerCase();

  if (bc === 'I' || bc === 'INTERNAL' || bc === 'PDI' || revMatchesAny(hay, kwCfg.internal)) {
    return 'INTERNAL';
  }
  if (bc === 'W' || bc === 'WARRANTY' || bc === 'CAMPAIGN' || bc === 'RECALL' || /(bảo hành|warranty|chiến dịch|campaign|recall)/i.test(hay)) {
    return 'WARRANTY';
  }
  if (bc === 'BP' || bc === 'BODY' || bc === 'PAINT' || bc === 'INSURANCE' || revMatchesAny(hay, kwCfg.bodyPaint)) {
    return 'BODY_PAINT';
  }
  return 'REPAIR';
}

function revIsClosedOrInvoicedWo(wo, dateMode = 'invoiced') {
  const st = String(wo?.status || wo?.workOrderStatus || '').toUpperCase();
  if (/(CANCEL|VOID|DELETED|DRAFT|OPEN|NEW|HỦY|NHÁP)/i.test(st) && !wo?.invoicedDate) {
    return { eligible: false, accountingDate: null };
  }
  if (/(CANCEL|VOID|DELETED|HỦY)/i.test(st)) {
    return { eligible: false, accountingDate: null };
  }

  const invDt = toDateOrNull(pickFirst(wo, ['invoicedDate', 'invoiceDate', 'settledAt', 'paidAt']));
  const endDt = toDateOrNull(pickFirst(wo, ['serviceEndTime', 'completedAt', 'closedAt']));

  if (dateMode === 'service_end') {
    const dt = endDt || invDt;
    if (!dt) return { eligible: false, accountingDate: null };
    return { eligible: true, accountingDate: dt };
  }

  // Mặc định theo ngày quyết toán (invoicedDate); nếu DMS dùng trạng thái CLOSED/COMPLETED/INVOICED mà không tách trường invoicedDate thì fallback sang serviceEndTime
  if (invDt) return { eligible: true, accountingDate: invDt };
  if (/(CLOSED|COMPLETED|INVOICED|SETTLED|FINISHED|DONE|ĐÓNG|HOÀN THÀNH|QUYẾT TOÁN)/i.test(st) && endDt) {
    return { eligible: true, accountingDate: endDt };
  }
  return { eligible: false, accountingDate: null };
}

/**
 * Phân tích doanh thu và phân loại 1 Lệnh sửa chữa (WO) đã quyết toán / hoàn thành.
 */
function classifyWorkOrderRevenue(rawWo, config = {}, options = {}) {
  if (!rawWo || typeof rawWo !== 'object') return null;
  const revCfg = config?.revenueReport || {};
  const kwCfg = revCfg.keywords || {};
  const vatMode = options.vatMode || revCfg.defaultVatMode || 'excl_tax';
  const vatRate = Number(revCfg.vatRate ?? 0.08);
  const dateMode = options.dateMode || 'invoiced';

  const { eligible, accountingDate } = revIsClosedOrInvoicedWo(rawWo, dateMode);
  if (!eligible || !accountingDate) return null;

  const ymd = revToYmd(accountingDate);
  const cvdvFullName = String(
    pickFirst(rawWo, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'serviceAdvisor.fullName',
      'serviceAdvisor.name',
      'advisorName',
      'createdByName',
    ]) || MISSING_DATA_LABEL
  ).trim();

  const woMetaText = [
    rawWo.workType,
    rawWo.orderType,
    rawWo.serviceType,
    rawWo.repairType,
    rawWo.jobType,
    rawWo.customerRequest,
    rawWo.serviceCampaignNo,
  ]
    .filter(Boolean)
    .join(' ');
  const woBillClass = pickFirst(rawWo, ['billClassification', 'paymentType', 'chargeType']) || '';
  const defaultBucket = revDetectBucketFromText(woMetaText, woBillClass, kwCfg);

  const laborLines =
    pickFirst(rawWo, ['workOrderLineItems', 'lineItems', 'laborItems', 'services']) || [];
  const partLines =
    pickFirst(rawWo, ['partLineItems', 'parts', 'materialItems', 'spareParts']) || [];

  const breakdown = {
    revWarrantyParts: 0,
    revWarrantyLabor: 0,
    revUpdatePm: 0,
    revRepairParts: 0,
    revRepairLabor: 0,
    revBodyPaintParts: 0,
    revBodyPaintLabor: 0,
    revInternal: 0,
    revAccessories: 0,
    revTires: 0,
    revCarcare: 0,
    hasUpdatePm: false,
    hasWarranty: false,
    hasBodyPaint: false,
    hasRepair: false,
    hasInternal: false,
  };

  let parsedLineTotal = 0;

  if (Array.isArray(laborLines) && laborLines.length > 0) {
    for (const li of laborLines) {
      if (!li || typeof li !== 'object') continue;
      const st = String(li.status || '').toUpperCase();
      if (/CANCEL|VOID|DELETED|REJECT/i.test(st)) continue;
      const name = String(pickFirst(li, ['laborName', 'serviceName', 'name', 'description']) || '');
      const code = String(pickFirst(li, ['laborCode', 'serviceCode', 'code']) || '');
      const bc = pickFirst(li, ['billClassification', 'paymentType', 'payType', 'chargeType']) || woBillClass;
      const hasCampaign = Array.isArray(li.campaigns) && li.campaigns.length > 0;
      const text = `${code} ${name} ${li.pscName || ''}`;
      const textLower = text.toLowerCase();

      const amt =
        revPickMoney(li, vatMode, vatRate, ['laborAmountExclTax', 'amountAfterDiscount'], ['laborAmountInclTax']) ??
        0;
      parsedLineTotal += amt;

      const bucket = hasCampaign ? 'WARRANTY' : revDetectBucketFromText(`${text} ${woMetaText}`, bc, kwCfg);
      const isPm = revMatchesAny(textLower, kwCfg.updatePm);
      const isCarcare = revMatchesAny(textLower, kwCfg.carcare);
      const isAcc = revMatchesAny(textLower, kwCfg.accessories);

      if (isCarcare && bucket !== 'WARRANTY' && bucket !== 'INTERNAL') {
        breakdown.revCarcare += amt;
      }
      if (isAcc && bucket !== 'WARRANTY' && bucket !== 'INTERNAL') {
        breakdown.revAccessories += amt;
      }

      if (bucket === 'INTERNAL') {
        breakdown.revInternal += amt;
        breakdown.hasInternal = true;
      } else if (bucket === 'WARRANTY') {
        breakdown.revWarrantyLabor += amt;
        breakdown.hasWarranty = true;
        if (isPm) {
          breakdown.revUpdatePm += amt;
          breakdown.hasUpdatePm = true;
        }
      } else if (bucket === 'BODY_PAINT') {
        breakdown.revBodyPaintLabor += amt;
        breakdown.hasBodyPaint = true;
      } else {
        breakdown.revRepairLabor += amt;
        breakdown.hasRepair = true;
      }
    }
  }

  if (Array.isArray(partLines) && partLines.length > 0) {
    for (const pi of partLines) {
      if (!pi || typeof pi !== 'object') continue;
      const st = String(pi.status || '').toUpperCase();
      if (/CANCEL|VOID|DELETED|REJECT/i.test(st)) continue;
      const name = String(pickFirst(pi, ['partName', 'productName', 'name', 'description']) || '');
      const code = String(pickFirst(pi, ['partCode', 'partNumber', 'sku', 'code']) || '');
      const cat = String(pickFirst(pi, ['category', 'partCategory', 'productCategory', 'groupName']) || '');
      const bc = pickFirst(pi, ['billClassification', 'paymentType', 'payType', 'chargeType']) || woBillClass;
      const text = `${code} ${name} ${cat}`;
      const textLower = text.toLowerCase();

      const amt =
        revPickMoney(pi, vatMode, vatRate, ['partAmountExclTax', 'amountAfterDiscount'], ['partAmountInclTax']) ??
        0;
      parsedLineTotal += amt;

      const bucket = revDetectBucketFromText(`${text} ${woMetaText}`, bc, kwCfg);
      if (bucket !== 'WARRANTY' && bucket !== 'INTERNAL') {
        if (revMatchesAny(textLower, kwCfg.accessories)) breakdown.revAccessories += amt;
        if (revMatchesAny(textLower, kwCfg.tires)) breakdown.revTires += amt;
        if (revMatchesAny(textLower, kwCfg.carcare)) breakdown.revCarcare += amt;
      }

      if (bucket === 'INTERNAL') {
        breakdown.revInternal += amt;
        breakdown.hasInternal = true;
      } else if (bucket === 'WARRANTY') {
        breakdown.revWarrantyParts += amt;
        breakdown.hasWarranty = true;
      } else if (bucket === 'BODY_PAINT') {
        breakdown.revBodyPaintParts += amt;
        breakdown.hasBodyPaint = true;
      } else {
        breakdown.revRepairParts += amt;
        breakdown.hasRepair = true;
      }
    }
  }

  // Fallback nếu WO trên danh sách không kèm lineItems/partLineItems -> đọc trực tiếp tổng tiền trên WO
  const hasLineItems =
    (Array.isArray(laborLines) && laborLines.length > 0) ||
    (Array.isArray(partLines) && partLines.length > 0);
  if (!hasLineItems || parsedLineTotal === 0) {
    const woLaborAmt =
      revPickMoney(
        rawWo,
        vatMode,
        vatRate,
        ['totalLaborAmountExclTax', 'laborAmountExclTax', 'requestedLaborAmountExclTax', 'laborAmount', 'totalLaborCost'],
        ['totalLaborAmountInclTax', 'laborAmountInclTax', 'requestedLaborAmountInclTax'],
        true
      ) || 0;
    const woPartsAmt =
      revPickMoney(
        rawWo,
        vatMode,
        vatRate,
        ['totalPartsAmountExclTax', 'partsAmountExclTax', 'requestedPartsAmountExclTax', 'partsAmount', 'totalPartsCost'],
        ['totalPartsAmountInclTax', 'partsAmountInclTax', 'requestedPartsAmountInclTax'],
        true
      ) || 0;
    const woTotalAmt =
      revPickMoney(
        rawWo,
        vatMode,
        vatRate,
        ['totalAmountExclTax', 'totalExclTax', 'totalAmountAfterDiscount', 'netTotal', 'subTotal'],
        ['totalAmountInclTax', 'totalInclTax', 'grandTotal', 'totalAmount', 'finalAmount']
      ) || 0;

    const effectiveLabor = woLaborAmt > 0 ? woLaborAmt : woPartsAmt === 0 ? woTotalAmt : Math.max(0, woTotalAmt - woPartsAmt);
    const effectiveParts = woPartsAmt;
    const isPmWo = revMatchesAny(woMetaText.toLowerCase(), kwCfg.updatePm);

    if (defaultBucket === 'INTERNAL') {
      breakdown.revInternal = effectiveLabor + effectiveParts;
      breakdown.hasInternal = true;
    } else if (defaultBucket === 'WARRANTY') {
      breakdown.revWarrantyLabor = effectiveLabor;
      breakdown.revWarrantyParts = effectiveParts;
      breakdown.hasWarranty = true;
      if (isPmWo) {
        breakdown.revUpdatePm = effectiveLabor + effectiveParts;
        breakdown.hasUpdatePm = true;
      }
    } else if (defaultBucket === 'BODY_PAINT') {
      breakdown.revBodyPaintLabor = effectiveLabor;
      breakdown.revBodyPaintParts = effectiveParts;
      breakdown.hasBodyPaint = true;
    } else {
      breakdown.revRepairLabor = effectiveLabor;
      breakdown.revRepairParts = effectiveParts;
      breakdown.hasRepair = true;
    }
  }

  const revWarranty = breakdown.revWarrantyParts + breakdown.revWarrantyLabor;
  const revRepair = breakdown.revRepairParts + breakdown.revRepairLabor;
  const revBodyPaint = breakdown.revBodyPaintParts + breakdown.revBodyPaintLabor;
  const revTotal = revWarranty + revRepair + revBodyPaint + breakdown.revInternal;

  // Xác định loại lượt xe chính của WO (ưu tiên nhóm chiếm doanh thu lớn nhất, đảm bảo 1 WO = 1 lượt xe chính)
  let primaryVisit = 'REPAIR';
  if (revBodyPaint > 0 && revBodyPaint >= revWarranty && revBodyPaint >= revRepair) {
    primaryVisit = 'BODY_PAINT';
  } else if (revWarranty > 0 && revWarranty >= revRepair) {
    primaryVisit = 'WARRANTY';
  } else if (breakdown.hasBodyPaint && !breakdown.hasWarranty && !breakdown.hasRepair) {
    primaryVisit = 'BODY_PAINT';
  } else if (breakdown.hasWarranty && !breakdown.hasRepair) {
    primaryVisit = 'WARRANTY';
  } else if (defaultBucket === 'BODY_PAINT') {
    primaryVisit = 'BODY_PAINT';
  } else if (defaultBucket === 'WARRANTY') {
    primaryVisit = 'WARRANTY';
  }

  return {
    workOrderNumber: String(pickFirst(rawWo, ['workOrderNumber', 'woNumber', 'code', 'id']) || ''),
    licensePlate: String(pickFirst(rawWo, ['licensePlate', 'plateNumber']) || ''),
    vin: String(pickFirst(rawWo, ['vin', 'vehicleVin']) || ''),
    cvdvFullName,
    ymd,
    primaryVisit,
    isUpdatePmVisit: breakdown.hasUpdatePm && primaryVisit === 'WARRANTY',
    hasLineItems,
    ...breakdown,
    revWarranty,
    revRepair,
    revBodyPaint,
    revTotal,
  };
}

function revMatchCvdvPreset(cvdvFullName, presets = []) {
  const norm = revStripAccents(cvdvFullName);
  if (!norm) return null;
  // Ưu tiên khớp cụm 2 từ trước (VD "hoang phuc", "hong phuc") để không bao giờ nhầm giữa 3 anh Phúc
  const sorted = [...presets].sort((a, b) => {
    const maxA = Math.max(...(a.matchKeywords || []).map((k) => k.length), 0);
    const maxB = Math.max(...(b.matchKeywords || []).map((k) => k.length), 0);
    return maxB - maxA;
  });
  for (const p of sorted) {
    for (const rawKw of p.matchKeywords || []) {
      const kw = revStripAccents(rawKw);
      if (!kw) continue;
      if (kw.includes(' ')) {
        if (norm.includes(kw)) return p;
      } else {
        // Khớp tên cuối (từ cuối cùng trong họ tên đầy đủ)
        const tokens = norm.split(/\s+/);
        if (tokens[tokens.length - 1] === kw) return p;
      }
    }
  }
  return null;
}

/**
 * Tổng hợp Báo cáo Doanh thu Dịch vụ Phụ tùng Hàng ngày theo đúng 7 cột mẫu S42001.
 */
function buildDailyRevenueReport(rawWoList = [], options = {}, config = {}) {
  const revCfg = config?.revenueReport || {};
  const reportDate = options.reportDate || revToYmd(new Date());
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  const year = dateParts ? Number(dateParts[1]) : new Date().getFullYear();
  const month = dateParts ? Number(dateParts[2]) : new Date().getMonth() + 1;
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;

  const targets = { ...(revCfg.monthlyTargets || {}), ...(options.monthlyTargetsOverride || {}) };
  const openings = { ...(revCfg.ytdOpening || {}), ...(options.ytdOpeningOverride || {}) };
  const cvdvPresets = Array.isArray(options.cvdvPresetsOverride) && options.cvdvPresetsOverride.length > 0
    ? options.cvdvPresetsOverride
    : revCfg.cvdvPresets || [];

  const metricKeys = [
    'visitsTotal',
    'visitsWarranty',
    'visitsUpdatePm',
    'visitsRepair',
    'visitsBodyPaint',
    'revTotal',
    'revWarranty',
    'revWarrantyParts',
    'revWarrantyLabor',
    'revUpdatePm',
    'revRepair',
    'revRepairParts',
    'revRepairLabor',
    'revBodyPaint',
    'revBodyPaintParts',
    'revBodyPaintLabor',
    'revInternal',
    'revAccessories',
    'revTires',
    'revCarcare',
  ];

  const day = Object.fromEntries(metricKeys.map((k) => [k, 0]));
  const mtd = Object.fromEntries(metricKeys.map((k) => [k, 0]));

  // Khởi tạo bảng CVDV theo thứ tự mẫu S42001 + tự mở rộng nếu có CVDV mới phát sinh trong tháng
  const cvdvMap = new Map();
  for (const p of cvdvPresets) {
    cvdvMap.set(p.key, {
      key: p.key,
      displayLabel: p.displayLabel,
      fullName: '',
      dayRev: 0,
      mtdRev: 0,
      monthlyTarget: p.monthlyTarget ?? null,
      ytdOpening: Number(p.ytdOpening || 0),
    });
  }

  let matchedWoDay = 0;
  let matchedWoMtd = 0;
  let missingLineItemsCount = 0;
  const seenWoNos = new Set();

  for (const rawWo of rawWoList || []) {
    const parsed = classifyWorkOrderRevenue(rawWo, config, options);
    if (!parsed) continue;
    // Chống trùng WO
    if (parsed.workOrderNumber && seenWoNos.has(parsed.workOrderNumber)) continue;
    if (parsed.workOrderNumber) seenWoNos.add(parsed.workOrderNumber);

    // Chỉ lấy các WO trong cùng tháng và <= ngày báo cáo
    if (!parsed.ymd.startsWith(monthPrefix) || parsed.ymd > reportDate) continue;

    matchedWoMtd += 1;
    if (!parsed.hasLineItems) missingLineItemsCount += 1;
    const isToday = parsed.ymd === reportDate;
    if (isToday) matchedWoDay += 1;

    const addBucket = (acc) => {
      acc.visitsTotal += 1;
      if (parsed.primaryVisit === 'WARRANTY') acc.visitsWarranty += 1;
      else if (parsed.primaryVisit === 'BODY_PAINT') acc.visitsBodyPaint += 1;
      else acc.visitsRepair += 1;
      if (parsed.isUpdatePmVisit) acc.visitsUpdatePm += 1;

      acc.revWarrantyParts += parsed.revWarrantyParts;
      acc.revWarrantyLabor += parsed.revWarrantyLabor;
      acc.revWarranty += parsed.revWarranty;
      acc.revUpdatePm += parsed.revUpdatePm;
      acc.revRepairParts += parsed.revRepairParts;
      acc.revRepairLabor += parsed.revRepairLabor;
      acc.revRepair += parsed.revRepair;
      acc.revBodyPaintParts += parsed.revBodyPaintParts;
      acc.revBodyPaintLabor += parsed.revBodyPaintLabor;
      acc.revBodyPaint += parsed.revBodyPaint;
      acc.revInternal += parsed.revInternal;
      acc.revTotal += parsed.revTotal;
      acc.revAccessories += parsed.revAccessories;
      acc.revTires += parsed.revTires;
      acc.revCarcare += parsed.revCarcare;
    };

    addBucket(mtd);
    if (isToday) addBucket(day);

    // Cộng doanh thu theo từng CVDV (khớp chính xác họ tên đầy đủ)
    const preset = revMatchCvdvPreset(parsed.cvdvFullName, cvdvPresets);
    const cvdvKey = preset ? preset.key : `extra:${revStripAccents(parsed.cvdvFullName) || 'unknown'}`;
    if (!cvdvMap.has(cvdvKey)) {
      cvdvMap.set(cvdvKey, {
        key: cvdvKey,
        displayLabel:
          parsed.cvdvFullName === MISSING_DATA_LABEL
            ? 'DT CVDV (Chưa rõ tên)'
            : `DT CVDV ${parsed.cvdvFullName}`,
        fullName: parsed.cvdvFullName,
        dayRev: 0,
        mtdRev: 0,
        monthlyTarget: null,
        ytdOpening: 0,
      });
    }
    const row = cvdvMap.get(cvdvKey);
    if (parsed.cvdvFullName && parsed.cvdvFullName !== MISSING_DATA_LABEL) {
      row.fullName = parsed.cvdvFullName;
      row.displayLabel = `DT CVDV ${parsed.cvdvFullName}`;
    }
    row.mtdRev += parsed.revTotal;
    if (isToday) row.dayRev += parsed.revTotal;
  }

  const makeRow = (code, label, key, style = 'normal') => {
    const dVal = Math.round(day[key] || 0);
    const mVal = Math.round(mtd[key] || 0);
    const targetVal = targets[key] !== null && targets[key] !== undefined && targets[key] !== '' ? Number(targets[key]) : null;
    const openVal = openings[key] !== null && openings[key] !== undefined && openings[key] !== '' ? Number(openings[key]) : 0;
    const pct = targetVal && targetVal > 0 ? (mVal / targetVal) * 100 : null;
    const ytdVal = openVal + mVal;
    return { code, label, key, style, day: dVal, mtd: mVal, target: targetVal, pct, ytd: ytdVal, opening: openVal };
  };

  const rows = [
    makeRow('', 'Lượt xe vào XDV', 'visitsTotal', 'section_visit'),
    makeRow('1', 'Lượt xe bảo hành', 'visitsWarranty', 'bold'),
    makeRow('Trong đó:', 'Lượt xe update PM', 'visitsUpdatePm', 'italic_green'),
    makeRow('2', 'Lượt xe SC', 'visitsRepair', 'bold'),
    makeRow('3', 'Lượt xe ĐS', 'visitsBodyPaint', 'bold'),

    makeRow('', 'Doanh thu DVPT', 'revTotal', 'section_rev'),
    makeRow('1', 'DT xe bảo hành', 'revWarranty', 'bold'),
    makeRow('1.1', 'DT phụ tùng bảo hành', 'revWarrantyParts', 'sub'),
    makeRow('1.2', 'CLĐ bảo hành', 'revWarrantyLabor', 'sub'),
    makeRow('Trong đó:', 'DT xe update PM', 'revUpdatePm', 'italic_green'),
    makeRow('2', 'DT xe SC', 'revRepair', 'bold'),
    makeRow('2.1', 'DT phụ tùng sửa chữa', 'revRepairParts', 'sub'),
    makeRow('2.2', 'CLĐ sửa chữa', 'revRepairLabor', 'sub'),
    makeRow('3', 'DT xe ĐS', 'revBodyPaint', 'bold'),
    makeRow('3.1', 'DT phụ tùng & vật tư sơn chữa', 'revBodyPaintParts', 'sub'),
    makeRow('3.2', 'CLĐ đồng sơn', 'revBodyPaintLabor', 'sub'),
    makeRow('4', 'DT Nội bộ', 'revInternal', 'bold'),

    makeRow('', 'DOANH THU PHỤ KIỆN', 'revAccessories', 'aux'),
    makeRow('', 'DOANH THU VỎ XE', 'revTires', 'aux'),
    makeRow('', 'DOANH THU CARCARE', 'revCarcare', 'aux'),
  ];

  const cvdvRows = [...cvdvMap.values()].map((r) => {
    const targetVal = r.monthlyTarget !== null && r.monthlyTarget !== undefined && r.monthlyTarget !== '' ? Number(r.monthlyTarget) : null;
    const openVal = Number(r.ytdOpening || 0);
    const pct = targetVal && targetVal > 0 ? (r.mtdRev / targetVal) * 100 : null;
    return {
      key: r.key,
      label: r.displayLabel,
      fullName: r.fullName || r.displayLabel.replace(/^DT CVDV\s+/i, ''),
      day: Math.round(r.dayRev),
      mtd: Math.round(r.mtdRev),
      target: targetVal,
      pct,
      ytd: Math.round(openVal + r.mtdRev),
      opening: Math.round(openVal),
    };
  });

  const title = `${revCfg.titlePrefix || 'BÁO CÁO DỊCH VỤ PHỤ TÙNG XE VINFAST SADEC'} - NGÀY ${revFormatDateVi(reportDate)}`;
  const monthLabel = `T.${month}`;

  // Bản tin nhắn Zalo gọn đẹp để gửi báo cáo doanh thu cuối ngày cho Ban Giám Đốc / nhóm xưởng
  const totalVisitRow = rows.find((r) => r.key === 'visitsTotal');
  const totalRevRow = rows.find((r) => r.key === 'revTotal');
  const bhRow = rows.find((r) => r.key === 'revWarranty');
  const scRow = rows.find((r) => r.key === 'revRepair');
  const dsRow = rows.find((r) => r.key === 'revBodyPaint');

  const zaloLines = [
    `${title}`,
    `1. Lượt xe vào xưởng: ${totalVisitRow.day} lượt (BH: ${day.visitsWarranty}, SC: ${day.visitsRepair}, ĐS: ${day.visitsBodyPaint}).`,
    `   Luỹ kế ${monthLabel}: ${totalVisitRow.mtd} lượt${totalVisitRow.target ? ` / ${totalVisitRow.target} (${revFmtPct(totalVisitRow.pct)})` : ''}.`,
    `2. Doanh thu DVPT trong ngày: ${revFmtInt(totalRevRow.day)}đ`,
    `   - Bảo hành: ${revFmtInt(bhRow.day)}đ (luỹ kế ${revFmtInt(bhRow.mtd)}đ${bhRow.pct !== null ? ` - ${revFmtPct(bhRow.pct)}` : ''})`,
    `   - Sửa chữa (SC): ${revFmtInt(scRow.day)}đ (luỹ kế ${revFmtInt(scRow.mtd)}đ${scRow.pct !== null ? ` - ${revFmtPct(scRow.pct)}` : ''})`,
    `   - Đồng sơn (ĐS): ${revFmtInt(dsRow.day)}đ (luỹ kế ${revFmtInt(dsRow.mtd)}đ${dsRow.pct !== null ? ` - ${revFmtPct(dsRow.pct)}` : ''})`,
    `   => Luỹ kế DT ${monthLabel}: ${revFmtInt(totalRevRow.mtd)}đ${totalRevRow.target ? ` / ${revFmtInt(totalRevRow.target)}đ (${revFmtPct(totalRevRow.pct)})` : ''}.`,
  ];

  const activeCvdvs = cvdvRows.filter((c) => c.day > 0 || c.mtd > 0 || c.target);
  if (activeCvdvs.length > 0) {
    zaloLines.push(`3. Doanh thu theo CVDV (${monthLabel}):`);
    activeCvdvs.forEach((c) => {
      const pctPart = c.pct !== null ? ` (${revFmtPct(c.pct)} chỉ tiêu)` : '';
      zaloLines.push(`   - ${c.fullName}: ngày ${revFmtInt(c.day)}đ, luỹ kế ${revFmtInt(c.mtd)}đ${pctPart}.`);
    });
  }

  // Dữ liệu xuất Excel (.xlsx) 5 cột tập trung tháng hiện tại
  const excelAoA = [
    [title, '', '', '', ''],
    ['XDV XE VINFAST', 'TỔNG PS TRONG NGÀY', `LUỸ KẾ ${monthLabel}`, `CHỈ TIÊU ${monthLabel}`, '% THỰC HIỆN'],
    ...rows.map((r) => [
      r.code ? `${r.code} ${r.label}` : r.label,
      r.day,
      r.mtd,
      r.target ?? '',
      r.pct !== null ? `${r.pct.toFixed(2)}%` : '',
    ]),
    ...cvdvRows.map((c) => [
      c.label,
      c.day,
      c.mtd,
      c.target ?? '',
      c.pct !== null ? `${c.pct.toFixed(2)}%` : '',
    ]),
  ];

  return {
    title,
    reportDate,
    year,
    month,
    monthLabel,
    vatMode: options.vatMode || revCfg.defaultVatMode || 'excl_tax',
    dateMode: options.dateMode || 'invoiced',
    matchedWoDay,
    matchedWoMtd,
    missingLineItemsCount,
    rows,
    cvdvRows,
    zaloMessage: zaloLines.join('\n'),
    excelAoA,
  };
}

// === src/vehicle-stock.js ===
/**
 * Module Quản lý Tổng tồn kho xe mới, Phân loại theo dòng xe, Xe đang đặt
 * & Đối chiếu công nợ bán hàng (receivable-reconciliations) — XDV VinFast S42001.
 *
 * Nguyên tắc bắt buộc:
 * - 100% CHỈ ĐỌC (GET-only), dùng phiên DMS đang đăng nhập, không lưu mật khẩu.
 * - Không bịa dữ liệu: nếu API DMS dùng đường dẫn/tên trường khác, xuất JSON chẩn đoán đã ẩn PII
 *   để ánh xạ chuẩn xác 100%.
 * - Tự đọc thụ động các đường dẫn API DMS đang chạy qua Performance Resource Timing API.
 */




const VEH_MS_PER_DAY = 24 * 60 * 60 * 1000;

function vehSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function vehFmtDateShort(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function vehFmtVnd(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}
function vehFmtVndShort(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  const abs = Math.abs(v);
  if (abs >= 1e9) {
    const ty = v / 1e9;
    return `${ty.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} tỷ`;
  }
  if (abs >= 1e6) {
    const tr = v / 1e6;
    return `${tr.toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 1 })} tr`;
  }
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}

function vehDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  const a = new Date(fromDt);
  const b = new Date(toDt);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.floor((b.getTime() - a.getTime()) / VEH_MS_PER_DAY);
}

const VEH_OBS_PATHS = new Set();
const VEH_OBS_QUERY_KEYS = new Map();
const VEH_OBS_SAFE_PARAMS = new Map();
const VEH_OBS_OTHER_HOSTS = new Set();
let VEH_OBSERVER_STARTED = false;

// Chỉ cho phép ghi nhận GIÁ TRỊ của các tham số lọc kỹ thuật/enum (tuyệt đối KHÔNG chứa PII như SĐT/tên/VIN/search)
const VEH_SAFE_PARAM_KEYS = new Set([
  'division',
  'divisions',
  'assettype',
  'vehicletype',
  'ordertype',
  'ordertypes',
  'purchaseordertype',
  'purchaseordercategory',
  'salesordertype',
  'producttype',
  'type',
  'category',
  'status',
  'statuses',
  'stockstatus',
  'inventorystatus',
  'tab',
  'scope',
  'source',
  'companycode',
  'dataset',
  'iscar',
  'isnew',
  'module',
  'businessline',
  'line',
  'channel',
]);

function vehRecordResourceUrl(rawName, baseOrigin, basePathPrefix) {
  const name = String(rawName || '');
  if (!name || !/^https?:\/\//i.test(name)) return;
  try {
    const u = new URL(name);
    // Bỏ qua file tĩnh JS/CSS/ảnh/font
    if (/\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|map)(\?|$)/i.test(u.pathname)) return;
    if (!/vinfast/i.test(u.hostname)) return;

    if (u.origin === baseOrigin && u.pathname.startsWith(basePathPrefix)) {
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) return;
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) {
        VEH_OBS_PATHS.add(cleanRel);
        const keys = [...u.searchParams.keys()].sort();
        if (keys.length > 0) {
          const prev = VEH_OBS_QUERY_KEYS.get(cleanRel) || new Set();
          keys.forEach((k) => prev.add(k));
          VEH_OBS_QUERY_KEYS.set(cleanRel, prev);

          // Lưu riêng các tham số lọc enum an toàn (để gọi lại đúng bộ lọc xe ô tô của DMS)
          const safeObj = {};
          for (const [k, v] of u.searchParams.entries()) {
            const lk = String(k || '').toLowerCase();
            const val = String(v || '').trim();
            if (VEH_SAFE_PARAM_KEYS.has(lk) && val && val.length <= 40 && /^[A-Za-z0-9_.,-]+$/.test(val)) {
              safeObj[k] = val;
            }
          }
          if (Object.keys(safeObj).length > 0) {
            VEH_OBS_SAFE_PARAMS.set(cleanRel, safeObj);
          }
        }
      }
    } else if (
      u.origin !== (typeof window !== 'undefined' && window.location ? window.location.origin : '') ||
      /\/api\//i.test(u.pathname)
    ) {
      // Ghi nhận thêm nếu mảng Bán hàng gọi sang 1 subdomain API VinFast khác (chỉ origin + pathname, ẩn query value)
      const cleanPath = u.pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (/api|sales|vehicle|stock|inventory|order|dms/i.test(`${u.hostname}${cleanPath}`)) {
        VEH_OBS_OTHER_HOSTS.add(`${u.origin}${cleanPath}`);
      }
    }
  } catch (_) {
    // bỏ qua URL lỗi
  }
}
function vehResetObservedApiCacheForTest() {
  VEH_OBS_PATHS.clear();
  VEH_OBS_QUERY_KEYS.clear();
  VEH_OBS_SAFE_PARAMS.clear();
  VEH_OBS_OTHER_HOSTS.clear();
  VEH_OBSERVER_STARTED = false;
}

/**
 * Mở bộ quan sát thụ động PerformanceObserver (100% read-only, không can thiệp fetch/XHR)
 * và nới bộ đệm lên 1500 mục để Safari không bị đầy 250 mục khi chuyển từ Hậu mãi sang Kinh doanh.
 */
function initPassiveSalesApiObserver(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (VEH_OBSERVER_STARTED) return;
  VEH_OBSERVER_STARTED = true;

  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(1500);
    }
  } catch (_) {
    // bỏ qua nếu trình duyệt không hỗ trợ
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const e of performance.getEntriesByType('resource') || []) {
        vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
      }
    }
  } catch (_) {
    // bỏ qua
  }

  try {
    if (typeof PerformanceObserver === 'function') {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries() || []) {
          vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
        }
      });
      obs.observe({ entryTypes: ['resource'] });
    }
  } catch (_) {
    // bỏ qua nếu trình duyệt hạn chế
  }
}

/**
 * Đọc thụ động (100% read-only) các đường dẫn API Bán hàng / Kho xe mới / Công nợ
 * mà DMS SPA vừa gọi, qua Performance Resource Timing API + PerformanceObserver.
 */
function collectObservedSalesApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const entries = performance.getEntriesByType('resource') || [];
    for (const e of entries) {
      vehRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
    }
  }

  const curPagePath = typeof window !== 'undefined' && window.location ? String(window.location.pathname || '') : '';
  const isOnSalesPage = /\/sales(\/|$)/i.test(curPagePath);
  const isOnCarPoPage = /\/sales\/purchase-orders/i.test(curPagePath);
  const isOnSalesStockPage = /\/sales\/(stock|inventory|vehicle|car-stock|warehouse|showroom)/i.test(curPagePath);

  // Chặn tuyệt đối các API không phải xe mới (phiếu điều chỉnh kho phụ tùng, lịch sử xuất file exports, hậu mãi...)
  const ignorePattern =
    /(work-orders|warranty\/|detail-technician-reports|files\/|auth\/|user-preferences|user-reports|notifications|announcements|feature-ui-config|feature-config|pending-count|vehicle-model-codes|address-units|survey\/|navigation\/|users\/profile|knowledge-base|support-tickets|workshop-holding|back-order-reports|kpi\b|^dealers(\/|$)|^exports(\/|$)|^inventory\/adjustments(\/|$))/i;

  const allPaths = [...VEH_OBS_PATHS].sort();
  const eligible = allPaths.filter((p) => {
    if (ignorePattern.test(p)) return false;
    // Chỉ cho phép purchase-orders / assets làm ứng viên Kinh doanh khi đang đứng ở phân hệ Bán hàng hoặc có tham số lọc xe
    if (p === 'purchase-orders') {
      const sp = VEH_OBS_SAFE_PARAMS.get(p) || {};
      const hasCarFilter = Object.values(sp).some((v) => /car|veh|auto|10|01/i.test(String(v)));
      return isOnSalesPage || isOnCarPoPage || hasCarFilter;
    }
    if (p === 'assets') {
      const sp = VEH_OBS_SAFE_PARAMS.get(p) || {};
      return isOnSalesStockPage || (isOnSalesPage && Object.keys(sp).length > 0);
    }
    return true;
  });

  const receivableCandidates = eligible.filter((p) => /(receivable|reconcil|cong-?no)/i.test(p) && !/options$/i.test(p));
  const vehicleSoldCandidates = eligible.filter(
    (p) =>
      /(invoice|deliver|handover|retail|contract|sold|billing|xuat-?ban|hoa-?don)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  const vehicleOrderCandidates = eligible.filter(
    (p) =>
      /(order|wholesale|allocation|booking|preorder|quota|po\b)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  const vehicleInventoryCandidates = eligible.filter(
    (p) =>
      /(vehicle|inv|stock|car|showroom|warehouse|fleet|unit|vin|^assets$)/i.test(p) &&
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !/options$|metadata$/i.test(p)
  );
  // Bắt luôn mọi đường dẫn mới không thuộc danh sách hậu mãi (kể cả khi DMS KHÔNG dùng tiền tố sales/)
  const otherSalesCandidates = eligible.filter(
    (p) =>
      !receivableCandidates.includes(p) &&
      !vehicleSoldCandidates.includes(p) &&
      !vehicleOrderCandidates.includes(p) &&
      !vehicleInventoryCandidates.includes(p) &&
      !/options$|config$|summary$|count$|metadata$/i.test(p)
  );

  // Ghi nhận query keys & safe params của cả purchase-orders, assets và toàn bộ API không bị ignore
  const observedQueryKeys = {};
  for (const [k, setVal] of VEH_OBS_QUERY_KEYS.entries()) {
    if (!ignorePattern.test(k) || k === 'purchase-orders' || k === 'assets') {
      observedQueryKeys[k] = [...setVal].sort();
    }
  }

  const observedSafeParams = {};
  for (const [k, obj] of VEH_OBS_SAFE_PARAMS.entries()) {
    if (!ignorePattern.test(k) || k === 'purchase-orders' || k === 'assets') {
      observedSafeParams[k] = { ...obj };
    }
  }

  return {
    allPaths,
    receivableCandidates,
    vehicleSoldCandidates,
    vehicleInventoryCandidates,
    vehicleOrderCandidates,
    otherSalesCandidates,
    observedOtherHosts: [...VEH_OBS_OTHER_HOSTS].sort(),
    observedQueryKeys,
    observedSafeParams,
  };
}

/**
 * Chuẩn hóa tên dòng xe VinFast dễ đọc (giữ nguyên phiên bản Eco / Plus nếu có).
 */
function vehNormalizeModelName(rawModel, rawVariant = '') {
  const m = String(rawModel || '').trim();
  const v = String(rawVariant || '').trim();
  if (!m) return v || 'Chưa rõ dòng xe';

  let normalized = m
    .replace(/\s+/g, ' ')
    .replace(/^VF[\s\-_]?(\d+)\b/i, (_, num) => `VF ${num}`)
    .replace(/^VF[\s\-_]?e34\b/i, 'VF e34')
    .replace(/^MINIO[\s\-_]?GREEN\b/i, 'Minio Green')
    .replace(/^HERIO[\s\-_]?GREEN\b/i, 'Herio Green')
    .replace(/^NERIO[\s\-_]?GREEN\b/i, 'Nerio Green')
    .replace(/^LIMO[\s\-_]?GREEN\b/i, 'Limo Green')
    .replace(/^EC[\s\-_]?VAN\b/i, 'EC Van');

  if (v && !normalized.toLowerCase().includes(v.toLowerCase())) {
    normalized = `${normalized} ${v}`.trim();
  }
  return normalized;
}

/**
 * Phân loại trạng thái 1 xe / 1 đơn đặt xe vào 4 nhóm:
 * - IN_STOCK: Sẵn tại kho / Showroom sẵn giao
 * - ON_ORDER: Đang đặt nhà máy / Chờ phân bổ / Đang vận chuyển
 * - RESERVED: Đã giữ chỗ / Đặt cọc / Đã ghép hợp đồng chờ giao
 * - EXCLUDED: Đã giao khách / Đã xuất hóa đơn / Đã bán (subBucket: SOLD_DELIVERED | INVOICED) hoặc Đã hủy (CANCELLED)
 */
function vehClassifyStatus(rawStatus, sourceType = 'inventory') {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|REJECT|HỦY|HUỶ|TU CHOI|TỪ CHỐI)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (/(DELIVERED|HANDED_OVER|HANDOVER_DONE|SOLD|COMPLETED|FINISHED|CLOSED|ĐÃ GIAO|ĐÃ BÁN|XUẤT BÁN|HOÀN TẤT)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'SOLD_DELIVERED', label: st || 'Đã giao / Xuất bán' };
  }
  if (/(INVOICED|VAT_INVOICED|BILLED|ISSUED|XUẤT HÓA ĐƠN|XUẤT HOÁ ĐƠN|ĐÃ XUẤT HĐ|HÓA ĐƠN)/i.test(upper)) {
    return { bucket: 'EXCLUDED', subBucket: 'INVOICED', label: st || 'Đã xuất hóa đơn' };
  }
  if (/(RESERVED|BOOKED|DEPOSIT|HOLD|MATCHED|CONTRACT|WAIT_HANDOVER|ALLOCATED_TO_CUSTOMER|GIỮ CHỖ|ĐẶT CỌC|CHỜ GIAO|GHÉP XE)/i.test(upper)) {
    return { bucket: 'RESERVED', subBucket: 'RESERVED', label: st || 'Đã giữ chỗ / Chờ giao' };
  }
  if (
    /(ON_ORDER|ORDERED|IN_TRANSIT|TRANSIT|SHIPPING|DISPATCHED|ALLOCATED|PENDING|CONFIRMED|SUBMITTED|APPROVED|PROCESSING|PRODUCING|MANUFACTURING|DRAFT|WAIT_DELIVERY|WAIT_ALLOCATION|WAIT_APPROVAL|PURCHASED|ĐANG ĐẶT|CHỜ VỀ|ĐANG VẬN CHUYỂN|ĐÃ ĐẶT|CHỜ PHÂN BỔ|CHỜ DUYỆT|NHÁP)/i.test(
      upper
    )
  ) {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đang đặt / Chờ về' };
  }
  if (/(IN_STOCK|AVAILABLE|READY|ON_HAND|AT_DEALER|SHOWROOM|RECEIVED|ARRIVED|STORED|STOCK|WAREHOUSE|TỒN KHO|SẴN|TẠI KHO)/i.test(upper)) {
    return { bucket: 'IN_STOCK', subBucket: 'IN_STOCK', label: st || 'Sẵn tại kho' };
  }

  if (sourceType === 'sales_invoice') {
    return { bucket: 'EXCLUDED', subBucket: 'INVOICED', label: st || 'Đã xuất HĐ / Xuất bán' };
  }
  if (sourceType === 'order') {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đang đặt' };
  }
  if (sourceType === 'receivable') {
    return { bucket: 'ON_ORDER', subBucket: 'ON_ORDER', label: st || 'Đối chiếu / Chờ xử lý' };
  }
  return { bucket: 'IN_STOCK', subBucket: 'IN_STOCK', label: st || 'Tồn kho' };
}

/**
 * Chặn nhận nhầm API không phải xe mới (phiếu điều chỉnh kho phụ tùng, lịch sử xuất file exports, đơn phụ tùng thuần, hóa đơn sửa chữa hậu mãi...).
 */
function vehIsNonVehiclePayload(items, role = 'inventory', usedParams = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const sample = items.slice(0, 5).filter((x) => x && typeof x === 'object');
  if (sample.length === 0) return null;

  // 1. Lịch sử xuất file (/api/exports)
  const looksExportJob = sample.every(
    (x) =>
      ('progressPercent' in x || 'fileSizeBytes' in x || 'rowsProcessed' in x) &&
      ('dataset' in x || 'format' in x || 'expiresAt' in x)
  );
  if (looksExportJob) return 'Bỏ qua: dữ liệu lịch sử xuất file (exports), không phải xe mới';

  // 2. Phiếu điều chỉnh kho phụ tùng (/api/inventory/adjustments)
  const looksPartAdj = sample.every(
    (x) => ('partSource' in x || 'adjustedBy' in x || 'batchStatus' in x) && ('failedCount' in x || 'totalRecords' in x)
  );
  if (looksPartAdj) return 'Bỏ qua: phiếu điều chỉnh kho phụ tùng (inventory/adjustments), không phải xe mới';

  // 3. Chặn hóa đơn sửa chữa dịch vụ hậu mãi (có workOrderNumber / workOrderId / laborAmount) khi dò Xuất bán xe mới
  if (role === 'sales_invoice') {
    const looksServiceInvoice = sample.every(
      (x) =>
        ('workOrderNumber' in x || 'workOrderId' in x || 'repairOrderNumber' in x) &&
        !x.salesContractNumber &&
        !x.retailOrderNumber
    );
    if (looksServiceInvoice) return 'Bỏ qua: hóa đơn dịch vụ sửa chữa (WO hậu mãi), không phải xuất bán xe mới';
  }

  // 4. Nếu gọi purchase-orders mà KHÔNG có tham số lọc xe ô tô và 100% là đơn phụ tùng (ZVOR/ZVOP)
  const hasCarFilter = Object.values(usedParams || {}).some((v) => /car|veh|auto|10|01/i.test(String(v)));
  if (role === 'order' && !hasCarFilter) {
    const allPartsPo = sample.every(
      (x) =>
        typeof x.salesOrderType === 'string' &&
        /^(ZVOR|ZVOP)$/i.test(x.salesOrderType) &&
        !x.vin &&
        !x.vehicleModelName &&
        !x.modelName &&
        !x.carModelName
    );
    if (allPartsPo) return 'Bỏ qua: đơn đặt hàng phụ tùng (ZVOR/ZVOP), không phải đơn đặt xe mới';
  }

  return null;
}

function vehPickPriceValue(raw, quantity) {
  const totalFields = [
    'totalAmountInclTax',
    'totalAmount',
    'totalPriceInclTax',
    'totalPrice',
    'receivableAmount',
    'estimatedWholesalesAmount',
    'totalWholesalesAmount',
    'totalWholesalePrice',
    'totalRetailBasePrice',
    'totalRetailPrice',
    'amountInclTax',
    'amountAfterDiscount',
    'lineTotal',
    'subTotal',
    'subtotal',
    'grandTotal',
    'netAmount',
  ];
  const unitFields = [
    'unitPriceInclTax',
    'unitPrice',
    'unitWholesalesPrice',
    'unitWholesalePrice',
    'unitRetailPrice',
    'wholesalePrice',
    'dealerPrice',
    'importPrice',
    'retailBasePrice',
    'retailPrice',
    'listPrice',
    'sellingPrice',
    'price',
    'amount',
  ];

  const totalRaw = toNumberOrNull(pickFirst(raw, totalFields));
  const unitRaw = toNumberOrNull(pickFirst(raw, unitFields));

  const wholesaleTotalRaw = toNumberOrNull(
    pickFirst(raw, ['estimatedWholesalesAmount', 'totalWholesalesAmount', 'totalWholesalePrice', 'wholesaleAmount'])
  );
  const wholesaleUnitRaw = toNumberOrNull(
    pickFirst(raw, ['unitWholesalesPrice', 'unitWholesalePrice', 'wholesalePrice', 'dealerPrice', 'importPrice'])
  );
  const wholesaleAmount =
    wholesaleTotalRaw !== null && wholesaleTotalRaw > 0
      ? wholesaleTotalRaw
      : wholesaleUnitRaw !== null && wholesaleUnitRaw > 0
        ? wholesaleUnitRaw * quantity
        : 0;

  const retailTotalRaw = toNumberOrNull(pickFirst(raw, ['totalRetailBasePrice', 'totalRetailPrice', 'retailAmount']));
  const retailUnitRaw = toNumberOrNull(
    pickFirst(raw, ['unitRetailPrice', 'retailBasePrice', 'retailPrice', 'listPrice', 'sellingPrice'])
  );
  const retailAmount =
    retailTotalRaw !== null && retailTotalRaw > 0
      ? retailTotalRaw
      : retailUnitRaw !== null && retailUnitRaw > 0
        ? retailUnitRaw * quantity
        : 0;

  let amount = 0;
  let unitPrice = 0;
  if (totalRaw !== null && totalRaw > 0) {
    amount = totalRaw;
    unitPrice = quantity > 0 ? Math.round(totalRaw / quantity) : totalRaw;
  } else if (unitRaw !== null && unitRaw > 0) {
    unitPrice = unitRaw;
    amount = unitRaw * quantity;
  } else if (wholesaleAmount > 0) {
    amount = wholesaleAmount;
    unitPrice = quantity > 0 ? Math.round(wholesaleAmount / quantity) : wholesaleAmount;
  } else if (retailAmount > 0) {
    amount = retailAmount;
    unitPrice = quantity > 0 ? Math.round(retailAmount / quantity) : retailAmount;
  }

  return { amount, unitPrice, wholesaleAmount, retailAmount };
}

function vehExtractRow(raw, sourceType, now, parentMeta = null) {
  if (!raw || typeof raw !== 'object') return null;

  const merged = parentMeta ? { ...parentMeta, ...raw } : raw;

  const rawStatus = pickFirst(merged, [
    'stockStatus',
    'inventoryStatus',
    'vehicleStatus',
    'orderStatus',
    'allocationStatus',
    'deliveryStatus',
    'reconciliationStatus',
    'statusLabel',
    'statusLabels.labelVi',
    'statusName',
    'status',
  ]);
  const cls = vehClassifyStatus(rawStatus, sourceType);

  const rawModel = pickFirst(raw, [
    'vehicleModelName',
    'modelName',
    'carModelName',
    'vehicleModel.name',
    'vehicle.modelName',
    'vehicle.vehicleModelName',
    'model.name',
    'carModel.name',
    'product.name',
    'productName',
    'materialName',
    'vehicleName',
    'carModel',
    'model',
    'modelCode',
    'vehicleModelCode',
    'seriesName',
    'lineName',
    'skuName',
    'skuDescription',
    'itemName',
  ]);
  const rawVariant = pickFirst(raw, [
    'variantName',
    'trimName',
    'gradeName',
    'versionName',
    'vehicleVersion',
    'variant.name',
    'grade.name',
    'trim.name',
    'variant',
    'grade',
    'trim',
  ]);
  const model = vehNormalizeModelName(rawModel, rawVariant);

  const color = String(
    pickFirst(raw, [
      'exteriorColorName',
      'exteriorColor.name',
      'exteriorColor',
      'colorName',
      'color.name',
      'vehicleColor',
      'color',
      'paintColor',
      'extColor',
    ]) || ''
  ).trim();
  const interiorColor = String(
    pickFirst(raw, ['interiorColorName', 'interiorColor.name', 'interiorColor', 'intColor']) || ''
  ).trim();

  const vin = String(pickFirst(merged, ['vin', 'chassisNumber', 'vehicleVin', 'vehicle.vin']) || '').trim().toUpperCase();
  const orderNumber = String(
    pickFirst(merged, [
      'orderNumber',
      'salesOrderNumber',
      'dealerOrderNumber',
      'purchaseNumber',
      'poNumber',
      'reconciliationNumber',
      'reconciliationCode',
      'documentNumber',
      'code',
      'contractNumber',
    ]) || ''
  ).trim();

  const warehouse = String(
    pickFirst(merged, [
      'warehouseName',
      'storageLocation',
      'slocName',
      'sloc',
      'vfSloc',
      'locationName',
      'location',
      'branchName',
      'dealerName',
      'plantName',
      'vfPlant',
    ]) || ''
  ).trim();

  const rawQty = toNumberOrNull(
    pickFirst(raw, [
      'remainingQuantity',
      'pendingQuantity',
      'orderQuantity',
      'requestedQuantity',
      'totalOrderQuantity',
      'totalQuantity',
      'quantity',
      'qty',
      'vehicleCount',
      'unitCount',
    ])
  );
  const quantity = !vin && rawQty !== null && rawQty > 0 ? Math.round(rawQty) : 1;

  const etaDt = toDateOrNull(
    pickFirst(merged, [
      'expectedDeliveryDate',
      'estimatedDeliveryDate',
      'requestDeliveryDate',
      'etaDate',
      'eta',
      'plannedDeliveryDate',
      'deliveryDate',
    ])
  );
  const orderDt = toDateOrNull(
    pickFirst(merged, ['orderDate', 'orderedAt', 'receivedDate', 'arrivalDate', 'inStockDate', 'createdAt'])
  );

  const pricing = vehPickPriceValue(raw, quantity);
  const paidAmount =
    toNumberOrNull(pickFirst(merged, ['paymentAmount', 'paidAmount', 'settledAmount', 'receivedAmount', 'depositAmount'])) || 0;
  const outstandingAmount =
    toNumberOrNull(pickFirst(merged, ['remainingAmount', 'outstandingAmount', 'unpaidAmount', 'balanceAmount', 'debtAmount'])) ??
    (pricing.amount > paidAmount && paidAmount > 0 ? pricing.amount - paidAmount : 0);

  const daysInStock = cls.bucket === 'IN_STOCK' && orderDt ? vehDiffDays(orderDt, now) : null;
  const note = String(pickFirst(merged, ['note', 'remark', 'remarks', 'description', 'reason']) || '').trim();

  const invoiceNumber = String(
    pickFirst(merged, [
      'invoiceNumber',
      'vatInvoiceNumber',
      'eInvoiceNumber',
      'invoiceCode',
      'invoiceNo',
      'taxInvoiceNumber',
      'billNumber',
      'receiptNumber',
    ]) || ''
  ).trim();
  const contractNumber = String(
    pickFirst(merged, ['contractNumber', 'salesContractNumber', 'retailOrderNumber', 'bookingNumber']) || ''
  ).trim();
  const invoiceDt = toDateOrNull(
    pickFirst(merged, [
      'invoiceDate',
      'invoicedDate',
      'invoicedAt',
      'vatInvoiceDate',
      'eInvoiceDate',
      'billingDate',
      'issueDate',
      'issuedAt',
    ])
  );
  const deliveryDt = toDateOrNull(
    pickFirst(merged, [
      'actualDeliveryDate',
      'deliveredAt',
      'deliveredDate',
      'handoverDate',
      'handedOverAt',
      'handoverAt',
      'soldDate',
      'soldAt',
      'completedAt',
    ])
  );
  const salesStaffFullName = String(
    pickFirst(merged, [
      'salesConsultantName',
      'salesmanName',
      'sellerName',
      'salesAdvisorName',
      'consultantName',
      'assignedSalesName',
      'salesPersonName',
      'staffName',
      'salesConsultant.fullName',
      'salesConsultant.name',
      'createdByName',
    ]) || ''
  ).trim();

  const isCancelled = cls.subBucket === 'CANCELLED';
  const rawStatusStr = String(rawStatus || '');
  const isInvoiced =
    !isCancelled &&
    (Boolean(invoiceNumber || invoiceDt) ||
      cls.subBucket === 'INVOICED' ||
      /(INVOIC|BILL|ISSUED|HÓA ĐƠN|HOÁ ĐƠN|HOA DON|XUẤT HĐ)/i.test(rawStatusStr) ||
      sourceType === 'sales_invoice');
  const isDelivered =
    !isCancelled &&
    (Boolean(deliveryDt) ||
      cls.subBucket === 'SOLD_DELIVERED' ||
      /(DELIVER|HANDOVER|HANDED_OVER|SOLD|ĐÃ GIAO|ĐÃ BÁN|XUẤT BÁN|COMPLETED)/i.test(rawStatusStr));
  const saleEventDt = invoiceDt || deliveryDt || (isInvoiced || isDelivered ? orderDt : null);

  // Nhận biết bản ghi có thông tin xe cụ thể hay chỉ là dòng đối chiếu tài chính thuần
  const hasVehicleIdentity = Boolean(vin || rawModel || color);

  return {
    id: String(raw.id || raw._id || vin || invoiceNumber || orderNumber || ''),
    sourceType,
    bucket: cls.bucket,
    subBucket: cls.subBucket || cls.bucket,
    statusRaw: rawStatusStr,
    statusLabel: cls.label,
    model,
    rawModel: String(rawModel || ''),
    variant: String(rawVariant || ''),
    color: color || '--',
    interiorColor,
    vin,
    orderNumber,
    invoiceNumber,
    contractNumber,
    warehouse,
    quantity,
    etaDate: etaDt ? etaDt.toISOString() : null,
    orderDate: orderDt ? orderDt.toISOString() : null,
    invoiceDate: invoiceDt ? invoiceDt.toISOString() : null,
    deliveryDate: deliveryDt ? deliveryDt.toISOString() : null,
    saleEventDate: saleEventDt ? saleEventDt.toISOString() : null,
    salesStaffFullName,
    isCancelled,
    isInvoiced,
    isDelivered,
    daysInStock,
    amount: pricing.amount,
    unitPrice: pricing.unitPrice,
    wholesaleAmount: pricing.wholesaleAmount,
    retailAmount: pricing.retailAmount,
    paidAmount,
    outstandingAmount,
    note,
    hasVehicleIdentity,
  };
}

/**
 * Mở rộng 1 đơn đặt xe nhiều dòng (raw.items[]) thành từng dòng xe chi tiết kèm giá tiền tương ứng.
 */
function vehExpandRawRecord(raw, sourceType, now) {
  if (!raw || typeof raw !== 'object') return [];
  const lineArr = Array.isArray(raw.items) && raw.items.length > 0
    ? raw.items
    : Array.isArray(raw.orderItems) && raw.orderItems.length > 0
      ? raw.orderItems
      : Array.isArray(raw.vehicles) && raw.vehicles.length > 0
        ? raw.vehicles
        : null;

  if (!lineArr) {
    const single = vehExtractRow(raw, sourceType, now);
    return single ? [single] : [];
  }

  const parentMeta = {
    orderNumber: pickFirst(raw, ['orderNumber', 'salesOrderNumber', 'dealerOrderNumber', 'purchaseNumber', 'poNumber', 'code']),
    invoiceNumber: pickFirst(raw, ['invoiceNumber', 'vatInvoiceNumber', 'eInvoiceNumber', 'invoiceCode', 'invoiceNo']),
    contractNumber: pickFirst(raw, ['contractNumber', 'salesContractNumber', 'retailOrderNumber']),
    invoiceDate: pickFirst(raw, ['invoiceDate', 'invoicedDate', 'invoicedAt', 'vatInvoiceDate', 'issueDate']),
    actualDeliveryDate: pickFirst(raw, ['actualDeliveryDate', 'deliveredAt', 'handoverDate', 'soldDate', 'completedAt']),
    salesConsultantName: pickFirst(raw, ['salesConsultantName', 'salesmanName', 'sellerName', 'salesAdvisorName', 'createdByName']),
    status: pickFirst(raw, ['orderStatus', 'statusLabel', 'statusName', 'status']),
    expectedDeliveryDate: pickFirst(raw, ['expectedDeliveryDate', 'estimatedDeliveryDate', 'requestDeliveryDate', 'etaDate']),
    orderDate: pickFirst(raw, ['orderDate', 'orderedAt', 'createdAt']),
    warehouseName: pickFirst(raw, ['warehouseName', 'slocName', 'vfSloc', 'dealerName', 'vfPlant']),
    note: pickFirst(raw, ['note', 'description', 'remark']),
  };

  const rows = [];
  for (const line of lineArr) {
    const r = vehExtractRow(line, sourceType, now, parentMeta);
    if (r) rows.push(r);
  }
  if (rows.length === 0) {
    const single = vehExtractRow(raw, sourceType, now);
    return single ? [single] : [];
  }

  // Nếu các dòng con không có tiền riêng nhưng đơn cha có tổng tiền -> phân bổ theo tỷ lệ số lượng
  const sumChildAmt = rows.reduce((s, x) => s + (x.amount || 0), 0);
  const parentPricing = vehPickPriceValue(raw, rows.reduce((s, x) => s + x.quantity, 0) || 1);
  if (sumChildAmt === 0 && parentPricing.amount > 0) {
    const totalQty = rows.reduce((s, x) => s + x.quantity, 0) || 1;
    for (const r of rows) {
      r.amount = Math.round((parentPricing.amount * r.quantity) / totalQty);
      r.unitPrice = r.quantity > 0 ? Math.round(r.amount / r.quantity) : r.amount;
      if (parentPricing.wholesaleAmount > 0) {
        r.wholesaleAmount = Math.round((parentPricing.wholesaleAmount * r.quantity) / totalQty);
      }
      if (parentPricing.retailAmount > 0) {
        r.retailAmount = Math.round((parentPricing.retailAmount * r.quantity) / totalQty);
      }
    }
  }
  return rows;
}

/**
 * Bước 0 + Quét dò endpoint Bán hàng / Kho xe mới / Xe đang đặt / Đối chiếu công nợ (CHỈ ĐỌC GET).
 */
async function discoverVehicleStockApi({
  client,
  config = {},
  customInventoryEndpoint = '',
  customOrderEndpoint = '',
  customReceivableEndpoint = '',
  customSalesInvoiceEndpoint = '',
  onProgress = () => {},
} = {}) {
  const isRealBrowser = typeof window !== 'undefined' && typeof performance !== 'undefined';
  const probeDelayMs = isRealBrowser ? 220 : 0;
  const vehCfg = config?.vehicleStock || {};
  const observed = collectObservedSalesApiPaths(config?.api?.baseUrl);

  const badCachedPattern = /^(exports|inventory\/adjustments)(\/|$)/i;
  const cleanList = (arr) =>
    [
      ...new Set(
        arr
          .map((p) => String(p || '').trim().replace(/^\/+|\/+$/g, ''))
          .filter((p) => Boolean(p) && !badCachedPattern.test(p))
      ),
    ];

  const receivablePool = cleanList([
    customReceivableEndpoint,
    vehCfg.customReceivableEndpoint,
    ...observed.receivableCandidates,
    ...(vehCfg.candidateReceivableEndpoints || []),
  ]);

  const inventoryPool = cleanList([
    customInventoryEndpoint,
    vehCfg.customInventoryEndpoint,
    ...observed.vehicleInventoryCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateInventoryEndpoints || []),
  ]);

  const orderPool = cleanList([
    customOrderEndpoint,
    vehCfg.customOrderEndpoint,
    ...observed.vehicleOrderCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateOrderEndpoints || []),
  ]);

  const salesInvoicePool = cleanList([
    customSalesInvoiceEndpoint,
    vehCfg.customSalesInvoiceEndpoint,
    ...observed.vehicleSoldCandidates,
    ...observed.otherSalesCandidates,
    ...(vehCfg.candidateSalesInvoiceEndpoints || []),
  ]);

  let sessionExpired = false;
  let rateLimited = false;
  const alreadySucceeded = new Map();

  async function probePool(pool, role, label, triedLog) {
    let winningEndpoint = null;
    let winningParams = {};
    let items = [];
    let sample = null;

    for (const ep of pool) {
      if (sessionExpired || rateLimited) break;
      if (alreadySucceeded.has(ep)) {
        const cached = alreadySucceeded.get(ep);
        triedLog.push({ endpoint: ep, status: 200, itemCount: cached.items.length, shape: cached.shape, reused: true });
        continue;
      }
      if (triedLog.length > 0 && probeDelayMs > 0) await vehSleep(probeDelayMs);
      const safeParams = observed.observedSafeParams?.[ep] ? { ...observed.observedSafeParams[ep] } : {};
      onProgress(`Đang dò API ${label}: GET ${ep}...`);
      try {
        const payload = await client.get(ep, { ...safeParams, page: 1, limit: 30 }, { retry429Max: 1 });
        const parsed = extractList(payload);
        const rejectedReason = vehIsNonVehiclePayload(parsed.items, role, safeParams);
        if (rejectedReason) {
          triedLog.push({
            endpoint: ep,
            status: 200,
            itemCount: parsed.items.length,
            shape: parsed.shape,
            usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
            rejected: rejectedReason,
          });
          continue;
        }
        triedLog.push({
          endpoint: ep,
          status: 200,
          itemCount: parsed.items.length,
          shape: parsed.shape,
          usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
        });
        if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
          winningEndpoint = ep;
          winningParams = safeParams;
          items = parsed.items;
          sample = parsed.items.slice(0, 3);
          alreadySucceeded.set(ep, { items, shape: parsed.shape });
          break;
        }
      } catch (err) {
        const st = err?.status || 'ERR';
        triedLog.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
        if (st === 401) {
          sessionExpired = true;
          break;
        }
        if (st === 429) {
          rateLimited = true;
          break;
        }
      }
    }

    return { winningEndpoint, winningParams, items, sample };
  }

  const triedReceivables = [];
  const triedInventory = [];
  const triedOrders = [];
  const triedSalesInvoices = [];

  // Ưu tiên dò đúng receivable-reconciliations trước nếu user đang ở trang đó
  const recRes = await probePool(receivablePool, 'receivable', 'Đối chiếu công nợ', triedReceivables);
  const invRes = await probePool(inventoryPool, 'inventory', 'Tồn kho xe mới', triedInventory);
  const ordRes = await probePool(orderPool, 'order', 'Xe đang đặt', triedOrders);
  const soldRes = await probePool(salesInvoicePool, 'sales_invoice', 'Xuất HĐ & Xuất bán xe', triedSalesInvoices);

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'vehicleStockDiscovery',
    currentPagePath: typeof window !== 'undefined' && window.location ? window.location.pathname : '',
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningReceivableEndpoint: recRes.winningEndpoint,
    winningSalesInvoiceEndpoint: soldRes.winningEndpoint,
    sessionExpired,
    rateLimited,
    observedDmsApiPaths: observed.allPaths,
    observedOtherHosts: observed.observedOtherHosts,
    observedQueryKeys: observed.observedQueryKeys,
    observedSafeParams: observed.observedSafeParams,
    observedSalesCandidates: {
      receivable: observed.receivableCandidates,
      soldInvoice: observed.vehicleSoldCandidates,
      inventory: observed.vehicleInventoryCandidates,
      order: observed.vehicleOrderCandidates,
      otherSales: observed.otherSalesCandidates,
    },
    triedReceivables,
    triedInventory,
    triedOrders,
    triedSalesInvoices,
    inventorySampleSchema: invRes.sample && invRes.sample.length > 0 ? buildSchemaTree(invRes.sample) : null,
    orderSampleSchema: ordRes.sample && ordRes.sample.length > 0 ? buildSchemaTree(ordRes.sample) : null,
    orderDetailSampleSchema: null,
    salesInvoiceSampleSchema: soldRes.sample && soldRes.sample.length > 0 ? buildSchemaTree(soldRes.sample) : null,
    receivableSampleSchema: recRes.sample && recRes.sample.length > 0 ? buildSchemaTree(recRes.sample) : null,
    distinctEnums: {
      inventory: invRes.items.length > 0 ? collectDistinctEnums(invRes.items) : null,
      order: ordRes.items.length > 0 ? collectDistinctEnums(ordRes.items) : null,
      salesInvoice: soldRes.items.length > 0 ? collectDistinctEnums(soldRes.items) : null,
      receivable: recRes.items.length > 0 ? collectDistinctEnums(recRes.items) : null,
    },
  };

  return {
    winningInventoryEndpoint: invRes.winningEndpoint,
    winningInventoryParams: invRes.winningParams,
    winningOrderEndpoint: ordRes.winningEndpoint,
    winningOrderParams: ordRes.winningParams,
    winningReceivableEndpoint: recRes.winningEndpoint,
    winningReceivableParams: recRes.winningParams,
    winningSalesInvoiceEndpoint: soldRes.winningEndpoint,
    winningSalesInvoiceParams: soldRes.winningParams,
    inventoryItems: invRes.items,
    orderItems: ordRes.items,
    receivableItems: recRes.items,
    salesInvoiceItems: soldRes.items,
    observedPaths: observed.allPaths,
    sessionExpired,
    rateLimited,
    diagnosticJson,
  };
}

function vehMonthKeyFromDate(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function vehDateKeyFromDate(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function vehFormatMonthLabel(monthKey) {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey || 'Tháng hiện tại';
  return `Tháng ${Number(m[2])}/${m[1]}`;
}

/**
 * Tổng hợp Tổng tồn kho xe mới, phân theo Dòng xe (số lượng + số tiền + màu sắc),
 * Danh sách Xe đang đặt, Đối chiếu công nợ (receivable-reconciliations),
 * VÀ Báo cáo Xuất hóa đơn / Xuất bán xe trong tháng (monthlySales).
 */
function analyzeVehicleStock(
  { inventoryItems = [], orderItems = [], receivableItems = [], salesInvoiceItems = [] } = {},
  config = {},
  nowInput = new Date(),
  options = {}
) {
  const now = toDateOrNull(nowInput) || new Date();
  const targetMonthKey =
    typeof options.salesMonth === 'string' && /^\d{4}-\d{2}$/.test(options.salesMonth.trim())
      ? options.salesMonth.trim()
      : vehMonthKeyFromDate(now);
  const todayKey = vehDateKeyFromDate(now);

  const seenVins = new Set();
  const inStockList = [];
  const onOrderList = [];
  const reservedList = [];
  const excludedCount = { count: 0 };

  // Kho gom toàn bộ xe đã xuất hóa đơn / xuất bán (không trùng VIN) từ tất cả các nguồn
  const soldByKey = new Map();
  let soldAnonSeq = 0;

  const registerSoldOrInvoiced = (item) => {
    if (!item || item.isCancelled) return;
    if (!item.isInvoiced && !item.isDelivered) return;
    const dedupKey = item.vin
      ? `VIN:${item.vin}`
      : item.invoiceNumber
        ? `INV:${item.invoiceNumber.toUpperCase()}`
        : item.contractNumber
          ? `CTR:${item.contractNumber.toUpperCase()}`
          : item.id
            ? `ID:${item.id}`
            : `ANON:${(soldAnonSeq += 1)}`;

    const existing = soldByKey.get(dedupKey);
    if (!existing) {
      soldByKey.set(dedupKey, { ...item });
      return;
    }
    // Gộp bổ sung thông tin (ví dụ: kho có VIN + màu, còn hóa đơn có số HĐ + ngày xuất HĐ + số tiền)
    existing.isInvoiced = existing.isInvoiced || item.isInvoiced;
    existing.isDelivered = existing.isDelivered || item.isDelivered;
    if (!existing.invoiceNumber && item.invoiceNumber) existing.invoiceNumber = item.invoiceNumber;
    if (!existing.contractNumber && item.contractNumber) existing.contractNumber = item.contractNumber;
    if (!existing.invoiceDate && item.invoiceDate) existing.invoiceDate = item.invoiceDate;
    if (!existing.deliveryDate && item.deliveryDate) existing.deliveryDate = item.deliveryDate;
    if (!existing.saleEventDate && item.saleEventDate) existing.saleEventDate = item.saleEventDate;
    if ((!existing.model || existing.model === 'Chưa rõ dòng xe') && item.model && item.model !== 'Chưa rõ dòng xe') {
      existing.model = item.model;
    }
    if ((!existing.color || existing.color === '--') && item.color && item.color !== '--') existing.color = item.color;
    if (!existing.salesStaffFullName && item.salesStaffFullName) existing.salesStaffFullName = item.salesStaffFullName;
    if ((!existing.amount || existing.amount === 0) && item.amount > 0) {
      existing.amount = item.amount;
      existing.unitPrice = item.unitPrice;
    }
    if ((!existing.wholesaleAmount || existing.wholesaleAmount === 0) && item.wholesaleAmount > 0) {
      existing.wholesaleAmount = item.wholesaleAmount;
    }
    if ((!existing.retailAmount || existing.retailAmount === 0) && item.retailAmount > 0) {
      existing.retailAmount = item.retailAmount;
    }
    if (existing.isInvoiced && existing.isDelivered) {
      existing.statusLabel = 'Đã xuất HĐ & Giao xe';
    }
  };

  const pushNormalized = (item) => {
    if (!item) return;
    if (!item.isCancelled && (item.isInvoiced || item.isDelivered)) {
      registerSoldOrInvoiced(item);
    }
    if (item.bucket === 'EXCLUDED') {
      excludedCount.count += item.quantity;
      return;
    }
    if (item.vin) {
      if (seenVins.has(item.vin)) return;
      seenVins.add(item.vin);
    }
    if (item.bucket === 'IN_STOCK') inStockList.push(item);
    else if (item.bucket === 'RESERVED') reservedList.push(item);
    else onOrderList.push(item);
  };

  for (const raw of inventoryItems || []) {
    for (const row of vehExpandRawRecord(raw, 'inventory', now)) {
      pushNormalized(row);
    }
  }

  for (const raw of orderItems || []) {
    for (const row of vehExpandRawRecord(raw, 'order', now)) {
      pushNormalized(row);
    }
  }

  // Nguồn chuyên biệt Xuất hóa đơn / Giao xe / Hợp đồng bán lẻ
  for (const raw of salesInvoiceItems || []) {
    for (const row of vehExpandRawRecord(raw, 'sales_invoice', now)) {
      if (!row.isCancelled) {
        registerSoldOrInvoiced(row);
      }
    }
  }

  // Xử lý dữ liệu Đối chiếu công nợ (receivable-reconciliations)
  const receivableList = [];
  let totalReceivableVnd = 0;
  let totalPaidVnd = 0;
  let totalOutstandingVnd = 0;

  for (const raw of receivableItems || []) {
    for (const row of vehExpandRawRecord(raw, 'receivable', now)) {
      receivableList.push(row);
      totalReceivableVnd += row.amount || 0;
      totalPaidVnd += row.paidAmount || 0;
      totalOutstandingVnd += row.outstandingAmount || 0;

      if (!row.isCancelled && (row.isInvoiced || row.isDelivered)) {
        registerSoldOrInvoiced(row);
      }
      // Nếu bản ghi đối chiếu có thông tin xe (VIN hoặc dòng xe) và chưa xuất hiện trong inventory/order -> đưa vào bảng tồn/đặt xe luôn!
      if (row.hasVehicleIdentity && row.bucket !== 'EXCLUDED') {
        pushNormalized(row);
      }
    }
  }

  // === Tổng hợp Xuất hóa đơn & Xuất bán trong tháng đang chọn (targetMonthKey) ===
  const allSoldList = [...soldByKey.values()];
  const monthSoldList = allSoldList.filter((item) => {
    const invM = vehMonthKeyFromDate(item.invoiceDate);
    const delM = vehMonthKeyFromDate(item.deliveryDate);
    const evM = vehMonthKeyFromDate(item.saleEventDate);
    return invM === targetMonthKey || delM === targetMonthKey || evM === targetMonthKey;
  });

  monthSoldList.sort((a, b) => {
    const da = a.invoiceDate || a.deliveryDate || a.saleEventDate || '';
    const db = b.invoiceDate || b.deliveryDate || b.saleEventDate || '';
    return db.localeCompare(da) || (b.amount || 0) - (a.amount || 0);
  });

  const soldModelMap = new Map();
  const soldStaffMap = new Map();
  let soldTotalCount = 0;
  let invoicedCount = 0;
  let deliveredCount = 0;
  let soldTodayCount = 0;
  let monthRevenueVnd = 0;
  let invoicedRevenueVnd = 0;
  let deliveredRevenueVnd = 0;
  let monthPricedCount = 0;

  for (const item of monthSoldList) {
    const qty = item.quantity || 1;
    const amt = item.amount || 0;
    const invInMonth = item.isInvoiced && (!item.invoiceDate || vehMonthKeyFromDate(item.invoiceDate) === targetMonthKey);
    const delInMonth = item.isDelivered && (!item.deliveryDate || vehMonthKeyFromDate(item.deliveryDate) === targetMonthKey);
    const isToday =
      vehDateKeyFromDate(item.invoiceDate) === todayKey ||
      vehDateKeyFromDate(item.deliveryDate) === todayKey ||
      vehDateKeyFromDate(item.saleEventDate) === todayKey;

    soldTotalCount += qty;
    if (invInMonth) {
      invoicedCount += qty;
      invoicedRevenueVnd += amt;
    }
    if (delInMonth) {
      deliveredCount += qty;
      deliveredRevenueVnd += amt;
    }
    if (isToday) soldTodayCount += qty;
    if (amt > 0) {
      monthRevenueVnd += amt;
      monthPricedCount += qty;
    }

    const mKey = item.model || 'Chưa rõ dòng xe';
    if (!soldModelMap.has(mKey)) {
      soldModelMap.set(mKey, {
        model: mKey,
        soldCount: 0,
        invoicedCount: 0,
        deliveredCount: 0,
        revenueVnd: 0,
        pricedCount: 0,
        colorCounts: new Map(),
      });
    }
    const sm = soldModelMap.get(mKey);
    sm.soldCount += qty;
    if (invInMonth) sm.invoicedCount += qty;
    if (delInMonth) sm.deliveredCount += qty;
    if (amt > 0) {
      sm.revenueVnd += amt;
      sm.pricedCount += qty;
    }
    if (item.color && item.color !== '--') {
      sm.colorCounts.set(item.color, (sm.colorCounts.get(item.color) || 0) + qty);
    }

    if (item.salesStaffFullName) {
      const sKey = item.salesStaffFullName;
      if (!soldStaffMap.has(sKey)) {
        soldStaffMap.set(sKey, {
          staffFullName: sKey,
          soldCount: 0,
          invoicedCount: 0,
          deliveredCount: 0,
          revenueVnd: 0,
        });
      }
      const st = soldStaffMap.get(sKey);
      st.soldCount += qty;
      if (invInMonth) st.invoicedCount += qty;
      if (delInMonth) st.deliveredCount += qty;
      st.revenueVnd += amt;
    }
  }

  const soldByModel = [...soldModelMap.values()]
    .map((m) => ({
      model: m.model,
      soldCount: m.soldCount,
      invoicedCount: m.invoicedCount,
      deliveredCount: m.deliveredCount,
      revenueVnd: m.revenueVnd,
      avgPriceVnd: m.pricedCount > 0 ? Math.round(m.revenueVnd / m.pricedCount) : 0,
      colorsText:
        [...m.colorCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([c, cnt]) => `${c} (${cnt})`)
          .join(', ') || '--',
    }))
    .sort((a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd || a.model.localeCompare(b.model));

  const soldByStaff = [...soldStaffMap.values()].sort(
    (a, b) => b.soldCount - a.soldCount || b.revenueVnd - a.revenueVnd || a.staffFullName.localeCompare(b.staffFullName)
  );

  const monthLabel = vehFormatMonthLabel(targetMonthKey);
  const dealerName = config?.dealer?.name || 'XDV VinFast S42001';
  const dateStr = vehFmtDateShort(now);

  const soldZaloLines = [
    `BÁO CÁO XUẤT HÓA ĐƠN & XUẤT BÁN XE MỚI — ${monthLabel.toUpperCase()} (${dealerName} - ${dateStr})`,
    `• Tổng xe xuất HĐ / xuất bán tháng: ${soldTotalCount} xe (Xuất HĐ: ${invoicedCount} xe | Đã giao/xuất bán: ${deliveredCount} xe | Hôm nay: ${soldTodayCount} xe)`,
  ];
  if (monthRevenueVnd > 0) {
    soldZaloLines.push(`• Tổng doanh thu tháng: ${vehFmtVndShort(monthRevenueVnd)} (${vehFmtVnd(monthRevenueVnd)})`);
  }
  if (soldByModel.length > 0) {
    soldZaloLines.push('', '1. Theo từng dòng xe:');
    soldByModel.forEach((m, idx) => {
      const moneyTxt = m.revenueVnd > 0 ? ` — ${vehFmtVndShort(m.revenueVnd)}` : '';
      const colorTxt = m.colorsText && m.colorsText !== '--' ? ` [${m.colorsText}]` : '';
      soldZaloLines.push(
        `${idx + 1}. ${m.model}: ${m.soldCount} xe (HĐ: ${m.invoicedCount}, Giao: ${m.deliveredCount})${moneyTxt}${colorTxt}`
      );
    });
  } else {
    soldZaloLines.push('', `Chưa có dữ liệu xe xuất hóa đơn / xuất bán trong ${monthLabel}.`);
  }
  if (soldByStaff.length > 0) {
    soldZaloLines.push('', '2. Theo TVBH / Nhân sự:');
    soldByStaff.forEach((st, idx) => {
      const moneyTxt = st.revenueVnd > 0 ? ` — ${vehFmtVndShort(st.revenueVnd)}` : '';
      soldZaloLines.push(`${idx + 1}. ${st.staffFullName}: ${st.soldCount} xe (HĐ: ${st.invoicedCount}, Giao: ${st.deliveredCount})${moneyTxt}`);
    });
  }

  const soldTsvRows = [
    ['Dòng xe', 'Xuất hóa đơn', 'Đã giao / Xuất bán', 'Tổng xe tháng', 'Tổng doanh thu (VNĐ)', 'Đơn giá TB (VNĐ)', 'Màu sắc'].join('\t'),
    ...soldByModel.map((m) =>
      [
        m.model,
        m.invoicedCount,
        m.deliveredCount,
        m.soldCount,
        m.revenueVnd > 0 ? Math.round(m.revenueVnd) : '',
        m.avgPriceVnd > 0 ? Math.round(m.avgPriceVnd) : '',
        m.colorsText,
      ].join('\t')
    ),
    ['TỔNG CỘNG', invoicedCount, deliveredCount, soldTotalCount, monthRevenueVnd > 0 ? Math.round(monthRevenueVnd) : '', '', ''].join('\t'),
  ];

  const monthlySales = {
    monthKey: targetMonthKey,
    monthLabel,
    soldTotalCount,
    invoicedCount,
    deliveredCount,
    soldTodayCount,
    allMonthsSoldCount: allSoldList.reduce((s, x) => s + (x.quantity || 1), 0),
    totalRevenueVnd: monthRevenueVnd,
    invoicedRevenueVnd,
    deliveredRevenueVnd,
    avgPriceVnd: monthPricedCount > 0 ? Math.round(monthRevenueVnd / monthPricedCount) : 0,
    byModel: soldByModel,
    bySalesStaff: soldByStaff,
    list: monthSoldList,
    zaloMessage: soldZaloLines.join('\n'),
    tsvText: soldTsvRows.join('\n'),
  };

  // Tổng hợp theo từng dòng xe tồn kho / đang đặt (kèm đầy đủ số tiền & đơn giá trung bình)
  const modelMap = new Map();
  const ensureModel = (modelName) => {
    const key = modelName || 'Chưa rõ dòng xe';
    if (!modelMap.has(key)) {
      modelMap.set(key, {
        model: key,
        inStock: 0,
        onOrder: 0,
        reserved: 0,
        total: 0,
        inStockValueVnd: 0,
        onOrderValueVnd: 0,
        reservedValueVnd: 0,
        totalValueVnd: 0,
        wholesaleValueVnd: 0,
        retailValueVnd: 0,
        paidValueVnd: 0,
        outstandingValueVnd: 0,
        pricedCount: 0,
        colorCounts: new Map(),
        sampleVins: [],
      });
    }
    return modelMap.get(key);
  };

  const addToModel = (item, field, valueField) => {
    const m = ensureModel(item.model);
    m[field] += item.quantity;
    m.total += item.quantity;
    const amt = item.amount || 0;
    if (amt > 0) {
      m[valueField] += amt;
      m.totalValueVnd += amt;
      m.pricedCount += item.quantity;
    }
    if (item.wholesaleAmount > 0) m.wholesaleValueVnd += item.wholesaleAmount;
    if (item.retailAmount > 0) m.retailValueVnd += item.retailAmount;
    if (item.paidAmount > 0) m.paidValueVnd += item.paidAmount;
    if (item.outstandingAmount > 0) m.outstandingValueVnd += item.outstandingAmount;

    if (item.color && item.color !== '--') {
      m.colorCounts.set(item.color, (m.colorCounts.get(item.color) || 0) + item.quantity);
    }
    if (item.vin && m.sampleVins.length < 5) {
      m.sampleVins.push(item.vin);
    }
  };

  for (const x of inStockList) addToModel(x, 'inStock', 'inStockValueVnd');
  for (const x of onOrderList) addToModel(x, 'onOrder', 'onOrderValueVnd');
  for (const x of reservedList) addToModel(x, 'reserved', 'reservedValueVnd');

  const byModel = [...modelMap.values()]
    .map((m) => {
      const colorsArr = [...m.colorCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([c, cnt]) => `${c} (${cnt})`);
      const avgUnitPriceVnd = m.pricedCount > 0 ? Math.round(m.totalValueVnd / m.pricedCount) : 0;
      return {
        model: m.model,
        inStock: m.inStock,
        onOrder: m.onOrder,
        reserved: m.reserved,
        total: m.total,
        inStockValueVnd: m.inStockValueVnd,
        onOrderValueVnd: m.onOrderValueVnd,
        reservedValueVnd: m.reservedValueVnd,
        totalValueVnd: m.totalValueVnd,
        wholesaleValueVnd: m.wholesaleValueVnd,
        retailValueVnd: m.retailValueVnd,
        paidValueVnd: m.paidValueVnd,
        outstandingValueVnd: m.outstandingValueVnd,
        pricedCount: m.pricedCount,
        avgUnitPriceVnd,
        colorsText: colorsArr.join(', ') || '--',
        sampleVins: m.sampleVins,
      };
    })
    .sort((a, b) => b.total - a.total || b.totalValueVnd - a.totalValueVnd || a.model.localeCompare(b.model));

  const inStockCount = inStockList.reduce((s, x) => s + x.quantity, 0);
  const onOrderCount = onOrderList.reduce((s, x) => s + x.quantity, 0);
  const reservedCount = reservedList.reduce((s, x) => s + x.quantity, 0);
  const totalAll = inStockCount + onOrderCount + reservedCount;

  const inStockValueVnd = inStockList.reduce((s, x) => s + (x.amount || 0), 0);
  const onOrderValueVnd = onOrderList.reduce((s, x) => s + (x.amount || 0), 0);
  const reservedValueVnd = reservedList.reduce((s, x) => s + (x.amount || 0), 0);
  const totalValueVnd = inStockValueVnd + onOrderValueVnd + reservedValueVnd;
  const totalWholesaleVnd = [...inStockList, ...onOrderList, ...reservedList].reduce((s, x) => s + (x.wholesaleAmount || 0), 0);
  const totalRetailVnd = [...inStockList, ...onOrderList, ...reservedList].reduce((s, x) => s + (x.retailAmount || 0), 0);
  const pricedVehicleCount = [...inStockList, ...onOrderList, ...reservedList].reduce(
    (s, x) => s + ((x.amount || 0) > 0 ? x.quantity : 0),
    0
  );

  // Sắp xếp danh sách xe đang đặt theo ETA gần nhất trước
  onOrderList.sort((a, b) => {
    if (a.etaDate && b.etaDate) return a.etaDate.localeCompare(b.etaDate);
    if (a.etaDate) return -1;
    if (b.etaDate) return 1;
    return (b.amount || 0) - (a.amount || 0) || a.model.localeCompare(b.model);
  });

  // Sắp xếp xe sẵn kho theo số ngày tồn kho giảm dần (xe tồn lâu nổi lên trên)
  inStockList.sort((a, b) => (b.daysInStock ?? -1) - (a.daysInStock ?? -1) || a.model.localeCompare(b.model));

  const totalMoneyTag = totalValueVnd > 0 ? ` | Tổng giá trị: ${vehFmtVndShort(totalValueVnd)} (${vehFmtVnd(totalValueVnd)})` : '';
  const zaloLines = [
    `BÁO CÁO TỒN KHO XE MỚI (${dealerName} - ${dateStr})`,
    `Tổng xe đang quản lý: ${totalAll} xe (Sẵn kho: ${inStockCount} | Đang đặt/chờ về: ${onOrderCount} | Giữ chỗ: ${reservedCount})${totalMoneyTag}`,
  ];
  if (soldTotalCount > 0) {
    const revTag = monthRevenueVnd > 0 ? ` — Doanh thu: ${vehFmtVndShort(monthRevenueVnd)}` : '';
    zaloLines.push(
      `Xuất bán ${monthLabel}: ${soldTotalCount} xe (Xuất HĐ: ${invoicedCount} | Đã giao: ${deliveredCount} | Hôm nay: ${soldTodayCount})${revTag}`
    );
  }
  zaloLines.push('', '1. Chi tiết theo từng dòng xe & số tiền:');
  if (byModel.length === 0) {
    zaloLines.push('Chưa đọc được dữ liệu xe mới từ DMS.');
  } else {
    byModel.forEach((m, idx) => {
      const parts = [];
      if (m.inStock > 0) parts.push(`sẵn kho ${m.inStock}`);
      if (m.onOrder > 0) parts.push(`đang đặt ${m.onOrder}`);
      if (m.reserved > 0) parts.push(`giữ chỗ ${m.reserved}`);
      const moneyNote = m.totalValueVnd > 0 ? ` — ${vehFmtVndShort(m.totalValueVnd)}` : '';
      const colorNote = m.colorsText && m.colorsText !== '--' ? ` [${m.colorsText}]` : '';
      zaloLines.push(`${idx + 1}. ${m.model}: ${m.total} xe (${parts.join(', ')})${moneyNote}${colorNote}`);
    });
  }

  if (onOrderList.length > 0) {
    const ordMoney = onOrderValueVnd > 0 ? ` — Tổng tiền: ${vehFmtVndShort(onOrderValueVnd)}` : '';
    zaloLines.push('', `2. Xe đang đặt / chờ về (${onOrderCount} xe${ordMoney}):`);
    onOrderList.slice(0, 12).forEach((o, idx) => {
      const code = o.orderNumber || o.vin || MISSING_DATA_LABEL;
      const eta = o.etaDate ? `, dự kiến về ${vehFmtDateShort(o.etaDate)}` : '';
      const qtyTxt = o.quantity > 1 ? ` x${o.quantity}` : '';
      const amtTxt = o.amount > 0 ? ` | ${vehFmtVndShort(o.amount)}` : '';
      zaloLines.push(`${idx + 1}. ${o.model}${qtyTxt} (${o.color}) - ${code}: ${o.statusLabel}${eta}${amtTxt}`);
    });
    if (onOrderList.length > 12) {
      zaloLines.push(`... và ${onOrderList.length - 12} đơn/xe khác.`);
    }
  }

  if (receivableList.length > 0) {
    zaloLines.push(
      '',
      `3. Đối chiếu công nợ bán hàng: ${receivableList.length} dòng | Tổng công nợ: ${vehFmtVnd(totalReceivableVnd)} | Còn lại: ${vehFmtVnd(totalOutstandingVnd)}`
    );
  }

  const tsvRows = [
    ['Dòng xe', 'Sẵn tại kho', 'Đang đặt / Chờ về', 'Đã giữ chỗ', 'Tổng cộng', 'Tổng giá trị (VNĐ)', 'Đơn giá TB (VNĐ)', 'Phân bổ màu sắc'].join('\t'),
    ...byModel.map((m) =>
      [
        m.model,
        m.inStock,
        m.onOrder,
        m.reserved,
        m.total,
        m.totalValueVnd > 0 ? Math.round(m.totalValueVnd) : '',
        m.avgUnitPriceVnd > 0 ? Math.round(m.avgUnitPriceVnd) : '',
        m.colorsText,
      ].join('\t')
    ),
    ['TỔNG CỘNG', inStockCount, onOrderCount, reservedCount, totalAll, totalValueVnd > 0 ? Math.round(totalValueVnd) : '', '', ''].join('\t'),
  ];

  return {
    analyzedAt: now.toISOString(),
    summary: {
      totalAll,
      inStockCount,
      onOrderCount,
      reservedCount,
      excludedCount: excludedCount.count,
      modelCount: byModel.length,
      totalValueVnd,
      inStockValueVnd,
      onOrderValueVnd,
      reservedValueVnd,
      totalWholesaleVnd,
      totalRetailVnd,
      pricedVehicleCount,
      receivableCount: receivableList.length,
      totalReceivableVnd,
      totalPaidVnd,
      totalOutstandingVnd,
      monthSoldCount: soldTotalCount,
      monthInvoicedCount: invoicedCount,
      monthDeliveredCount: deliveredCount,
      monthSoldTodayCount: soldTodayCount,
      monthSalesRevenueVnd: monthRevenueVnd,
    },
    monthlySales,
    byModel,
    inStockList,
    onOrderList,
    reservedList,
    receivableList,
    zaloMessage: zaloLines.join('\n'),
    tsvText: tsvRows.join('\n'),
  };
}

/**
 * Chuẩn bị dữ liệu sheet Excel (SheetJS) gồm Tồn kho + Đặt xe + Công nợ + Xuất hóa đơn / Xuất bán trong tháng.
 */
function buildVehicleStockExcelSheets(analysis) {
  if (!analysis) return [];
  const sheets = [];
  const s = analysis.summary || {};

  const modelRows = (analysis.byModel || []).map((m, idx) => ({
    STT: idx + 1,
    'Dòng xe': m.model,
    'Sẵn tại kho': m.inStock,
    'Đang đặt / Chờ về': m.onOrder,
    'Đã giữ chỗ': m.reserved,
    'Tổng cộng': m.total,
    'Tổng giá trị (VNĐ)': m.totalValueVnd ? Math.round(m.totalValueVnd) : '',
    'Đơn giá TB (VNĐ)': m.avgUnitPriceVnd ? Math.round(m.avgUnitPriceVnd) : '',
    'Giá nhập (VNĐ)': m.wholesaleValueVnd ? Math.round(m.wholesaleValueVnd) : '',
    'Giá niêm yết (VNĐ)': m.retailValueVnd ? Math.round(m.retailValueVnd) : '',
    'Màu sắc': m.colorsText,
  }));
  if (modelRows.length > 0) {
    modelRows.push({
      STT: '',
      'Dòng xe': 'TỔNG CỘNG',
      'Sẵn tại kho': s.inStockCount || 0,
      'Đang đặt / Chờ về': s.onOrderCount || 0,
      'Đã giữ chỗ': s.reservedCount || 0,
      'Tổng cộng': s.totalAll || 0,
      'Tổng giá trị (VNĐ)': s.totalValueVnd ? Math.round(s.totalValueVnd) : '',
      'Đơn giá TB (VNĐ)': '',
      'Giá nhập (VNĐ)': s.totalWholesaleVnd ? Math.round(s.totalWholesaleVnd) : '',
      'Giá niêm yết (VNĐ)': s.totalRetailVnd ? Math.round(s.totalRetailVnd) : '',
      'Màu sắc': '',
    });
  }
  sheets.push({ name: 'TongHop_DongXe', rows: modelRows });

  if ((analysis.onOrderList || []).length > 0) {
    sheets.push({
      name: 'Xe_DangDat',
      rows: analysis.onOrderList.map((o, idx) => ({
        STT: idx + 1,
        'Mã đơn / Hợp đồng': o.orderNumber || '--',
        'Dòng xe': o.model,
        'Màu ngoại thất': o.color,
        'Số lượng': o.quantity,
        VIN: o.vin || '--',
        'Trạng thái': o.statusLabel,
        'Ngày đặt': vehFmtDateShort(o.orderDate) || '--',
        'Dự kiến về (ETA)': vehFmtDateShort(o.etaDate) || '--',
        'Kho / Chi nhánh': o.warehouse || '--',
        'Đơn giá (VNĐ)': o.unitPrice ? Math.round(o.unitPrice) : '',
        'Tổng tiền (VNĐ)': o.amount ? Math.round(o.amount) : '',
        'Giá nhập (VNĐ)': o.wholesaleAmount ? Math.round(o.wholesaleAmount) : '',
        'Giá niêm yết (VNĐ)': o.retailAmount ? Math.round(o.retailAmount) : '',
      })),
    });
  }

  if ((analysis.inStockList || []).length > 0) {
    sheets.push({
      name: 'TonKho_SanGiao',
      rows: analysis.inStockList.map((v, idx) => ({
        STT: idx + 1,
        VIN: v.vin || '--',
        'Dòng xe': v.model,
        'Màu ngoại thất': v.color,
        'Nội thất': v.interiorColor || '--',
        'Số lượng': v.quantity,
        'Trạng thái': v.statusLabel,
        'Kho / Showroom': v.warehouse || '--',
        'Tồn kho (ngày)': v.daysInStock ?? '',
        'Tổng tiền (VNĐ)': v.amount ? Math.round(v.amount) : '',
        'Giá nhập (VNĐ)': v.wholesaleAmount ? Math.round(v.wholesaleAmount) : '',
        'Giá niêm yết (VNĐ)': v.retailAmount ? Math.round(v.retailAmount) : '',
      })),
    });
  }

  if ((analysis.receivableList || []).length > 0) {
    sheets.push({
      name: 'CongNo_DoiChieu',
      rows: analysis.receivableList.map((r, idx) => ({
        STT: idx + 1,
        'Mã chứng từ': r.orderNumber || r.id || '--',
        'Dòng xe': r.model,
        VIN: r.vin || '--',
        'Trạng thái': r.statusLabel,
        'Tổng tiền': r.amount ? Math.round(r.amount) : 0,
        'Đã thanh toán': r.paidAmount ? Math.round(r.paidAmount) : 0,
        'Còn phải thu/trả': r.outstandingAmount ? Math.round(r.outstandingAmount) : 0,
        'Ghi chú': r.note || '',
      })),
    });
  }

  const ms = analysis.monthlySales;
  if (ms && (ms.list || []).length > 0) {
    const msModelRows = (ms.byModel || []).map((m, idx) => ({
      STT: idx + 1,
      'Dòng xe': m.model,
      'Xuất hóa đơn': m.invoicedCount,
      'Đã giao / Xuất bán': m.deliveredCount,
      'Tổng xe tháng': m.soldCount,
      'Tổng doanh thu (VNĐ)': m.revenueVnd ? Math.round(m.revenueVnd) : '',
      'Đơn giá TB (VNĐ)': m.avgPriceVnd ? Math.round(m.avgPriceVnd) : '',
      'Màu sắc': m.colorsText,
    }));
    msModelRows.push({
      STT: '',
      'Dòng xe': `TỔNG CỘNG (${ms.monthLabel})`,
      'Xuất hóa đơn': ms.invoicedCount,
      'Đã giao / Xuất bán': ms.deliveredCount,
      'Tổng xe tháng': ms.soldTotalCount,
      'Tổng doanh thu (VNĐ)': ms.totalRevenueVnd ? Math.round(ms.totalRevenueVnd) : '',
      'Đơn giá TB (VNĐ)': '',
      'Màu sắc': '',
    });
    sheets.push({ name: 'XuatBan_Thang_DongXe', rows: msModelRows });

    sheets.push({
      name: 'ChiTiet_XuatBan_Thang',
      rows: ms.list.map((x, idx) => ({
        STT: idx + 1,
        'Ngày xuất HĐ': vehFmtDateShort(x.invoiceDate) || '--',
        'Ngày giao / bán': vehFmtDateShort(x.deliveryDate) || '--',
        'Số hóa đơn': x.invoiceNumber || '--',
        'Số HĐ / Đơn hàng': x.contractNumber || x.orderNumber || '--',
        VIN: x.vin || '--',
        'Dòng xe': x.model,
        'Màu ngoại thất': x.color,
        'Số lượng': x.quantity,
        'Trạng thái': x.statusLabel,
        'TVBH / Nhân sự': x.salesStaffFullName || '--',
        'Doanh thu (VNĐ)': x.amount ? Math.round(x.amount) : '',
      })),
    });
  }

  return sheets;
}

// === src/rsa-control.js ===
/**
 * Module Rà soát Hồ sơ Cứu hộ (RSA) chưa úp Đề xuất cứu hộ (WT)
 * hoặc WT còn ở trạng thái Mở / Nháp / Bị trả về chưa nộp lại — XDV VinFast S42001.
 *
 * Nguyên tắc bắt buộc:
 * - 100% CHỈ ĐỌC (GET-only), dùng phiên DMS đang đăng nhập, không lưu mật khẩu.
 * - Không bịa dữ liệu: nếu API RSA dùng đường dẫn/tên trường khác, xuất JSON chẩn đoán đã ẩn PII
 *   để ánh xạ chuẩn xác 100%.
 * - Giữ nguyên HỌ TÊN ĐẦY ĐỦ nhân sự / CVDV (không bao giờ viết tắt).
 * - Tất cả helper đều có tiền tố rsa* để an toàn tuyệt đối khi bundle thành userscript đơn file.
 */




const RSA_MS_PER_DAY = 24 * 60 * 60 * 1000;

function rsaSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rsaFmtDateShort(dt) {
  if (!dt) return '--';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '--';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function rsaFmtVnd(n) {
  const v = toNumberOrNull(n);
  if (v === null || v === 0) return '--';
  return `${Math.round(v).toLocaleString('vi-VN')}đ`;
}

function rsaDiffDays(fromDt, toDt) {
  if (!fromDt || !toDt) return null;
  const a = new Date(fromDt);
  const b = new Date(toDt);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  return Math.floor((b.getTime() - a.getTime()) / RSA_MS_PER_DAY);
}

function rsaNormCode(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const RSA_OBS_PATHS = new Set();
const RSA_OBS_QUERY_KEYS = new Map();
const RSA_OBS_SAFE_PARAMS = new Map();
const RSA_OBS_OTHER_HOSTS = new Set();
let RSA_OBSERVER_STARTED = false;

// Chỉ lưu giá trị các tham số lọc enum/preset kỹ thuật (tuyệt đối KHÔNG chứa PII như SĐT/tên/VIN/search)
const RSA_SAFE_PARAM_KEYS = new Set([
  'createddatepreset',
  'rsacreateddatepreset',
  'datepreset',
  'rsadatepreset',
  'status',
  'statuses',
  'rsastatus',
  'type',
  'rsatype',
  'rescuetype',
  'category',
  'tab',
  'scope',
  'source',
  'assettype',
  'vehicletype',
  'stage',
  'iscompleted',
  'haswt',
  'hasclaim',
  'sort',
  'sortby',
  'sortorder',
  'orderby',
]);

function rsaRecordResourceUrl(rawName, baseOrigin, basePathPrefix) {
  const name = String(rawName || '');
  if (!name || !/^https?:\/\//i.test(name)) return;
  try {
    const u = new URL(name);
    if (/\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|map)(\?|$)/i.test(u.pathname)) return;
    if (!/vinfast/i.test(u.hostname)) return;

    if (u.origin === baseOrigin && u.pathname.startsWith(basePathPrefix)) {
      const rel = u.pathname.slice(basePathPrefix.length).replace(/^\/+|\/+$/g, '');
      if (!rel) return;
      const cleanRel = rel.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (cleanRel) {
        RSA_OBS_PATHS.add(cleanRel);
        const keys = [...u.searchParams.keys()].sort();
        if (keys.length > 0) {
          const prev = RSA_OBS_QUERY_KEYS.get(cleanRel) || new Set();
          keys.forEach((k) => prev.add(k));
          RSA_OBS_QUERY_KEYS.set(cleanRel, prev);

          const safeObj = {};
          for (const [k, v] of u.searchParams.entries()) {
            const lk = String(k || '').toLowerCase();
            const val = String(v || '').trim();
            if (RSA_SAFE_PARAM_KEYS.has(lk) && val && val.length <= 40 && /^[A-Za-z0-9_.,-]+$/.test(val)) {
              safeObj[k] = val;
            }
          }
          if (Object.keys(safeObj).length > 0) {
            RSA_OBS_SAFE_PARAMS.set(cleanRel, safeObj);
          }
        }
      }
    } else if (
      u.origin !== (typeof window !== 'undefined' && window.location ? window.location.origin : '') ||
      /\/api\//i.test(u.pathname)
    ) {
      const cleanPath = u.pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(\/.*)?$/i, '');
      if (/rsa|roadside|rescue|towing|aftersales|api/i.test(`${u.hostname}${cleanPath}`)) {
        RSA_OBS_OTHER_HOSTS.add(`${u.origin}${cleanPath}`);
      }
    }
  } catch (_) {
    // bỏ qua URL không hợp lệ
  }
}
function rsaResetObservedApiCacheForTest() {
  RSA_OBS_PATHS.clear();
  RSA_OBS_QUERY_KEYS.clear();
  RSA_OBS_SAFE_PARAMS.clear();
  RSA_OBS_OTHER_HOSTS.clear();
  RSA_OBSERVER_STARTED = false;
}

/**
 * Mở bộ quan sát thụ động PerformanceObserver (100% read-only) cho trang /dealer/aftersales/rsa.
 */
function initPassiveRsaApiObserver(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  if (RSA_OBSERVER_STARTED) return;
  RSA_OBSERVER_STARTED = true;

  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(1500);
    }
  } catch (_) {
    // bỏ qua
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const e of performance.getEntriesByType('resource') || []) {
        rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
      }
    }
  } catch (_) {
    // bỏ qua
  }

  try {
    if (typeof PerformanceObserver === 'function') {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries() || []) {
          rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
        }
      });
      obs.observe({ entryTypes: ['resource'] });
    }
  } catch (_) {
    // bỏ qua
  }
}

/**
 * Đọc thụ động các đường dẫn API RSA mà DMS SPA vừa gọi khi mở trang /dealer/aftersales/rsa.
 */
function collectObservedRsaApiPaths(apiBaseUrl = 'https://dealer-portal-api.vinfast.com/api/') {
  let baseOrigin = 'https://dealer-portal-api.vinfast.com';
  let basePathPrefix = '/api/';
  try {
    const u = new URL(apiBaseUrl);
    baseOrigin = u.origin;
    basePathPrefix = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  } catch (_) {
    // giữ mặc định
  }

  if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    for (const e of performance.getEntriesByType('resource') || []) {
      rsaRecordResourceUrl(e?.name, baseOrigin, basePathPrefix);
    }
  }

  const ignorePattern =
    /(work-orders|warranty\/claims|warranty\/claim-submissions|warranty\/towings|detail-technician-reports|files\/|auth\/|user-preferences|user-reports|notifications|announcements|feature-ui-config|feature-config|pending-count|vehicle-model-codes|address-units|survey\/|navigation\/|users\/profile|knowledge-base|support-tickets|workshop-holding|back-order-reports|kpi\b|^dealers(\/|$)|^exports(\/|$)|^inventory\/adjustments(\/|$)|^purchase-orders(\/|$)|^assets(\/|$)|^receivable-reconciliations(\/|$))/i;

  const allPaths = [...RSA_OBS_PATHS].sort();
  const eligible = allPaths.filter((p) => !ignorePattern.test(p) && !/(options|metadata|config|summary|count|export)$/i.test(p));

  const rsaCandidates = eligible.filter((p) => /(rsa|roadside|rescue|sos|incident|dispatch|towing)/i.test(p));
  const otherCandidates = eligible.filter((p) => !rsaCandidates.includes(p));

  const observedQueryKeys = {};
  for (const [k, setVal] of RSA_OBS_QUERY_KEYS.entries()) {
    if (!ignorePattern.test(k)) {
      observedQueryKeys[k] = [...setVal].sort();
    }
  }

  const observedSafeParams = {};
  for (const [k, obj] of RSA_OBS_SAFE_PARAMS.entries()) {
    if (!ignorePattern.test(k)) {
      observedSafeParams[k] = { ...obj };
    }
  }

  return {
    allPaths,
    rsaCandidates,
    otherCandidates,
    observedOtherHosts: [...RSA_OBS_OTHER_HOSTS].sort(),
    observedQueryKeys,
    observedSafeParams,
  };
}

/**
 * Chặn nhận nhầm API không phải hồ sơ RSA (exports, điều chỉnh kho phụ tùng, WC, WT, WO...).
 */
function rsaIsNonRsaPayload(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const sample = items.slice(0, 5).filter((x) => x && typeof x === 'object');
  if (sample.length === 0) return null;

  if (
    sample.every(
      (x) =>
        ('progressPercent' in x || 'fileSizeBytes' in x || 'rowsProcessed' in x) &&
        ('dataset' in x || 'format' in x || 'expiresAt' in x)
    )
  ) {
    return 'Bỏ qua: dữ liệu lịch sử xuất file (exports), không phải RSA';
  }

  if (
    sample.every(
      (x) => ('partSource' in x || 'adjustedBy' in x || 'batchStatus' in x) && ('failedCount' in x || 'totalRecords' in x)
    )
  ) {
    return 'Bỏ qua: phiếu điều chỉnh kho phụ tùng, không phải RSA';
  }

  if (sample.every((x) => 'wtCode' in x || 'warrantyClaimNumber' in x || 'workOrderNumber' in x)) {
    return 'Bỏ qua: đây là danh sách WT/WC/WO, không phải danh sách sự vụ RSA';
  }

  return null;
}

/**
 * Phân loại trạng thái hồ sơ RSA:
 * - COMPLETED: Đã cứu hộ xong / Đã hoàn thành / Đã giao xe về xưởng
 * - IN_PROGRESS: Đang mở / Đang điều phối / Đang xử lý
 * - CANCELLED: Đã hủy / Từ chối / Trùng
 */
function rsaClassifyRsaStatus(rawStatus) {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|REJECT|DUPLICATE|ABORT|NO_SHOW|HỦY|HUỶ|TỪ CHỐI|TRÙNG)/i.test(upper)) {
    return { bucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (
    /(COMPLET|DONE|FINISH|CLOSED|RESCUED|DELIVERED|HANDED_OVER|ARRIVED_DEALER|AT_DEALER|SUCCESS|HOÀN THÀNH|HOÀN TẤT|ĐÃ CỨU HỘ|ĐÃ KÉO|ĐÃ GIAO|ĐÓNG)/i.test(
      upper
    )
  ) {
    return { bucket: 'COMPLETED', label: st || 'Đã cứu hộ xong' };
  }
  return { bucket: 'IN_PROGRESS', label: st || 'Đang xử lý / Mở' };
}

/**
 * Phân loại trạng thái Đề xuất cứu hộ (WT):
 * - CANCELLED: Đã hủy / Xóa
 * - DRAFT_OPEN: Nháp / Mở / Mới tạo / Chưa nộp duyệt
 * - RETURNED: Bị trả về cấp 1 / cấp 2 chưa nộp lại
 * - SUBMITTED_OR_APPROVED: Đã nộp chờ duyệt cấp 1/2 hoặc đã duyệt
 */
function rsaClassifyWtStatus(rawStatus) {
  const st = String(rawStatus || '').trim();
  const upper = st.toUpperCase();

  if (/(CANCEL|VOID|DELETED|HỦY|HUỶ)/i.test(upper)) {
    return { bucket: 'CANCELLED', label: st || 'Đã hủy' };
  }
  if (/(RETURN|REJECT|REVISE|NEED_EDIT|TRẢ VỀ|TỪ CHỐI|YÊU CẦU SỬA)/i.test(upper)) {
    return { bucket: 'RETURNED', label: st || 'Bị trả về' };
  }
  if (
    /(PENDING_LEVEL|WAITING_APPROVAL|WAIT_APPROVAL|SUBMITTED|APPROVED|PAID|SETTLED|COMPLETED|CLOSED|LOCKED|CHỜ DUYỆT|ĐÃ DUYỆT|ĐÃ NỘP)/i.test(
      upper
    )
  ) {
    return { bucket: 'SUBMITTED_OR_APPROVED', label: st || 'Đã nộp / Đã duyệt' };
  }
  if (/(DRAFT|OPEN|NEW|CREATED|INIT|SAVED|NOT_SUBMIT|IN_PROGRESS|PENDING_SUBMIT|NHÁP|MỞ|MỚI TẠO|CHƯA NỘP)/i.test(upper) || !upper) {
    return { bucket: 'DRAFT_OPEN', label: st || 'Mở / Nháp' };
  }
  return { bucket: 'DRAFT_OPEN', label: st };
}

/**
 * Chuẩn hóa 1 bản ghi RSA từ API DMS.
 */
function rsaExtractRsaRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = String(pickFirst(raw, ['id', '_id', 'rsaId', 'requestId', 'caseId']) || '').trim();
  const rsaCode = String(
    pickFirst(raw, [
      'rsaNumber',
      'rsaCode',
      'caseNumber',
      'caseCode',
      'requestNumber',
      'requestCode',
      'incidentNumber',
      'incidentCode',
      'ticketNumber',
      'code',
      'number',
    ]) || ''
  ).trim();

  const vin = String(pickFirst(raw, ['vin', 'vehicleVin', 'chassisNumber', 'vehicle.vin', 'asset.vin']) || '')
    .trim()
    .toUpperCase();
  const licensePlate = String(
    pickFirst(raw, ['plateNumber', 'licensePlate', 'vehiclePlate', 'vehicle.licensePlate', 'asset.licensePlate']) || ''
  )
    .trim()
    .toUpperCase();

  const rawStatus = pickFirst(raw, [
    'rsaStatusLabel',
    'statusLabels.labelVi',
    'statusLabel',
    'rsaStatus',
    'rescueStatus',
    'caseStatus',
    'requestStatus',
    'statusName',
    'status',
  ]);
  const statusCls = rsaClassifyRsaStatus(rawStatus);

  // Giữ nguyên HỌ TÊN ĐẦY ĐỦ người phụ trách / CVDV / cứu hộ viên
  const staffFullName = String(
    pickFirst(raw, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'advisorName',
      'assignedToName',
      'assigneeName',
      'handlerName',
      'rescuerName',
      'technicianName',
      'driverName',
      'coordinatorName',
      'picName',
      'createdByName',
      'updatedByName',
      'assignedTo.fullName',
      'assignedTo.name',
      'rescuer.name',
    ]) || ''
  ).trim();

  const createdAt = toDateOrNull(
    pickFirst(raw, ['rsaCreatedDate', 'rsaCreatedAt', 'rsaDate', 'incidentTime', 'requestTime', 'createdAt', 'createdDate'])
  );
  const completedAt = toDateOrNull(
    pickFirst(raw, [
      'completedAt',
      'completedDate',
      'finishedAt',
      'closedAt',
      'handoverTime',
      'deliveredAt',
      'arrivedDealerAt',
      'rescuerArrivalTime',
      'updatedAt',
    ])
  );
  const eventDate = completedAt || createdAt;

  const rescueType = String(
    pickFirst(raw, [
      'rescueTypeLabels.labelVi',
      'rescueTypeName',
      'rescueType',
      'serviceTypeName',
      'serviceType',
      'towingType',
      'typeLabel',
      'type',
    ]) || ''
  ).trim();

  const issueText = String(
    pickFirst(raw, [
      'causeOfRescue',
      'rescueReason',
      'issueDescription',
      'problemDescription',
      'customerRequest',
      'symptom',
      'description',
      'reason',
      'note',
    ]) || ''
  ).trim();

  const location = String(
    pickFirst(raw, [
      'pickupAddress',
      'incidentAddress',
      'rescueAddress',
      'locationAddress',
      'customerAddress',
      'pickupLocation',
      'location',
      'address',
    ]) || ''
  ).trim();

  const kmApp = toNumberOrNull(pickFirst(raw, ['distanceTraveled', 'kmApp', 'appKm', 'rsaDistance', 'distance', 'km']));
  const linkedWtCode = String(
    pickFirst(raw, ['wtCode', 'towingCode', 'towingNumber', 'warrantyTowingCode', 'towingClaimNumber', 'towing.wtCode']) || ''
  ).trim();
  const linkedWtStatus = String(
    pickFirst(raw, ['wtStatus', 'towingStatus', 'warrantyTowingStatus', 'towing.status']) || ''
  ).trim();
  const workOrderNumber = String(pickFirst(raw, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) || '').trim();

  return {
    id,
    rsaCode: rsaCode || id || MISSING_DATA_LABEL,
    rsaCodeNorm: rsaNormCode(rsaCode),
    vin: vin || MISSING_DATA_LABEL,
    vinNorm: rsaNormCode(vin),
    licensePlate: licensePlate || MISSING_DATA_LABEL,
    staffFullName: staffFullName || MISSING_DATA_LABEL,
    rsaStatusRaw: String(rawStatus || ''),
    rsaStatusBucket: statusCls.bucket,
    rsaStatusLabel: statusCls.label,
    createdAt: createdAt ? createdAt.toISOString() : null,
    completedAt: completedAt ? completedAt.toISOString() : null,
    eventDate: eventDate ? eventDate.toISOString() : null,
    rescueType,
    issueText,
    location,
    kmApp,
    linkedWtCode,
    linkedWtStatus,
    workOrderNumber,
  };
}

/**
 * Chuẩn hóa thông tin tóm tắt của 1 Đề xuất cứu hộ (WT) để đối chiếu với RSA.
 */
function rsaExtractWtSummary(rawWt) {
  if (!rawWt || typeof rawWt !== 'object') return null;
  const id = String(pickFirst(rawWt, ['id', '_id', 'towingId']) || '').trim();
  const wtCode = String(pickFirst(rawWt, ['wtCode', 'towingNumber', 'claimNumber', 'code', 'number']) || id || MISSING_DATA_LABEL).trim();
  const rsaCode = String(pickFirst(rawWt, ['rsaNumber', 'rsaCode', 'rsaCaseNumber', 'caseCode', 'rsa.rsaNumber']) || '').trim();
  const rsaId = String(pickFirst(rawWt, ['rsaId', 'rsaRequestId', 'rsaCaseId', 'rsa.id']) || '').trim();
  const vin = String(pickFirst(rawWt, ['vin', 'vehicleVin', 'workOrder.vin']) || '').trim().toUpperCase();
  const licensePlate = String(pickFirst(rawWt, ['plateNumber', 'licensePlate', 'workOrder.licensePlate']) || '').trim().toUpperCase();
  const rawStatus = pickFirst(rawWt, ['statusLabels.labelVi', 'statusLabel', 'status']);
  const statusCls = rsaClassifyWtStatus(rawStatus);

  const cvdvFullName = String(
    pickFirst(rawWt, [
      'assignedServiceAdvisorName',
      'submittedBy',
      'createdByName',
      'userName',
      'updatedByName',
      'workOrder.assignedServiceAdvisorName',
    ]) || MISSING_DATA_LABEL
  ).trim();

  const proposedAmount =
    toNumberOrNull(pickFirst(rawWt, ['totalProposedAmount', 'totalAmountBeforeTax', 'totalAmount', 'amount'])) || 0;
  const rsaDate = toDateOrNull(pickFirst(rawWt, ['rsaCreatedDate', 'rsaCreatedAt', 'rescuerArrivalTime']));
  const createdAt = toDateOrNull(pickFirst(rawWt, ['createdAt', 'submitAt', 'submittedAt']));
  const returnedAt = toDateOrNull(pickFirst(rawWt, ['returnedAt', 'updatedAt']));
  const workOrderNumber = String(pickFirst(rawWt, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) || '').trim();

  return {
    id,
    wtCode,
    rsaCode,
    rsaCodeNorm: rsaNormCode(rsaCode),
    rsaId,
    vin: vin || MISSING_DATA_LABEL,
    vinNorm: rsaNormCode(vin),
    licensePlate: licensePlate || MISSING_DATA_LABEL,
    statusRaw: String(rawStatus || ''),
    statusBucket: statusCls.bucket,
    statusLabel: statusCls.label,
    cvdvFullName,
    proposedAmount,
    rsaDate: rsaDate ? rsaDate.toISOString() : null,
    createdAt: createdAt ? createdAt.toISOString() : null,
    returnedAt: returnedAt ? returnedAt.toISOString() : null,
    workOrderNumber,
  };
}

/**
 * Dò endpoint RSA (CHỈ ĐỌC GET) từ bộ quan sát thụ động + danh sách ứng viên.
 */
async function discoverRsaApi({
  client,
  config = {},
  customRsaEndpoint = '',
  onProgress = () => {},
} = {}) {
  const isRealBrowser = typeof window !== 'undefined' && typeof performance !== 'undefined';
  const probeDelayMs = isRealBrowser ? 220 : 0;
  const rsaCfg = config?.rsaControl || {};
  const observed = collectObservedRsaApiPaths(config?.api?.baseUrl);

  const badCachedPattern = /^(exports|inventory\/adjustments|warranty\/towings|warranty\/claims|work-orders)(\/|$)/i;
  const pool = [
    ...new Set(
      [
        customRsaEndpoint,
        rsaCfg.customRsaEndpoint,
        ...observed.rsaCandidates,
        ...observed.otherCandidates,
        ...(rsaCfg.candidateRsaEndpoints || []),
      ]
        .map((p) => String(p || '').trim().replace(/^\/+|\/+$/g, ''))
        .filter((p) => Boolean(p) && !badCachedPattern.test(p))
    ),
  ];

  let winningRsaEndpoint = null;
  let winningRsaParams = {};
  let rsaItems = [];
  let rsaSample = null;
  let sessionExpired = false;
  let rateLimited = false;
  const triedRsa = [];

  for (const ep of pool) {
    if (sessionExpired || rateLimited) break;
    if (triedRsa.length > 0 && probeDelayMs > 0) await rsaSleep(probeDelayMs);
    const safeParams = observed.observedSafeParams?.[ep] ? { ...observed.observedSafeParams[ep] } : {};
    onProgress(`Đang dò API RSA: GET ${ep}...`);
    try {
      const payload = await client.get(ep, { ...safeParams, page: 1, limit: 20 }, { retry429Max: 1 });
      const parsed = extractList(payload);
      const rejectedReason = rsaIsNonRsaPayload(parsed.items);
      if (rejectedReason) {
        triedRsa.push({
          endpoint: ep,
          status: 200,
          itemCount: parsed.items.length,
          shape: parsed.shape,
          usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
          rejected: rejectedReason,
        });
        continue;
      }
      triedRsa.push({
        endpoint: ep,
        status: 200,
        itemCount: parsed.items.length,
        shape: parsed.shape,
        usedParams: Object.keys(safeParams).length > 0 ? safeParams : undefined,
      });
      if (parsed.items.length > 0 || parsed.shape !== 'unknown') {
        winningRsaEndpoint = ep;
        winningRsaParams = safeParams;
        rsaItems = parsed.items;
        rsaSample = parsed.items.slice(0, 3);
        break;
      }
    } catch (err) {
      const st = err?.status || 'ERR';
      triedRsa.push({ endpoint: ep, status: st, error: String(err?.message || '').slice(0, 120) });
      if (st === 401) {
        sessionExpired = true;
        break;
      }
      if (st === 429) {
        rateLimited = true;
        break;
      }
    }
  }

  const diagnosticJson = {
    dealerCode: config?.dealer?.code || 'S42001',
    feature: 'rsaMissingWtDiscovery',
    currentPagePath: typeof window !== 'undefined' && window.location ? window.location.pathname : '',
    currentPageHash: typeof window !== 'undefined' && window.location ? window.location.hash : '',
    winningRsaEndpoint,
    sessionExpired,
    rateLimited,
    observedDmsApiPaths: observed.allPaths,
    observedOtherHosts: observed.observedOtherHosts,
    observedQueryKeys: observed.observedQueryKeys,
    observedSafeParams: observed.observedSafeParams,
    observedRsaCandidates: {
      rsa: observed.rsaCandidates,
      other: observed.otherCandidates,
    },
    triedRsa,
    rsaSampleSchema: rsaSample && rsaSample.length > 0 ? buildSchemaTree(rsaSample) : null,
    distinctEnums: rsaItems.length > 0 ? collectDistinctEnums(rsaItems) : null,
  };

  return {
    winningRsaEndpoint,
    winningRsaParams,
    rsaItems,
    sessionExpired,
    rateLimited,
    diagnosticJson,
  };
}

/**
 * Đối chiếu danh sách hồ sơ cứu hộ RSA với danh sách Đề xuất cứu hộ (WT) để tìm:
 * 1) RSA đã cứu hộ nhưng CHƯA tạo WT (NO_WT)
 * 2) RSA đã có WT nhưng WT còn ở trạng thái MỞ / NHÁP chưa nộp (WT_DRAFT_OPEN)
 * 3) RSA có WT bị TRẢ VỀ chưa nộp lại (WT_RETURNED)
 * 4) Các WT đang MỞ / NHÁP / BỊ TRẢ VỀ trên warranty/towings (ngay cả khi chưa tải được list RSA)
 */
function analyzeRsaMissingWt({
  rsaItems = [],
  wtItems = [],
  config = {},
  now = new Date(),
  onlyCompletedRsa = true,
  lookbackDays = 60,
} = {}) {
  const nowDt = toDateOrNull(now) || new Date();
  const rsaCfg = config?.rsaControl || {};
  const agingRedDays = Number(rsaCfg.agingRedDays || 5);
  const draftRedDays = Number(rsaCfg.draftRedDays || 2);
  const maxLookback = Number(lookbackDays || 0);

  // 1. Lập chỉ mục WT (bỏ qua WT đã hủy)
  const wtList = (wtItems || [])
    .map((w) => rsaExtractWtSummary(w))
    .filter((w) => w && w.statusBucket !== 'CANCELLED');

  const wtByRsaCode = new Map();
  const wtByRsaId = new Map();
  const wtByVin = new Map();

  const statusRank = { SUBMITTED_OR_APPROVED: 3, RETURNED: 2, DRAFT_OPEN: 1 };
  const pickBetterWt = (existing, candidate) => {
    if (!existing) return candidate;
    return (statusRank[candidate.statusBucket] || 0) >= (statusRank[existing.statusBucket] || 0) ? candidate : existing;
  };

  for (const w of wtList) {
    if (w.rsaCodeNorm) {
      wtByRsaCode.set(w.rsaCodeNorm, pickBetterWt(wtByRsaCode.get(w.rsaCodeNorm), w));
    }
    if (w.rsaId) {
      wtByRsaId.set(w.rsaId, pickBetterWt(wtByRsaId.get(w.rsaId), w));
    }
    if (w.vinNorm && w.vinNorm.length >= 11) {
      if (!wtByVin.has(w.vinNorm)) wtByVin.set(w.vinNorm, []);
      wtByVin.get(w.vinNorm).push(w);
    }
  }

  const matchedWtIds = new Set();
  const alerts = [];
  let eligibleRsaCount = 0;
  let submittedOrApprovedCount = 0;
  let excludedCancelledRsa = 0;
  let excludedInProgressRsa = 0;

  // 2. So khớp từng hồ sơ RSA
  for (const rawRsa of rsaItems || []) {
    const rsa = rsaExtractRsaRecord(rawRsa);
    if (!rsa) continue;

    if (rsa.rsaStatusBucket === 'CANCELLED') {
      excludedCancelledRsa += 1;
      continue;
    }

    const rsaDt = toDateOrNull(rsa.eventDate || rsa.createdAt);
    const daysSinceRsa = rsaDt ? Math.max(0, rsaDiffDays(rsaDt, nowDt) ?? 0) : null;

    if (maxLookback > 0 && daysSinceRsa !== null && daysSinceRsa > maxLookback) {
      continue;
    }

    if (onlyCompletedRsa && rsa.rsaStatusBucket !== 'COMPLETED') {
      excludedInProgressRsa += 1;
      continue;
    }

    eligibleRsaCount += 1;

    // Tìm WT khớp theo thứ tự: rsaCode -> rsaId -> VIN + gần ngày
    let matchedWt = null;
    let matchType = 'NONE';
    if (rsa.rsaCodeNorm && wtByRsaCode.has(rsa.rsaCodeNorm)) {
      matchedWt = wtByRsaCode.get(rsa.rsaCodeNorm);
      matchType = 'RSA_CODE';
    } else if (rsa.id && wtByRsaId.has(rsa.id)) {
      matchedWt = wtByRsaId.get(rsa.id);
      matchType = 'RSA_ID';
    } else if (rsa.vinNorm && wtByVin.has(rsa.vinNorm)) {
      const candidates = wtByVin.get(rsa.vinNorm);
      for (const c of candidates) {
        const cDt = toDateOrNull(c.rsaDate || c.createdAt);
        if (rsaDt && cDt) {
          const diff = rsaDiffDays(rsaDt, cDt);
          if (diff !== null && diff >= -2 && diff <= 14) {
            matchedWt = pickBetterWt(matchedWt, c);
            matchType = 'VIN_DATE';
          }
        }
      }
    }

    if (matchedWt) {
      if (matchedWt.id) matchedWtIds.add(matchedWt.id);
      if (matchedWt.wtCode) matchedWtIds.add(matchedWt.wtCode);

      if (matchedWt.statusBucket === 'SUBMITTED_OR_APPROVED') {
        submittedOrApprovedCount += 1;
        continue;
      }

      const alertType = matchedWt.statusBucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
      const severity =
        alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
          ? SEVERITY.RED
          : SEVERITY.YELLOW;
      const cvdvFullName =
        matchedWt.cvdvFullName && matchedWt.cvdvFullName !== MISSING_DATA_LABEL
          ? matchedWt.cvdvFullName
          : rsa.staffFullName;

      alerts.push({
        alertType,
        severity,
        source: 'RSA_MATCHED_WT',
        matchType,
        rsaCode: rsa.rsaCode,
        wtCode: matchedWt.wtCode,
        workOrderNumber: matchedWt.workOrderNumber || rsa.workOrderNumber || '',
        licensePlate: rsa.licensePlate !== MISSING_DATA_LABEL ? rsa.licensePlate : matchedWt.licensePlate,
        vin: rsa.vin !== MISSING_DATA_LABEL ? rsa.vin : matchedWt.vin,
        cvdvFullName,
        rsaStatusLabel: rsa.rsaStatusLabel,
        wtStatusLabel: matchedWt.statusLabel,
        rsaDate: rsa.eventDate || rsa.createdAt,
        daysSinceRsa,
        location: rsa.location,
        issueText: rsa.issueText || rsa.rescueType,
        kmApp: rsa.kmApp,
        proposedAmount: matchedWt.proposedAmount || 0,
        actionText:
          alertType === 'WT_RETURNED'
            ? `WT ${matchedWt.wtCode} đang bị trả về (${matchedWt.statusLabel}) — sửa theo yêu cầu và nộp lại sớm kẻo khóa hồ sơ.`
            : `WT ${matchedWt.wtCode} đang ở trạng thái ${matchedWt.statusLabel} (chưa nộp) — hoàn thiện ảnh/chứng từ và bấm gửi duyệt cấp 1.`,
      });
    } else if (rsa.linkedWtCode && rsa.linkedWtStatus) {
      // Trường hợp bản ghi RSA có sẵn trường linkedWtCode + linkedWtStatus từ API
      const linkedCls = rsaClassifyWtStatus(rsa.linkedWtStatus);
      if (linkedCls.bucket === 'SUBMITTED_OR_APPROVED') {
        submittedOrApprovedCount += 1;
        continue;
      }
      if (linkedCls.bucket !== 'CANCELLED') {
        const alertType = linkedCls.bucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
        const severity =
          alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
            ? SEVERITY.RED
            : SEVERITY.YELLOW;
        alerts.push({
          alertType,
          severity,
          source: 'RSA_LINKED_FIELD',
          matchType: 'RSA_LINKED',
          rsaCode: rsa.rsaCode,
          wtCode: rsa.linkedWtCode,
          workOrderNumber: rsa.workOrderNumber || '',
          licensePlate: rsa.licensePlate,
          vin: rsa.vin,
          cvdvFullName: rsa.staffFullName,
          rsaStatusLabel: rsa.rsaStatusLabel,
          wtStatusLabel: linkedCls.label,
          rsaDate: rsa.eventDate || rsa.createdAt,
          daysSinceRsa,
          location: rsa.location,
          issueText: rsa.issueText || rsa.rescueType,
          kmApp: rsa.kmApp,
          proposedAmount: 0,
          actionText: `WT ${rsa.linkedWtCode} còn ở trạng thái ${linkedCls.label} — kiểm tra lại và gửi duyệt cấp 1.`,
        });
        continue;
      }
    } else {
      // Chưa có bất kỳ ĐX cứu hộ (WT) nào!
      const severity = daysSinceRsa !== null && daysSinceRsa >= agingRedDays ? SEVERITY.RED : SEVERITY.YELLOW;
      alerts.push({
        alertType: 'NO_WT',
        severity,
        source: 'RSA_ONLY',
        matchType: 'NONE',
        rsaCode: rsa.rsaCode,
        wtCode: '',
        workOrderNumber: rsa.workOrderNumber || '',
        licensePlate: rsa.licensePlate,
        vin: rsa.vin,
        cvdvFullName: rsa.staffFullName,
        rsaStatusLabel: rsa.rsaStatusLabel,
        wtStatusLabel: 'Chưa tạo WT',
        rsaDate: rsa.eventDate || rsa.createdAt,
        daysSinceRsa,
        location: rsa.location,
        issueText: rsa.issueText || rsa.rescueType,
        kmApp: rsa.kmApp,
        proposedAmount: 0,
        actionText: `Xe đã cứu hộ (RSA ${rsa.rsaCode}) nhưng CHƯA tạo Đề xuất cứu hộ (WT) — lập WT kèm đủ 9 mục ảnh/biên bản và gửi duyệt cấp 1.`,
      });
    }
  }

  // 3. Quét thêm toàn bộ WT đang ở trạng thái MỞ / NHÁP / BỊ TRẢ VỀ từ warranty/towings chưa xuất hiện trong RSA đã khớp
  for (const w of wtList) {
    if (w.statusBucket !== 'DRAFT_OPEN' && w.statusBucket !== 'RETURNED') continue;
    if ((w.id && matchedWtIds.has(w.id)) || (w.wtCode && matchedWtIds.has(w.wtCode))) continue;

    const refDt = toDateOrNull(w.rsaDate || w.createdAt || w.returnedAt);
    const daysSinceRsa = refDt ? Math.max(0, rsaDiffDays(refDt, nowDt) ?? 0) : null;
    if (maxLookback > 0 && daysSinceRsa !== null && daysSinceRsa > maxLookback) continue;

    const alertType = w.statusBucket === 'RETURNED' ? 'WT_RETURNED' : 'WT_DRAFT_OPEN';
    const severity =
      alertType === 'WT_RETURNED' || (daysSinceRsa !== null && daysSinceRsa >= draftRedDays)
        ? SEVERITY.RED
        : SEVERITY.YELLOW;

    alerts.push({
      alertType,
      severity,
      source: 'WT_ONLY',
      matchType: 'WT_SCAN',
      rsaCode: w.rsaCode || MISSING_DATA_LABEL,
      wtCode: w.wtCode,
      workOrderNumber: w.workOrderNumber || '',
      licensePlate: w.licensePlate,
      vin: w.vin,
      cvdvFullName: w.cvdvFullName,
      rsaStatusLabel: w.rsaCode ? 'Có mã RSA (từ WT)' : 'Chưa gắn mã RSA',
      wtStatusLabel: w.statusLabel,
      rsaDate: w.rsaDate || w.createdAt,
      daysSinceRsa,
      location: '',
      issueText: '',
      kmApp: null,
      proposedAmount: w.proposedAmount || 0,
      actionText:
        alertType === 'WT_RETURNED'
          ? `WT ${w.wtCode} đang bị trả về (${w.statusLabel}) — sửa theo yêu cầu và nộp lại sớm.`
          : `WT ${w.wtCode} đang để trạng thái ${w.statusLabel} (chưa úp lên duyệt) — hoàn thiện hồ sơ và bấm gửi duyệt cấp 1.`,
    });
  }

  // Sắp xếp ưu tiên: RED trước -> NO_WT -> WT_RETURNED -> WT_DRAFT_OPEN -> tồn lâu nhất lên đầu
  const typeOrder = { NO_WT: 0, WT_RETURNED: 1, WT_DRAFT_OPEN: 2 };
  alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === SEVERITY.RED ? -1 : 1;
    if (a.alertType !== b.alertType) return (typeOrder[a.alertType] ?? 9) - (typeOrder[b.alertType] ?? 9);
    return (b.daysSinceRsa ?? -1) - (a.daysSinceRsa ?? -1);
  });

  const noWtCount = alerts.filter((a) => a.alertType === 'NO_WT').length;
  const draftOpenWtCount = alerts.filter((a) => a.alertType === 'WT_DRAFT_OPEN').length;
  const returnedWtCount = alerts.filter((a) => a.alertType === 'WT_RETURNED').length;
  const redCount = alerts.filter((a) => a.severity === SEVERITY.RED).length;
  const yellowCount = alerts.filter((a) => a.severity === SEVERITY.YELLOW).length;
  const totalEstimatedOpenWtVnd = alerts.reduce((s, a) => s + (a.proposedAmount || 0), 0);

  // Gom tin nhắn Zalo tự nhiên theo HỌ TÊN ĐẦY ĐỦ nhân sự / CVDV
  const byStaff = new Map();
  for (const a of alerts) {
    const staff = a.cvdvFullName || MISSING_DATA_LABEL;
    if (!byStaff.has(staff)) byStaff.set(staff, []);
    byStaff.get(staff).push(a);
  }

  const zaloGroups = [...byStaff.entries()]
    .map(([cvdvFullName, items]) => {
      const lines = [
        `Anh/chị ${cvdvFullName} ơi, bên mình còn ${items.length} hồ sơ cứu hộ chưa úp xong ĐX cứu hộ (WT) nha:`,
      ];
      items.forEach((it, idx) => {
        const plateTxt = it.licensePlate && it.licensePlate !== MISSING_DATA_LABEL ? it.licensePlate : it.vin;
        const daysTxt = it.daysSinceRsa !== null ? ` (tồn ${it.daysSinceRsa} ngày)` : '';
        const stTxt =
          it.alertType === 'NO_WT'
            ? `RSA ${it.rsaCode} — chưa tạo WT`
            : it.alertType === 'WT_RETURNED'
              ? `WT ${it.wtCode}${it.rsaCode && it.rsaCode !== MISSING_DATA_LABEL ? ` / RSA ${it.rsaCode}` : ''} — đang bị trả về (${it.wtStatusLabel})`
              : `WT ${it.wtCode}${it.rsaCode && it.rsaCode !== MISSING_DATA_LABEL ? ` / RSA ${it.rsaCode}` : ''} — còn ${it.wtStatusLabel}`;
        lines.push(`${idx + 1}. Xe ${plateTxt}: ${stTxt}${daysTxt}.`);
      });
      lines.push('Nhờ anh/chị kiểm tra hoàn thiện ảnh/biên bản rồi bấm gửi duyệt cấp 1 sớm giúp em nhé!');
      return {
        cvdvFullName,
        count: items.length,
        redCount: items.filter((x) => x.severity === SEVERITY.RED).length,
        message: lines.join('\n'),
      };
    })
    .sort((a, b) => b.redCount - a.redCount || b.count - a.count || a.cvdvFullName.localeCompare(b.cvdvFullName));

  const dealerName = config?.dealer?.name || 'XDV VinFast S42001';
  const summaryHeader = [
    `BÁO CÁO HỒ SƠ CỨU HỘ CHƯA ÚP ĐX CỨU HỘ (WT) — ${dealerName} (${rsaFmtDateShort(nowDt)})`,
    `Tổng cần xử lý: ${alerts.length} hồ sơ (Chưa tạo WT: ${noWtCount} | WT Mở/Nháp: ${draftOpenWtCount} | WT Bị trả về: ${returnedWtCount})`,
    '',
  ];
  const zaloMessageAll =
    alerts.length === 0
      ? `${summaryHeader.join('\n')}Hiện tại không có hồ sơ RSA/WT tồn chưa úp duyệt.`
      : `${summaryHeader.join('\n')}${zaloGroups.map((g) => g.message).join('\n\n')}`;

  const tsvRows = [
    [
      'STT',
      'Phân loại',
      'Mức độ',
      'Mã RSA',
      'Mã WT',
      'Biển số',
      'VIN',
      'Nhân sự / CVDV (đầy đủ)',
      'Ngày cứu hộ',
      'Số ngày tồn',
      'Trạng thái RSA',
      'Trạng thái WT',
      'Số tiền WT (VNĐ)',
      'Cần xử lý',
    ].join('\t'),
    ...alerts.map((a, idx) =>
      [
        idx + 1,
        a.alertType === 'NO_WT' ? 'Chưa tạo WT' : a.alertType === 'WT_RETURNED' ? 'WT Bị trả về' : 'WT Mở / Nháp',
        a.severity === SEVERITY.RED ? 'Gấp (Đỏ)' : 'Nhắc sớm (Vàng)',
        a.rsaCode,
        a.wtCode || '--',
        a.licensePlate,
        a.vin,
        a.cvdvFullName,
        rsaFmtDateShort(a.rsaDate),
        a.daysSinceRsa ?? '--',
        a.rsaStatusLabel,
        a.wtStatusLabel,
        a.proposedAmount > 0 ? Math.round(a.proposedAmount) : '',
        a.actionText,
      ].join('\t')
    ),
  ];

  return {
    analyzedAt: nowDt.toISOString(),
    summary: {
      totalRsaScanned: (rsaItems || []).length,
      eligibleRsaCount,
      excludedCancelledRsa,
      excludedInProgressRsa,
      totalWtScanned: wtList.length,
      submittedOrApprovedCount,
      missingTotal: alerts.length,
      noWtCount,
      draftOpenWtCount,
      returnedWtCount,
      redCount,
      yellowCount,
      totalEstimatedOpenWtVnd,
    },
    alerts,
    zaloGroups,
    zaloMessageAll,
    tsvText: tsvRows.join('\n'),
  };
}

/**
 * Chuẩn bị 2 sheet Excel cho báo cáo RSA chưa úp WT.
 */
function buildRsaMissingWtExcelSheets(analysis) {
  if (!analysis) return [];
  return [
    {
      name: 'RSA_ChuaUp_WT',
      rows: (analysis.alerts || []).map((a, idx) => ({
        STT: idx + 1,
        'Phân loại': a.alertType === 'NO_WT' ? 'Chưa tạo WT' : a.alertType === 'WT_RETURNED' ? 'WT Bị trả về' : 'WT Mở / Nháp',
        'Mức độ': a.severity === SEVERITY.RED ? 'Gấp' : 'Nhắc sớm',
        'Mã RSA': a.rsaCode,
        'Mã WT': a.wtCode || '--',
        'Biển số': a.licensePlate,
        VIN: a.vin,
        'Nhân sự / CVDV': a.cvdvFullName,
        'Ngày cứu hộ': rsaFmtDateShort(a.rsaDate),
        'Tồn (ngày)': a.daysSinceRsa ?? '',
        'Trạng thái RSA': a.rsaStatusLabel,
        'Trạng thái WT': a.wtStatusLabel,
        'Số tiền WT (VNĐ)': a.proposedAmount ? Math.round(a.proposedAmount) : '',
        'Vị trí / Nội dung': a.location || a.issueText || '--',
        'Hướng xử lý': a.actionText,
      })),
    },
    {
      name: 'TomTat_TheoNhanSu',
      rows: (analysis.zaloGroups || []).map((g, idx) => ({
        STT: idx + 1,
        'Nhân sự / CVDV (đầy đủ)': g.cvdvFullName,
        'Tổng hồ sơ chưa úp': g.count,
        'Mức gấp (Đỏ)': g.redCount,
        'Tin nhắn Zalo gợi ý': g.message,
      })),
    },
  ];
}

// === src/report.js ===
/**
 * Report, DMS Return Comment, Zalo Messenger (gom theo họ tên đầy đủ CVDV),
 * TSV / Excel rows, Tổng quan & Bài học cấp 2.
 */


function formatVndShort(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  return `${Math.round(Number(n)).toLocaleString('vi-VN')}đ`;
}

function formatDateVi(d) {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatShortDateVi(d) {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Làm mềm câu chữ kỹ thuật cho tự nhiên khi gửi Zalo nhắc CVDV (bỏ mũi tên, ngoặc mã rule kiểu robot).
 */
function humanizeZaloFix(rawText) {
  let s = String(rawText || '').trim();
  if (!s) return '';
  s = s
    .replace(/^\[Kinh nghiệm cấp 2\]\s*/i, '')
    .replace(/^\[Kiểm tra ảnh\/DTR\]\s*/i, '')
    .replace(/\s*\((?:WC|WT)-\d{2}\)\.?$/i, '')
    .replace(/\s*→\s*/g, ', ')
    .replace(/\s*–\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  // Bỏ dấu chấm thừa cuối nếu đã có "nha"
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

/**
 * Tạo câu comment trả về soạn sẵn để dán thẳng vào ô "Trả về" trên DMS.
 * Viết ngắn, đánh số, mỗi ý 1 việc cụ thể.
 */
function buildDmsReturnComment(evalResult) {
  const redItems = (evalResult.findings || []).filter((f) => f.severity === SEVERITY.RED);
  if (redItems.length === 0) return '';

  const seen = new Set();
  const uniqueActions = [];
  for (const f of redItems) {
    const text = String(f.commentItem || f.action || f.message || '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    uniqueActions.push(text);
  }

  return uniqueActions.map((txt, idx) => `${idx + 1}. ${txt}`).join(' ');
}

/**
 * Gom danh sách đề xuất cần sửa theo HỌ TÊN ĐẦY ĐỦ của CVDV (tuyệt đối không viết tắt).
 * Giọng nhắn Zalo tự nhiên, thân thiện kiểu quản lý xưởng nhắn nội bộ (không cứng kiểu AI).
 */
function groupMessagesByCvdv(evalResults, options = {}) {
  const includeNeedPhoto = Boolean(options.includeNeedPhoto);
  const grouped = new Map();

  for (const res of evalResults || []) {
    const isRed = res.verdict === VERDICT.NOT_OK;
    const isYellow = res.verdict === VERDICT.NEED_PHOTO;
    if (!isRed && !(includeNeedPhoto && isYellow)) continue;

    // Giữ nguyên họ tên đầy đủ CVDV, không bao giờ viết tắt (tránh nhầm 3 anh Phúc)
    const cvdvName = String(res.cvdvFullName || MISSING_DATA_LABEL).trim() || MISSING_DATA_LABEL;
    if (!grouped.has(cvdvName)) {
      grouped.set(cvdvName, []);
    }
    grouped.get(cvdvName).push(res);
  }

  const output = [];
  for (const [cvdvFullName, items] of grouped.entries()) {
    let earliestDeadline = null;
    for (const it of items) {
      const dl = it.deadline?.deadlineDate;
      if (dl && (!earliestDeadline || dl < earliestDeadline)) {
        earliestDeadline = dl;
      }
    }
    const dlShort = earliestDeadline ? formatShortDateVi(earliestDeadline) : '';
    const countPhrase = items.length === 1 ? 'hồ sơ này' : `${items.length} hồ sơ này`;
    const timePhrase = dlShort ? `trước ${dlShort}` : 'sớm';

    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`Chưa rõ tên CVDV (check lại người tạo trên DMS), có ${countPhrase} cần sửa ${timePhrase} để a duyệt nha:`);
    } else {
      lines.push(`${cvdvFullName} ơi, check sửa dùm a ${countPhrase} ${timePhrase} để a duyệt lên cấp 2 nha:`);
    }

    items.forEach((it, itemIdx) => {
      const platePart = it.licensePlate && it.licensePlate !== MISSING_DATA_LABEL ? it.licensePlate : '';
      const woPart = it.workOrderNumber && it.workOrderNumber !== MISSING_DATA_LABEL ? `WO ${it.workOrderNumber}` : '';
      const metaInner = [platePart, woPart].filter(Boolean).join(' - ');
      const metaPart = metaInner ? ` (${metaInner})` : '';

      const redFindings = (it.findings || []).filter((f) => f.severity === SEVERITY.RED);
      const redFixes = [];
      const seenFix = new Set();
      const usedMemoryIds = new Set();

      for (const f of redFindings) {
        const clean = humanizeZaloFix(f.commentItem || f.action || f.message);
        if (!clean || seenFix.has(clean)) continue;
        seenFix.add(clean);
        // Nếu lỗi đỏ này trùng đúng loại lỗi từng bị cấp 2 trả về -> nối nhắc tự nhiên ngay cuối dòng (mỗi bài học nhắc 1 lần/hồ sơ)
        const matchedT2 = (it.tier2Reminders || []).find(
          (m) =>
            !usedMemoryIds.has(m.memoryId) &&
            Array.isArray(m.matchedRuleIds) &&
            m.matchedRuleIds.includes(String(f.ruleId || '').toUpperCase())
        );
        if (matchedT2 && !/cấp 2/i.test(clean)) {
          usedMemoryIds.add(matchedT2.memoryId);
          const ex = matchedT2.examples?.[0] ? ` như ca ${matchedT2.examples[0]}` : '';
          const base = clean.replace(/\.$/, '');
          redFixes.push(`${base}. Đợt trước cấp 2 từng trả về lỗi giống vầy${ex} đó.`);
        } else {
          redFixes.push(clean);
        }
      }

      // Nếu không có lỗi đỏ nhưng có lời nhắc giống cấp 2 trả về (hoặc bật gồm CẦN XEM ẢNH)
      const extraT2Notes = [];
      for (const m of it.tier2Reminders || []) {
        const alreadyCovered = redFindings.some(
          (f) => f.isTier2Memory || (Array.isArray(m.matchedRuleIds) && m.matchedRuleIds.includes(String(f.ruleId || '').toUpperCase()))
        );
        if (!alreadyCovered) {
          extraT2Notes.push(humanizeZaloFix(m.zaloHint || m.reminderText));
        }
      }

      const yellowFixes =
        redFixes.length === 0
          ? [
              ...extraT2Notes,
              ...(it.findings || [])
                .filter((f) => f.severity === SEVERITY.YELLOW && !f.isTier2Memory)
                .map((f) => humanizeZaloFix(f.action || f.message))
                .filter(Boolean),
            ]
          : extraT2Notes.slice(0, 1);

      const fixList = [...redFixes, ...yellowFixes].filter(Boolean).slice(0, 4);

      lines.push(`${itemIdx + 1}. ${it.code}${metaPart}:`);
      for (const txt of fixList) {
        lines.push(`   - ${txt}`);
      }
    });

    lines.push('Sửa xong báo lại a duyệt nha!');

    output.push({
      cvdvFullName,
      count: items.length,
      redCount: items.filter((i) => i.verdict === VERDICT.NOT_OK).length,
      yellowCount: items.filter((i) => i.verdict === VERDICT.NEED_PHOTO).length,
      earliestDeadline,
      items,
      zaloMessage: lines.join('\n'),
    });
  }

  output.sort((a, b) => b.redCount - a.redCount || b.count - a.count || a.cvdvFullName.localeCompare(b.cvdvFullName, 'vi'));
  return output;
}

/**
 * Chuẩn hóa từng dòng bảng chính theo đúng 14 cột ở mục 6.1.
 */
function buildReportRows(evalResults) {
  return (evalResults || []).map((res, idx) => {
    const issueFindings = (res.findings || []).filter(
      (f) => f.severity === SEVERITY.RED || f.severity === SEVERITY.YELLOW
    );
    const errorsText = issueFindings.map((f) => `[${f.ruleId}] ${f.message}`).join(' ; ');
    const fixText = issueFindings
      .map((f) => f.action)
      .filter(Boolean)
      .join(' ; ');
    const comment = buildDmsReturnComment(res);
    const remainingDays =
      res.deadline && res.deadline.remainingDays !== null && res.deadline.remainingDays !== undefined
        ? `${res.deadline.remainingDays} ngày`
        : '';

    return {
      stt: idx + 1,
      type: res.entityType,
      code: res.code,
      workOrderNumber: res.workOrderNumber,
      licensePlate: res.licensePlate,
      vin: res.vin,
      cvdvFullName: res.cvdvFullName,
      proposedAmount: res.proposedAmount !== null && res.proposedAmount !== undefined ? res.proposedAmount : '',
      expectedAmount: res.expectedAmount !== null && res.expectedAmount !== undefined ? res.expectedAmount : '',
      remainingDays,
      verdict: res.verdict,
      errorsText,
      fixText,
      returnComment: comment,
    };
  });
}

const TSV_HEADERS = [
  'STT',
  'Loại (WC/WT)',
  'Mã đề xuất',
  'Mã WO',
  'Biển số',
  'VIN',
  'CVDV (họ tên đầy đủ)',
  'Số tiền đề xuất',
  'Số tiền đúng theo app (WT)',
  'Hạn còn (ngày)',
  'Kết luận',
  'Lỗi phát hiện',
  'Cần chỉnh sửa gì',
  'Comment trả về soạn sẵn',
];

function sanitizeTsvCell(val) {
  return String(val ?? '')
    .replace(/\t/g, ' ')
    .replace(/\r?\n/g, ' | ');
}

/**
 * Xuất bảng dạng TSV để dán thẳng vào Excel / Zalo.
 */
function buildTsvTable(evalResults) {
  const rows = buildReportRows(evalResults);
  const lines = [TSV_HEADERS.join('\t')];
  for (const r of rows) {
    lines.push(
      [
        r.stt,
        r.type,
        r.code,
        r.workOrderNumber,
        r.licensePlate,
        r.vin,
        r.cvdvFullName,
        r.proposedAmount !== '' ? formatVndShort(r.proposedAmount) : '',
        r.expectedAmount !== '' ? formatVndShort(r.expectedAmount) : '',
        r.remainingDays,
        r.verdict,
        r.errorsText,
        r.fixText,
        r.returnComment,
      ]
        .map(sanitizeTsvCell)
        .join('\t')
    );
  }
  return lines.join('\n');
}

/**
 * WC-01: Xuất bảng riêng cho các WC ≥ 5.000.000đ ("Thẩm định – VF duyệt").
 */
function buildOver5mTable(wcResults) {
  return (wcResults || [])
    .filter((r) => r.entityType === 'WC' && r.authority?.requiresVfApproval === true)
    .map((r) => ({
      woAndWc: `${r.workOrderNumber} / ${r.code}`,
      cvdvFullName: r.cvdvFullName,
      amount: r.proposedAmount,
      verdict: r.verdict,
      issuesToVerify:
        (r.findings || [])
          .filter((f) => f.severity === SEVERITY.RED || f.severity === SEVERITY.YELLOW)
          .map((f) => `[${f.ruleId}] ${f.action || f.message}`)
          .join('; ') || 'Đối chiếu ảnh & STP trước khi gửi VF duyệt',
    }));
}

/**
 * Mục 3: Quét lịch sử trả về / từ chối cấp 2 (VF / BHTC / hậu kiểm) hoặc bị khóa,
 * gom comment theo từ khóa và đánh dấu "Lỗi mới – cần bổ sung rule" nếu chưa khớp nhóm nào.
 */
function analyzeTier2Lessons(normalizedRecords, config = {}) {
  return extractTier2ReturnEvents(normalizedRecords, config);
}

/**
 * Mục 6.4: Tổng hợp thống kê cho Tab Tổng quan.
 */
function buildOverviewStats(wcResults = [], wtResults = []) {
  const all = [...wcResults, ...wtResults];
  const countByVerdict = (list) => ({
    total: list.length,
    ok: list.filter((r) => r.verdict === VERDICT.OK).length,
    notOk: list.filter((r) => r.verdict === VERDICT.NOT_OK).length,
    needPhoto: list.filter((r) => r.verdict === VERDICT.NEED_PHOTO).length,
  });

  const urgentDeadlines = all.filter((r) => r.deadline && (r.deadline.isExpired || r.deadline.isUrgent));

  const ruleFreq = new Map();
  const cvdvErrorFreq = new Map();

  for (const r of all) {
    const reds = (r.findings || []).filter((f) => f.severity === SEVERITY.RED);
    if (reds.length > 0) {
      const name = r.cvdvFullName || MISSING_DATA_LABEL;
      cvdvErrorFreq.set(name, (cvdvErrorFreq.get(name) || 0) + 1);
    }
    for (const f of reds) {
      ruleFreq.set(f.ruleId, (ruleFreq.get(f.ruleId) || 0) + 1);
    }
  }

  const topRules = Array.from(ruleFreq.entries())
    .map(([ruleId, count]) => ({ ruleId, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const topCvdvs = Array.from(cvdvErrorFreq.entries())
    .map(([cvdvFullName, count]) => ({ cvdvFullName, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    wc: countByVerdict(wcResults),
    wt: countByVerdict(wtResults),
    urgentCount: urgentDeadlines.length,
    urgentItems: urgentDeadlines,
    topRules,
    topCvdvs,
  };
}

// === src/sync.js ===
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
const SYNC_FILENAME = 's42001-duyet-cap-1-live.json';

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
function buildMobileSyncPayload(scanResult, options = {}) {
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
async function pushSnapshotToGist({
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
async function pullSnapshotFromGist({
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

// === src/scanner.js ===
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













function getRecordId(raw) {
  return pickFirst(raw, ['id', '_id', 'claimId', 'towingId', 'workOrderId', 'submissionId']);
}

/**
 * Quét & đánh giá tự động toàn bộ WC + WT đang chờ duyệt cấp 1 trên DMS.
 */
async function scanLevel1Queue(options = {}) {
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
async function scanPartsOrders(options = {}) {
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
async function scanDailyRevenueData(options = {}) {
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
async function scanTier2History(options = {}) {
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
async function scanSettledWoMissingWc(options = {}) {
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
async function scanVehicleStock(options = {}) {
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
async function scanRsaMissingWt(options = {}) {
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

// === src/ui-panel.js ===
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
function mountLevel1Assistant(CONFIG) {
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountLevel1Assistant(CONFIG));
  } else {
    mountLevel1Assistant(CONFIG);
  }
})();
