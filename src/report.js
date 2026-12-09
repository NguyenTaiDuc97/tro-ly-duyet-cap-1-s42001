/**
 * Report, DMS Return Comment, Zalo Messenger (gom theo họ tên đầy đủ CVDV),
 * TSV / Excel rows, Tổng quan & Bài học cấp 2.
 */

import { MISSING_DATA_LABEL, SEVERITY, VERDICT } from './config.js';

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

/**
 * Tạo câu comment trả về soạn sẵn để dán thẳng vào ô "Trả về" trên DMS.
 * Viết ngắn, đánh số, mỗi ý 1 việc cụ thể.
 */
export function buildDmsReturnComment(evalResult) {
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
 * Trả về mảng các gói tin nhắn Zalo sẵn sàng copy-paste cho từng CVDV.
 */
export function groupMessagesByCvdv(evalResults, options = {}) {
  const includeNeedPhoto = Boolean(options.includeNeedPhoto);
  const grouped = new Map();

  for (const res of evalResults || []) {
    const isRed = res.verdict === VERDICT.NOT_OK;
    const isYellow = res.verdict === VERDICT.NEED_PHOTO;
    if (!isRed && !(includeNeedPhoto && isYellow)) continue;

    // Giữ nguyên họ tên đầy đủ CVDV, không bao giờ viết tắt
    const cvdvName = String(res.cvdvFullName || MISSING_DATA_LABEL).trim() || MISSING_DATA_LABEL;
    if (!grouped.has(cvdvName)) {
      grouped.set(cvdvName, []);
    }
    grouped.get(cvdvName).push(res);
  }

  const output = [];
  for (const [cvdvFullName, items] of grouped.entries()) {
    // Tìm hạn gần nhất trong các đề xuất của CVDV này
    let earliestDeadline = null;
    for (const it of items) {
      const dl = it.deadline?.deadlineDate;
      if (dl && (!earliestDeadline || dl < earliestDeadline)) {
        earliestDeadline = dl;
      }
    }
    const deadlineText = earliestDeadline ? formatDateVi(earliestDeadline) : 'hôm nay / sớm nhất';

    const lines = [];
    if (cvdvFullName === MISSING_DATA_LABEL) {
      lines.push(`⚠️ [Chưa rõ tên CVDV – kiểm tra người tạo trên DMS], có ${items.length} đề xuất cần sửa trước ${deadlineText}:`);
    } else {
      lines.push(`Anh/chị ${cvdvFullName} ơi, có ${items.length} đề xuất cần sửa trước ${deadlineText}:`);
    }

    for (const it of items) {
      const platePart = it.licensePlate && it.licensePlate !== MISSING_DATA_LABEL ? ` (${it.licensePlate})` : '';
      const woPart = it.workOrderNumber && it.workOrderNumber !== MISSING_DATA_LABEL ? ` | WO: ${it.workOrderNumber}` : '';
      const redFixes = (it.findings || [])
        .filter((f) => f.severity === SEVERITY.RED)
        .map((f) => f.commentItem || f.action || f.message)
        .filter(Boolean);
      const yellowFixes =
        redFixes.length === 0
          ? (it.findings || [])
              .filter((f) => f.severity === SEVERITY.YELLOW)
              .map((f) => f.action || f.message)
              .filter(Boolean)
          : [];

      const fixList = (redFixes.length > 0 ? redFixes : yellowFixes).slice(0, 3);
      const fixText = fixList.map((txt, idx) => `   ${idx + 1}) ${txt}`).join('\n');

      lines.push(`• [${it.entityType}] ${it.code}${platePart}${woPart}:`);
      if (fixText) lines.push(fixText);
    }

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

  // Ưu tiên CVDV có nhiều lỗi đỏ nhất lên đầu
  output.sort((a, b) => b.redCount - a.redCount || b.count - a.count || a.cvdvFullName.localeCompare(b.cvdvFullName, 'vi'));
  return output;
}

/**
 * Chuẩn hóa từng dòng bảng chính theo đúng 14 cột ở mục 6.1.
 */
export function buildReportRows(evalResults) {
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
export function buildTsvTable(evalResults) {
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
export function buildOver5mTable(wcResults) {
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
export function analyzeTier2Lessons(normalizedRecords, config = {}) {
  const keywordGroups = config?.tier2Lessons?.keywordGroups || [];
  const bucketMap = new Map();
  const unmatchedNewErrors = [];

  const isTier2Reject = (h, recStatus) => {
    const levelStr = String(h.level ?? '').toLowerCase();
    const actorStr = String(h.actor ?? '').toLowerCase();
    const actionStr = String(h.action ?? '').toLowerCase();
    const commentStr = String(h.comment ?? '').toLowerCase();
    const statusStr = String(recStatus ?? '').toLowerCase();

    const isRejectAction = /(reject|return|declin|lock|trả về|từ chối|khóa)/i.test(`${actionStr} ${statusStr}`);
    if (!isRejectAction) return false;

    const isLevel2Actor =
      /(2|l2|tier_?2|level_?2|vf|vinfast|bhtc|hậu kiểm|hau_?kiem|ho\b|cấp 2|cap_?2)/i.test(
        `${levelStr} ${actorStr} ${commentStr}`
      ) || /locked|khóa/i.test(statusStr);

    return isLevel2Actor;
  };

  for (const rec of normalizedRecords || []) {
    const history = rec.approvalHistory || [];
    const matchedEvents = history.filter((h) => isTier2Reject(h, rec.status));
    if (matchedEvents.length === 0 && /locked|khóa/i.test(String(rec.status || ''))) {
      matchedEvents.push({ comment: 'Đề xuất bị khóa (chưa đọc được comment gốc)', action: 'LOCKED' });
    }

    for (const ev of matchedEvents) {
      const comment = ev.comment || '(Không có comment)';
      const lower = comment.toLowerCase();
      let matchedGroup = null;
      for (const grp of keywordGroups) {
        if ((grp.keywords || []).some((kw) => lower.includes(String(kw).toLowerCase()))) {
          matchedGroup = grp;
          break;
        }
      }

      if (!matchedGroup) {
        const key = '⚠️ Lỗi mới – cần bổ sung rule';
        unmatchedNewErrors.push({
          code: rec.code,
          type: rec.entityType,
          cvdvFullName: rec.cvdvFullName,
          comment,
        });
        if (!bucketMap.has(key)) {
          bucketMap.set(key, {
            group: key,
            ruleId: 'CHƯA CÓ RULE – cần bổ sung vào rules.json',
            count: 0,
            examples: [],
            cvdvs: new Set(),
            rawComments: [],
            isNewRuleNeeded: true,
          });
        }
        const entry = bucketMap.get(key);
        entry.count += 1;
        if (entry.examples.length < 5 && !entry.examples.includes(rec.code)) entry.examples.push(rec.code);
        if (rec.cvdvFullName) entry.cvdvs.add(rec.cvdvFullName);
        if (entry.rawComments.length < 5) entry.rawComments.push(comment);
      } else {
        const key = matchedGroup.group;
        if (!bucketMap.has(key)) {
          bucketMap.set(key, {
            group: key,
            ruleId: matchedGroup.ruleId,
            count: 0,
            examples: [],
            cvdvs: new Set(),
            rawComments: [],
            isNewRuleNeeded: false,
          });
        }
        const entry = bucketMap.get(key);
        entry.count += 1;
        if (entry.examples.length < 5 && !entry.examples.includes(rec.code)) entry.examples.push(rec.code);
        if (rec.cvdvFullName) entry.cvdvs.add(rec.cvdvFullName);
        if (entry.rawComments.length < 5) entry.rawComments.push(comment);
      }
    }
  }

  const rows = Array.from(bucketMap.values())
    .map((r) => ({ ...r, cvdvs: Array.from(r.cvdvs) }))
    .sort((a, b) => Number(b.isNewRuleNeeded) - Number(a.isNewRuleNeeded) || b.count - a.count);

  return {
    rows,
    unmatchedNewErrors,
    totalRejectEvents: rows.reduce((s, r) => s + r.count, 0),
  };
}

/**
 * Mục 6.4: Tổng hợp thống kê cho Tab Tổng quan.
 */
export function buildOverviewStats(wcResults = [], wtResults = []) {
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
