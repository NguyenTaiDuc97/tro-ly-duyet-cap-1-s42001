import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SEVERITY } from '../src/config.js';
import { createDmsClient } from '../src/api.js';
import {
  analyzeRetentionParts,
  analyzeReturnedWatchlist,
  analyzeUnbilledApproved,
  analyzeWorkOrdersOps,
  buildCvdvKpiBoard,
  buildMissingWcTsv,
  buildMissingWcZaloGroups,
  buildMorningBriefing,
  extractWoWarrantyWItems,
} from '../src/ops-control.js';
import { discoverPartsApi, evaluatePartOrders } from '../src/parts-control.js';
import { scanSettledWoMissingWc } from '../src/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

test('Stage 1A: analyzeReturnedWatchlist tracks 3-day resubmit countdown, locked status, and natural Zalo with full CVDV name', () => {
  const now = new Date('2026-12-14T08:00:00');
  const rawWcs = [
    {
      warrantyClaimNumber: 'WC-S42001-26-12-10-0001',
      workOrderNumber: 'S42001-WO-261210-0001',
      status: 'LEVEL_1_RETURNED',
      returnedAt: '2026-12-12T08:00:00', // còn 1 ngày -> RED
      submittedByName: 'Lê Hồ Hồng Phúc',
      reason: 'Thiếu file DTC trước xóa lỗi',
      recordReopen: { level1ReturnCount: 2 },
    },
    {
      warrantyClaimNumber: 'WC-S42001-26-12-01-0002',
      status: 'APPROVED',
      submittedByName: 'Nguyễn Hoàng Phúc',
    },
  ];
  const rawWts = [
    {
      wtCode: 'S42001-WT-26-12-0005',
      plateNumber: '66A54880',
      status: 'LEVEL_2_RETURNED',
      isSubmissionLocked: true,
      level2ReturnCount: 1,
      updatedAt: '2026-12-08T08:00:00',
      submittedBy: 'Nguyễn Hoàng Phúc',
    },
  ];

  const res = analyzeReturnedWatchlist(rawWcs, rawWts, CONFIG, now);
  assert.equal(res.total, 2);
  assert.equal(res.lockedCount, 1);
  assert.equal(res.urgentCount, 1);
  assert.equal(res.items[0].isLocked, true);
  assert.equal(res.items[1].remainingDays, 1);
  assert.equal(res.items[1].severity, SEVERITY.RED);

  const phucMsg = res.zaloByCvdv.find((z) => z.cvdvFullName === 'Lê Hồ Hồng Phúc');
  assert.ok(phucMsg);
  assert.match(phucMsg.zaloMessage, /^Lê Hồ Hồng Phúc ơi/);
  assert.match(phucMsg.zaloMessage, /đã trả về 2\/3 lần/);
});

test('Stage 1B: analyzeWorkOrdersOps catches completed warranty WOs missing WC (7-day deadline) and aging open WOs', () => {
  const now = new Date('2026-12-14T09:00:00');
  const rawWos = [
    {
      workOrderNumber: 'S42001-WO-261209-0001',
      licensePlate: '66A11111',
      vin: 'RLLV1234567890001',
      assignedServiceAdvisorName: 'Trần Minh Phúc',
      status: 'COMPLETED',
      serviceEndTime: '2026-12-09T10:00:00', // xong 5 ngày -> còn 2 ngày trước hạn 7 ngày -> RED
      lineItems: [{ laborName: 'Thay càng chữ I', billClassification: 'W' }],
    },
    {
      workOrderNumber: 'S42001-WO-261209-0002',
      licensePlate: '66A22222',
      assignedServiceAdvisorName: 'Trần Minh Phúc',
      status: 'COMPLETED',
      serviceEndTime: '2026-12-09T10:00:00',
      lineItems: [{ laborName: 'Thay cảm biến', billClassification: 'W' }],
    },
    {
      workOrderNumber: 'S42001-WO-261206-0003',
      licensePlate: '66A33333',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      status: 'IN_PROGRESS',
      createdAt: '2026-12-06T08:00:00', // mở 8 ngày -> RED
      note: 'Đang chờ phụ tùng VOR từ kho hãng',
    },
  ];
  const rawWcs = [
    {
      warrantyClaimNumber: 'WC-S42001-26-12-10-0099',
      workOrderNumber: 'S42001-WO-261209-0002',
      status: 'PENDING_LEVEL_1_APPROVAL',
    },
  ];

  const ops = analyzeWorkOrdersOps(rawWos, rawWcs, CONFIG, now);
  assert.equal(ops.missingWcAlerts.length, 1, 'Chỉ báo WO-0001 chưa có WC, bỏ qua WO-0002 đã có WC');
  assert.equal(ops.missingWcAlerts[0].workOrderNumber, 'S42001-WO-261209-0001');
  assert.equal(ops.missingWcAlerts[0].remainingDays, 2);
  assert.equal(ops.missingWcAlerts[0].severity, SEVERITY.RED);

  assert.equal(ops.agingWos.length, 1);
  assert.equal(ops.agingWos[0].openDays, 8);
  assert.equal(ops.agingWos[0].reasonCode, 'WAIT_PARTS');
  assert.equal(ops.zaloByCvdv.length, 2);
});

