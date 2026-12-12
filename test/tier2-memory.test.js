import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SEVERITY, VERDICT } from '../src/config.js';
import { normalizeWcRecord, normalizeWtRecord } from '../src/normalize.js';
import { evaluateWcClaim } from '../src/rules_wc.js';
import { evaluateWtClaim } from '../src/rules_wt.js';
import { buildDmsReturnComment, groupMessagesByCvdv } from '../src/report.js';
import { buildGeminiInspectionPrompt } from '../src/media.js';
import {
  applyTier2MemoryReminders,
  createDefaultSeededMemories,
  createMemoryFromEvent,
  extractTier2ReturnEvents,
  learnMemoriesFromTier2Events,
} from '../src/tier2-memory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

test('extractTier2ReturnEvents detects real DMS WT LEVEL_2_RETURNED (even with Vietnamese actor name) and ignores LEVEL_1_RETURNED', () => {
  const wtL2 = normalizeWtRecord(
    {
      wtCode: 'S42001-WT-26-10-0031',
      plateNumber: '66A12345',
      status: 'LEVEL_2_RETURNED',
      level2ReturnCount: 1,
      approvalDetails: [
        {
          actionBy: 'Trần Quốc Toản',
          approvalLevel: 1,
          newStatus: 'LEVEL_1_RETURNED',
          previousStatus: 'PENDING_LEVEL_1_APPROVAL',
          remarks: 'Bổ sung ảnh ODO',
          actionTimestamp: '2026-10-10T01:00:00.000Z',
        },
        {
          actionBy: 'Phạm Minh Tuấn',
          approvalLevel: 2,
          newStatus: 'LEVEL_2_RETURNED',
          previousStatus: 'PENDING_LEVEL_2_APPROVAL',
          remarks: 'Khai 41 km vượt thực tế 15.8 km, tính sai tiền phần km vượt',
          actionTimestamp: '2026-10-12T03:00:00.000Z',
        },
      ],
    },
    { listItem: { submittedBy: 'Nguyễn Hoàng Phúc' } }
  );

  const wcAudit = normalizeWcRecord({
    warrantyClaimNumber: 'WC-S42001-26-11-17-39-0001',
    licensePlate: '66H09999',
    status: 'APPROVED',
    isAudit: 1,
    mainPartName: 'Càng chữ I trước trái',
    submittedByName: 'Lê Hồ Hồng Phúc',
    approvalHistory: [
      {
        action: 'RETURNED',
        status: 'LEVEL_2_RETURNED',
        approvalSequence: 2,
        approverName: 'Nguyễn Thị Lan',
        reason: 'BHTC: sai loại hình bảo hành, phải làm chiến dịch',
        createdAt: '2026-11-20T04:00:00.000Z',
      },
    ],
  });

  const rep = extractTier2ReturnEvents([wtL2, wcAudit], CONFIG);
  assert.equal(rep.totalRejectEvents, 2, 'Phải bắt đúng 2 lượt cấp 2 và bỏ qua lượt LEVEL_1_RETURNED');
  assert.equal(rep.events.length, 2);
  assert.ok(rep.events.some((e) => e.code === 'S42001-WT-26-10-0031' && e.cvdvFullName === 'Nguyễn Hoàng Phúc'));
  assert.ok(rep.events.some((e) => e.code === 'WC-S42001-26-11-17-39-0001' && /sai loại hình/i.test(e.comment)));
});

