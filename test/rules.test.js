import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { SEVERITY, VERDICT } from '../src/config.js';
import { calcWcDeadline, evaluateWcClaim, getWcApprovalAuthority } from '../src/rules_wc.js';
import { calcAllowedArrivalMinutes, calcCpch, compareKm, evaluateWtClaim } from '../src/rules_wt.js';
import { analyzeTier2Lessons, buildDmsReturnComment, buildTsvTable, groupMessagesByCvdv } from '../src/report.js';
import { isPendingLevel1, normalizeWcRecord, normalizeWtRecord } from '../src/normalize.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

// === 9 CA NGHIỆM THU BẮT BUỘC (MỤC 7) ===

test('Acceptance #1: km 18 so với khai 58 → RED WT-02, sửa thành B = 18', () => {
  const cmp = compareKm(18, 58, 2);
  assert.equal(cmp.severity, SEVERITY.RED);
  assert.equal(cmp.recommendedB, 18);

  const wt = normalizeWtRecord({
    towingNumber: 'S42001-WT-26-09-0039',
    rsaCode: '260330YARN7B',
    kmDms: 58,
    totalAmount: 2500000,
    costNote: 'CPCH = 850k + ...',
    attachments: [{ name: 'a.jpg' }],
  });
  const res = evaluateWtClaim(wt, { gmapsKm: 18, a1: 25000 }, CONFIG);
  const wt02 = res.findings.find((f) => f.ruleId === 'WT-02' && f.severity === SEVERITY.RED);
  assert.ok(wt02, 'Phải báo lỗi đỏ WT-02');
  assert.match(wt02.action, /B = 18/);
});

test('Acceptance #2: km 33 so với khai 33,5 → lệch 1,5% → GREEN', () => {
  const cmp = compareKm(33, 33.5, 2);
  assert.equal(cmp.severity, SEVERITY.GREEN);
  assert.ok(Math.abs(cmp.diffPercent - 1.515) < 0.05);
});

test('Acceptance #3: Thời gian cho phép: 30 km -> 60p; 42 km -> 80p; 105 km -> 140p', () => {
  assert.equal(calcAllowedArrivalMinutes(30, CONFIG), 60);
  assert.equal(calcAllowedArrivalMinutes(42, CONFIG), 80);
  assert.equal(calcAllowedArrivalMinutes(105, CONFIG), 140);
  assert.equal(calcAllowedArrivalMinutes(35, CONFIG), 70);
});

test('Acceptance #4: Tiếp cận 95p với quãng 35 km (cho phép 70p) → ép D = 1, E = 1 kể cả giờ đêm', () => {
  const allowed = calcAllowedArrivalMinutes(35, CONFIG);
  assert.equal(allowed, 70);

  const arrivalPassed = 95 <= allowed;
  assert.equal(arrivalPassed, false);

  const cpch = calcCpch(
    {
      km: 35,
      a1: 25000,
      D: 2, // giờ đêm
      E: 1.15, // điều phối
      arrivalPassed,
    },
    CONFIG
  );
  assert.equal(cpch.effectiveD, 1);
  assert.equal(cpch.effectiveE, 1);
  assert.equal(cpch.cpch, 850000 + 25 * 25000);
});

test('Acceptance #5: B=20, A1=25.000, C=56.000+1.000.000+200.000, D=1, E=1 → CPCH = 2.356.000đ', () => {
  const res = calcCpch(
    {
      km: 20,
      a1: 25000,
      tollFee: 56000,
      pullFee: 1000000,
      rollerCount: 2, // 2 × 100.000 = 200.000
      D: 1,
      E: 1,
      arrivalPassed: true,
    },
    CONFIG
  );
  assert.equal(res.cpch, 2356000);
});