test('Stage 1C & 3A: analyzeUnbilledApproved finds unbilled WCS/WTS & at-risk WCS; analyzeRetentionParts classifies WC-13', () => {
  const now = new Date('2026-12-14T09:00:00');
  const rawWcs = [
    {
      warrantyClaimNumber: 'WC-1',
      status: 'APPROVED',
      approvedDate: '2026-12-01T08:00:00',
      totalRequestedAmountInclTax: 4000000,
      linkedWcsNumber: null,
      mainPartName: 'Bộ pin cao áp HV Battery',
      submittedByName: 'Lê Hồ Hồng Phúc',
    },
    {
      warrantyClaimNumber: 'WC-2',
      status: 'APPROVED',
      approvedDate: '2026-12-05T08:00:00',
      totalRequestedAmountInclTax: 1500000,
      linkedWcsNumber: 'WCS-26-12-0001',
      isAudit: 1,
      mainPartName: 'Ắc quy 12V khởi động',
      submittedByName: 'Nguyễn Hoàng Phúc',
    },
    {
      warrantyClaimNumber: 'WC-3',
      status: 'APPROVED',
      approvedDate: '2026-12-10T08:00:00',
      totalRequestedAmountInclTax: 900000,
      linkedWcsNumber: 'WCS-26-12-0001',
      mainPartName: 'Cảm biến áp suất lốp TPMS',
      submittedByName: 'Trần Minh Phúc',
    },
  ];
  const rawWts = [
    {
      wtCode: 'S42001-WT-26-12-0008',
      status: 'APPROVED',
      totalProposedAmount: '1200000',
      linkedWtsCode: null,
      submittedBy: 'Nguyễn Hoàng Phúc',
    },
  ];

  const unbilled = analyzeUnbilledApproved(rawWcs, rawWts);
  assert.equal(unbilled.unbilledWc.length, 1);
  assert.equal(unbilled.unbilledWt.length, 1);
  assert.equal(unbilled.totalUnbilledVnd, 5200000);
  assert.equal(unbilled.atRiskWcs.length, 1);
  assert.equal(unbilled.atRiskWcs[0].wcsNumber, 'WCS-26-12-0001');

  const ret = analyzeRetentionParts(rawWcs, CONFIG, now);
  assert.equal(ret.recallCount, 1);
  assert.equal(ret.battery12VCount, 1);
  assert.equal(ret.standardHoldCount, 1);
  assert.equal(ret.items[0].category, 'RECALL_HOLD');
});

