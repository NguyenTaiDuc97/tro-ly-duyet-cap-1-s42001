import test from 'node:test';
import assert from 'node:assert/strict';
import { SEVERITY, VERDICT } from '../src/config.js';
import {
  applyManualMediaDefects,
  collectClaimMedia,
  extractMediaItems,
  fetchMediaBlobSmart,
  parseGeminiInspectionResponse,
  runGeminiImageInspection,
} from '../src/media.js';
import { buildDmsReturnComment, groupMessagesByCvdv } from '../src/report.js';

test('extractMediaItems recursively discovers nested images, videos, and PDFs in DTR & WC', () => {
  const mockDtr = {
    id: 'dtr-1',
    dtcFiles: [{ fileName: 'dtc_vin.png', fileUrl: 'https://cdn.vinfast.com/dtr/dtc_vin.png' }],
    symptomVideos: ['https://cdn.vinfast.com/dtr/tieng_keu.mp4'],
    nested: {
      afterRepairPhotos: [{ name: 'after.jpg', url: 'https://cdn.vinfast.com/dtr/after.jpg', mimeType: 'image/jpeg' }],
    },
  };
  const mockWc = {
    id: 'wc-1',
    attachments: [{ fileName: 'quyet_toan.pdf', fileUrl: 'https://cdn.vinfast.com/wc/quyet_toan.pdf' }],
  };

  const dtrMedia = extractMediaItems(mockDtr, 'DTR');
  assert.equal(dtrMedia.length, 3);
  assert.equal(dtrMedia.filter((m) => m.kind === 'image').length, 2);
  assert.equal(dtrMedia.filter((m) => m.kind === 'video').length, 1);

  const combined = collectClaimMedia({
    entityType: 'WC',
    record: { techReport: mockDtr, raw: mockWc },
  });
  assert.equal(combined.summary.total, 4);
  assert.equal(combined.summary.images, 2);
  assert.equal(combined.summary.videos, 1);
  assert.equal(combined.summary.pdfs, 1);
  assert.equal(combined.summary.bySource.DTR, 3);
  assert.equal(combined.summary.bySource.WC, 1);
});

test('applyManualMediaDefects syncs ticked photo defects straight into DMS Comment and Zalo CVDV message', () => {
  const baseEval = {
    entityType: 'WT',
    code: 'S42001-WT-26-12-0001',
    workOrderNumber: 'WO-001',
    licensePlate: '66A-123.45',
    vin: 'RLLV2A00000000001',
    cvdvFullName: 'Lê Hồ Hồng Phúc',
    verdict: VERDICT.NEED_PHOTO,
    findings: [{ ruleId: 'WT-10', severity: SEVERITY.YELLOW, message: 'Cần xem ảnh' }],
  };

  const updated = applyManualMediaDefects(baseEval, {
    defectIds: ['wt_bad_odo_photo', 'wt_missing_3_signatures'],
    customNotes: ['Ảnh nhận diện XDV bị mờ'],
    freeNote: '',
  });

  assert.equal(updated.verdict, VERDICT.NOT_OK);
  const comment = buildDmsReturnComment(updated);
  assert.match(comment, /ODO/);
  assert.match(comment, /3 chữ ký/);
  assert.match(comment, /Ảnh nhận diện XDV bị mờ/);

  const zalo = groupMessagesByCvdv([updated]);
  assert.equal(zalo.length, 1);
  assert.equal(zalo[0].cvdvFullName, 'Lê Hồ Hồng Phúc');
  assert.match(zalo[0].zaloMessage, /Lê Hồ Hồng Phúc/);
  assert.match(zalo[0].zaloMessage, /3 chữ ký/);
});

test('parseGeminiInspectionResponse strictly enforces YELLOW advisory-only warnings', () => {
  const mockApiResp = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: '```json\n{"summary":"Thấy ảnh đồng hồ hiển thị Trip A 125km thay vì ODO và biên bản mới có 2 chữ ký.","odoReadFromPhoto":"Trip A 125","isTripInsteadOfOdo":true,"signaturesCount":2,"warnings":[{"ruleId":"WT-05","issue":"Ảnh chụp Trip A không phải ODO","suggestedFix":"Chụp lại ảnh ODO rõ nét"}]}\n```',
            },
          ],
        },
      },
    ],
  };

  const parsed = parseGeminiInspectionResponse(mockApiResp);
  assert.equal(parsed.advisoryOnly, true);
  assert.equal(parsed.isTripInsteadOfOdo, true);
  assert.equal(parsed.signaturesCount, 2);
  assert.equal(parsed.warnings.length, 1);
  assert.equal(parsed.warnings[0].severity, SEVERITY.YELLOW);
});