test('learnMemoriesFromTier2Events auto-learns new lessons without duplicating and preserves disabled user toggles', () => {
  const existing = createDefaultSeededMemories();
  existing[0].enabled = false; // người dùng tạm tắt 1 ghi nhớ cũ

  const evs = [
    {
      entityType: 'WC',
      code: 'WC-S42001-26-12-01-0001',
      cvdvFullName: 'Trần Minh Phúc',
      comment: 'Thiếu ảnh số serial QR phụ tùng mới trên DTR',
      group: '⚠️ Lỗi mới – cần bổ sung rule',
      ruleId: 'CHƯA CÓ RULE',
      isNewRuleNeeded: true,
      suggestedKeywords: ['serial', 'qr', 'dtr'],
    },
    {
      entityType: 'WC',
      code: 'WC-S42001-26-12-02-0002',
      cvdvFullName: 'Trần Minh Phúc',
      comment: 'Thiếu ảnh số serial QR phụ tùng mới trên DTR',
      group: '⚠️ Lỗi mới – cần bổ sung rule',
      ruleId: 'CHƯA CÓ RULE',
      isNewRuleNeeded: true,
      suggestedKeywords: ['serial', 'qr', 'dtr'],
    },
  ];

  const pass1 = learnMemoriesFromTier2Events(evs, existing, CONFIG);
  assert.equal(pass1.addedCount, 1);
  assert.equal(pass1.memories.find((m) => m.id === existing[0].id).enabled, false, 'Phải giữ nguyên trạng thái tắt của người dùng');

  const learnedItem = pass1.memories.find((m) => m.source === 'auto');
  assert.ok(learnedItem);
  assert.equal(learnedItem.hitCount, 2);
  assert.deepEqual(learnedItem.cvdvs, ['Trần Minh Phúc']);

  // Chạy lần 2 không được nhân đôi bài học đã có
  const pass2 = learnMemoriesFromTier2Events(evs, pass1.memories, CONFIG);
  assert.equal(pass2.addedCount, 0);
  assert.equal(pass2.updatedCount, 1);
  assert.equal(pass2.memories.length, pass1.memories.length);
});

test('applyTier2MemoryReminders reminds on matching claims, escalates RED memories to DMS/Zalo, and feeds Gemini AI prompt', () => {
  const yellowMem = createMemoryFromEvent(null, {
    title: 'Kiểm tra ảnh QR càng chữ I',
    entityType: 'WC',
    keywords: ['càng chữ i'],
    reminderText: 'Nhớ kiểm tra kỹ ảnh QR phụ tùng mới cho càng chữ I.',
    severity: 'yellow',
  });
  const redMem = createMemoryFromEvent(null, {
    title: 'Bắt buộc đính kèm video đo dòng rò',
    entityType: 'WC',
    keywords: ['pin'],
    reminderText: 'Bổ sung video đo dòng rò pin trước khi duyệt cấp 1.',
    severity: 'red',
  });

  const wc = normalizeWcRecord(
    {
      warrantyClaimNumber: 'WC-S42001-26-12-10-0001',
      warrantyType: 'STANDARD',
      mainPartName: 'Càng chữ I trước + kiểm tra pin',
      totalRequestedAmountInclTax: 2000000,
      dealerTechnicianReportId: 'dtr-1',
    },
    {
      workOrder: {
        workOrderNumber: 'S42001-WO-261210-0001',
        assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
        licensePlate: '66A-888.88',
      },
    }
  );

  const baseEval = evaluateWcClaim(wc, {}, CONFIG);
  const once = applyTier2MemoryReminders(baseEval, [yellowMem, redMem]);
  const twice = applyTier2MemoryReminders(once, [yellowMem, redMem]);

  // Idempotent: gọi 2 lần không bị trùng finding MEM-C2
  const memFindings = twice.findings.filter((f) => f.isTier2Memory);
  assert.equal(memFindings.length, 2);
  assert.equal(twice.tier2Reminders.length, 2);
  assert.equal(twice.verdict, VERDICT.NOT_OK);

  // Ghi nhớ RED phải xuất hiện trong Comment trả về DMS & tin nhắn Zalo; ghi nhớ YELLOW thì không
  const comment = buildDmsReturnComment(twice);
  assert.match(comment, /video đo dòng rò pin/);
  assert.doesNotMatch(comment, /ảnh QR phụ tùng mới cho càng chữ I/);

  const zalo = groupMessagesByCvdv([twice]);
  assert.equal(zalo.length, 1);
  assert.equal(zalo[0].cvdvFullName, 'Lê Hồ Hồng Phúc');
  assert.match(zalo[0].zaloMessage, /video đo dòng rò pin/);

  // Prompt Gemini AI soi ảnh phải nhận được các bài học cấp 2 đã khớp
  const aiPrompt = buildGeminiInspectionPrompt(twice, [{ source: 'DTR', section: 'odoImageFiles', name: 'odo.jpg' }]);
  assert.match(aiPrompt, /BÀI HỌC CẤP 2 S42001 ĐÃ GHI NHỚ/);
  assert.match(aiPrompt, /Kiểm tra ảnh QR càng chữ I/);
});

