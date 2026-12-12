/**
 * Rule Engine – Đề xuất chi phí cứu hộ (WT: WT-01 .. WT-12)
 *
 * Căn cứ:
 * - VF_HM57 Quy trình cứu hộ ô tô (đào tạo 08/2026)
 * - Check trước khi gửi đề xuất cứu hộ (WT) lên phê duyệt cấp 2 — S42001
 */

import { MISSING_DATA_LABEL, SEVERITY, VERDICT } from './config.js';

/**
 * WT-06: Tính thời gian tiếp cận cho phép (phút).
 * Chính sách từ 04/03/2026:
 * - 60 phút cho 30 km đầu
 * - Cộng 10 phút cho mỗi 10 km tiếp theo (làm tròn lên theo từng block 10 km).
 * Ví dụ: 30 km -> 60p; 35 km -> 70p; 42 km -> 80p; 105 km -> 140p.
 */
export function calcAllowedArrivalMinutes(km, config = {}) {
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
export function compareKm(gmapsKm, dmsKm, tolerancePercent = 2) {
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
export function determineTimeMultiplier(dateInput, config = {}) {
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
export function calcCpch(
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
export function buildGoogleMapsUrl(origin, config = {}) {
  const dest = config?.dealer?.googleMapsDestination || 'VinFast Huy Tiến Dũng - Sa Đéc, 48 QL80, Sa Đéc';
  const cleanOrigin = encodeURIComponent(String(origin || '').trim() || 'Đồng Tháp');
  const cleanDest = encodeURIComponent(dest);
  return `https://www.google.com/maps/dir/${cleanOrigin}/${cleanDest}/?hl=vi`;
}

export function formatDateTimeVi(dateInput) {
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

export function formatDurationVi(minutes) {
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
export function evaluateWtClaim(wt, context = {}, config = {}) {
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