test('runGeminiImageInspection sends selected images to Gemini via x-goog-api-key header (supports AQ. keys) and returns advisory warnings', async () => {
  let calledUrl = '';
  let calledHeaders = null;
  const mockFetch = async (url, opts) => {
    calledUrl = url;
    calledHeaders = opts?.headers || {};
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'Đã đọc 1 ảnh DTC trên DTR.',
                    odoReadFromPhoto: null,
                    isTripInsteadOfOdo: false,
                    dtcPhotoHasVinAndDate: false,
                    signaturesCount: null,
                    warnings: [
                      {
                        ruleId: 'WC-07',
                        issue: 'Ảnh DTC không thấy rõ VIN và ngày giờ',
                        suggestedFix: 'Bổ sung ảnh DTC thấy đủ VIN và ngày giờ.',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const res = await runGeminiImageInspection({
    apiKey: 'AQ.TEST_AUTH_KEY_123',
    model: 'gemini-3.5-flash-lite',
    evalResult: { entityType: 'WC', code: 'WC-1', licensePlate: '66A-999.99', vin: 'RLLV1', record: {} },
    imageItems: [{ kind: 'image', source: 'DTR', section: 'dtcFiles', name: 'dtc.png', url: 'https://cdn.vf/dtc.png' }],
    fetchFn: mockFetch,
    imageToBase64Fn: async () => ({ mimeType: 'image/jpeg', data: 'AAAA' }),
  });

  assert.ok(calledUrl.includes('generativelanguage.googleapis.com'));
  assert.ok(!calledUrl.includes('?key='), 'Không được lộ API key trên URL query string');
  assert.equal(calledHeaders['x-goog-api-key'], 'AQ.TEST_AUTH_KEY_123');
  assert.equal(res.inspectedCount, 1);
  assert.equal(res.advisoryOnly, true);
  assert.equal(res.dtcPhotoHasVinAndDate, false);
  assert.equal(res.warnings[0].severity, SEVERITY.YELLOW);
});

test('extractMediaItems reads real VinFast DMS WT documents[] (sourceUrl, docType, fileId)', () => {
  const realWtShape = {
    id: 'wt-1',
    wtCode: 'S42001-WT-26-12-0001',
    documents: [
      {
        id: 'd1',
        fileId: 'f1',
        docType: 'odoImages',
        fileName: 'odo.jpg',
        mimeType: 'image/jpeg',
        sourceUrl: 'https://cdn.vinfast.com/wt/odo.jpg',
      },
      {
        id: 'd2',
        fileId: 'f2',
        docType: 'handoverReportImages',
        fileName: 'bbgn.jpg',
        mimeType: 'image/jpeg',
        sourceUrl: null,
      },
      {
        id: 'd3',
        fileId: 'f3',
        docType: 'rescueSceneImages',
        fileName: 'cuu_ho.mp4',
        mimeType: 'video/mp4',
        sourceUrl: 'https://cdn.vinfast.com/wt/cuu_ho.mp4',
      },
    ],
  };

  const items = extractMediaItems(realWtShape, 'WT');
  assert.equal(items.length, 3);
  assert.equal(items[0].docType, 'odoImages');
  assert.match(items[0].section, /Ảnh ODO/);
  assert.equal(items[1].fileId, 'f2');
  assert.equal(items[1].url, '');
  assert.equal(items[2].kind, 'video');
});

test('extractMediaItems reads real DTR files (fileId + relative/null fileUrl) and Gemini accepts hydrated PDF DTC reports', async () => {
  const realDtrShape = {
    id: 'dtr-1',
    files: {
      dtcFiles: [
        {
          id: 'item-1',
          fieldCode: 'dtcFiles',
          fileUrl: null,
          fileName: 'dtc_report.pdf',
          mimeType: 'application/pdf',
          fileId: 'fid-dtc-1',
        },
      ],
      finalResultFiles: [
        {
          id: 'item-2',
          fieldCode: 'finalResultFiles',
          fileUrl: '/files/fid-vid-2',
          fileName: 'final.mp4',
          mimeType: 'video/mp4',
          fileId: 'fid-vid-2',
        },
      ],
      odoImageFiles: [
        {
          id: 'item-3',
          fieldCode: 'odoImageFiles',
          fileUrl: null,
          fileName: 'odo.jpg',
          mimeType: 'image/jpeg',
          fileId: 'fid-odo-3',
        },
      ],
    },
  };

  const items = extractMediaItems(realDtrShape, 'DTR');
  assert.equal(items.length, 3);
  assert.equal(items[0].kind, 'pdf');
  assert.equal(items[0].fileId, 'fid-dtc-1');
  assert.equal(items[0].rawFileUrlShape, 'null');
  assert.match(items[1].section, /kết quả sau sửa chữa/i);
  assert.equal(items[1].rawFileUrl, '/files/fid-vid-2');
  assert.equal(items[1].rawFileUrlShape, 'relative:/files/fid-vid-2');

  // Simulate runtime blob hydration for both PDF DTC and ODO image
  items[0].resolvedBlobUrl = 'blob:https://dealer-portal.vinfast.com/dtc-pdf';
  items[2].resolvedBlobUrl = 'blob:https://dealer-portal.vinfast.com/odo-jpg';

  const fetchedUrls = [];
  const res = await runGeminiImageInspection({
    apiKey: 'AQ.TEST_DTR',
    model: 'gemini-3.5-flash-lite',
    evalResult: { entityType: 'WC', code: 'WC-S42001-26-12-04-18-0002', licensePlate: '66H03297', vin: 'RLLV1', record: {} },
    imageItems: [items[0], items[2]],
    imageToBase64Fn: async (u) => {
      fetchedUrls.push(u);
      return { mimeType: u.includes('pdf') ? 'application/pdf' : 'image/jpeg', data: 'AAAA' };
    },
    fetchFn: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'Đã đọc báo cáo DTC PDF và ảnh ODO DTR.',
                    odoReadFromPhoto: '12500',
                    isTripInsteadOfOdo: false,
                    dtcPhotoHasVinAndDate: true,
                    signaturesCount: null,
                    warnings: [],
                  }),
                },
              ],
            },
          },
        ],
      }),
    }),
  });

  assert.equal(res.inspectedCount, 2);
  assert.deepEqual(fetchedUrls, [
    'blob:https://dealer-portal.vinfast.com/dtc-pdf',
    'blob:https://dealer-portal.vinfast.com/odo-jpg',
  ]);
  assert.equal(res.dtcPhotoHasVinAndDate, true);
});

