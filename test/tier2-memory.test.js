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

test('applyTier2MemoryReminders triggers alwaysRemind memories on WT claims', () => {
  const seeded = createDefaultSeededMemories();
  const wt = normalizeWtRecord({
    wtCode: 'S42001-WT-26-12-0010',
    rsaNumber: '261210YARN7B',
    distanceTraveled: '18',
    totalProposedAmount: '1200000',
    documents: [{ fileName: 'odo.jpg', docType: 'odoImages' }],
  });
  const baseEval = evaluateWtClaim(wt, { gmapsKm: 18, a1: 25000 }, CONFIG);
  const withMem = applyTier2MemoryReminders(baseEval, seeded);
  assert.ok(withMem.tier2Reminders.length >= 2, 'WT luôn được nhắc 2 bài học ghim sẵn (thời gian tiếp cận + km Google Maps)');
  assert.ok(withMem.findings.some((f) => f.ruleId === 'MEM-C2' && f.severity === SEVERITY.YELLOW));
});
