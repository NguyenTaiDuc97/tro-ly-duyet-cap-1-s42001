/**
 * Module "🧠 Sổ tay kinh nghiệm Cấp 2 trả về" (Tier-2 Return Memory & Reminder Engine)
 *
 * Chức năng:
 * 1. Trích xuất toàn bộ lượt Cấp 2 / HO / BHTC / Hậu kiểm trả về hoặc khóa từ WC (approvalHistory) & WT (approvalDetails).
 * 2. Tự động rút kinh nghiệm (Auto-Learn) từ lịch sử cấp 2 trả về vào danh sách ghi nhớ bền vững (localStorage).
 * 3. Cho phép người duyệt ghim/sửa/bật/tắt/thêm bài học ghi nhớ bằng tay (chọn mức 🟡 Nhắc kiểm tra tay hoặc 🔴 Chặn bắt sửa).
 * 4. Tự động đối chiếu Sổ tay ghi nhớ lên từng hồ sơ WC & WT mới chờ duyệt cấp 1 để nhắc trước khi duyệt (tránh rớt cấp 2 lặp lại).
 * 5. Truyền các bài học ghi nhớ liên quan sang prompt của 🤖 AI soi ảnh & PDF (Gemini) để AI soi kỹ các bẫy cấp 2 hay bắt bẻ.
 */

import { SEVERITY, VERDICT } from './config.js';

/**
 * Bộ bài học kinh nghiệm thực tế S42001 đã bị cấp 2 trả về (khởi tạo mặc định trong Sổ tay ghi nhớ).
 */