test('Acceptance #6: B=20, giờ đêm (D=2) & đạt thời gian (E=1.15) → CPCH = 5.418.800đ', () => {
  const res = calcCpch(
    {
      km: 20,
      a1: 25000,
      tollFee: 56000,
      pullFee: 1000000,
      rollerCount: 2,
      D: 2,
      E: 1.15,
      arrivalPassed: true,
    },
    CONFIG
  );
  assert.equal(res.cpch, 5418800);
});

test('Acceptance #7: WC 4.990.000đ → "GĐDV phê duyệt"; WC 5.000.000đ → "Thẩm định – VF duyệt"', () => {
  const below = getWcApprovalAuthority(4990000, CONFIG);
  assert.equal(below.label, 'GĐDV phê duyệt');
  assert.equal(below.requiresVfApproval, false);

  const atThreshold = getWcApprovalAuthority(5000000, CONFIG);
  assert.equal(atThreshold.label, 'Thẩm định – VF duyệt');
  assert.equal(atThreshold.requiresVfApproval, true);
});

test('Acceptance #8: WC có VIN thuộc chiến dịch nhưng dùng loại hình "bảo hành khác" → RED WC-03', () => {
  const wc = normalizeWcRecord({
    claimNumber: 'WC-S42001-26-11-17-39-0001',
    warrantyType: 'Bảo hành khác',
    famNo: 'FAM-2026-CANG-I',
    totalAmount: 2500000,
    attachments: [{ name: 'bckt.pdf' }],
    detailTechnicianReportId: 'tr-1',
  });
  const res = evaluateWcClaim(wc, {}, CONFIG);
  const wc03 = res.findings.find((f) => f.ruleId === 'WC-03' && f.severity === SEVERITY.RED);
  assert.ok(wc03, 'Phải báo lỗi đỏ WC-03 cho xe có FAM No dùng loại hình bảo hành khác');
  assert.equal(res.verdict, VERDICT.NOT_OK);
});

test('Acceptance #9: WC hệ thống điện / pin có DTC nhưng không đính kèm báo cáo DTC → RED WC-07', () => {
  const wc = normalizeWcRecord({
    claimNumber: 'WC-S42001-26-27-26-0001',
    warrantyType: 'Bảo hành khác',
    customerRequest: 'Báo lỗi hệ thống điện / pin BMS',
    dtcCodes: ['P0A80'],
    detailTechnicianReportId: 'tr-2',
    attachments: [{ name: 'anh_hien_tuong.jpg' }],
  });
  const res = evaluateWcClaim(wc, {}, CONFIG);
  const wc07 = res.findings.find((f) => f.ruleId === 'WC-07' && f.severity === SEVERITY.RED && /DTC/i.test(f.message));
  assert.ok(wc07, 'Phải báo lỗi đỏ WC-07 khi thiếu báo cáo DTC');
  assert.equal(res.verdict, VERDICT.NOT_OK);
});

// === TEST BỔ SUNG: HẠN 7/3 NGÀY, GOM ZALO ĐẦY ĐỦ HỌ TÊN CVDV, TIER-2 LESSONS ===

test('WC-02 deadline: đếm đúng 7 ngày nộp lần đầu & 3 ngày nộp lại', () => {
  const first = calcWcDeadline(
    {
      serviceEndTime: '2026-11-01T08:00:00Z',
      referenceDate: '2026-11-07T09:00:00Z',
    },
    CONFIG
  );
  assert.equal(first.remainingDays, 1);
  assert.equal(first.isUrgent, true);

  const resubmitExpired = calcWcDeadline(
    {
      lastReturnedAt: '2026-11-01T08:00:00Z',
      referenceDate: '2026-11-05T09:00:00Z',
    },
    CONFIG
  );
  assert.equal(resubmitExpired.remainingDays, -1);
  assert.equal(resubmitExpired.isExpired, true);
});

