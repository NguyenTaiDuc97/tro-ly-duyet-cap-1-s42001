import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSchemaTree,
  classifyRecordBucket,
  describeSafeValue,
  dumpSample,
  selectThreeSamples,
} from '../src/dump-sample.js';

test('describeSafeValue redacts PII keys and patterns (phone, CCCD, email, URL tokens, VIN)', () => {
  assert.equal(describeSafeValue('customerPhone', '0912345678').sample, '[REDACTED_PII]');
  assert.equal(describeSafeValue('cccdNumber', '087095001234').sample, '[REDACTED_PII]');
  assert.equal(describeSafeValue('customerName', 'Nguyễn Văn A').sample, '[REDACTED_PII]');
  assert.equal(describeSafeValue('miscNote', 'Gọi khách 0987654321 hoặc email abc@test.vn').sample, '[REDACTED_PATTERN]');
  assert.equal(
    describeSafeValue('fileUrl', 'https://cdn.vinfast.com/files/odo_photo.jpg?sig=secret123').sample,
    '<URL ext=.jpg>'
  );
  assert.equal(describeSafeValue('vin', 'RLLV2A12345678901').sample, '<VIN:17>');
  assert.equal(describeSafeValue('claimStatus', 'PENDING_LEVEL_1').sample, 'PENDING_LEVEL_1');
  assert.equal(describeSafeValue('claimStatus', 'PENDING_LEVEL_1').isEnum, true);
});

test('classifyRecordBucket and selectThreeSamples pick approved, pendingLevel1, and rejected', () => {
  const list = [
    { id: 1, status: 'APPROVED', claimNumber: 'WC-1' },
    { id: 2, status: 'PENDING_LEVEL_1', claimNumber: 'WC-2' },
    { id: 3, status: 'REJECTED_BY_VF', claimNumber: 'WC-3' },
    { id: 4, status: 'APPROVED', claimNumber: 'WC-4' },
  ];

  assert.equal(classifyRecordBucket(list[0]), 'approved');
  assert.equal(classifyRecordBucket(list[1]), 'pendingLevel1');
  assert.equal(classifyRecordBucket(list[2]), 'rejected');

  const { selected, bucketCoverage } = selectThreeSamples(list);
  assert.equal(selected.length, 3);
  assert.deepEqual(bucketCoverage, { approved: true, pendingLevel1: true, rejected: true });
});

test('buildSchemaTree merges optional keys across samples without leaking PII', () => {
  const schema = buildSchemaTree([
    {
      id: '101',
      status: 'APPROVED',
      customerPhone: '0901234567',
      famNo: 'FAM-2026-01',
      approvalHistory: [{ level: 1, action: 'APPROVE', comment: 'OK' }],
    },
    {
      id: '102',
      status: 'REJECTED',
      customerPhone: '0919876543',
      famNo: null,
      approvalHistory: [],
    },
  ]);

  const json = JSON.stringify(schema);
  assert.ok(!json.includes('0901234567'), 'Phone 1 leaked into schema');
  assert.ok(!json.includes('0919876543'), 'Phone 2 leaked into schema');
  assert.deepEqual(schema.properties.status.enumSamples.sort(), ['APPROVED', 'REJECTED']);
  assert.deepEqual(schema.properties.famNo.type, ['null', 'string']);
  assert.equal(schema.properties.approvalHistory.arrayLength.min, 0);
  assert.equal(schema.properties.approvalHistory.arrayLength.max, 1);
});

