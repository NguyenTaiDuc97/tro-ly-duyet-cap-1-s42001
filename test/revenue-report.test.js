import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDmsClient } from '../src/api.js';
import { buildDailyRevenueReport, classifyWorkOrderRevenue } from '../src/revenue-report.js';
import { scanDailyRevenueData } from '../src/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

test('buildDailyRevenueReport computes exact day/MTD/YTD visits, BH/SC/DS/Internal split, Update PM, and per-CVDV full names without confusing 3 Phuc', () => {
  const wos = [
    // 1. Bảo hành + Update PM trong ngày 07/12/2026 — Nguyễn Hoàng Phúc
    {
      workOrderNumber: 'S42001-WO-261207-0001',
      status: 'INVOICED',
      invoicedDate: '2026-12-07T09:00:00',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      workOrderLineItems: [
        { laborName: 'Cập nhật phần mềm MHU', billClassification: 'W', amountAfterDiscount: 350000 },
      ],
      partLineItems: [
        { partName: 'Cảm biến góc lái', billClassification: 'W', amountAfterDiscount: 2500000 },
      ],
    },
    // 2. Sửa chữa SC + Phụ kiện trong ngày 07/12/2026 — Võ Nguyễn Anh Duy
    {
      workOrderNumber: 'S42001-WO-261207-0002',
      status: 'INVOICED',
      invoicedDate: '2026-12-07T14:00:00',
      assignedServiceAdvisorName: 'Võ Nguyễn Anh Duy',
      workOrderLineItems: [
        { laborName: 'Bảo dưỡng cấp 2', billClassification: 'C', amountAfterDiscount: 1200000 },
      ],
      partLineItems: [
        { partName: 'Thảm lót sàn phụ kiện', billClassification: 'C', amountAfterDiscount: 1800000 },
      ],
    },
    // 3. Đồng sơn ĐS ngày 05/12/2026 (thuộc luỹ kế T.12, KHÔNG thuộc ngày 07/12) — Lê Hồ Hồng Phúc
    {
      workOrderNumber: 'S42001-WO-261205-0003',
      status: 'INVOICED',
      invoicedDate: '2026-12-05T10:00:00',
      assignedServiceAdvisorName: 'Lê Hồ Hồng Phúc',
      workType: 'ĐỒNG SƠN',
      workOrderLineItems: [
        { laborName: 'Gò sơn cửa trước trái', billClassification: 'C', amountAfterDiscount: 3300000 },
      ],
      partLineItems: [
        { partName: 'Vật tư sơn 2K', billClassification: 'C', amountAfterDiscount: 4200000 },
      ],
    },
    // 4. Nội bộ trong ngày 07/12/2026 — Nguyễn Minh Chánh
    {
      workOrderNumber: 'S42001-WO-261207-0004',
      status: 'INVOICED',
      invoicedDate: '2026-12-07T16:00:00',
      assignedServiceAdvisorName: 'Nguyễn Minh Chánh',
      workOrderLineItems: [
        { laborName: 'PDI kiểm tra xe mới', billClassification: 'I', amountAfterDiscount: 500000 },
      ],
    },
    // 5. WO ngày 08/12/2026 (SAU ngày báo cáo 07/12) -> PHẢI BỊ LOẠI
    {
      workOrderNumber: 'S42001-WO-261208-0005',
      status: 'INVOICED',
      invoicedDate: '2026-12-08T09:00:00',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      workOrderLineItems: [{ laborName: 'Sửa chữa', billClassification: 'C', amountAfterDiscount: 9999999 }],
    },
    // 6. WO tháng 11 -> PHẢI BỊ LOẠI
    {
      workOrderNumber: 'S42001-WO-261130-0006',
      status: 'INVOICED',
      invoicedDate: '2026-11-30T15:00:00',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      workOrderLineItems: [{ laborName: 'Sửa chữa', billClassification: 'C', amountAfterDiscount: 8888888 }],
    },
    // 7. WO bị hủy -> PHẢI BỊ LOẠI
    {
      workOrderNumber: 'S42001-WO-261207-0007',
      status: 'CANCELLED',
      invoicedDate: '2026-12-07T11:00:00',
      assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
      workOrderLineItems: [{ laborName: 'Sửa chữa', billClassification: 'C', amountAfterDiscount: 7777777 }],
    },
  ];

  const rep = buildDailyRevenueReport(wos, { reportDate: '2026-12-07', vatMode: 'excl_tax' }, CONFIG);
  assert.equal(rep.title, 'BÁO CÁO DỊCH VỤ PHỤ TÙNG XE VINFAST SADEC - NGÀY 07/12/2026');
  assert.equal(rep.matchedWoDay, 3);
  assert.equal(rep.matchedWoMtd, 4);

  const byKey = Object.fromEntries(rep.rows.map((r) => [r.key, r]));
  assert.equal(byKey.visitsTotal.day, 3);
  assert.equal(byKey.visitsTotal.mtd, 4);
  assert.equal(byKey.visitsWarranty.day, 1);
  assert.equal(byKey.visitsUpdatePm.day, 1);
  assert.equal(byKey.visitsBodyPaint.day, 0);
  assert.equal(byKey.visitsBodyPaint.mtd, 1);

  // Doanh thu bảo hành ngày 07/12: 2.500.000 PT + 350.000 CLĐ = 2.850.000
  assert.equal(byKey.revWarrantyParts.day, 2500000);
  assert.equal(byKey.revWarrantyLabor.day, 350000);
  assert.equal(byKey.revWarranty.day, 2850000);
  assert.equal(byKey.revUpdatePm.day, 350000);

  // Doanh thu SC ngày 07/12: 1.800.000 PT + 1.200.000 CLĐ = 3.000.000 (+ Phụ kiện 1.800.000)
  assert.equal(byKey.revRepair.day, 3000000);
  assert.equal(byKey.revAccessories.day, 1800000);

  // Doanh thu ĐS luỹ kế T.12: 4.200.000 PT + 3.300.000 CLĐ = 7.500.000
  assert.equal(byKey.revBodyPaint.day, 0);
  assert.equal(byKey.revBodyPaint.mtd, 7500000);

  // Doanh thu Nội bộ ngày 07/12: 500.000
  assert.equal(byKey.revInternal.day, 500000);

  // Tổng DT DVPT ngày 07/12 = 2.850.000 + 3.000.000 + 500.000 = 6.350.000; Luỹ kế T.12 = 13.850.000
  assert.equal(byKey.revTotal.day, 6350000);
  assert.equal(byKey.revTotal.mtd, 13850000);

  // Kiểm tra danh sách CVDV mặc định chỉ gồm 5 bạn đang làm (đã bỏ Hồng Phúc, Dũng, Nam)
  assert.equal(CONFIG.revenueReport.cvdvPresets.length, 5);
  assert.ok(!CONFIG.revenueReport.cvdvPresets.some((p) => ['hong_phuc', 'dung', 'nam'].includes(p.key)));

  const hoangPhuc = rep.cvdvRows.find((c) => c.key === 'hoang_phuc');
  const duy = rep.cvdvRows.find((c) => c.key === 'duy');
  assert.equal(hoangPhuc.day, 2850000);
  assert.equal(hoangPhuc.mtd, 2850000);
  assert.equal(duy.day, 3000000);
  assert.equal(duy.label, 'DT CVDV Võ Nguyễn Anh Duy');

  // Tin nhắn Zalo & bảng Excel 5 cột tháng hiện tại
  assert.match(rep.zaloMessage, /NGÀY 07\/12\/2026/);
  assert.doesNotMatch(rep.zaloMessage, /#DIV\/0!/);
  assert.equal(rep.excelAoA[1].length, 5);
});

test('classifyWorkOrderRevenue supports incl_tax vs excl_tax fallback when only totalAmountInclTax is present', () => {
  const wo = {
    workOrderNumber: 'S42001-WO-261207-0010',
    status: 'INVOICED',
    invoicedDate: '2026-12-07T10:00:00',
    assignedServiceAdvisorName: 'Trần Minh Phúc',
    totalAmountInclTax: 1080000,
  };
  const excl = classifyWorkOrderRevenue(wo, CONFIG, { vatMode: 'excl_tax' });
  const incl = classifyWorkOrderRevenue(wo, CONFIG, { vatMode: 'incl_tax' });
  assert.equal(excl.revTotal, 1000000);
  assert.equal(incl.revTotal, 1080000);
});

test('scanDailyRevenueData uses strictly GET requests and hydrates detail WOs missing lineItems', async () => {
  let detailCalls = 0;
  const fakeFetch = async (url, init) => {
    assert.equal(init.method, 'GET', 'Bắt buộc CHỈ ĐỌC GET');
    if (url.includes('work-orders/wo-id-1')) {
      detailCalls += 1;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          id: 'wo-id-1',
          workOrderNumber: 'S42001-WO-261214-0001',
          status: 'INVOICED',
          invoicedDate: '2026-12-14T10:00:00',
          assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
          workOrderLineItems: [{ laborName: 'Bảo dưỡng', billClassification: 'C', amountAfterDiscount: 600000 }],
          partLineItems: [{ partName: 'Lọc gió', billClassification: 'C', amountAfterDiscount: 400000 }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        data: [
          {
            id: 'wo-id-1',
            workOrderNumber: 'S42001-WO-261214-0001',
            status: 'INVOICED',
            invoicedDate: '2026-12-14T10:00:00',
            assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
          },
        ],
        total: 1,
      }),
    };
  };

  const client = createDmsClient({ fetchFn: fakeFetch });
  const res = await scanDailyRevenueData({ client, config: CONFIG, reportDate: '2026-12-14' });
  assert.equal(detailCalls, 1);
  assert.equal(res.report.matchedWoDay, 1);
  const byKey = Object.fromEntries(res.report.rows.map((r) => [r.key, r]));
  assert.equal(byKey.revRepairLabor.day, 600000);
  assert.equal(byKey.revRepairParts.day, 400000);
  assert.equal(byKey.revTotal.day, 1000000);
});