test('fetchMediaBlobSmart uses credentials: omit on external S3 URLs and falls back to GM_xmlhttpRequest when CORS blocks fetch', async () => {
  const origFetch = globalThis.fetch;
  const origGm = globalThis.GM_xmlhttpRequest;
  let fetchCredentialsSeen = null;
  let gmCalled = false;

  try {
    globalThis.fetch = async (_url, opts) => {
      fetchCredentialsSeen = opts?.credentials;
      throw new TypeError('CORS blocked');
    };
    globalThis.GM_xmlhttpRequest = (cfg) => {
      gmCalled = true;
      assert.equal(cfg.method, 'GET');
      assert.equal(cfg.anonymous, true);
      cfg.onload({
        status: 200,
        responseHeaders: 'content-type: image/jpeg\r\n',
        response: new Blob(['fake-jpg-bytes'], { type: 'image/jpeg' }),
      });
    };

    const blob = await fetchMediaBlobSmart('https://vf-storage.s3.ap-southeast-1.amazonaws.com/dtr/odo.jpg?X-Amz-Signature=abc');
    assert.equal(fetchCredentialsSeen, 'omit');
    assert.equal(gmCalled, true);
    assert.ok(blob.size > 0);
  } finally {
    globalThis.fetch = origFetch;
    if (origGm === undefined) delete globalThis.GM_xmlhttpRequest;
    else globalThis.GM_xmlhttpRequest = origGm;
  }
});


