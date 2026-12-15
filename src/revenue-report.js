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

import { MISSING_DATA_LABEL } from './config.js';
import { pickFirst, toDateOrNull, toNumberOrNull } from './normalize.js';

function revToYmd(dt) {
  if (!dt) return '';
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function revFormatDateVi(ymdStr) {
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
export function classifyWorkOrderRevenue(rawWo, config = {}, options = {}) {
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
export function buildDailyRevenueReport(rawWoList = [], options = {}, config = {}) {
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

  // Dữ liệu xuất Excel (.xlsx) 7 cột chuẩn y hệt ảnh mẫu
  const excelAoA = [
    [title, '', '', '', '', '', ''],
    ['XDV XE VINFAST', 'TỔNG PS TRONG NGÀY', `LUỸ KẾ ${monthLabel}`, `CHỈ TIÊU ${monthLabel}`, '% THỰC HIỆN', `LUỸ KẾ ${year}`, 'Đầu kì'],
    ...rows.map((r) => [
      r.code ? `${r.code} ${r.label}` : r.label,
      r.day,
      r.mtd,
      r.target ?? '',
      r.pct !== null ? `${r.pct.toFixed(2)}%` : '',
      r.ytd,
      r.opening,
    ]),
    ...cvdvRows.map((c) => [
      c.label,
      c.day,
      c.mtd,
      c.target ?? '',
      c.pct !== null ? `${c.pct.toFixed(2)}%` : '',
      c.ytd,
      c.opening,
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