export function createDefaultSeededMemories() {
  return [
    {
      id: 'seed_wc_campaign_cang_i',
      source: 'seed',
      entityType: 'WC',
      title: 'Càng chữ I / Chiến dịch cải tiến: bắt buộc chọn đúng loại hình Chiến dịch',
      keywords: ['càng chữ i', 'cang chu i', 'chiến dịch', 'fam', 'service_campaign', 'continuous_improvement'],
      alwaysRemind: false,
      reminderText: 'Xe thuộc chiến dịch / cải tiến liên tục (như càng chữ I) bắt buộc chọn loại hình Chiến dịch + làm BCKT theo bản tin (bài học BHTC trả về kẹt WCS-26-11-0001).',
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
      title: 'Lỗi điện / Pin / có mã DTC: bắt buộc đính kèm báo cáo DTC tại thời điểm lỗi',
      keywords: ['dtc', 'pin', 'bms', 'điện', 'báo lỗi', 'cảm biến', 'động cơ', 'hv_battery', 'pdu', 'sạc'],
      alwaysRemind: false,
      reminderText: 'Kiểm tra kỹ file báo cáo DTC đọc TẠI THỜI ĐIỂM LỖI (trước khi xóa lỗi), phải thấy rõ số VIN và ngày giờ đọc lỗi.',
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
      title: 'WT không đạt thời gian tiếp cận: tuyệt đối bỏ hết phụ phí (E=1, D=1)',
      keywords: [],
      alwaysRemind: true,
      reminderText: 'Đối chiếu giờ tạo RSA & giờ CHV tới trên ảnh RSA App: nếu trễ > thời gian cho phép mà KHÔNG có bằng chứng khách đồng ý lùi giờ → phải bỏ toàn bộ phụ phí điều phối (15%), cao điểm, đêm, lễ (đã từng bị HO khóa 9 ca WT).',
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
      title: 'WT đo lại km Google Maps tuyến ngắn nhất (không nhận lý do đi vòng/đường sửa)',
      keywords: [],
      alwaysRemind: true,
      reminderText: 'Luôn bấm link Google Maps kiểm tra tuyến ngắn nhất 1 chiều (lệch > +2% là bị HO trả về/khóa, không chấp nhận lý do đường sửa/đi vòng; kiểm tra kỹ tránh nhầm xã trùng tên như Tân Quới Vĩnh Long vs Tân Long Đồng Tháp).',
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
      title: 'WT chú ý ô Con lăn, bỏ phí Câu bình & soi kỹ ảnh ODO (tránh Trip A/B)',
      keywords: ['con lăn', 'câu bình', 'kích bình', 'odo', '12v'],
      alwaysRemind: false,
      reminderText: 'Con lăn (100k/cái) phải nhập đúng ô Con lăn + có ảnh chứng minh; KHÔNG tính chi phí câu bình (dễ bị HO từ chối); soi kỹ ảnh ODO tránh chụp nhầm Trip A/B.',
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

  // Trạng thái enum rõ ràng trên VinFast DMS: LEVEL_2_RETURNED / LEVEL_2_REJECTED / AUDIT_RETURNED
  if (/level_?2_(return|reject)|tier_?2_(return|reject)|audit_(return|reject)/i.test(`${actionStr} ${statusStr}`)) {
    return true;
  }

  // Hành động trả về / từ chối / khóa
  const isRejectAction = /(reject|return|declin|lock|cancel|trả về|từ chối|khóa|hậu kiểm)/i.test(
    `${actionStr} ${statusStr}`
  );
  if (!isRejectAction) return false;

  // Bỏ qua trả về rõ ràng ở cấp 1 (trừ khi comment nhắc BHTC / VF / hậu kiểm)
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
 * Gợi ý danh sách từ khóa tự động từ comment cấp 2 + thông tin hồ sơ (tên phụ tùng / nguyên nhân cứu hộ).
 */
export function suggestKeywordsFromEvent(ev, matchedGroup = null) {
  const kws = new Set();
  if (matchedGroup && Array.isArray(matchedGroup.keywords)) {
    for (const k of matchedGroup.keywords.slice(0, 6)) {
      if (k) kws.add(String(k).toLowerCase());
    }
  }
  const partOrCause = String(ev.contextHint || '').trim().toLowerCase();
  if (partOrCause && partOrCause.length >= 3 && partOrCause.length <= 45) {
    kws.add(partOrCause);
  }
  // Trích thêm các cụm từ chuyên ngành hay gặp trong comment cấp 2
  const domainHints = [
    'càng chữ i', 'dtc', 'odo', 'trip', 'con lăn', 'câu bình', 'kích bình', 'chiến dịch', 'fam',
    'phụ phí', 'điều phối', 'cao điểm', 'ban đêm', 'ngày lễ', 'biên bản', 'chữ ký', 'quyết toán',
    'bckt', 'dtr', 'google maps', 'km', 'biển vàng', 'gsm', 'đăng ký xe', 'video', 'ảnh', 'serial', 'qr',
    'giờ công', 'stp', 'ccc', 'quá hạn', 'hết hạn', 'tạo bù', 'lùi giờ', 'pin', 'ắc quy', '12v',
  ];
  const lowerComment = String(ev.comment || '').toLowerCase();
  for (const h of domainHints) {
    if (lowerComment.includes(h)) kws.add(h);
  }
  return Array.from(kws).slice(0, 8);
}

/**
 * Quét & trích xuất toàn bộ các ca bị Cấp 2 trả về / từ chối / hậu kiểm / khóa
 * từ danh sách WC + WT đã chuẩn hóa, trả về cả danh sách từng ca chi tiết lẫn bảng gom nhóm.
 */
export function extractTier2ReturnEvents(normalizedRecords, config = {}) {
  const events = [];
  const bucketMap = new Map();
  const unmatchedNewErrors = [];

  for (const rec of normalizedRecords || []) {
    if (!rec) continue;
    const history = Array.isArray(rec.approvalHistory) ? rec.approvalHistory : [];
    const matchedHistory = history.filter((h) => isTier2RejectionHistoryItem(h, rec));

    // Nếu không có dòng rõ ràng trong history nhưng trạng thái/cờ DMS xác nhận bị cấp 2 trả về / hậu kiểm / khóa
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

  // Sắp xếp từng ca mới nhất lên trên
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

/**
 * Tạo ID ổn định cho 1 bài học rút ra tự động từ nhóm lỗi / comment cấp 2.
 */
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
 * - Không xóa/ghi đè ghi nhớ thủ công (source === 'manual') hay trạng thái bật/tắt người dùng đã chỉnh.
 * - Cập nhật số lần bị trả về (hitCount), danh sách ví dụ mã, CVDV bị lỗi và comment gốc mới nhất.
 */
export function learnMemoriesFromTier2Events(events, existingMemories = [], config = {}) {
  const list = Array.isArray(existingMemories) ? existingMemories.map((m) => ({ ...m })) : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  let addedCount = 0;
  let updatedCount = 0;

  // Gom các event theo khóa bài học (nếu khớp nhóm -> theo entityType + group; nếu lỗi mới -> theo entityType + comment ngắn)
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
          ? `[Lỗi cấp 2 mới] ${ev.comment.slice(0, 72)}${ev.comment.length > 72 ? '…' : ''}`
          : `[Bài học cấp 2] ${ev.group}`,
        ruleId: ev.ruleId || 'MEM-C2',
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
  }

  const nowIso = new Date().toISOString();

  for (const g of grouped.values()) {
    const examples = Array.from(g.examples).slice(0, 6);
    const cvdvs = Array.from(g.cvdvs).slice(0, 8);
    const sampleComments = Array.from(g.sampleComments).slice(0, 4);
    const keywords = Array.from(g.keywords).slice(0, 8);

    if (byId.has(g.id)) {
      const existing = byId.get(g.id);
      existing.hitCount = Math.max(Number(existing.hitCount || 0), g.count);
      existing.examples = Array.from(new Set([...(existing.examples || []), ...examples])).slice(0, 6);
      existing.cvdvs = Array.from(new Set([...(existing.cvdvs || []), ...cvdvs])).slice(0, 8);
      existing.sampleComments = Array.from(new Set([...(existing.sampleComments || []), ...sampleComments])).slice(0, 4);
      if (!existing.keywords || existing.keywords.length === 0) {
        existing.keywords = keywords;
      }
      existing.updatedAt = nowIso;
      updatedCount += 1;
    } else {
      const firstComment = sampleComments[0] || g.title;
      const reminderText = g.isNewRuleNeeded
        ? `Cấp 2 từng trả về (${g.count} lần): "${firstComment}". Kiểm tra kỹ lỗi này trước khi duyệt cấp 1!`
        : `Lỗi "${g.group}" đã từng bị cấp 2 trả về ${g.count} lần (VD comment: "${firstComment}"). Kiểm tra kỹ trước khi duyệt cấp 1!`;

      const mem = {
        id: g.id,
        source: 'auto',
        entityType: g.entityType,
        title: g.title,
        keywords,
        alwaysRemind: keywords.length === 0,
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
 * Tạo 1 mục ghi nhớ từ 1 ca cấp 2 trả về cụ thể (khi người duyệt bấm nút "📌 Ghi nhớ lỗi này").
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
    (comment ? `Tránh lỗi cấp 2 từng trả về (${ev?.code || ''}): "${comment}".` : title);

  return {
    id,
    source: 'manual',
    entityType: overrides.entityType || ev?.entityType || 'BOTH',
    title,
    keywords,
    alwaysRemind: overrides.alwaysRemind !== undefined ? Boolean(overrides.alwaysRemind) : keywords.length === 0,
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
 * Gom văn bản đặc trưng của 1 hồ sơ WC hoặc WT để so khớp từ khóa với Sổ tay ghi nhớ cấp 2.
 */
function buildClaimSearchText(evalResult) {
  const rec = evalResult?.record || {};
  const parts = [
    evalResult?.code,
    evalResult?.workOrderNumber,
    evalResult?.licensePlate,
    evalResult?.vin,
    evalResult?.cvdvFullName,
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
    rec.vehicleUsageText,
    rec.isRescueBatteryDead ? 'hết pin battery dead' : '',
    rec.isRescue12VBattery ? 'kích bình 12v câu bình' : '',
    ...(Array.isArray(rec.dtcCodes) ? rec.dtcCodes : []),
    ...(Array.isArray(rec.partLineItems) ? rec.partLineItems.map((p) => `${p.partCode || ''} ${p.partName || ''}`) : []),
    ...(Array.isArray(rec.workOrderLineItems) ? rec.workOrderLineItems.map((l) => `${l.laborCode || ''} ${l.laborName || ''}`) : []),
    ...(Array.isArray(evalResult?.findings) ? evalResult.findings.map((f) => `${f.ruleId} ${f.message}`) : []),
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

/**
 * Đối chiếu Sổ tay ghi nhớ cấp 2 lên 1 hồ sơ WC hoặc WT đang chờ duyệt cấp 1.
 */
export function matchMemoriesForClaim(evalResult, memories = []) {
  if (!evalResult || !Array.isArray(memories) || memories.length === 0) return [];
  const type = evalResult.entityType;
  const haystack = buildClaimSearchText(evalResult);
  const cvdvLower = String(evalResult.cvdvFullName || '').trim().toLowerCase();

  const matched = [];
  for (const mem of memories) {
    if (!mem || mem.enabled === false) continue;
    const memType = String(mem.entityType || 'BOTH').toUpperCase();
    if (memType !== 'BOTH' && memType !== type) continue;

    const kws = Array.isArray(mem.keywords) ? mem.keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean) : [];
    const hitKeywords = kws.filter((kw) => haystack.includes(kw));
    const hitCvdv =
      Boolean(cvdvLower) &&
      Array.isArray(mem.cvdvs) &&
      mem.cvdvs.some((name) => String(name || '').trim().toLowerCase() === cvdvLower);

    if (mem.alwaysRemind || hitKeywords.length > 0 || hitCvdv) {
      let matchReason = '';
      if (hitKeywords.length > 0) matchReason = `khớp từ khóa: ${hitKeywords.slice(0, 3).join(', ')}`;
      else if (hitCvdv) matchReason = `CVDV ${evalResult.cvdvFullName} từng bị cấp 2 trả về lỗi này`;
      else matchReason = 'luôn nhắc trước khi duyệt cấp 1';

      matched.push({
        memoryId: mem.id,
        title: mem.title,
        reminderText: mem.reminderText,
        severity: mem.severity === 'red' ? SEVERITY.RED : SEVERITY.YELLOW,
        hitCount: Number(mem.hitCount || 1),
        examples: mem.examples || [],
        sampleComments: mem.sampleComments || [],
        ruleId: mem.ruleId || 'MEM-C2',
        matchReason,
      });
    }
  }

  return matched;
}

/**
 * Gắn các lời nhắc từ Sổ tay ghi nhớ cấp 2 vào kết quả đánh giá của 1 hồ sơ WC/WT.
 * - Có thể gọi lặp lại (idempotent): tự bỏ các finding `isTier2Memory` cũ trước khi gắn mới.
 * - Ghi nhớ mức 🟡 chỉ nhắc cảnh báo (không ép vào tin nhắn Zalo lỗi đỏ); mức 🔴 sẽ cộng thẳng vào Comment trả về & Zalo.
 */
export function applyTier2MemoryReminders(evalResult, memories = []) {
  if (!evalResult) return evalResult;

  const baseFindings = (evalResult.findings || []).filter((f) => !f.isTier2Memory);
  const matched = matchMemoriesForClaim(evalResult, memories);
  const addedFindings = matched.map((m) => {
    const historyTag = m.hitCount > 0 ? ` (đã bị Cấp 2 trả về ${m.hitCount} lần${m.examples[0] ? ` – VD: ${m.examples[0]}` : ''})` : '';
    return {
      ruleId: 'MEM-C2',
      severity: m.severity,
      message: `🧠 NHẮC CẤP 2 [${m.title}]${historyTag} (${m.matchReason}): ${m.reminderText}`,
      action: m.reminderText,
      commentItem: m.severity === SEVERITY.RED ? `[Kinh nghiệm cấp 2] ${m.reminderText}` : '',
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
