import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeVehicleStock,
  buildVehicleStockExcelSheets,
  collectObservedSalesApiPaths,
  vehClassifyStatus,
  vehFmtVndShort,
  vehIsNonVehiclePayload,
  vehNormalizeModelName,
  vehResetObservedApiCacheForTest,
} from '../src/vehicle-stock.js';
import { scanVehicleStock } from '../src/scanner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'rules.json'), 'utf8'));

test('vehNormalizeModelName and vehClassifyStatus handle VinFast models and status buckets cleanly', () => {
  assert.equal(vehNormalizeModelName('VF3'), 'VF 3');
  assert.equal(vehNormalizeModelName('VF5', 'Plus'), 'VF 5 Plus');
  assert.equal(vehNormalizeModelName('Limo Green'), 'Limo Green');

  assert.equal(vehClassifyStatus('IN_STOCK', 'inventory').bucket, 'IN_STOCK');
  assert.equal(vehClassifyStatus('IN_TRANSIT', 'inventory').bucket, 'ON_ORDER');
  assert.equal(vehClassifyStatus('RESERVED', 'inventory').bucket, 'RESERVED');
  assert.equal(vehClassifyStatus('DELIVERED', 'inventory').bucket, 'EXCLUDED');
  assert.equal(vehClassifyStatus('CANCELLED', 'order').bucket, 'EXCLUDED');
});

test('analyzeVehicleStock aggregates total inventory, model breakdown, multi-qty on-order, deduplicates VIN, and formats Zalo/TSV/Excel', () => {
  const now = new Date('2026-12-19T10:00:00');
  const inventoryItems = [
    {
      id: 'v1',
      vin: 'RLLV3000000000001',
      vehicleModelName: 'VF3',
      exteriorColorName: 'Vàng',
      status: 'IN_STOCK',
      warehouseName: 'Kho Sa Đéc',
      receivedDate: '2026-12-09T08:00:00',
      retailPrice: 299000000,
    },
    {
      id: 'v2',
      vin: 'RLLV3000000000002',
      vehicleModelName: 'VF 3',
      exteriorColorName: 'Trắng',
      status: 'RESERVED',
      warehouseName: 'Showroom Sa Đéc',
      retailPrice: 299000000,
    },
    {
      id: 'v3',
      vin: 'RLLV5000000000003',
      vehicleModelName: 'VF5',
      variantName: 'Plus',
      exteriorColorName: 'Đỏ',
      status: 'IN_STOCK',
      warehouseName: 'Kho Sa Đéc',
      receivedDate: '2026-12-14T08:00:00',
    },
    // Đã giao khách -> KHÔNG tính vào tồn kho hiện tại
    {
      id: 'v4',
      vin: 'RLLV5000000000004',
      vehicleModelName: 'VF5',
      variantName: 'Plus',
      status: 'DELIVERED',
    },
  ];

  const orderItems = [
    {
      id: 'o1',
      orderNumber: 'S42001-VO-2612-001',
      vehicleModelName: 'VF3',
      exteriorColorName: 'Xanh dương',
      orderQuantity: 3,
      status: 'IN_TRANSIT',
      expectedDeliveryDate: '2026-12-23',
      totalAmount: 897000000,
    },
    {
      id: 'o2',
      orderNumber: 'S42001-VO-2612-002',
      vehicleModelName: 'VF 6',
      variantName: 'Eco',
      exteriorColorName: 'Đen',
      orderQuantity: 2,
      status: 'ALLOCATED',
      expectedDeliveryDate: '2026-12-26',
    },
  ];

  // Đối chiếu công nợ có 1 xe trùng VIN với v1 (không được đếm trùng!) + 1 xe đang chờ về mới
  const receivableItems = [
    {
      id: 'r1',
      reconciliationNumber: 'REC-2612-001',
      vin: 'RLLV3000000000001',
      vehicleModelName: 'VF 3',
      status: 'IN_STOCK',
      receivableAmount: 280000000,
      paidAmount: 200000000,
      remainingAmount: 80000000,
    },
    {
      id: 'r2',
      reconciliationNumber: 'REC-2612-002',
      vin: 'RLLV7000000000009',
      vehicleModelName: 'VF 7',
      variantName: 'Plus',
      exteriorColorName: 'Xám',
      status: 'IN_TRANSIT',
      receivableAmount: 900000000,
      paidAmount: 0,
      remainingAmount: 900000000,
    },
  ];

  const res = analyzeVehicleStock({ inventoryItems, orderItems, receivableItems }, CONFIG, now);
  assert.equal(res.summary.inStockCount, 2, '2 xe sẵn kho (VF 3 Vàng + VF 5 Plus Đỏ)');
  assert.equal(res.summary.reservedCount, 1, '1 xe giữ chỗ (VF 3 Trắng)');
  assert.equal(res.summary.onOrderCount, 6, '3 VF 3 + 2 VF 6 Eco + 1 VF 7 Plus từ công nợ đang về');
  assert.equal(res.summary.totalAll, 9);
  assert.equal(res.summary.excludedCount, 1, 'Bỏ qua 1 xe DELIVERED');
  assert.equal(res.summary.receivableCount, 2);
  assert.equal(res.summary.totalOutstandingVnd, 980000000);

  const vf3 = res.byModel.find((m) => m.model === 'VF 3');
  assert.ok(vf3);
  assert.equal(vf3.inStock, 1);
  assert.equal(vf3.reserved, 1);
  assert.equal(vf3.onOrder, 3);
  assert.equal(vf3.total, 5);

  assert.match(res.zaloMessage, /Tổng xe đang quản lý: 9 xe/);
  assert.match(res.zaloMessage, /VF 3: 5 xe/);
  assert.match(res.zaloMessage, /S42001-VO-2612-001/);
  assert.match(res.tsvText, /TỔNG CỘNG\t2\t6\t1\t9/);

  const sheets = buildVehicleStockExcelSheets(res);
  assert.equal(sheets.length, 4);
  assert.equal(sheets[0].name, 'TongHop_DongXe');
});

