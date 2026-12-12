/**
 * Module "🧠 Tự soi giống Cấp 2 trả về & Sổ tay ghi nhớ" (Tier-2 Return Memory & Reminder Engine)
 *
 * Chức năng:
 * 1. Trích xuất toàn bộ lượt Cấp 2 / HO / BHTC / Hậu kiểm trả về hoặc khóa từ WC (approvalHistory) & WT (approvalDetails).
 * 2. Tự động rút kinh nghiệm (Auto-Learn) từ lịch sử cấp 2 trả về (chạy ngầm luôn khi quét chờ cấp 1 hoặc khi bấm quét thủ công).
 * 3. Chỉ nhắc KHI hồ sơ đang chờ cấp 1 THẬT SỰ có dấu hiệu sai / rủi ro giống các lần bị Cấp 2 trả về (không spam nhắc chung chung).
 * 4. Ngôn ngữ nhắc tự nhiên, gần gũi, nối thẳng vào bảng WC/WT, tin nhắn Zalo nhắc CVDV và prompt AI soi ảnh Gemini.
 */

import { SEVERITY, VERDICT } from './config.js';

// Các từ khóa quá chung chung không dùng một mình để tự kích hoạt cảnh báo (tránh báo oan trên hồ sơ sạch)
const GENERIC_STOP_KEYWORDS = new Set([
  'ảnh', 'video', 'file', 'km', 'hồ sơ', 'xe', 'lỗi', 'dtr', 'bckt', 'wc', 'wt', 'wo',
]);

/**
 * Bộ bài học kinh nghiệm thực tế S42001 đã bị cấp 2 trả về (khởi tạo mặc định).
 * Không bật alwaysRemind tràn lan – chỉ tự kích hoạt khi hồ sơ đang chờ cấp 1 có dấu hiệu sai tương tự.
 */
export function createDefaultSeededMemories() {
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
export function isWcTier2Candidate(raw, cutoffDate = null) {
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
export function isWtTier2Candidate(raw, cutoffDate = null) {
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
export function isTier2RejectionHistoryItem(h, rec = {}) {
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
export function matchTier2KeywordGroup(comment, config = {}) {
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
export function suggestKeywordsFromEvent(ev, matchedGroup = null) {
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
export function extractTier2ReturnEvents(normalizedRecords, config = {}) {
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
export function learnMemoriesFromTier2Events(events, existingMemories = [], config = {}) {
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
export function createMemoryFromEvent(ev, overrides = {}) {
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
export function matchMemoriesForClaim(evalResult, memories = []) {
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
export function applyTier2MemoryReminders(evalResult, memories = []) {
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