test('applyTier2MemoryReminders does NOT spam clean WT, and triggers smart reminder + natural Zalo note when WT matches past Level-2 mistakes', () => {
  const seeded = createDefaultSeededMemories();

  // 1. WT sạch (km khớp, đúng giờ 10:00 giờ bình thường, đúng CPCH = (850k+200k)*1.15 = 1.207.500đ) -> KHÔNG spam nhắc cấp 2
  const cleanWt = normalizeWtRecord({
    wtCode: 'S42001-WT-26-12-0010',
    plateNumber: '66A12345',
    rsaNumber: '261210YARN7B',
    rsaCreatedDate: '2026-12-10T10:00:00', // 10:00 giờ bình thường (D = 1)
    rescuerArrivalTime: '2026-12-10T10:30:00',
    distanceTraveled: '18',
    rescueCostUnder10km: '850000',
    rescueCostOver10km: '200000',
    dispatchSurcharge: '157500',
    totalProposedAmount: '1207500',
    dealerNote: 'CPCH = 850k (10km đầu) + 200k (8km vượt x 25k) + 157.5k (điều phối)',
    documents: [{ fileName: 'odo.jpg', docType: 'odoImages' }],
  });
  const cleanEval = evaluateWtClaim(cleanWt, { gmapsKm: 18, a1: 25000 }, CONFIG);
  const cleanWithMem = applyTier2MemoryReminders(cleanEval, seeded);
  assert.equal(cleanWithMem.tier2Reminders.length, 0, 'WT sạch không được spam thẻ nhắc Cấp 2');

  // 2. WT có lỗi thật giống các lần cấp 2 trả về (đi trễ + vẫn tính phụ phí điều phối & khai km cao hơn Google Maps với lý do "đi vòng")
  const riskyWt = normalizeWtRecord(
    {
      wtCode: 'S42001-WT-26-12-0011',
      plateNumber: '66A99999',
      rsaNumber: '261211YARN7B',
      rsaCreatedDate: '2026-12-11T03:00:00.000Z',
      rescuerArrivalTime: '2026-12-11T05:00:00.000Z', // 120 phút > 60 phút cho phép
      distanceTraveled: '58',
      causeOfRescue: 'Khách báo đường sửa đi vòng',
      rescueCostUnder10km: '850000',
      rescueCostOver10km: '1200000',
      dispatchSurcharge: '307500',
      totalProposedAmount: '2357500',
      documents: [{ fileName: 'odo.jpg', docType: 'odoImages' }],
    },
    { listItem: { submittedBy: 'Nguyễn Hoàng Phúc' } }
  );
  const riskyEval = evaluateWtClaim(riskyWt, { gmapsKm: 18, a1: 25000 }, CONFIG);
  const riskyWithMem = applyTier2MemoryReminders(riskyEval, seeded);

  assert.ok(
    riskyWithMem.tier2Reminders.some((r) => r.memoryId === 'seed_wt_late_no_surcharge'),
    'Phải khớp nhắc nhở trễ giờ + phụ phí (WT-06)'
  );
  assert.ok(
    riskyWithMem.tier2Reminders.some((r) => r.memoryId === 'seed_wt_km_gmaps_shortest'),
    'Phải khớp nhắc nhở khai km lệch / đi vòng (WT-02)'
  );
  assert.ok(riskyWithMem.findings.some((f) => f.ruleId === 'MEM-C2' && f.severity === SEVERITY.YELLOW));

  // Kiểm tra tin nhắn Zalo phải tự nhiên, đầy đủ họ tên CVDV, KHÔNG dùng kiểu AI robot ("→", "[WT]") và có lồng nhắc cấp 2
  const zaloList = groupMessagesByCvdv([riskyWithMem]);
  assert.equal(zaloList.length, 1);
  assert.equal(zaloList[0].cvdvFullName, 'Nguyễn Hoàng Phúc');
  const msg = zaloList[0].zaloMessage;
  assert.match(msg, /^Nguyễn Hoàng Phúc ơi, check sửa dùm a /);
  assert.match(msg, /đợt trước cấp 2 từng trả về lỗi giống vầy/i);
  assert.match(msg, /Sửa xong báo lại a duyệt nha!$/);
  assert.doesNotMatch(msg, /→/);
  assert.doesNotMatch(msg, /—/);
  assert.doesNotMatch(msg, /\[WT\]/);
});