test('Stage 2: evaluatePartOrders detects PT-01..PT-06 across Stock / VOR / Urgent VOR and generates natural Zalo', () => {
  const now = new Date('2026-12-14T15:20:00'); // 10 phút trước cut-off 15:30 Urgent VOR
  const rawWos = [
    { workOrderNumber: 'S42001-WO-OPEN', status: 'IN_PROGRESS' },
    { workOrderNumber: 'S42001-WO-CLOSED', status: 'INVOICED', invoicedDate: '2026-12-10T08:00:00' },
  ];
  const rawInventory = [{ partCode: 'PT-IN-STOCK', availableQuantity: 2 }];

  const rawOrders = [
    // PT-01 (thiếu WO/VIN) + PT-04 (nháp cận giờ cut-off 15:30)
    {
      orderNumber: 'PO-UVOR-01',
      orderType: 'URGENT_VOR',
      status: 'DRAFT',
      createdAt: '2026-12-14T14:00:00',
      items: [{ partCode: 'PT-001', partName: 'Lọc gió điều hòa' }],
    },
    // PT-02 (đặt trùng mã PT-DUP) + PT-03 (kho còn tồn PT-IN-STOCK) + PT-05 (quá ETA 3 ngày)
    {
      orderNumber: 'PO-VOR-02',
      orderType: 'VOR',
      status: 'ORDERED',
      workOrderNumber: 'S42001-WO-OPEN',
      vin: 'RLLV9999999990001',
      licensePlate: '66A99999',
      assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
      createdAt: '2026-12-08T08:00:00',
      etaDate: '2026-12-11T08:00:00',
      items: [
        { partCode: 'PT-DUP', partName: 'Càng chữ I trước' },
        { partCode: 'PT-IN-STOCK', partName: 'Cảm biến ABS' },
      ],
    },
    {
      orderNumber: 'PO-VOR-03',
      orderType: 'VOR',
      status: 'ORDERED',
      workOrderNumber: 'S42001-WO-OPEN',
      vin: 'RLLV9999999990001',
      createdAt: '2026-12-09T08:00:00',
      items: [{ partCode: 'PT-DUP', partName: 'Càng chữ I trước' }],
    },
    // PT-06 (hàng đã về kho 4 ngày mà WO chưa đóng)
    {
      orderNumber: 'PO-VOR-04',
      orderType: 'VOR',
      status: 'RECEIVED',
      workOrderNumber: 'S42001-WO-OPEN',
      vin: 'RLLV8888888880002',
      licensePlate: '66H88888',
      assignedServiceAdvisorName: 'Trần Minh Phúc',
      createdAt: '2026-12-05T08:00:00',
      receivedAt: '2026-12-10T08:00:00',
      items: [{ partCode: 'PT-ARRIVED', partName: 'Mô tơ nâng kính' }],
    },
  ];

  const audit = evaluatePartOrders(rawOrders, { rawWoList: rawWos, rawInventoryList: rawInventory }, CONFIG, now);
  assert.equal(audit.total, 4);
  assert.equal(audit.byType.URGENT_VOR, 1);
  assert.equal(audit.byType.VOR, 3);

  const uvor = audit.items.find((x) => x.orderNumber === 'PO-UVOR-01');
  assert.ok(uvor.findings.some((f) => f.ruleId === 'PT-01' && f.severity === SEVERITY.RED));
  assert.ok(uvor.findings.some((f) => f.ruleId === 'PT-04' && f.severity === SEVERITY.RED));

  const vor2 = audit.items.find((x) => x.orderNumber === 'PO-VOR-02');
  assert.ok(vor2.findings.some((f) => f.ruleId === 'PT-02'));
  assert.ok(vor2.findings.some((f) => f.ruleId === 'PT-03'));
  assert.ok(vor2.findings.some((f) => f.ruleId === 'PT-05'));

  const vor4 = audit.items.find((x) => x.orderNumber === 'PO-VOR-04');
  assert.ok(vor4.findings.some((f) => f.ruleId === 'PT-06' && f.severity === SEVERITY.RED));

  assert.match(audit.zaloForPartsTeam, /Bộ phận Phụ tùng ơi/);
  const tmPhuc = audit.zaloByCvdv.find((z) => z.cvdvFullName === 'Trần Minh Phúc');
  assert.ok(tmPhuc);
  assert.match(tmPhuc.zaloMessage, /Trần Minh Phúc ơi/);
  assert.match(tmPhuc.zaloMessage, /hàng về kho mấy ngày rồi/);
});

test('Stage 2 discovery: discoverPartsApi uses strictly GET and stops immediately on HTTP 401', async () => {
  const calledUrls = [];
  const fakeFetch = async (url, init) => {
    assert.equal(init.method, 'GET', 'Bắt buộc CHỈ ĐỌC GET');
    calledUrls.push(url);
    if (url.includes('part-orders')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ data: [{ orderNumber: 'PO-001', orderType: 'VOR', status: 'ORDERED' }], total: 1 }),
      };
    }
    return { ok: false, status: 404, text: async () => 'Not Found' };
  };

  const client = createDmsClient({ fetchFn: fakeFetch });
  const disc = await discoverPartsApi({ client, config: CONFIG });
  assert.equal(disc.winningOrderEndpoint, 'part-orders');
  assert.equal(disc.orderItems.length, 1);

  // Kiểm tra dừng ngay khi gặp 401
  let calls401 = 0;
  const client401 = createDmsClient({
    fetchFn: async () => {
      calls401 += 1;
      return { ok: false, status: 401, text: async () => 'Unauthorized' };
    },
  });
  const disc401 = await discoverPartsApi({ client: client401, config: CONFIG });
  assert.equal(disc401.sessionExpired, true);
  assert.equal(calls401, 1, 'Phải dừng ngay sau HTTP 401 đầu tiên để tránh khóa phiên');
});

