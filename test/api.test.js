import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApiUrl, createDmsClient, extractList, mapWithConcurrency } from '../src/api.js';

test('buildApiUrl builds clean URLs and omits empty query params', () => {
  const url = buildApiUrl('https://dealer-portal-api.vinfast.com/api', '/warranty/claims', {
    search: 'S42001',
    page: 2,
    limit: 50,
    empty: '',
    ignored: null,
  });
  assert.equal(
    url,
    'https://dealer-portal-api.vinfast.com/api/warranty/claims?search=S42001&page=2&limit=50'
  );
});

test('extractList handles data[], data.items[], items[], and root array', () => {
  assert.deepEqual(extractList([{ id: 1 }]).items, [{ id: 1 }]);
  assert.deepEqual(extractList({ data: [{ id: 2 }], total: 100 }).items, [{ id: 2 }]);
  assert.equal(extractList({ data: [{ id: 2 }], total: 100 }).total, 100);
  assert.deepEqual(extractList({ data: { items: [{ id: 3 }], totalPages: 4 } }).items, [{ id: 3 }]);
  assert.equal(extractList({ data: { items: [{ id: 3 }], totalPages: 4 } }).totalPages, 4);
  assert.deepEqual(extractList({ items: [{ id: 4 }] }).items, [{ id: 4 }]);
});

test('DMS client enforces GET-only and always passes credentials: include', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: [] }),
    };
  };

  const client = createDmsClient({ fetchFn: mockFetch });
  await client.get('warranty/claims', { page: 1, limit: 50 });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'include');

  for (const badMethod of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    await assert.rejects(
      () => client.get('warranty/claims', {}, { method: badMethod }),
      /VI PHẠM RÀNG BUỘC CHỈ ĐỌC/
    );
  }
});

test('getAllPages paginates past 600 items until exhausted without missing rows', async () => {
  const totalItems = 720;
  const mockFetch = async (url) => {
    const parsed = new URL(url);
    const page = Number(parsed.searchParams.get('page'));
    const limit = Number(parsed.searchParams.get('limit'));
    const start = (page - 1) * limit;
    const end = Math.min(totalItems, start + limit);
    const items = [];
    for (let i = start; i < end; i += 1) {
      items.push({ id: `WC-${i + 1}` });
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { items, total: totalItems, page, limit } }),
    };
  };

  const client = createDmsClient({ fetchFn: mockFetch, pageLimit: 50 });
  const res = await client.getAllWarrantyClaims();

  assert.equal(res.items.length, 720);
  assert.equal(res.items[0].id, 'WC-1');
  assert.equal(res.items[719].id, 'WC-720');
});

test('getAllPages stops cleanly if API ignores page parameter and repeats page 1', async () => {
  let requests = 0;
  const mockFetch = async () => {
    requests += 1;
    const items = Array.from({ length: 50 }, (_, idx) => ({ id: `SAME-${idx}` }));
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: items }),
    };
  };

  const client = createDmsClient({ fetchFn: mockFetch, pageLimit: 50 });
  const res = await client.getAllTowings();

  assert.equal(res.items.length, 50);
  assert.equal(requests, 2);
});

test('mapWithConcurrency caps concurrent requests at max 6', async () => {
  let inFlight = 0;
  let peak = 0;
  const inputs = Array.from({ length: 20 }, (_, i) => i);

  const out = await mapWithConcurrency(
    inputs,
    async (val) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return val * 2;
    },
    10 // yêu cầu 10 nhưng phải bị chặn tối đa 6
  );

  assert.equal(out.length, 20);
  assert.equal(out[5], 10);
  assert.ok(peak <= 6, `Expected peak concurrency <= 6, got ${peak}`);
});
