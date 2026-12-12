/**
 * Rule Engine – Đề xuất bảo hành ô tô (WC: WC-01 .. WC-15)
 *
 * Căn cứ:
 * - VF_HM13.1 Quy trình hoạt động bảo hành TTVN
 * - Thông báo điều chỉnh VF_HM13.01 (06/05/2026, hiệu lực 07/05/2026)
 * - 260415 Danh mục hậu kiểm bảo hành tại đại lý
 */

import { MISSING_DATA_LABEL, SEVERITY, VERDICT } from './config.js';

const MS_PER_DAY = 86400000;

/**
 * WC-01: Phân quyền phê duyệt theo ngưỡng 5.000.000đ (hiệu lực 07/05/2026).
 */
export function getWcApprovalAuthority(totalAmount, config = {}) {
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
export function calcWcDeadline(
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
export function evaluateWcClaim(wc, context = {}, config = {}) {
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
