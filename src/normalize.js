/**
 * Bộ chuẩn hóa dữ liệu DMS linh hoạt (WC, WT, WO, Asset, BCKT, WCS).
 *
 * Nguyên tắc:
 * - Đọc nhiều biến thể tên key của DMS (camelCase / snake_case / nested).
 * - Không bao giờ viết tắt họ tên CVDV.
 * - Trường không đọc được trả về null để Rule Engine ghi rõ "KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay".
 */

import { MISSING_DATA_LABEL } from './config.js';

export function pickFirst(obj, paths) {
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

export function toNumberOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[^\d.,-]/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function toDateOrNull(val) {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === 'number') {
    const d = new Date(val > 1e12 ? val : val * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(val).trim();
  // Hỗ trợ DD/MM/YYYY [HH:mm]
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
 * Chuẩn hóa lịch sử duyệt (approvalHistory).
 */
export function normalizeApprovalHistory(rawRecord) {
  const arr =
    pickFirst(rawRecord, [
      'approvalHistory',
      'approvalHistories',
      'approval_history',
      'histories',
      'history',
      'logs',
    ]) || [];
  if (!Array.isArray(arr)) return [];

  return arr.map((h) => ({
    actor: pickFirst(h, ['approverName', 'actorName', 'userName', 'createdByName', 'user.fullName', 'approver', 'createdBy']) || null,
    level: pickFirst(h, ['approvalLevel', 'level', 'step', 'stage', 'tier', 'role']) ?? null,
    action: String(pickFirst(h, ['action', 'decision', 'status', 'type', 'event']) || '').trim(),
    comment: String(pickFirst(h, ['comment', 'note', 'reason', 'remark', 'rejectReason', 'returnReason']) || '').trim(),
    timestamp: toDateOrNull(pickFirst(h, ['createdAt', 'actionDate', 'timestamp', 'updatedAt', 'approvedAt', 'date'])),
    raw: h,
  }));
}

/**
 * Kiểm tra xem 1 bản ghi WC/WT có đang ở trạng thái CHỜ DUYỆT CẤP 1 hay không.
 */
export function isPendingLevel1(rawRecord) {
  if (!rawRecord || typeof rawRecord !== 'object') return false;

  const statusParts = [
    pickFirst(rawRecord, ['status', 'claimStatus', 'towingStatus', 'approvalStatus', 'state']),
    pickFirst(rawRecord, ['subStatus', 'currentStep', 'currentStage', 'approvalStep']),
  ]
    .filter((v) => v !== null && v !== undefined)
    .map((v) => String(v).trim());

  const levelVal = pickFirst(rawRecord, ['currentApprovalLevel', 'approvalLevel', 'currentLevel', 'level', 'tier']);
  const joined = statusParts.join(' ').toLowerCase();

  // Loại trừ rõ ràng các trạng thái đã duyệt / bị hủy / bị khóa / chờ cấp 2
  if (/(approved|completed|paid|settled|closed|cancelled|canceled|locked|draft|nháp|đã duyệt|hoàn thành|đã hủy|khóa)/i.test(joined)) {
    return false;
  }
  if (/(level_?2|tier_?2|cap_?2|cấp 2|vinfast_review|vf_pending|ho_review|pending_vf|waiting_vf|pending_level_?2)/i.test(joined)) {
    return false;
  }
  if (levelVal !== null && /^(2|l2|tier_?2|level_?2|vf|ho)$/i.test(String(levelVal).trim())) {
    return false;
  }

  // Khớp rõ chờ duyệt cấp 1 / dealer approval
  if (
    /(pending.*(1|l1|tier_?1|level_?1|dealer|cap_?1)|waiting.*(1|l1|dealer|approval)|dealer_review|dealer_pending|cap_?1|cấp 1|chờ duyệt cấp 1|chờ gđdv|chờ qldv|submitted|in_review|pending_approval|waiting_approval)/i.test(
      joined
    )
  ) {
    return true;
  }

  // Nếu status là pending/waiting và level là 1 hoặc chưa gắn cấp 2
  if (/(pending|waiting|chờ duyệt|chờ)/i.test(joined)) {
    if (levelVal === null || /^(1|l1|tier_?1|level_?1|dealer)$/i.test(String(levelVal).trim())) {
      return true;
    }
  }

  return false;
}

/**
 * Chuẩn hóa danh sách file đính kèm trên WC / WT / BCKT.
 */
export function normalizeAttachments(rawRecord, techReport = null) {
  const buckets = [
    pickFirst(rawRecord, ['attachments']),
    pickFirst(rawRecord, ['files']),
    pickFirst(rawRecord, ['documents']),
    pickFirst(rawRecord, ['images']),
    pickFirst(rawRecord, ['media']),
    pickFirst(rawRecord, ['evidences']),
    techReport ? pickFirst(techReport, ['attachments', 'files', 'images', 'documents']) : null,
  ];

  const list = [];
  for (const b of buckets) {
    if (Array.isArray(b)) {
      for (const item of b) {
        if (!item) continue;
        if (typeof item === 'string') {
          list.push({ name: item.split('/').pop().split('?')[0], category: '', mimeType: '', url: item });
        } else if (typeof item === 'object') {
          list.push({
            name: String(pickFirst(item, ['fileName', 'name', 'originalName', 'title', 'label']) || ''),
            category: String(pickFirst(item, ['category', 'documentType', 'type', 'group', 'attachmentType', 'tag', 'fieldName']) || ''),
            mimeType: String(pickFirst(item, ['mimeType', 'contentType', 'fileType']) || ''),
            url: String(pickFirst(item, ['url', 'fileUrl', 'downloadUrl', 'path', 'link']) || ''),
          });
        }
      }
    }
  }
  return list;
}

/**
 * Chuẩn hóa 1 Đề xuất bảo hành (WC) kết hợp dữ liệu WO, BCKT, Asset, WCS.
 */
export function normalizeWcRecord(rawWc, context = {}) {
  const wo = context.workOrder || rawWc.workOrder || null;
  const asset = context.asset || rawWc.asset || rawWc.vehicle || null;
  const techReport = context.technicianReport || rawWc.technicianReport || rawWc.detailTechnicianReport || null;

  const id = pickFirst(rawWc, ['id', '_id', 'claimId']);
  const code = pickFirst(rawWc, ['claimNumber', 'warrantyClaimNumber', 'code', 'number']) || (id ? String(id) : MISSING_DATA_LABEL);
  const workOrderId = pickFirst(rawWc, ['workOrderId', 'woId', 'workOrder.id', 'work_order_id']);
  const workOrderNumber =
    pickFirst(wo, ['workOrderNumber', 'number', 'code']) ||
    pickFirst(rawWc, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) ||
    MISSING_DATA_LABEL;

  const cvdvFullName =
    pickFirst(wo, ['assignedServiceAdvisorName', 'serviceAdvisorName', 'advisorName']) ||
    pickFirst(rawWc, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'advisorName',
      'createdByName',
      'serviceAdvisor.fullName',
      'createdBy.fullName',
    ]) ||
    MISSING_DATA_LABEL;

  const vin =
    pickFirst(rawWc, ['vin', 'vehicleVin', 'asset.vin', 'vehicle.vin']) ||
    pickFirst(wo, ['vin']) ||
    pickFirst(asset, ['vin']) ||
    MISSING_DATA_LABEL;

  const licensePlate =
    pickFirst(rawWc, ['licensePlate', 'plateNumber', 'vehicle.licensePlate', 'asset.licensePlate']) ||
    pickFirst(wo, ['licensePlate']) ||
    pickFirst(asset, ['licensePlate']) ||
    MISSING_DATA_LABEL;

  const totalAmount = toNumberOrNull(
    pickFirst(rawWc, [
      'totalAmount',
      'totalClaimAmount',
      'claimAmount',
      'grandTotal',
      'totalPrice',
      'amount',
      'totalBeforeTax',
      'totalAfterTax',
    ])
  );

  const claimType = String(
    pickFirst(rawWc, ['warrantyType', 'claimType', 'claimTypeName', 'type', 'repairType', 'warrantyCategory']) || ''
  ).trim();

  const famNo = pickFirst(rawWc, ['famNo', 'famNumber', 'campaignCode', 'campaignNo', 'recallCode']) ||
    pickFirst(asset, ['famNo', 'famNumber', 'activeCampaignCode']) || null;

  const openCampaigns =
    pickFirst(asset, ['openCampaigns', 'campaigns', 'activeCampaigns', 'recalls']) ||
    pickFirst(rawWc, ['openCampaigns', 'campaigns']) ||
    [];

  const approvalHistory = normalizeApprovalHistory(rawWc);
  const partLineItems =
    pickFirst(rawWc, ['partLineItems', 'parts', 'claimParts', 'partItems']) || [];
  const workOrderLineItems =
    pickFirst(rawWc, ['workOrderLineItems', 'laborLineItems', 'labors', 'jobs', 'lineItems']) || [];

  const mainPartCode = pickFirst(rawWc, ['mainPartCode', 'causalPartCode', 'primaryPartCode', 'mainPart.code', 'causalPart.partCode']);
  const mainLaborCode = pickFirst(rawWc, ['mainLaborCode', 'primaryLaborCode', 'mainJobCode', 'mainOperationCode']);
  const cccCode = pickFirst(rawWc, ['cccCode', 'ccc', 'causalCode', 'conditionCode', 'complaintCode', 'symptomCode']);

  const odoWc = toNumberOrNull(pickFirst(rawWc, ['odo', 'currentOdo', 'mileage', 'odometer']));
  const odoWo = toNumberOrNull(pickFirst(wo, ['currentOdo', 'odo', 'mileage']));
  const previousOdo = toNumberOrNull(
    pickFirst(asset, ['previousOdo', 'lastOdo', 'lastServiceOdo']) ?? context.previousOdo
  );

  const serviceEndTime = toDateOrNull(
    pickFirst(wo, ['serviceEndTime', 'completedAt', 'invoicedDate']) ||
    pickFirst(rawWc, ['serviceEndTime', 'repairCompletedDate', 'workOrderCompletedAt', 'completedDate'])
  );

  const submittedAt = toDateOrNull(
    pickFirst(rawWc, ['submittedAt', 'submittedDate', 'createdAt', 'claimDate'])
  );

  const warrantyStartDate = toDateOrNull(
    pickFirst(wo, ['warrantyStartDate']) || pickFirst(asset, ['warrantyStartDate']) || pickFirst(rawWc, ['warrantyStartDate'])
  );
  const warrantyEndDate = toDateOrNull(
    pickFirst(wo, ['warrantyEndDate']) || pickFirst(asset, ['warrantyEndDate']) || pickFirst(rawWc, ['warrantyEndDate'])
  );

  const attachments = normalizeAttachments(rawWc, techReport);
  const technicianReportId = pickFirst(rawWc, [
    'detailTechnicianReportId',
    'technicianReportId',
    'techReportId',
    'technicalReportId',
    'bcktId',
  ]);

  const wcsCode =
    pickFirst(rawWc, ['claimSubmissionNumber', 'submissionNumber', 'wcsNumber', 'wcsCode', 'claimSubmission.submissionNumber']) ||
    context.wcsCode ||
    null;

  const customerRequest = String(
    pickFirst(wo, ['customerRequest', 'symptom', 'description']) ||
    pickFirst(rawWc, ['customerRequest', 'symptom', 'failureDescription', 'description']) ||
    ''
  ).trim();

  const dtcCodes =
    pickFirst(techReport, ['dtcCodes', 'dtcs', 'faultCodes']) ||
    pickFirst(rawWc, ['dtcCodes', 'dtcs', 'faultCodes']) ||
    [];

  const vehicleUsageText = [
    pickFirst(asset, ['usageType', 'vehicleUsage', 'customerType', 'fleetType', 'plateColor', 'ownerType']),
    pickFirst(rawWc, ['usageType', 'plateColor', 'customerType']),
    licensePlate,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    entityType: 'WC',
    id,
    code,
    status: String(pickFirst(rawWc, ['status', 'claimStatus', 'approvalStatus', 'state']) || ''),
    workOrderId,
    workOrderNumber,
    cvdvFullName,
    vin,
    licensePlate,
    totalAmount,
    claimType,
    famNo,
    openCampaigns: Array.isArray(openCampaigns) ? openCampaigns : [],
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
    warrantyStartDate,
    warrantyEndDate,
    technicianReportId,
    hasTechnicianReport: Boolean(techReport || technicianReportId),
    techReport,
    attachments,
    approvalHistory,
    wcsCode,
    customerRequest,
    dtcCodes: Array.isArray(dtcCodes) ? dtcCodes : dtcCodes ? [String(dtcCodes)] : [],
    vehicleUsageText,
    raw: rawWc,
  };
}

/**
 * Chuẩn hóa 1 Đề xuất cứu hộ (WT) kết hợp dữ liệu WO & Asset.
 */
export function normalizeWtRecord(rawWt, context = {}) {
  const wo = context.workOrder || rawWt.workOrder || null;
  const asset = context.asset || rawWt.asset || rawWt.vehicle || null;

  const id = pickFirst(rawWt, ['id', '_id', 'towingId']);
  const code = pickFirst(rawWt, ['towingNumber', 'claimNumber', 'code', 'number']) || (id ? String(id) : MISSING_DATA_LABEL);
  const workOrderId = pickFirst(rawWt, ['workOrderId', 'woId', 'workOrder.id', 'work_order_id']);
  const workOrderNumber =
    pickFirst(wo, ['workOrderNumber', 'number', 'code']) ||
    pickFirst(rawWt, ['workOrderNumber', 'woNumber', 'workOrder.workOrderNumber']) ||
    MISSING_DATA_LABEL;

  const cvdvFullName =
    pickFirst(wo, ['assignedServiceAdvisorName', 'serviceAdvisorName', 'advisorName']) ||
    pickFirst(rawWt, [
      'assignedServiceAdvisorName',
      'serviceAdvisorName',
      'advisorName',
      'createdByName',
      'serviceAdvisor.fullName',
      'createdBy.fullName',
    ]) ||
    MISSING_DATA_LABEL;

  const vin =
    pickFirst(rawWt, ['vin', 'vehicleVin', 'asset.vin', 'vehicle.vin']) ||
    pickFirst(wo, ['vin']) ||
    pickFirst(asset, ['vin']) ||
    MISSING_DATA_LABEL;

  const licensePlate =
    pickFirst(rawWt, ['licensePlate', 'plateNumber', 'vehicle.licensePlate', 'asset.licensePlate']) ||
    pickFirst(wo, ['licensePlate']) ||
    pickFirst(asset, ['licensePlate']) ||
    MISSING_DATA_LABEL;

  const rsaCode = String(pickFirst(rawWt, ['rsaCode', 'rsaNumber', 'rsaCaseNumber', 'rsaId', 'caseCode']) || '').trim() || null;
  const rsaCreatedAt = toDateOrNull(
    pickFirst(rawWt, ['rsaCreatedAt', 'rsaCreatedTime', 'rsaStartTime', 'requestTime', 'incidentTime', 'createdRsaAt'])
  );
  const chvArrivedAt = toDateOrNull(
    pickFirst(rawWt, ['arrivedAt', 'arrivalTime', 'chvArrivedAt', 'rescuerArrivedAt', 'reachedAt', 'approachTime'])
  );

  const kmApp = toNumberOrNull(pickFirst(rawWt, ['kmApp', 'appKm', 'rsaKm', 'rsaDistance', 'appDistance']));
  const kmDms = toNumberOrNull(
    pickFirst(rawWt, ['kmDms', 'dmsKm', 'distance', 'towingDistance', 'billableKm', 'chargedKm', 'totalKm', 'km'])
  );

  const locationLat = pickFirst(rawWt, ['latitude', 'lat', 'pickupLat', 'location.lat', 'incidentLat']);
  const locationLng = pickFirst(rawWt, ['longitude', 'lng', 'lon', 'pickupLng', 'location.lng', 'incidentLng']);
  const locationAddress = String(
    pickFirst(rawWt, ['location', 'pickupLocation', 'pickupAddress', 'incidentAddress', 'rsaLocation', 'address']) || ''
  ).trim();
  const locationForMaps =
    locationLat !== null && locationLng !== null
      ? `${locationLat},${locationLng}`
      : locationAddress || null;

  const totalAmount = toNumberOrNull(
    pickFirst(rawWt, ['totalAmountBeforeTax', 'subTotal', 'totalAmount', 'totalCost', 'towingAmount', 'amount', 'grandTotal'])
  );

  const pullFee = toNumberOrNull(pickFirst(rawWt, ['pullFee', 'winchFee', 'pullingCost', 'basementPullFee', 'keoXeFee'])) || 0;
  const craneFee = toNumberOrNull(pickFirst(rawWt, ['craneFee', 'craneCost', 'cauXeFee'])) || 0;
  const rollerFee = toNumberOrNull(pickFirst(rawWt, ['rollerFee', 'rollerCost', 'dollyFee', 'conLanFee'])) || 0;
  const rollerCount =
    toNumberOrNull(pickFirst(rawWt, ['rollerCount', 'rollerQty', 'dollyCount', 'conLanQty'])) ??
    (rollerFee > 0 ? Math.round(rollerFee / 100000) : 0);
  const tollFee = toNumberOrNull(pickFirst(rawWt, ['tollFee', 'ferryFee', 'tollAndFerryFee', 'bridgeFee', 'veCauDuongFee'])) || 0;
  const batteryJumpFee = toNumberOrNull(pickFirst(rawWt, ['jumpStartFee', 'batteryJumpFee', 'cauBinhFee'])) || 0;

  const costNote = String(
    pickFirst(rawWt, ['costNote', 'cpchNote', 'feeNote', 'priceNote', 'towingNote', 'note', 'remark']) || ''
  ).trim();
  const towingReason = String(
    pickFirst(rawWt, ['towingReason', 'rescueReason', 'reason', 'cause', 'incidentReason']) || ''
  ).trim();
  const customerNote = String(
    pickFirst(rawWt, ['customerNote', 'customerRemark', 'khachHangGhiChu', 'noteFromCustomer']) || ''
  ).trim();

  const odoWt = toNumberOrNull(pickFirst(rawWt, ['odo', 'currentOdo', 'mileage', 'odometer']));
  const odoWo = toNumberOrNull(pickFirst(wo, ['currentOdo', 'odo', 'mileage']));
  const previousOdo = toNumberOrNull(
    pickFirst(asset, ['previousOdo', 'lastOdo', 'lastServiceOdo']) ?? context.previousOdo
  );

  const submittedAt = toDateOrNull(pickFirst(rawWt, ['submittedAt', 'createdAt', 'claimDate']));
  const attachments = normalizeAttachments(rawWt);
  const approvalHistory = normalizeApprovalHistory(rawWt);

  const vehicleUsageText = [
    pickFirst(asset, ['usageType', 'vehicleUsage', 'customerType', 'fleetType', 'plateColor', 'ownerType']),
    pickFirst(rawWt, ['usageType', 'plateColor', 'customerType']),
    licensePlate,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    entityType: 'WT',
    id,
    code,
    status: String(pickFirst(rawWt, ['status', 'towingStatus', 'approvalStatus', 'state']) || ''),
    workOrderId,
    workOrderNumber,
    cvdvFullName,
    vin,
    licensePlate,
    rsaCode,
    rsaCreatedAt,
    chvArrivedAt,
    kmApp,
    kmDms,
    locationAddress,
    locationForMaps,
    totalAmount,
    pullFee,
    craneFee,
    rollerFee,
    rollerCount,
    tollFee,
    batteryJumpFee,
    costNote,
    towingReason,
    customerNote,
    odoWt,
    odoWo,
    previousOdo,
    submittedAt,
    attachments,
    approvalHistory,
    vehicleUsageText,
    raw: rawWt,
  };
}
