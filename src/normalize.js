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
export function normalizeApprovalHistory(rawRecord) {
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
export function isPendingLevel1(rawRecord) {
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
export function normalizeAttachments(rawRecord, techReport = null) {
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
export function normalizeWcRecord(rawWc, context = {}) {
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
export function normalizeWtRecord(rawWt, context = {}) {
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