test('Stage 3B & 1D: buildCvdvKpiBoard computes per-CVDV full-name KPIs and buildMorningBriefing writes natural morning dispatch', () => {
  const now = new Date('2026-12-14T08:30:00');
  const rawWcs = [
    {
      warrantyClaimNumber: 'WC-10',
      status: 'APPROVED',
      createdAt: '2026-12-02T08:00:00',
      approvedDate: '2026-12-03T08:00:00', // 1 ngày <= 3 ngày (đạt)
      submittedByName: 'Lê Hồ Hồng Phúc',
    },
    {
      warrantyClaimNumber: 'WC-11',
      status: 'LEVEL_2_RETURNED',
      createdAt: '2026-12-05T08:00:00',
      submittedByName: 'Lê Hồ Hồng Phúc',
    },
  ];
  const rawWts = [
    {
      wtCode: 'WT-10',
      status: 'APPROVED',
      createdAt: '2026-12-01T08:00:00',
      level1ApprovedAt: '2026-12-06T08:00:00', // 5 ngày > 3 ngày (trễ)
      submittedBy: 'Nguyễn Hoàng Phúc',
    },
  ];

  const kpi = buildCvdvKpiBoard({ rawWcList: rawWcs, rawWtList: rawWts, config: CONFIG, nowInput: now });
  assert.equal(kpi.dealerTotalClaims, 3);
  assert.equal(kpi.dealerTotalL2Returned, 1);
  assert.equal(kpi.onTimeChecked, 2);
  assert.equal(kpi.onTimePassed, 1);
  assert.equal(kpi.onTimeApprovePercent, 50);

  const lhhPhuc = kpi.rows.find((r) => r.cvdvFullName === 'Lê Hồ Hồng Phúc');
  assert.ok(lhhPhuc);
  assert.equal(lhhPhuc.l2ReturnedCount, 1);
  assert.equal(lhhPhuc.exceedsHoTarget, true);

  const briefing = buildMorningBriefing({
    returnedWatch: analyzeReturnedWatchlist(rawWcs, [], CONFIG, now),
    unbilled: analyzeUnbilledApproved(rawWcs, rawWts),
    nowInput: now,
  });
  assert.match(briefing.morningZaloMessage, /^Chào anh em S42001/);
  assert.doesNotMatch(briefing.morningZaloMessage, /→/);
  assert.doesNotMatch(briefing.morningZaloMessage, /—/);
});

