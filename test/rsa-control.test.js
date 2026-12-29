import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeRsaMissingWt,
  buildRsaMissingWtExcelSheets,
  collectObservedRsaApiPaths,
  rsaClassifyRsaStatus,
  rsaClassifyWtStatus,
  rsaIsNonRsaPayload,
  rsaResetObservedApiCacheForTest,
} from '../src/rsa-control.js';
import { scanRsaMissingWt } from '../src/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

test('rsaClassifyRsaStatus and rsaClassifyWtStatus classify RSA and WT statuses cleanly', () => {
  assert.equal(rsaClassifyRsaStatus('COMPLETED').bucket, 'COMPLETED');
  assert.equal(rsaClassifyRsaStatus('Đã cứu hộ xong').bucket, 'COMPLETED');
  assert.equal(rsaClassifyRsaStatus('IN_PROGRESS').bucket, 'IN_PROGRESS');
  assert.equal(rsaClassifyRsaStatus('CANCELLED').bucket, 'CANCELLED');

  assert.equal(rsaClassifyWtStatus('DRAFT').bucket, 'DRAFT_OPEN');
  assert.equal(rsaClassifyWtStatus('OPEN').bucket, 'DRAFT_OPEN');
  assert.equal(rsaClassifyWtStatus('Nháp').bucket, 'DRAFT_OPEN');
  assert.equal(rsaClassifyWtStatus('LEVEL_1_RETURNED').bucket, 'RETURNED');
  assert.equal(rsaClassifyWtStatus('LEVEL_2_RETURNED').bucket, 'RETURNED');
  assert.equal(rsaClassifyWtStatus('PENDING_LEVEL_1_APPROVAL').bucket, 'SUBMITTED_OR_APPROVED');
  assert.equal(rsaClassifyWtStatus('APPROVED').bucket, 'SUBMITTED_OR_APPROVED');
  assert.equal(rsaClassifyWtStatus('CANCELLED').bucket, 'CANCELLED');
});

test('rsaIsNonRsaPayload blocks exports, part adjustments, and WT/WC/WO payloads', () => {
  assert.ok(rsaIsNonRsaPayload([{ dataset: 'RSA', progressPercent: 100, fileSizeBytes: 500 }]));
  assert.ok(rsaIsNonRsaPayload([{ partSource: 'VF', adjustedBy: { name: 'Kho' }, failedCount: 0 }]));
  assert.ok(rsaIsNonRsaPayload([{ wtCode: 'S42001-WT-26-12-0001', status: 'DRAFT' }]));
  assert.equal(rsaIsNonRsaPayload([{ rsaNumber: '261220ABCDEF', vin: 'RLLV5000000000001', status: 'COMPLETED' }]), null);
});

test('collectObservedRsaApiPaths captures RSA endpoint and safe preset params without leaking PII values', () => {
  rsaResetObservedApiCacheForTest();
  const origPerf = globalThis.performance;
  try {
    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      writable: true,
      value: {
        getEntriesByType: (type) => {
          if (type !== 'resource') return [];
          return [
            {
              name: 'https://dealer-portal-api.vinfast.com/api/rsa-requests?rsaCreatedDatePreset=ALL&customerPhone=0909888777&page=1&limit=20',
            },
            {
              name: 'https://dealer-portal-api.vinfast.com/api/warranty/towings?page=1&limit=50',
            },
            {
              name: 'https://dealer-portal-api.vinfast.com/api/exports?dataset=RSA',
            },
          ];
        },
      },
    });

    const obs = collectObservedRsaApiPaths('https://dealer-portal-api.vinfast.com/api/');
    assert.ok(obs.rsaCandidates.includes('rsa-requests'));
    assert.deepEqual(obs.observedSafeParams['rsa-requests'], { rsaCreatedDatePreset: 'ALL' });
    const serialized = JSON.stringify(obs);
    assert.ok(!serialized.includes('0909888777'), 'Tuyệt đối không lưu giá trị SĐT khách hàng');
    assert.ok(!obs.rsaCandidates.includes('exports'));
    assert.ok(!obs.rsaCandidates.includes('warranty/towings'));
  } finally {
    rsaResetObservedApiCacheForTest();
    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      writable: true,
      value: origPerf,
    });
  }
});