test('scanVehicleStock runs strictly GET-only discovery and paginates sales inventory, orders, and receivable-reconciliations', async () => {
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
    const notFound = () => ({
      ok: false,
      status: 404,
      headers: { get: () => 'application/json' },
      json: async () => ({ statusCode: 404 }),
      text: async () => '{"statusCode":404}',
    });

    if (u.includes('/sales/receivable-reconciliations')) {
      return okJson({
        data: [
          {
            id: 'rec-1',
            reconciliationNumber: 'RR-2026-01',
            vin: 'RLLV6000000000011',
            vehicleModelName: 'VF 6',
            exteriorColorName: 'Xanh',
            status: 'IN_TRANSIT',
            receivableAmount: 650000000,
            remainingAmount: 650000000,
          },
        ],
        total: 1,
        page: 1,
        limit: 50,
      });
    }
    if (u.includes('/sales/vehicle-inventory')) {
      return okJson({
        data: [
          {
            id: 'inv-1',
            vin: 'RLLV3000000000022',
            vehicleModelName: 'VF 3',
            exteriorColorName: 'Đỏ',
            status: 'IN_STOCK',
          },
        ],
        total: 1,
        page: 1,
        limit: 50,
      });
    }
    if (u.includes('/sales/vehicle-orders')) {
      return okJson({
        data: [
          {
            id: 'ord-1',
            orderNumber: 'VO-2026-99',
            vehicleModelName: 'VF 5',
            orderQuantity: 4,
            status: 'ORDERED',
            expectedDeliveryDate: '2026-12-28',
          },
        ],
        total: 1,
        page: 1,
        limit: 50,
      });
    }
    return notFound();
  };

  const res = await scanVehicleStock({
    config: CONFIG,
    fetchFn: mockFetch,
    now: new Date('2026-12-19T10:00:00'),
  });

  assert.ok(methods.length > 0);
  assert.ok(methods.every((m) => m === 'GET'), 'Mọi request quét Kho xe mới phải 100% chỉ đọc GET');
  assert.equal(res.discovery.winningReceivableEndpoint, 'sales/receivable-reconciliations');
  assert.equal(res.discovery.winningInventoryEndpoint, 'sales/vehicle-inventory');
  assert.equal(res.discovery.winningOrderEndpoint, 'sales/vehicle-orders');
  assert.ok(res.analysis);
  assert.equal(res.analysis.summary.inStockCount, 1);
  assert.equal(res.analysis.summary.onOrderCount, 5);
  assert.equal(res.analysis.summary.totalAll, 6);
  assert.equal(res.analysis.summary.receivableCount, 1);
  assert.ok(Array.isArray(res.discovery.diagnosticJson.observedOtherHosts));
  assert.equal(typeof res.discovery.diagnosticJson.observedQueryKeys, 'object');
});