test('Stage 2 real DMS purchase-orders schema: shows purchaseNumber (never UUID), maps ZVOR/ZVOP, enriches CVDV from WO, and excludes STOCK from CVDV Zalo', () => {
  const now = new Date('2026-12-14T10:00:00');
  const rawWos = [
    {
      workOrderNumber: 'S42001-WO-261210-0001',
      licensePlate: '66A54880',
      vin: 'RLLV1234567890001',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      status: 'IN_PROGRESS',
    },
    {
      workOrderNumber: 'S42001-WO-261101-0002',
      licensePlate: '66A11111',
      assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
      status: 'INVOICED',
      invoicedDate: '2026-11-05T08:00:00',
    },
  ];
  const rawPurchaseOrders = [
    // Đơn VOR đang mở quá ETA 2 ngày -> hiện mã S42001PO26121210, lấy đúng CVDV Nguyễn Hoàng Phúc từ WO
    {
      id: 'ab7f063b-5d02-4883-82ad-8f47972a2745',
      purchaseNumber: 'S42001PO26121210',
      salesOrderType: 'ZVOR',
      purchaseOrderCategory: 'CUSTOMER',
      referenceWorkOrderNumber: 'S42001-WO-261210-0001',
      status: '2',
      createdAt: '2026-12-10T03:00:00.000Z',
      expectedDeliveryDate: '2026-12-12',
      createdByName: 'TRẦN NHỰT LONG',
      totalOrderQuantity: 2,
      items: [],
    },
    // Đơn thường STOCK (ZVOP) đặt dự trữ kho -> KHÔNG đẩy vào tin nhắn CVDV (không gán TRẦN NHỰT LONG là CVDV)
    {
      id: 'b49d03ad-15f4-4c07-8062-7898d253e22a',
      purchaseNumber: 'S42001PO26121209',
      salesOrderType: 'ZVOP',
      purchaseOrderCategory: 'STOCK',
      referenceWorkOrderNumber: null,
      status: '2',
      createdAt: '2026-12-11T03:00:00.000Z',
      expectedDeliveryDate: '2026-12-12',
      createdByName: 'TRẦN NHỰT LONG',
      totalOrderQuantity: 10,
      items: [],
    },
    // Đơn cũ có WO đã đóng -> KHÔNG báo đỏ oan
    {
      id: '31bfecc4-9d4a-40b0-98f3-f20ea90a8235',
      purchaseNumber: 'S42001PO26110101',
      salesOrderType: 'ZVOR',
      purchaseOrderCategory: 'CUSTOMER',
      referenceWorkOrderNumber: 'S42001-WO-261101-0002',
      status: '2',
      createdAt: '2026-11-01T03:00:00.000Z',
      expectedDeliveryDate: '2026-11-04',
      createdByName: 'Huỳnh Chí Nguyện',
      totalOrderQuantity: 1,
      items: [],
    },
  ];

  const audit = evaluatePartOrders(rawPurchaseOrders, { rawWoList: rawWos }, CONFIG, now);
  assert.equal(audit.total, 3);
  assert.equal(audit.byType.VOR, 2);
  assert.equal(audit.byType.STOCK, 1);

  const oldOrd = audit.items.find((x) => x.orderNumber === 'S42001PO26110101');
  assert.equal(oldOrd.severity, SEVERITY.GREEN, 'Đơn cũ có WO đã đóng không được báo đỏ oan');

  assert.equal(audit.zaloByCvdv.length, 1, 'Chỉ nhắc đúng CVDV của xe VOR, không nhắc đơn STOCK vào CVDV');
  assert.equal(audit.zaloByCvdv[0].cvdvFullName, 'Nguyễn Hoàng Phúc');
  assert.match(audit.zaloByCvdv[0].zaloMessage, /Đơn S42001PO26121210/);
  assert.match(audit.zaloByCvdv[0].zaloMessage, /66A54880/);
  assert.doesNotMatch(audit.zaloByCvdv[0].zaloMessage, /ab7f063b/);
  assert.doesNotMatch(audit.zaloForPartsTeam, /ab7f063b/);
  assert.match(audit.zaloForPartsTeam, /Đơn S42001PO26121210/);
});