test('analyzeRsaMissingWt detects NO_WT, WT_DRAFT_OPEN, WT_RETURNED, orphan draft WTs, preserves full CVDV names, and exports TSV/Excel', () => {
  const now = new Date('2026-12-29T09:00:00');
  const rsaItems = [
    // 1. Đã cứu hộ 6 ngày trước, CHƯA tạo WT -> RED NO_WT
    {
      id: 'rsa-1',
      rsaNumber: '261223AAAA01',
      plateNumber: '66A-111.11',
      vin: 'RLLV3000000000001',
      status: 'COMPLETED',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      completedAt: '2026-12-23T10:00:00',
      pickupAddress: 'QL80, Sa Đéc, Đồng Tháp',
      causeOfRescue: 'Hết bình 12V',
    },
    // 2. Đã cứu hộ 3 ngày trước, đã tạo WT nhưng còn NHÁP (DRAFT) -> RED WT_DRAFT_OPEN
    {
      id: 'rsa-2',
      rsaNumber: '261226BBBB02',
      plateNumber: '66A-222.22',
      vin: 'RLLV5000000000002',
      status: 'COMPLETED',
      assignedServiceAdvisorName: 'Dương Châu Chánh',
      completedAt: '2026-12-26T14:00:00',
    },
    // 3. Đã cứu hộ & đã nộp chờ duyệt cấp 1 -> KHÔNG báo lỗi
    {
      id: 'rsa-3',
      rsaNumber: '261227CCCC03',
      plateNumber: '66A-333.33',
      vin: 'RLLV6000000000003',
      status: 'COMPLETED',
      assignedServiceAdvisorName: 'Ngô Thị Như Ý',
      completedAt: '2026-12-27T11:00:00',
    },
    // 4. Đã hủy -> bỏ qua
    {
      id: 'rsa-4',
      rsaNumber: '261228DDDD04',
      plateNumber: '66A-444.44',
      vin: 'RLLV7000000000004',
      status: 'CANCELLED',
      createdAt: '2026-12-28T09:00:00',
    },
  ];

  const wtItems = [
    {
      id: 'wt-2',
      wtCode: 'S42001-WT-26-12-0010',
      rsaNumber: '261226BBBB02',
      plateNumber: '66A-222.22',
      vin: 'RLLV5000000000002',
      status: 'DRAFT',
      submittedBy: 'Dương Châu Chánh',
      totalProposedAmount: 1450000,
      createdAt: '2026-12-26T16:00:00',
    },
    {
      id: 'wt-3',
      wtCode: 'S42001-WT-26-12-0011',
      rsaNumber: '261227CCCC03',
      plateNumber: '66A-333.33',
      vin: 'RLLV6000000000003',
      status: 'PENDING_LEVEL_1_APPROVAL',
      submittedBy: 'Ngô Thị Như Ý',
      totalProposedAmount: 980000,
      createdAt: '2026-12-27T15:00:00',
    },
    // 5. WT mở/bị trả về có sẵn trên warranty/towings nhưng không nằm trong rsaItems -> vẫn phải bắt được!
    {
      id: 'wt-5',
      wtCode: 'S42001-WT-26-12-0012',
      rsaNumber: '261225EEEE05',
      plateNumber: '66H-555.55',
      vin: 'RLLV8000000000005',
      status: 'OPEN',
      submittedBy: 'Hà Thủ Thiện',
      totalProposedAmount: 2100000,
      createdAt: '2026-12-25T10:00:00',
    },
  ];

  const res = analyzeRsaMissingWt({ rsaItems, wtItems, config: CONFIG, now, onlyCompletedRsa: true, lookbackDays: 60 });
  assert.equal(res.summary.eligibleRsaCount, 3);
  assert.equal(res.summary.excludedCancelledRsa, 1);
  assert.equal(res.summary.submittedOrApprovedCount, 1);
  assert.equal(res.summary.missingTotal, 3);
  assert.equal(res.summary.noWtCount, 1);
  assert.equal(res.summary.draftOpenWtCount, 2);
  assert.equal(res.summary.totalEstimatedOpenWtVnd, 3550000);

  // Bảo đảm giữ nguyên HỌ TÊN ĐẦY ĐỦ nhân sự trong bản nhắn Zalo
  assert.match(res.zaloMessageAll, /Nguyễn Hoàng Phúc/);
  assert.match(res.zaloMessageAll, /Dương Châu Chánh/);
  assert.match(res.zaloMessageAll, /Hà Thủ Thiện/);
  assert.match(res.tsvText, /261223AAAA01/);
  assert.match(res.tsvText, /S42001-WT-26-12-0010/);

  const sheets = buildRsaMissingWtExcelSheets(res);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, 'RSA_ChuaUp_WT');
  assert.equal(sheets[0].rows.length, 3);
});

test('scanRsaMissingWt runs strictly GET-only and still returns OPEN/DRAFT WTs even if RSA endpoint is not yet discovered', async () => {
  const methods = [];
  const mockFetch = async (url, init = {}) => {
    methods.push((init.method || 'GET').toUpperCase());
    const u = String(url);
    const okJson = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (u.includes('/warranty/towings')) {
      return okJson({
        data: [
          {
            id: 'wt-open-1',
            wtCode: 'S42001-WT-26-12-0099',
            rsaNumber: '261228ZZZZ99',
            plateNumber: '66A-999.99',
            vin: 'RLLV3000000000099',
            status: 'DRAFT',
            submittedBy: 'Võ Nguyễn Anh Duy',
            totalProposedAmount: 1200000,
            createdAt: '2026-12-28T08:00:00',
          },
        ],
        total: 1,
        page: 1,
        limit: 50,
      });
    }
    return {
      ok: false,
      status: 404,
      headers: { get: () => 'application/json' },
      json: async () => ({ statusCode: 404 }),
      text: async () => '{"statusCode":404}',
    };
  };

  const res = await scanRsaMissingWt({
    config: CONFIG,
    fetchFn: mockFetch,
    now: new Date('2026-12-29T09:00:00'),
  });

  assert.ok(methods.length > 0);
  assert.ok(methods.every((m) => m === 'GET'), 'Mọi request quét RSA chưa úp WT phải 100% GET-only');
  assert.equal(res.discovery.winningRsaEndpoint, null);
  assert.equal(res.analysis.summary.missingTotal, 1);
  assert.equal(res.analysis.summary.draftOpenWtCount, 1);
  assert.equal(res.analysis.alerts[0].wtCode, 'S42001-WT-26-12-0099');
  assert.equal(res.analysis.alerts[0].cvdvFullName, 'Võ Nguyễn Anh Duy');
});
