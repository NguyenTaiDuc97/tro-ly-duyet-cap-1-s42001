import test from 'node:test';
import assert from 'node:assert/strict';
import { SEVERITY, VERDICT } from '../src/config.js';
import { SYNC_FILENAME, buildMobileSyncPayload, pullSnapshotFromGist, pushSnapshotToGist } from '../src/sync.js';

test('buildMobileSyncPayload creates compact PII-free payload with full CVDV Zalo messages', () => {
  const scanResult = {
    scannedAt: '2026-12-08T08:00:00Z',
    mode: 'pending_l1',
    wcResults: [
      {
        entityType: 'WC',
        code: 'WC-S42001-01',
        workOrderNumber: 'WO-01',
        licensePlate: '66A-123.45',
        vin: 'RLLV2A00000000001',
        cvdvFullName: 'Nguyễn Hoàng Phúc',
        proposedAmount: 5200000,
        expectedAmount: null,
        authority: { label: 'Thẩm định – VF duyệt', requiresVfApproval: true },
        deadline: { remainingDays: 1, isUrgent: true, isExpired: false },
        verdict: VERDICT.NOT_OK,
        findings: [
          {
            ruleId: 'WC-07',
            severity: SEVERITY.RED,
            message: 'Thiếu báo cáo DTC',
            action: 'Bổ sung báo cáo DTC thời điểm lỗi.',
            commentItem: 'Bổ sung báo cáo DTC thời điểm lỗi.',
          },
        ],
        record: {
          attachments: [{ name: 'a.jpg' }],
          raw: { customerPhone: '0912345678', cccd: '087091000111' },
        },
      },
    ],
    wtResults: [],
  };

  const payload = buildMobileSyncPayload(scanResult);
  const serialized = JSON.stringify(payload);

  assert.equal(payload.zaloGroups.length, 1);
  assert.equal(payload.zaloGroups[0].cvdvFullName, 'Nguyễn Hoàng Phúc');
  assert.match(payload.zaloGroups[0].zaloMessage, /Nguyễn Hoàng Phúc/);
  assert.equal(payload.wcItems.length, 1);
  assert.equal(payload.stats.urgentCount, 1);
  // Tuyệt đối không chứa SĐT / CCCD khách hàng
  assert.ok(!serialized.includes('0912345678'));
  assert.ok(!serialized.includes('087091000111'));
});

test('pushSnapshotToGist creates secret Gist and pullSnapshotFromGist reads it back', async () => {
  let savedContent = '';
  let lastMethod = '';
  let createdPublicFlag = null;

  const mockFetch = async (url, init) => {
    lastMethod = init.method;
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      createdPublicFlag = body.public;
      savedContent = body.files[SYNC_FILENAME].content;
      return {
        ok: true,
        status: 201,
        json: async () => ({ id: 'gist_secret_99', updated_at: '2026-12-08T08:05:00Z' }),
      };
    }
    if (init.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'gist_secret_99',
          files: { [SYNC_FILENAME]: { content: savedContent } },
        }),
      };
    }
    return { ok: false, status: 500 };
  };

  const pushRes = await pushSnapshotToGist({
    token: 'ghp_test',
    payload: { dealerCode: 'S42001', zaloGroups: [{ cvdvFullName: 'Trần Minh Phúc' }] },
    fetchFn: mockFetch,
  });

  assert.equal(lastMethod, 'POST');
  assert.equal(createdPublicFlag, false, 'Gist bắt buộc phải là secret (public: false)');
  assert.equal(pushRes.gistId, 'gist_secret_99');

  const pulled = await pullSnapshotFromGist({
    token: 'ghp_test',
    gistId: 'gist_secret_99',
    fetchFn: mockFetch,
  });
  assert.equal(pulled.dealerCode, 'S42001');
  assert.equal(pulled.zaloGroups[0].cvdvFullName, 'Trần Minh Phúc');
});