test('collectObservedSalesApiPaths captures non-prefixed Sales endpoints, alternate VinFast hosts, and query KEYS only (no PII values)', () => {
  vehResetObservedApiCacheForTest();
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
              name: 'https://dealer-portal-api.vinfast.com/api/receivable-reconciliations?companyCode=VFVN&customerPhone=0909123456&page=1',
            },
            {
              name: 'https://dealer-portal-api.vinfast.com/api/car-showroom-units/11111111-2222-3333-4444-555555555555?dealerCode=S42001&status=AVAILABLE',
            },
            {
              name: 'https://dealer-portal-api.vinfast.com/api/dealer-allocations?page=1&limit=20',
            },
            {
              name: 'https://dealer-portal-api.vinfast.com/api/work-orders?page=1',
            },
            {
              name: 'https://sales-api.vinfast.com/v1/vehicles/stock?secret=DO_NOT_LEAK',
            },
            {
              name: 'https://dealer-portal.vinfast.com/static/main.js',
            },
          ];
        },
      },
    });

    const obs = collectObservedSalesApiPaths('https://dealer-portal-api.vinfast.com/api/');
    assert.ok(obs.receivableCandidates.includes('receivable-reconciliations'));
    assert.ok(obs.vehicleInventoryCandidates.includes('car-showroom-units'));
    assert.ok(obs.vehicleOrderCandidates.includes('dealer-allocations'));
    assert.ok(obs.observedOtherHosts.includes('https://sales-api.vinfast.com/v1/vehicles/stock'));
    assert.deepEqual(obs.observedQueryKeys['receivable-reconciliations'], ['companyCode', 'customerPhone', 'page']);
    // Đảm bảo tuyệt đối KHÔNG lọt giá trị query (SĐT / secret) vào chẩn đoán
    const serialized = JSON.stringify(obs);
    assert.ok(!serialized.includes('0909123456'));
    assert.ok(!serialized.includes('DO_NOT_LEAK'));
    assert.ok(!serialized.includes('11111111-2222-3333-4444-555555555555'));
    assert.deepEqual(obs.observedSafeParams['receivable-reconciliations'], { companyCode: 'VFVN' });
  } finally {
    vehResetObservedApiCacheForTest();
    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      writable: true,
      value: origPerf,
    });
  }
});