test('WO settled W-item detector: extracts labor+part W items, flags NO_WC & DRAFT_NOT_SUBMITTED from day 0, ignores C-only WOs', () => {
  const now = new Date('2026-12-18T09:00:00');
  const rawWos = [
    // 1) Đã quyết toán hôm nay (0 ngày), có 1 CLĐ W + 1 PT W + 1 CLĐ C -> PHẢI BÁO NO_WC
    {
      id: 'wo-1',
      workOrderNumber: 'S42001-WO-261218-0001',
      licensePlate: '66A12345',
      vin: 'RLLV0000000000001',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      status: 'INVOICED',
      invoicedDate: '2026-12-18T08:00:00',
      workOrderLineItems: [
        { id: 'l1', laborCode: 'L01', laborName: 'Thay càng chữ I', billClassification: 'W', amountInclTax: 450000 },
        { id: 'l2', laborCode: 'L02', laborName: 'Rửa xe', billClassification: 'C', amountInclTax: 100000 },
      ],
      partLineItems: [
        { id: 'p1', partCode: 'PT-CI', partName: 'Càng chữ I sau', billClassification: 'W', amountInclTax: 2100000 },
      ],
    },
    // 2) Đã quyết toán 9 ngày trước (quá hạn 7 ngày), chỉ mới tạo WC nháp DRAFT -> PHẢI BÁO DRAFT_NOT_SUBMITTED & overdue
    {
      id: 'wo-2',
      workOrderNumber: 'S42001-WO-261209-0002',
      licensePlate: '66A67890',
      vin: 'RLLV0000000000002',
      assignedServiceAdvisorName: 'Dương Châu Chánh',
      status: 'INVOICED',
      invoicedDate: '2026-12-09T10:00:00',
      workOrderLineItems: [
        { id: 'l3', laborCode: 'L03', laborName: 'Cập nhật phần mềm BMS', billClassification: 'W', amountInclTax: 300000 },
      ],
    },
    // 3) Đã quyết toán nhưng TẤT CẢ dòng đều là C (khách trả) -> KHÔNG được báo nhầm dù customerRequest ghi "bảo hành"
    {
      id: 'wo-3',
      workOrderNumber: 'S42001-WO-261216-0003',
      licensePlate: '66A99999',
      assignedServiceAdvisorName: 'Ngô Thị Như Ý',
      status: 'INVOICED',
      invoicedDate: '2026-12-16T10:00:00',
      customerRequest: 'Khách hỏi bảo hành nhưng tự trả phí thay lọc gió',
      workOrderLineItems: [
        { id: 'l4', laborCode: 'L04', laborName: 'Thay lọc gió điều hòa', billClassification: 'C', amountInclTax: 200000 },
      ],
    },
    // 4) Đã quyết toán có hạng mục W nhưng đã nộp WC lên duyệt cấp 1 -> KHÔNG báo
    {
      id: 'wo-4',
      workOrderNumber: 'S42001-WO-261215-0004',
      licensePlate: '66A44444',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      status: 'INVOICED',
      invoicedDate: '2026-12-15T10:00:00',
      workOrderLineItems: [
        { id: 'l5', laborCode: 'L05', laborName: 'Thay cảm biến ABS', billClassification: 'W', amountInclTax: 500000 },
      ],
    },
  ];

  const rawWcs = [
    {
      warrantyClaimNumber: 'WC-S42001-26-12-10-0002',
      workOrderNumber: 'S42001-WO-261209-0002',
      status: 'DRAFT',
    },
    {
      warrantyClaimNumber: 'WC-S42001-26-12-16-0004',
      workOrderNumber: 'S42001-WO-261215-0004',
      status: 'PENDING_LEVEL_1_APPROVAL',
    },
  ];

  const wCheck = extractWoWarrantyWItems(rawWos[0]);
  assert.equal(wCheck.hasWItems, true);
  assert.equal(wCheck.wCount, 2);
  assert.equal(wCheck.wTotalAmount, 2550000);

  const ops = analyzeWorkOrdersOps(rawWos, rawWcs, CONFIG, now);
  assert.equal(ops.missingWcAlerts.length, 2, 'Phải bắt đúng 2 WO: wo-1 (chưa tạo WC) và wo-2 (mới tạo nháp DRAFT)');
  assert.equal(ops.noWcCount, 1);
  assert.equal(ops.draftOnlyWcCount, 1);
  assert.equal(ops.overdueWcCount, 1);

  const overdueDraft = ops.missingWcAlerts[0];
  assert.equal(overdueDraft.workOrderNumber, 'S42001-WO-261209-0002');
  assert.equal(overdueDraft.wcUploadStatus, 'DRAFT_NOT_SUBMITTED');
  assert.equal(overdueDraft.draftWcNumber, 'WC-S42001-26-12-10-0002');
  assert.equal(overdueDraft.remainingDays, -2);
  assert.equal(overdueDraft.severity, SEVERITY.RED);

  const todayNew = ops.missingWcAlerts[1];
  assert.equal(todayNew.workOrderNumber, 'S42001-WO-261218-0001');
  assert.equal(todayNew.wcUploadStatus, 'NO_WC');
  assert.equal(todayNew.wCount, 2);
  assert.equal(todayNew.wTotalAmount, 2550000);
  assert.equal(todayNew.daysSinceCompleted, 0);

  const zaloGroups = buildMissingWcZaloGroups(ops.missingWcAlerts);
  assert.equal(zaloGroups.length, 2);
  const chanhZalo = zaloGroups.find((z) => z.cvdvFullName === 'Dương Châu Chánh');
  assert.match(chanhZalo.zaloMessage, /mới tạo WC nháp \(WC-S42001-26-12-10-0002\)/);
  assert.match(chanhZalo.zaloMessage, /quá hạn 7 ngày mất 2 ngày/);

  const tsv = buildMissingWcTsv(ops.missingWcAlerts);
  assert.match(tsv, /S42001-WO-261218-0001/);
  assert.match(tsv, /Mới tạo nháp \(WC-S42001-26-12-10-0002\)/);
});