test('dumpSample runs end-to-end on mocked DMS endpoints and redacts all PII', async () => {
  const mockFetch = async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api\//, '');

    const okJson = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    });

    if (path === 'warranty/claims') {
      return okJson({
        data: {
          items: [
            { id: 'wc1', claimNumber: 'WC-S42001-26-11-01-0001', status: 'APPROVED', totalAmount: 3200000 },
            { id: 'wc2', claimNumber: 'WC-S42001-26-11-02-0001', status: 'PENDING_LEVEL_1', totalAmount: 6500000 },
            { id: 'wc3', claimNumber: 'WC-S42001-26-11-03-0001', status: 'REJECTED', totalAmount: 1500000 },
          ],
          total: 3,
        },
      });
    }

    if (path.startsWith('warranty/claims/')) {
      return okJson({
        data: {
          id: path.split('/').pop(),
          claimNumber: 'WC-S42001-26-11-02-0001',
          status: 'PENDING_LEVEL_1',
          warrantyType: 'OTHER_WARRANTY',
          workOrderId: 'wo-999',
          detailTechnicianReportId: 'tr-777',
          vin: 'RLLV2A99999999999',
          licensePlate: '66A-12345',
          customerName: 'Nguyễn Văn Bí Mật',
          customerPhone: '0939111222',
          cccd: '087091000111',
          approvalHistory: [
            { level: 2, action: 'RETURN', comment: 'Bổ sung DTC thời điểm lỗi', createdAt: '2026-11-20T10:00:00Z' },
          ],
          partLineItems: [{ partCode: 'VF-PART-01', quantity: 1 }],
          workOrderLineItems: [{ laborCode: 'LB-01', hours: 1.5 }],
          attachments: [{ fileType: 'IMAGE', fileUrl: 'https://dms.vn/pic.png?token=abcxyz' }],
        },
      });
    }

    if (path === 'warranty/towings') {
      return okJson({
        data: [
          { id: 'wt1', towingNumber: 'S42001-WT-26-12-0001', status: 'APPROVED', totalAmount: 850000 },
          { id: 'wt2', towingNumber: 'S42001-WT-26-12-0002', status: 'WAITING_LEVEL_1', totalAmount: 2356000 },
          { id: 'wt3', towingNumber: 'S42001-WT-26-12-0003', status: 'RETURNED', totalAmount: 1900000 },
        ],
      });
    }

    if (path.startsWith('warranty/towings/')) {
      return okJson({
        data: {
          id: path.split('/').pop(),
          towingNumber: 'S42001-WT-26-12-0002',
          status: 'WAITING_LEVEL_1',
          rsaCode: '260330YARN7B',
          vin: 'RLLV2A99999999999',
          kmDms: 20,
          kmApp: 19.8,
          customerPhone: '0909888777',
          costNote: 'CPCH = 850k + 250k',
        },
      });
    }

    if (path === 'work-orders/wo-999') {
      return okJson({
        data: {
          id: 'wo-999',
          workOrderNumber: 'WO-S42001-001',
          assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
          currentOdo: 15200,
        },
      });
    }

    if (path === 'detail-technician-reports/tr-777') {
      return okJson({
        data: { id: 'tr-777', hasDtc: true, dtcCodes: ['U0100'] },
      });
    }

    if (path === 'assets') {
      return okJson({
        data: [{ vin: 'RLLV2A99999999999', warrantyStartDate: '2025-01-01', batterySerialPin: 'BAT-01' }],
      });
    }

    if (path === 'warranty/claim-submissions') {
      return okJson({
        data: [{ id: 'wcs1', submissionNumber: 'WCS-26-11-0001', status: 'DRAFT' }],
      });
    }

    if (path === 'warranty/claim-submissions/wcs1') {
      return okJson({
        data: { id: 'wcs1', submissionNumber: 'WCS-26-11-0001', claimIds: ['wc1'] },
      });
    }

    return { ok: false, status: 404, text: async () => 'Not found' };
  };

  const report = await dumpSample({ fetchFn: mockFetch, onLog: () => {} });
  const serialized = JSON.stringify(report);

  assert.equal(report.errors.length, 0);
  assert.equal(report.wc.selectedBuckets.approved, true);
  assert.equal(report.wc.selectedBuckets.pendingLevel1, true);
  assert.equal(report.wc.selectedBuckets.rejected, true);
  assert.equal(report.wt.selectedBuckets.approved, true);
  assert.equal(report.wt.selectedBuckets.pendingLevel1, true);
  assert.equal(report.wt.selectedBuckets.rejected, true);
  assert.ok(report.linked.workOrder?.schema);
  assert.ok(report.linked.technicianReport?.schema);
  assert.ok(report.linked.asset?.schema);
  assert.ok(report.linked.claimSubmission?.detailSchema);

  // Kiểm tra tuyệt đối không lọt PII
  assert.ok(!serialized.includes('0939111222'));
  assert.ok(!serialized.includes('0909888777'));
  assert.ok(!serialized.includes('087091000111'));
  assert.ok(!serialized.includes('Nguyễn Văn Bí Mật'));
  assert.ok(!serialized.includes('token=abcxyz'));
  assert.ok(!serialized.includes('RLLV2A99999999999'));
});