test('createDmsClient automatically retries on HTTP 429 and succeeds without crashing', async () => {
  let attempts = 0;
  const fakeFetch = async (_url, init) => {
    assert.equal(init.method, 'GET');
    attempts += 1;
    if (attempts < 3) {
      return {
        ok: false,
        status: 429,
        headers: { get: () => null },
        text: async () => '{"statusCode":429,"message":"Bạn gửi quá nhiều yêu cầu."}',
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: [{ id: 'ok-1' }], total: 1 }),
    };
  };

  const client = createDmsClient({ fetchFn: fakeFetch, retry429BaseDelayMs: 5 });
  const res = await client.get('work-orders', { page: 1, limit: 50 });
  assert.equal(attempts, 3);
  assert.equal(res.data.length, 1);
});

test('scanDailyRevenueData preserves partial WOs cleanly when DMS keeps returning HTTP 429 on later pages', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('page=1')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: Array.from({ length: 50 }, (_, i) => ({
            id: `wo-${i + 1}`,
            workOrderNumber: `S42001-WO-261216-${String(i + 1).padStart(4, '0')}`,
            status: 'INVOICED',
            invoicedDate: '2026-12-16T09:00:00',
            assignedServiceAdvisorName: 'Nguyễn Hoàng Phúc',
            workOrderLineItems: [{ laborName: 'Bảo dưỡng', billClassification: 'C', amountAfterDiscount: 100000 }],
          })),
          total: 200,
        }),
      };
    }
    return {
      ok: false,
      status: 429,
      headers: { get: () => null },
      text: async () => '{"statusCode":429,"message":"Too Many Requests"}',
    };
  };

  const client = createDmsClient({ fetchFn: fakeFetch, retry429Max: 1, retry429BaseDelayMs: 5 });
  const res = await scanDailyRevenueData({ client, config: CONFIG, reportDate: '2026-12-16' });
  assert.equal(res.rateLimited, true);
  assert.equal(res.report.matchedWoDay, 50, 'Vẫn phải giữ nguyên 50 WO trang 1 đã tải được thay vì crash');
});
