// ==UserScript==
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