test('vehIsNonVehiclePayload rejects inventory/adjustments, exports, and spare-parts POs, while Car PO hydration splits models & sums VND', async () => {
  assert.ok(
    vehIsNonVehiclePayload([
      { partSource: 'VF', adjustedBy: { name: 'Kho PT' }, batchStatus: 'NOT_SENT', totalRecords: 5, failedCount: 0 },
    ])
  );
  assert.ok(
    vehIsNonVehiclePayload([
      { dataset: 'PURCHASE_ORDERS', progressPercent: 100, fileSizeBytes: 12345, status: 'READY' },
    ])
  );
  assert.ok(
    vehIsNonVehiclePayload([{ salesOrderType: 'ZVOR', purchaseNumber: 'S42001PO1' }], 'order', {})
  );
  assert.equal(
    vehIsNonVehiclePayload([{ salesOrderType: 'ZCAR', purchaseNumber: 'S42001PO2' }], 'order', { division: '10' }),
    null
  );

  // Kiểm thử hydrate chi tiết đơn đặt xe ô tô nhiều dòng + tính đúng số tiền theo từng dòng xe
  const seenUrls = [];
  const mockFetch = async (url) => {
    const u = String(url);
    seenUrls.push(u);
    const okJson = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (u.includes('/purchase-orders/po-car-1')) {
      return okJson({
        data: {
          id: 'po-car-1',
          purchaseNumber: 'S42001PO-CAR-001',
          status: 'ORDERED',
          expectedDeliveryDate: '2026-12-30',
          items: [
            {
              vehicleModelName: 'VF3',
              exteriorColorName: 'Vàng',
              orderQuantity: 2,
              unitWholesalesPrice: 280000000,
              unitRetailPrice: 299000000,
            },
            {
              vehicleModelName: 'VF5',
              variantName: 'Plus',
              exteriorColorName: 'Trắng',
              orderQuantity: 1,
              totalAmount: 529000000,
            },
          ],
        },
      });
    }
    if (u.includes('/purchase-orders')) {
      return okJson({
        data: [
          {
            id: 'po-car-1',
            purchaseNumber: 'S42001PO-CAR-001',
            salesOrderType: 'ZCAR',
            totalOrderQuantity: 3,
            estimatedWholesalesAmount: 1089000000,
            status: 'ORDERED',
            items: [],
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

  const res = await scanVehicleStock({
    config: CONFIG,
    customOrderEndpoint: 'purchase-orders',
    fetchFn: mockFetch,
    now: new Date('2026-12-26T10:00:00'),
  });

  assert.equal(res.discovery.winningOrderEndpoint, 'purchase-orders');
  assert.ok(seenUrls.some((u) => u.includes('/purchase-orders/po-car-1')), 'Phải gọi GET detail đơn đặt xe để lấy danh sách dòng xe');
  assert.ok(res.discovery.diagnosticJson.orderDetailSampleSchema, 'Phải lưu schema chi tiết đơn (ẩn PII) vào diagnosticJson');
  assert.equal(res.analysis.summary.totalAll, 3);
  assert.equal(res.analysis.summary.modelCount, 2);
  assert.equal(res.analysis.summary.totalValueVnd, 2 * 280000000 + 529000000);
  const vf3 = res.analysis.byModel.find((m) => m.model === 'VF 3');
  assert.equal(vf3.total, 2);
  assert.equal(vf3.totalValueVnd, 560000000);
  assert.equal(vf3.avgUnitPriceVnd, 280000000);
  assert.equal(vehFmtVndShort(1560000000), '1,56 tỷ');
  assert.match(res.analysis.zaloMessage, /Tổng giá trị:/);
});

test('analyzeVehicleStock & scanVehicleStock track monthly invoiced/delivered vehicles without VIN duplication and reject service WO invoices', async () => {
  // Chặn nhầm hóa đơn sửa chữa hậu mãi (có workOrderNumber)
  assert.ok(
    vehIsNonVehiclePayload([{ workOrderNumber: 'S42001-WO-2612-001', totalAmount: 2500000 }], 'sales_invoice')
  );

  const now = new Date('2026-12-29T10:00:00');
  const inventoryItems = [
    // Xe 1: Đã giao trong tháng 12, trùng VIN với hóa đơn bên dưới -> KHÔNG được đếm trùng!
    {
      id: 'inv-sold-1',
      vin: 'RLLV3000000000101',
      vehicleModelName: 'VF3',
      exteriorColorName: 'Vàng',
      status: 'DELIVERED',
      actualDeliveryDate: '2026-12-29T08:30:00',
    },
    // Xe 2: Đã bán tháng 11 -> KHÔNG tính vào tháng 12
    {
      id: 'inv-sold-prev',
      vin: 'RLLV5000000000102',
      vehicleModelName: 'VF5',
      status: 'DELIVERED',
      actualDeliveryDate: '2026-11-20T10:00:00',
      retailPrice: 529000000,
    },
  ];

  const salesInvoiceItems = [
    {
      id: 'si-1',
      invoiceNumber: 'HD-2026-1201',
      vin: 'RLLV3000000000101',
      vehicleModelName: 'VF3',
      exteriorColorName: 'Vàng',
      status: 'INVOICED',
      invoiceDate: '2026-12-28T15:00:00',
      salesConsultantName: 'Trần Minh Phúc',
      totalAmount: 299000000,
    },
    {
      id: 'si-2',
      invoiceNumber: 'HD-2026-1202',
      vin: 'RLLV6000000000103',
      vehicleModelName: 'VF6',
      variantName: 'Plus',
      exteriorColorName: 'Trắng',
      status: 'INVOICED',
      invoiceDate: '2026-12-29T09:15:00',
      salesConsultantName: 'Nguyễn Hoàng Phúc',
      totalAmount: 765000000,
    },
    // Hóa đơn đã hủy -> bỏ qua
    {
      id: 'si-cancel',
      invoiceNumber: 'HD-2026-1203',
      vin: 'RLLV7000000000104',
      vehicleModelName: 'VF7',
      status: 'CANCELLED',
      invoiceDate: '2026-12-15T10:00:00',
      totalAmount: 850000000,
    },
  ];

  const res = analyzeVehicleStock(
    { inventoryItems, orderItems: [], receivableItems: [], salesInvoiceItems },
    CONFIG,
    now,
    { salesMonth: '2026-12' }
  );

  const ms = res.monthlySales;
  assert.equal(ms.monthKey, '2026-12');
  assert.equal(ms.soldTotalCount, 2, '2 xe trong tháng 12 (VF 3 gộp trùng VIN + VF 6 Plus), bỏ xe tháng 11 và hóa đơn hủy');
  assert.equal(ms.invoicedCount, 2);
  assert.equal(ms.deliveredCount, 1);
  assert.equal(ms.soldTodayCount, 2, 'Cả 2 xe đều có giao/xuất HĐ ngày 29/12');
  assert.equal(ms.allMonthsSoldCount, 3, 'Tính cả xe tháng 11 là 3 xe');
  assert.equal(ms.totalRevenueVnd, 299000000 + 765000000);
  assert.equal(ms.byModel.length, 2);
  assert.equal(ms.bySalesStaff.length, 2);
  assert.match(ms.zaloMessage, /Trần Minh Phúc/);
  assert.match(ms.zaloMessage, /Nguyễn Hoàng Phúc/);
  assert.match(ms.tsvText, /TỔNG CỘNG\t2\t1\t2/);

  const sheets = buildVehicleStockExcelSheets(res);
  assert.ok(sheets.some((s) => s.name === 'XuatBan_Thang_DongXe'));
  assert.ok(sheets.some((s) => s.name === 'ChiTiet_XuatBan_Thang'));

  // Kiểm tra chuyển tháng sang 2026-11 không cần gọi lại API
  const prevMonthRes = analyzeVehicleStock(
    { inventoryItems, orderItems: [], receivableItems: [], salesInvoiceItems },
    CONFIG,
    now,
    { salesMonth: '2026-11' }
  );
  assert.equal(prevMonthRes.monthlySales.soldTotalCount, 1);
  assert.equal(prevMonthRes.monthlySales.deliveredCount, 1);
});