test('scanSettledWoMissingWc uses strictly GET, hydrates only settled WOs without submitted WC, and finds hidden W line items', async () => {
  const now = new Date('2026-12-18T10:00:00');
  const requestedUrls = [];
  const mockFetch = async (url, init = {}) => {
    assert.equal((init.method || 'GET').toUpperCase(), 'GET', 'Phải 100% chỉ đọc GET');
    requestedUrls.push(String(url));
    const okJson = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    if (String(url).includes('/work-orders/wo-settled-w')) {
      return okJson({
        data: {
          id: 'wo-settled-w',
          workOrderNumber: 'S42001-WO-261214-0010',
          licensePlate: '66A54880',
          vin: 'RLLV0000000000010',
          assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
          status: 'INVOICED',
          invoicedDate: '2026-12-14T15:00:00',
          workOrderLineItems: [
            { id: 'wl1', laborCode: 'W-100', laborName: 'Thay mô-tơ gạt mưa', billClassification: 'W', amountInclTax: 600000 },
          ],
          partLineItems: [
            { id: 'wp1', partCode: 'PT-GM', partName: 'Mô-tơ gạt mưa', billClassification: 'W', amountInclTax: 1400000 },
          ],
        },
      });
    }
    if (String(url).includes('/work-orders/wo-settled-c')) {
      return okJson({
        data: {
          id: 'wo-settled-c',
          workOrderNumber: 'S42001-WO-261215-0011',
          licensePlate: '66A11122',
          status: 'INVOICED',
          invoicedDate: '2026-12-15T15:00:00',
          workOrderLineItems: [
            { id: 'cl1', laborCode: 'C-100', laborName: 'Bảo dưỡng 12.000km', billClassification: 'C', amountInclTax: 500000 },
          ],
        },
      });
    }
    if (String(url).includes('/work-orders?')) {
      // Danh sách summary KHÔNG trả về lineItems (giống DMS thật)
      return okJson({
        data: [
          {
            id: 'wo-settled-w',
            workOrderNumber: 'S42001-WO-261214-0010',
            licensePlate: '66A54880',
            assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
            status: 'INVOICED',
            invoicedDate: '2026-12-14T15:00:00',
          },
          {
            id: 'wo-settled-c',
            workOrderNumber: 'S42001-WO-261215-0011',
            licensePlate: '66A11122',
            assignedServiceAdvisorName: 'Dương Châu Chánh',
            status: 'INVOICED',
            invoicedDate: '2026-12-15T15:00:00',
          },
          {
            id: 'wo-already-wc',
            workOrderNumber: 'S42001-WO-261213-0012',
            licensePlate: '66A33344',
            status: 'INVOICED',
            invoicedDate: '2026-12-13T15:00:00',
          },
          {
            id: 'wo-still-open',
            workOrderNumber: 'S42001-WO-261217-0013',
            licensePlate: '66A55566',
            status: 'IN_PROGRESS',
            createdAt: '2026-12-17T08:00:00',
          },
        ],
        total: 4,
        page: 1,
        limit: 50,
      });
    }
    return okJson({ data: [], total: 0, page: 1, limit: 50 });
  };

  const cachedWcs = [
    {
      warrantyClaimNumber: 'WC-S42001-26-12-14-0012',
      workOrderNumber: 'S42001-WO-261213-0012',
      status: 'APPROVED',
    },
  ];

  const res = await scanSettledWoMissingWc({
    config: CONFIG,
    fetchFn: mockFetch,
    cachedWcList: cachedWcs,
    lookbackDays: 30,
    now,
  });

  assert.equal(res.hydratedCount, 2, 'Chỉ tải chi tiết 2 WO đã quyết toán chưa có WC (bỏ qua wo-already-wc và wo-still-open)');
  assert.ok(!requestedUrls.some((u) => u.includes('wo-already-wc')), 'Không gọi detail cho WO đã nộp WC');
  assert.ok(!requestedUrls.some((u) => u.includes('wo-still-open')), 'Không gọi detail cho WO đang mở chưa quyết toán');

  assert.equal(res.woOps.missingWcAlerts.length, 1);
  const found = res.woOps.missingWcAlerts[0];
  assert.equal(found.workOrderNumber, 'S42001-WO-261214-0010');
  assert.equal(found.cvdvFullName, 'Nguyễn Hoàng Phúc');
  assert.equal(found.wCount, 2);
  assert.equal(found.wTotalAmount, 2000000);
  assert.equal(found.matchedBy, 'LINE_ITEM_W');
  assert.equal(found.remainingDays, 3);
});