test('Zalo grouping preserves FULL CVDV names without abbreviation (tránh nhầm 3 anh Phúc)', () => {
  const wc1 = evaluateWcClaim(
    normalizeWcRecord(
      { claimNumber: 'WC-1', warrantyType: 'Bảo hành khác', famNo: 'FAM-1' },
      { workOrder: { workOrderNumber: 'WO-1', assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc', licensePlate: '66A-111.11' } }
    ),
    {},
    CONFIG
  );
  const wc2 = evaluateWcClaim(
    normalizeWcRecord(
      { claimNumber: 'WC-2', warrantyType: 'Bảo hành khác', dtcCodes: ['U0100'], detailTechnicianReportId: 'tr1', attachments: [{ name: 'a.jpg' }] },
      { workOrder: { workOrderNumber: 'WO-2', assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc', licensePlate: '66A-222.22' } }
    ),
    {},
    CONFIG
  );
  const wc3 = evaluateWcClaim(
    normalizeWcRecord(
      { claimNumber: 'WC-3', warrantyType: 'Bảo hành khác', famNo: 'FAM-2' },
      { workOrder: { workOrderNumber: 'WO-3', assignedServiceAdvisorName: 'Trần Minh Phúc', licensePlate: '66A-333.33' } }
    ),
    {},
    CONFIG
  );

  const groups = groupMessagesByCvdv([wc1, wc2, wc3]);
  assert.equal(groups.length, 3);
  const names = groups.map((g) => g.cvdvFullName).sort();
  assert.deepEqual(names, ['Lê Hồ Hồng Phúc', 'Nguyễn Hoàng Phúc', 'Trần Minh Phúc']);
  assert.ok(groups[0].zaloMessage.includes(groups[0].cvdvFullName));

  const tsv = buildTsvTable([wc1, wc2]);
  assert.ok(tsv.includes('Lê Hồ Hồng Phúc'));
  assert.ok(buildDmsReturnComment(wc1).startsWith('1. '));
});

test('isPendingLevel1 distinguishes level 1 pending from level 2 and approved', () => {
  assert.equal(isPendingLevel1({ status: 'PENDING_LEVEL_1' }), true);
  assert.equal(isPendingLevel1({ status: 'WAITING_APPROVAL', approvalLevel: 1 }), true);
  assert.equal(isPendingLevel1({ status: 'PENDING_LEVEL_2' }), false);
  assert.equal(isPendingLevel1({ status: 'WAITING_APPROVAL', approvalLevel: 2 }), false);
  assert.equal(isPendingLevel1({ status: 'APPROVED' }), false);
  assert.equal(isPendingLevel1({ status: 'LOCKED' }), false);
});

test('analyzeTier2Lessons categorizes known errors and flags unmatched as new rule needed', () => {
  const recs = [
    normalizeWcRecord({
      claimNumber: 'WC-A',
      assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
      approvalHistory: [{ level: 2, action: 'RETURN', comment: 'Bổ sung DTC thời điểm lỗi' }],
    }),
    normalizeWtRecord({
      towingNumber: 'WT-B',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      approvalHistory: [{ level: 2, action: 'REJECT', comment: 'Sai định dạng biển số trên hóa đơn điện tử mới' }],
    }),
  ];

  const report = analyzeTier2Lessons(recs, CONFIG);
  assert.equal(report.totalRejectEvents, 2);
  assert.equal(report.unmatchedNewErrors.length, 1);
  assert.ok(report.rows.some((r) => r.isNewRuleNeeded && /Lỗi mới/.test(r.group)));
});

test('WT-06: trễ giờ + CÓ tính phụ phí → RED; trễ giờ + KHÔNG tính phụ phí → GREEN (nhưng vẫn ép D=1, E=1)', () => {
  const baseWt = {
    wtCode: 'S42001-WT-26-10-0099',
    rsaNumber: '261001YARN7B',
    distanceTraveled: '35',
    rsaCreatedDate: '2026-10-01T01:00:00.000Z',
    rescuerArrivalTime: '2026-10-01T02:35:00.000Z', // 95 phút > 70 phút cho phép
    dealerNote: 'CPCH = 850k + ...',
    documents: [{ fileName: 'a.jpg' }],
  };

  // Có phụ phí điều phối → RED WT-06
  const withSurcharge = evaluateWtClaim(
    normalizeWtRecord({ ...baseWt, dispatchSurcharge: '221250', totalProposedAmount: '1696250' }),
    { gmapsKm: 35, a1: 25000 },
    CONFIG
  );
  const wt06Red = withSurcharge.findings.find((f) => f.ruleId === 'WT-06' && f.severity === SEVERITY.RED);
  assert.ok(wt06Red, 'Trễ giờ nhưng vẫn tính phụ phí điều phối phải báo RED WT-06');
  assert.equal(withSurcharge.arrivalPassed, false);
  assert.match(wt06Red.message, /điều phối/);

  // Không tính phụ phí nào → không báo RED WT-06, nhưng arrivalPassed vẫn là false (ép D=1, E=1)
  const noSurcharge = evaluateWtClaim(
    normalizeWtRecord({ ...baseWt, dispatchSurcharge: null, totalProposedAmount: '1475000' }),
    { gmapsKm: 35, a1: 25000 },
    CONFIG
  );
  const wt06AnyRed = noSurcharge.findings.find((f) => f.ruleId === 'WT-06' && f.severity === SEVERITY.RED);
  assert.equal(wt06AnyRed, undefined, 'Trễ giờ nhưng đã bỏ hết phụ phí không được báo RED WT-06');
  assert.equal(noSurcharge.arrivalPassed, false);
  assert.equal(noSurcharge.cpchResult.effectiveD, 1);
  assert.equal(noSurcharge.cpchResult.effectiveE, 1);
});

test('WT-06: chênh lệch bất thường >= 24h (như 21718 phút) không phụ phí → YELLOW cảnh báo sai ngày + hiện rõ 2 mốc giờ', () => {
  const wt = normalizeWtRecord({
    wtCode: 'S42001-WT-26-10-0051',
    rsaNumber: '261001YARN7B',
    distanceTraveled: '35',
    rsaCreatedDate: '2026-10-01T01:00:00.000Z',
    rescuerArrivalTime: '2026-10-16T02:58:00.000Z', // 21718 phút (~15 ngày 2 giờ)
    dispatchSurcharge: null,
    totalProposedAmount: '1475000',
    documents: [{ fileName: 'a.jpg' }],
  });
  const res = evaluateWtClaim(wt, { gmapsKm: 35, a1: 25000 }, CONFIG);
  const wt06 = res.findings.find((f) => f.ruleId === 'WT-06');
  assert.equal(wt06.severity, SEVERITY.YELLOW, 'Lệch >= 24h không có phụ phí phải cảnh báo YELLOW thay vì báo oan RED');
  assert.match(wt06.message, /15 ngày/);
  assert.match(wt06.message, /RSA tạo/);
  assert.match(wt06.message, /CHV tới/);
});

test('WT-06: giờ CHV tới sớm hơn giờ tạo RSA (âm phút) → YELLOW cảnh báo RSA tạo bù / nhập ngược ngày', () => {
  const wt = normalizeWtRecord({
    wtCode: 'S42001-WT-26-10-0088',
    rsaNumber: '261001YARN7B',
    distanceTraveled: '15',
    rsaCreatedDate: '2026-10-02T05:00:00.000Z',
    rescuerArrivalTime: '2026-10-02T04:30:00.000Z', // -30 phút
    documents: [{ fileName: 'a.jpg' }],
  });
  const res = evaluateWtClaim(wt, { gmapsKm: 15, a1: 25000 }, CONFIG);
  const wt06 = res.findings.find((f) => f.ruleId === 'WT-06');
  assert.equal(wt06.severity, SEVERITY.YELLOW);
  assert.match(wt06.message, /sớm hơn giờ tạo RSA/);
});

