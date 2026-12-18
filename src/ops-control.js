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

import { MISSING_DATA_LABEL, SEVERITY, VERDICT } from './config.js';
import { pickFirst, toDateOrNull, toNumberOrNull } from './normalize.js';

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
export function analyzeReturnedWatchlist(rawWcList = [], rawWtList = [], config = {}, nowInput = new Date()) {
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

export function isWoSettled(raw) {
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

export function hasWoLineItemDetails(raw) {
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
export function extractWoWarrantyWItems(raw) {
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
export function buildMissingWcZaloGroups(missingWcAlerts = []) {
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
export function buildMissingWcTsv(missingWcAlerts = []) {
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
export function analyzeWorkOrdersOps(rawWoList = [], rawWcList = [], config = {}, nowInput = new Date(), options = {}) {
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
export function analyzeUnbilledApproved(rawWcList = [], rawWtList = []) {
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
export function analyzeRetentionParts(rawWcList = [], config = {}, nowInput = new Date()) {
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
export function buildCvdvKpiBoard({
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
export function buildMorningBriefing({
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
