/**
 * Module quản lý Ảnh/Video trong WC, DTR (Báo cáo kỹ thuật) & WT:
 * 1. Quét sâu (recursive) toàn bộ ảnh/video/PDF trong WC, WT và DTR (giữ nguyên tên ô/mục gốc).
 * 2. Danh sách Quick-Tick lỗi ảnh/video phổ biến -> tự động cộng thẳng vào Comment DMS & tin nhắn Zalo.
 * 3. Tùy chọn "AI soi ảnh (Gemini API)" bằng API key người dùng tự nhập (lưu localStorage).
 *    Theo mục 8: kết quả AI CHỈ mang tính 🟡 gợi ý, tuyệt đối không tự kết luận ĐỦ.
 */

import { SEVERITY, VERDICT } from './config.js';

const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)(\?|$)/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|avi|m4v|3gp)(\?|$)/i;
const PDF_EXT_RE = /\.pdf(\?|$)/i;
const URL_RE = /^https?:\/\//i;

export const QUICK_PHOTO_DEFECTS = Object.freeze({
  WC: [
    {
      id: 'wc_missing_dtc_photo',
      ruleId: 'WC-07',
      label: 'Thiếu / mờ báo cáo DTC tại thời điểm lỗi (trước xóa lỗi, có VIN & ngày giờ)',
      fixText: 'Bổ sung file/ảnh đọc lỗi DTC lúc chưa xóa lỗi (nhớ thấy rõ số VIN với ngày giờ) giúp a nha.',
    },
    {
      id: 'wc_blurry_defect_media',
      ruleId: 'WC-07',
      label: 'Ảnh/video hiện tượng lỗi mờ hoặc không thấy đồng thời thông tin xe',
      fixText: 'Chụp/quay lại hiện tượng lỗi cho rõ nét, thấy được biển số hoặc VIN xe giúp a nha.',
    },
    {
      id: 'wc_missing_settlement_sign',
      ruleId: 'WC-07',
      label: 'Quyết toán thiếu chữ ký khách hàng hoặc đại lý',
      fixText: 'Quyết toán còn thiếu chữ ký khách hàng/đại lý, bổ sung ký đủ rồi up lại nha.',
    },
    {
      id: 'wc_missing_dtr_after_photo',
      ruleId: 'WC-08',
      label: 'DTR thiếu ảnh hạng mục sau thay thế / ảnh phiên bản phần mềm sau cập nhật',
      fixText: 'Bổ sung thêm ảnh sau khi thay thế hoặc ảnh phiên bản phần mềm sau cập nhật lên DTR giúp a nha.',
    },
    {
      id: 'wc_bad_odo_photo',
      ruleId: 'WC-10',
      label: 'Ảnh ODO mờ / chụp nhầm Trip A-B / không khớp WO',
      fixText: 'Chụp lại ảnh ODO cho rõ nha (lưu ý đúng ODO chứ không phải Trip A/B, khớp với số trên WO).',
    },
  ],
  WT: [
    {
      id: 'wt_bad_odo_photo',
      ruleId: 'WT-05',
      label: 'Ảnh ODO không đạt (mờ / chụp Trip A-B / sai số ODO)',
      fixText: 'Chụp lại ảnh ODO cho rõ nha (đúng số ODO chứ không phải Trip A/B, khớp WO với biên bản).',
    },
    {
      id: 'wt_missing_3_signatures',
      ruleId: 'WT-11',
      label: 'Biên bản giao nhận thiếu đủ 3 chữ ký (KH – XDV – ĐV cứu hộ)',
      fixText: 'Biên bản giao nhận chưa đủ 3 chữ ký (khách hàng, XDV với cứu hộ), bổ sung đủ rồi up lại nha.',
    },
    {
      id: 'wt_missing_rsa_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh sự vụ RSA (giờ tạo, mã RSA, xe, vị trí)',
      fixText: 'Bổ sung ảnh sự vụ trên app RSA thấy rõ giờ tạo, mã RSA, thông tin xe với vị trí nha.',
    },
    {
      id: 'wt_missing_gmaps_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh tuyến km Google Maps ngắn nhất',
      fixText: 'Chụp bổ sung ảnh đo km tuyến ngắn nhất trên Google Maps về xưởng giúp a nha.',
    },
    {
      id: 'wt_missing_defect_media',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh/video hiện trạng lỗi thấy đồng thời xe và lỗi',
      fixText: 'Bổ sung ảnh/video hiện trạng lỗi thấy được thông tin xe với lỗi giúp a nha.',
    },
    {
      id: 'wt_missing_towing_arrival_photo',
      ruleId: 'WT-10',
      label: 'Thiếu ảnh xe trên xe cứu hộ hoặc ảnh về tới xưởng thấy nhận diện XDV',
      fixText: 'Bổ sung ảnh xe nằm trên xe cứu hộ với ảnh xe về tới xưởng thấy bảng hiệu xưởng mình nha.',
    },
    {
      id: 'wt_missing_extra_cost_proof',
      ruleId: 'WT-09',
      label: 'Thiếu ảnh chứng minh chi phí phát sinh (cẩu, kéo hầm, con lăn...)',
      fixText: 'Bổ sung ảnh chứng minh chi phí phát sinh (cẩu/kéo/con lăn thấy rõ xe) giúp a nha.',
    },
    {
      id: 'wt_missing_delay_proof',
      ruleId: 'WT-06',
      label: 'Khách hẹn lùi giờ nhưng thiếu bằng chứng khách đồng ý (tin nhắn / ghi âm)',
      fixText: 'Khách hẹn lùi giờ thì chụp tin nhắn hoặc file ghi âm khách đồng ý up lên nha, không có thì bỏ hết phụ phí ra.',
    },
    {
      id: 'wt_missing_vehicle_reg',
      ruleId: 'WT-10',
      label: 'Thiếu giấy tờ xe / ảnh đăng ký xe (bắt buộc với xe GSM, biển vàng)',
      fixText: 'Bổ sung ảnh giấy tờ/đăng ký xe nha (xe GSM với biển vàng bắt buộc phải có đăng ký xe).',
    },
  ],
});

export const WT_DOC_TYPE_LABELS = Object.freeze({
  vehicleRegistrationImages: '(1) Giấy tờ / Đăng ký xe',
  rsaIncidentImages: '(2) Ảnh sự vụ RSA',
  googleMapsImages: '(3) Ảnh km Google Maps',
  odoImages: '(4) Ảnh ODO',
  faultConditionImages: '(5) Ảnh/video hiện trạng lỗi',
  rescueSceneImages: '(6) Ảnh/video thực hiện cứu hộ',
  vehicleAtWorkshopImages: '(7) Ảnh xe về tới xưởng (nhận diện XDV)',
  handoverReportImages: '(8) Biên bản giao nhận',
  additionalCostImages: '(9) Ảnh công việc phát sinh chi phí',
});

export const DTR_SECTION_LABELS = Object.freeze({
  odoImageFiles: 'Ảnh ODO (DTR)',
  newPartSerialNumberFiles: 'Ảnh QR / Serial phụ tùng mới (DTR)',
  oldPartSerialNumberFiles: 'Ảnh QR / Serial phụ tùng cũ (DTR)',
  oldPartSoftwareDamageFiles: 'Ảnh hư hỏng / Phần mềm cũ (DTR)',
  newPartSoftwareFiles: 'Ảnh sau thay thế / Phần mềm mới (DTR)',
  dtcFiles: 'Báo cáo chẩn đoán DTC (DTR)',
  diagnosticFiles: 'File chẩn đoán / DTC (DTR)',
  vinImageFiles: 'Ảnh số VIN / Biển số (DTR)',
  symptomFiles: 'Ảnh / Video hiện tượng lỗi (DTR)',
  videoFiles: 'Video hiện tượng lỗi (DTR)',
  afterRepairFiles: 'Ảnh sau sửa chữa (DTR)',
  finalResultFiles: 'Ảnh / Video kết quả sau sửa chữa (DTR)',
  reusablePartImageFiles: 'Ảnh phụ tùng tái sử dụng (DTR)',
  vehicleRegistrationFiles: 'Ảnh giấy tờ / Đăng ký xe (DTR)',
  accidentOrFloodFiles: 'Ảnh xác minh không tai nạn / ngập nước (DTR)',
  damageDetailFiles: 'Ảnh chi tiết hư hỏng (DTR)',
  damageOverviewFiles: 'Ảnh / Video tổng quan hư hỏng (DTR)',
  settlementFiles: 'Quyết toán / Biên bản (DTR)',
});

export function detectMediaKind(url, mimeType = '', name = '') {
  const mime = String(mimeType || '').toLowerCase();
  const target = `${name || ''} ${url || ''}`;
  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(target)) return 'image';
  if (mime.startsWith('video/') || VIDEO_EXT_RE.test(target)) return 'video';
  if (mime.includes('pdf') || PDF_EXT_RE.test(target)) return 'pdf';
  return 'file';
}

function formatSectionLabel(rawCategory, pathKey) {
  const cat = String(rawCategory || '').trim();
  if (cat && WT_DOC_TYPE_LABELS[cat]) return WT_DOC_TYPE_LABELS[cat];
  if (cat && DTR_SECTION_LABELS[cat]) return DTR_SECTION_LABELS[cat];

  const path = String(pathKey || '').trim();
  const lastSeg = path.split('.').pop();
  if (lastSeg && DTR_SECTION_LABELS[lastSeg]) return DTR_SECTION_LABELS[lastSeg];
  if (lastSeg && WT_DOC_TYPE_LABELS[lastSeg]) return WT_DOC_TYPE_LABELS[lastSeg];

  return cat || path || 'Đính kèm chung';
}

function describeRawFileUrlShape(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val !== 'string') return typeof val;
  const s = val.trim();
  if (!s) return 'empty';
  if (/^https?:\/\//i.test(s)) return 'http';
  if (s.startsWith('/')) {
    const segs = s.split('/').filter(Boolean).slice(0, 3).join('/');
    return `relative:/${segs}`;
  }
  const segs = s.split('/').filter(Boolean).slice(0, 2).join('/');
  return `path:${segs}`;
}

/**
 * Quét đệ quy toàn bộ ảnh/video/file trong 1 object JSON (WC, WT hoặc DTR).
 * Ưu tiên URL đã ký (presignedUrl / signedUrl / previewUrl / url / downloadUrl) trước sourceUrl gốc.
 */
export function extractMediaItems(rawObject, sourceLabel = 'WC', maxDepth = 6) {
  if (!rawObject || typeof rawObject !== 'object') return [];

  const found = [];
  const seenKeys = new Set();

  function addItem({
    url,
    rawFileUrl = '',
    rawFileUrlShape = 'none',
    fallbackUrls = [],
    fileId,
    recordItemId = null,
    sourceRepairMediaFileId = null,
    name,
    category,
    mimeType,
    section,
    rawKeys = [],
  }) {
    const cleanUrl = String(url || '').trim();
    const cleanFileId = String(fileId || '').trim();
    const cleanRawFileUrl = String(rawFileUrl || '').trim();
    if (!cleanUrl && !cleanFileId && !cleanRawFileUrl) return;

    const dedupeKey = cleanUrl || (cleanFileId ? `fileId:${cleanFileId}` : `raw:${cleanRawFileUrl}`);
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const fileName = String(
      name || (cleanUrl ? cleanUrl.split('/').pop().split('?')[0] : '') || cleanFileId || 'file'
    ).trim();
    const kind = detectMediaKind(cleanUrl || cleanRawFileUrl, mimeType, fileName);

    found.push({
      id: `${sourceLabel}_${found.length + 1}`,
      source: sourceLabel,
      docType: String(category || '').trim(),
      section: formatSectionLabel(category, section),
      rawSection: String(section || ''),
      name: fileName,
      fileId: cleanFileId || null,
      recordItemId: recordItemId || null,
      sourceRepairMediaFileId: sourceRepairMediaFileId || null,
      mimeType: String(mimeType || ''),
      kind,
      url: cleanUrl,
      rawFileUrl: cleanRawFileUrl,
      rawFileUrlShape,
      fallbackUrls: Array.from(new Set(fallbackUrls.filter((u) => u && u !== cleanUrl))),
      rawKeys,
    });
  }

  function walk(node, pathKey, depth) {
    if (!node || depth > maxDepth) return;

    if (typeof node === 'string') {
      if (
        URL_RE.test(node) &&
        (IMAGE_EXT_RE.test(node) ||
          VIDEO_EXT_RE.test(node) ||
          PDF_EXT_RE.test(node) ||
          /(file|image|video|photo|media|attach|doc|upload|source|s3|cdn|storage)/i.test(pathKey))
      ) {
        addItem({ url: node, section: pathKey });
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el, pathKey, depth + 1);
      }
      return;
    }

    if (typeof node === 'object') {
      // Ưu tiên URL có chữ ký / preview trước sourceUrl thô (tránh S3 403)
      const urlFields = [
        node.presignedUrl,
        node.signedUrl,
        node.previewUrl,
        node.viewUrl,
        node.downloadUrl,
        node.thumbnailUrl,
        node.fileUrl,
        node.documentUrl,
        node.url,
        node.mediaUrl,
        node.imageUrl,
        node.videoUrl,
        node.src,
        node.link,
        node.sourceUrl,
        typeof node.filePath === 'string' && URL_RE.test(node.filePath) ? node.filePath : null,
      ].filter((u) => typeof u === 'string' && URL_RE.test(u.trim()));

      const rawRelativeCandidate = [node.fileUrl, node.url, node.filePath, node.path, node.sourceUrl].find(
        (u) => typeof u === 'string' && u.trim() && !URL_RE.test(u.trim())
      );

      const candidateUrl = urlFields[0] || '';
      const candidateFileId = node.fileId || ((node.docType || node.fileName || node.mimeType) && node.id ? node.id : null);
      const hasFileMeta = Boolean(
        candidateUrl ||
          rawRelativeCandidate ||
          (candidateFileId && (node.fileName || node.mimeType || node.docType || node.fieldCode))
      );

      if (hasFileMeta) {
        addItem({
          url: candidateUrl,
          rawFileUrl: rawRelativeCandidate || '',
          rawFileUrlShape: 'fileUrl' in node ? describeRawFileUrlShape(node.fileUrl) : 'none',
          fallbackUrls: urlFields.slice(1),
          fileId: candidateFileId,
          recordItemId: node.id || null,
          sourceRepairMediaFileId: node.sourceRepairMediaFileId || null,
          name: node.fileName || node.originalName || node.name || node.title || '',
          category: node.docType || node.fieldCode || node.category || node.documentType || node.attachmentType || node.groupName || node.fieldName || node.type || '',
          mimeType: node.mimeType || node.contentType || node.fileType || '',
          section: pathKey,
          rawKeys: Object.keys(node),
        });
        // Đã thu thập đối tượng file này rồi, không cần duyệt lặp các URL con bên trong nó
        return;
      }

      for (const [k, v] of Object.entries(node)) {
        if (!v || typeof v === 'number' || typeof v === 'boolean') continue;
        if (k === 'approvalHistory' || k === 'approvalDetails' || k === 'partLineItems' || k === 'workOrderLineItems') continue;
        const nextPath = pathKey ? `${pathKey}.${k}` : k;
        walk(v, nextPath, depth + 1);
      }
    }
  }

  walk(rawObject, '', 0);
  return found;
}

/**
 * Gom toàn bộ media của 1 đề xuất (WC + DTR hoặc WT) và thống kê số lượng ảnh/video/PDF.
 */
export function collectClaimMedia(evalResult) {
  if (!evalResult) return { items: [], summary: { total: 0, images: 0, videos: 0, pdfs: 0, bySource: {} } };

  const items = [];
  const seen = new Set();
  const pushUnique = (list) => {
    for (const it of list) {
      const k = it.url || (it.fileId ? `fileId:${it.fileId}` : it.id);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(it);
    }
  };

  if (evalResult.entityType === 'WC') {
    if (evalResult.record?.techReport) {
      pushUnique(extractMediaItems(evalResult.record.techReport, 'DTR'));
    }
    if (evalResult.record?.raw) {
      pushUnique(extractMediaItems(evalResult.record.raw, 'WC'));
    }
  } else {
    if (evalResult.record?.raw) {
      pushUnique(extractMediaItems(evalResult.record.raw, 'WT'));
    }
  }

  const bySource = {};
  let images = 0;
  let videos = 0;
  let pdfs = 0;
  for (const it of items) {
    bySource[it.source] = (bySource[it.source] || 0) + 1;
    if (it.kind === 'image') images += 1;
    else if (it.kind === 'video') videos += 1;
    else if (it.kind === 'pdf') pdfs += 1;
  }

  return {
    items,
    summary: {
      total: items.length,
      images,
      videos,
      pdfs,
      bySource,
    },
  };
}

/**
 * Cộng các lỗi ảnh/video người duyệt đã tick tay (hoặc chọn từ gợi ý AI) vào kết quả đánh giá
 * để tự động cập nhật Kết luận, Comment trả về DMS và Tin nhắn Zalo cho CVDV.
 */
export function applyManualMediaDefects(evalResult, manualState = {}) {
  if (!evalResult) return evalResult;

  const defectIds = Array.isArray(manualState.defectIds) ? manualState.defectIds : [];
  const customNotes = Array.isArray(manualState.customNotes) ? manualState.customNotes.filter(Boolean) : [];
  const freeNote = String(manualState.freeNote || '').trim();

  // Loại bỏ các finding manual cũ trước khi gắn lại để tránh nhân đôi
  const baseFindings = (evalResult.findings || []).filter((f) => !f.isManualMedia);
  const catalog = QUICK_PHOTO_DEFECTS[evalResult.entityType] || [];
  const addedFindings = [];

  for (const id of defectIds) {
    const def = catalog.find((c) => c.id === id);
    if (!def) continue;
    addedFindings.push({
      ruleId: def.ruleId,
      severity: SEVERITY.RED,
      message: `[Kiểm tra ảnh/DTR] ${def.label}`,
      action: def.fixText,
      commentItem: def.fixText,
      isManualMedia: true,
    });
  }

  for (const note of customNotes) {
    addedFindings.push({
      ruleId: evalResult.entityType === 'WC' ? 'WC-07' : 'WT-10',
      severity: SEVERITY.RED,
      message: `[Kiểm tra ảnh/DTR] ${note}`,
      action: note,
      commentItem: note,
      isManualMedia: true,
    });
  }

  if (freeNote) {
    addedFindings.push({
      ruleId: evalResult.entityType === 'WC' ? 'WC-07' : 'WT-10',
      severity: SEVERITY.RED,
      message: `[Ghi chú duyệt ảnh] ${freeNote}`,
      action: freeNote,
      commentItem: freeNote,
      isManualMedia: true,
    });
  }

  const findings = [...baseFindings, ...addedFindings];
  const hasRed = findings.some((f) => f.severity === SEVERITY.RED);
  const hasYellow = findings.some((f) => f.severity === SEVERITY.YELLOW);
  const verdict = hasRed ? VERDICT.NOT_OK : hasYellow ? VERDICT.NEED_PHOTO : VERDICT.OK;

  return {
    ...evalResult,
    findings,
    verdict,
  };
}

/**
 * Tạo prompt chuẩn yêu cầu Gemini soi ảnh WC/DTR hoặc WT và trả JSON có cấu trúc.
 * Kết quả AI chỉ là gợi ý cảnh báo 🟡, tuyệt đối không tự kết luận ĐỦ.
 */
export function buildGeminiInspectionPrompt(evalResult, inspectedImages = []) {
  const rec = evalResult.record || {};
  const odoExpected = rec.odoWo ?? rec.odoWc ?? rec.odoWt ?? 'Chưa rõ';
  const listDesc = inspectedImages.map((img, i) => `Ảnh ${i + 1}: [${img.source} / ${img.section}] ${img.name}`).join('\n');

  const memoryHints = Array.isArray(evalResult.tier2Reminders) && evalResult.tier2Reminders.length > 0
    ? `\nBÀI HỌC CẤP 2 S42001 ĐÃ GHI NHỚ (đặc biệt soi kỹ các lỗi này để không bị trả về cấp 2 lần nữa):\n${evalResult.tier2Reminders
        .slice(0, 5)
        .map((m, i) => `- (${i + 1}) ${m.title}: ${m.reminderText}`)
        .join('\n')}`
    : '';

  if (evalResult.entityType === 'WT') {
    return `Bạn là chuyên viên bảo hành VinFast hỗ trợ kiểm tra nhanh ảnh đính kèm Đề xuất cứu hộ (WT) cho XDV S42001.
Thông tin đối chiếu:
- Mã WT: ${evalResult.code} | Biển số: ${evalResult.licensePlate} | VIN: ${evalResult.vin}
- ODO trên WO/WT: ${odoExpected} km | Km DMS khai: ${rec.kmDms ?? 'Chưa rõ'} km | Mã RSA: ${rec.rsaCode || 'Chưa rõ'}
Danh sách ảnh gửi kèm:
${listDesc}${memoryHints}

Hãy kiểm tra kỹ các ảnh và CHỈ trả về JSON hợp lệ (không thêm văn bản ngoài JSON) theo đúng cấu trúc:
{
  "summary": "Tóm tắt ngắn gọn các ảnh nhìn thấy (1-2 câu tiếng Việt)",
  "odoReadFromPhoto": "Số ODO đọc được hoặc null nếu không thấy ảnh ODO",
  "isTripInsteadOfOdo": false,
  "signaturesCount": null,
  "warnings": [
    {
      "ruleId": "WT-05|WT-10|WT-11|WT-09|WT-06|MEM-C2",
      "issue": "Mô tả ngắn vấn đề nghi ngờ thấy trong ảnh",
      "suggestedFix": "Câu hướng dẫn sửa ngắn gọn để nhắc CVDV"
    }
  ]
}
Ưu tiên soi: (1) Ảnh ODO có bị mờ hay chụp nhầm Trip A/B không, số ODO có khớp ${odoExpected} không; (2) Biên bản giao nhận có đủ 3 chữ ký (KH - XDV - ĐV cứu hộ) không; (3) Ảnh sự vụ RSA / ảnh Google Maps / ảnh xe nằm trên xe cứu hộ / ảnh nhận diện XDV có thiếu hay mờ không. Không tự kết luận ĐỦ.`;
  }

  return `Bạn là chuyên viên bảo hành VinFast hỗ trợ kiểm tra nhanh ảnh/PDF đính kèm Đề xuất bảo hành (WC) & Báo cáo kỹ thuật (DTR) cho XDV S42001.
Thông tin đối chiếu:
- Mã WC: ${evalResult.code} | Biển số: ${evalResult.licensePlate} | VIN: ${evalResult.vin}
- Loại hình: ${rec.claimType || 'Chưa rõ'} | ODO trên WO/WC: ${odoExpected} km
Danh sách file gửi kèm:
${listDesc}${memoryHints}

Hãy kiểm tra kỹ các ảnh/PDF và CHỈ trả về JSON hợp lệ (không thêm văn bản ngoài JSON) theo đúng cấu trúc:
{
  "summary": "Tóm tắt ngắn gọn các ảnh/PDF nhìn thấy trong WC/DTR (1-2 câu tiếng Việt)",
  "odoReadFromPhoto": "Số ODO đọc được hoặc null nếu không thấy",
  "isTripInsteadOfOdo": false,
  "dtcPhotoHasVinAndDate": null,
  "signaturesCount": null,
  "warnings": [
    {
      "ruleId": "WC-07|WC-08|WC-10|MEM-C2",
      "issue": "Mô tả ngắn vấn đề nghi ngờ thấy trong ảnh/DTR",
      "suggestedFix": "Câu hướng dẫn sửa ngắn gọn để nhắc CVDV"
    }
  ]
}
Ưu tiên soi: (1) File/ảnh báo cáo DTC có thấy rõ mã lỗi, VIN và ngày giờ không; (2) Ảnh ODO có mờ hay chụp Trip A/B không; (3) Quyết toán có đủ chữ ký khách hàng và đại lý không; (4) Ảnh hiện tượng có mờ hoặc thiếu thông tin xe không. Không tự kết luận ĐỦ.`;
}

/**
 * Parse phản hồi JSON từ Gemini API, luôn gắn nhãn 🟡 AI gợi ý (không tự kết luận ĐỦ).
 */
export function parseGeminiInspectionResponse(apiResponse) {
  const rawText =
    apiResponse?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('\n')
      .trim() || '';

  if (!rawText) {
    throw new Error('Gemini không trả về nội dung phân tích.');
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } else {
      throw new Error('Không đọc được JSON từ phản hồi AI.');
    }
  }

  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings
        .filter((w) => w && (w.issue || w.suggestedFix))
        .map((w) => ({
          ruleId: String(w.ruleId || 'AI-CHECK'),
          severity: SEVERITY.YELLOW, // Bắt buộc luôn là 🟡 gợi ý theo mục 8
          issue: String(w.issue || '').trim(),
          suggestedFix: String(w.suggestedFix || w.issue || '').trim(),
        }))
    : [];

  return {
    advisoryOnly: true,
    severityLabel: '🟡 Gợi ý AI – người duyệt xác nhận (không tự kết luận ĐỦ)',
    summary: String(parsed.summary || '').trim(),
    odoReadFromPhoto: parsed.odoReadFromPhoto ?? null,
    isTripInsteadOfOdo: Boolean(parsed.isTripInsteadOfOdo),
    dtcPhotoHasVinAndDate: parsed.dtcPhotoHasVinAndDate ?? null,
    signaturesCount: parsed.signaturesCount ?? null,
    warnings,
  };
}

function getGmXhrFn() {
  if (typeof GM_xmlhttpRequest === 'function') return GM_xmlhttpRequest;
  if (typeof globalThis.GM_xmlhttpRequest === 'function') return globalThis.GM_xmlhttpRequest;
  if (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function') return GM.xmlHttpRequest.bind(GM);
  if (typeof globalThis.GM !== 'undefined' && typeof globalThis.GM.xmlHttpRequest === 'function') {
    return globalThis.GM.xmlHttpRequest.bind(globalThis.GM);
  }
  return null;
}

function parseContentTypeFromHeaders(rawHeaders = '') {
  const m = String(rawHeaders || '').match(/^content-type:\s*([^\r\n;]+)/im);
  return m ? m[1].trim().toLowerCase() : '';
}

function fetchBlobViaGmXhr(url, isVinfast = false) {
  const gmXhr = getGmXhrFn();
  if (!gmXhr) return Promise.reject(new Error('Không có GM_xmlhttpRequest'));
  return new Promise((resolve, reject) => {
    try {
      gmXhr({
        method: 'GET',
        url,
        responseType: 'blob',
        anonymous: !isVinfast,
        timeout: 25000,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 300 && resp.response) {
            const ct = parseContentTypeFromHeaders(resp.responseHeaders);
            if (resp.response instanceof Blob) {
              resolve(resp.response);
            } else {
              resolve(new Blob([resp.response], { type: ct || 'application/octet-stream' }));
            }
          } else {
            reject(new Error(`GM_XHR HTTP ${resp.status || 'ERR'}`));
          }
        },
        onerror: () => reject(new Error('GM_XHR network error')),
        ontimeout: () => reject(new Error('GM_XHR timeout')),
      });
    } catch (err) {
      reject(err);
    }
  });
}

function isVinfastHost(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'vinfast.com' || h.endsWith('.vinfast.com');
  } catch (_) {
    return false;
  }
}

/**
 * Đọc dữ liệu Blob từ URL ảnh/PDF DMS hoặc kho lưu trữ S3/CDN (CHỈ ĐỌC GET).
 * 1. blob: URL -> fetch nội bộ.
 * 2. S3/CDN ngoài vinfast.com -> thử fetch(credentials: 'omit') trước (tránh lỗi CORS wildcard + credentials).
 * 3. Nếu trình duyệt vẫn chặn CORS -> tự động dùng GM_xmlhttpRequest (hỗ trợ cả Stay iOS và Tampermonkey).
 */
export async function fetchMediaBlobSmart(url) {
  const strUrl = String(url || '').trim();
  if (!strUrl) throw new Error('URL rỗng');

  if (strUrl.startsWith('blob:')) {
    const res = await fetch(strUrl, { method: 'GET' });
    if (!res.ok) throw new Error(`Blob HTTP ${res.status}`);
    return res.blob();
  }

  const vinfast = isVinfastHost(strUrl);
  const fetchModes = vinfast ? ['include', 'omit'] : ['omit'];
  let lastErr = null;

  for (const cred of fetchModes) {
    try {
      const res = await fetch(strUrl, { method: 'GET', credentials: cred });
      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 0) return blob;
        lastErr = new Error('EMPTY_BLOB');
      } else {
        lastErr = new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      lastErr = err;
    }
  }

  // Fallback qua GM_xmlhttpRequest khi kho ảnh S3/CDN chặn CORS của Safari/Chrome
  if (getGmXhrFn()) {
    try {
      const blob = await fetchBlobViaGmXhr(strUrl, vinfast);
      if (blob && blob.size > 0) return blob;
    } catch (gmErr) {
      lastErr = gmErr;
    }
  }

  throw lastErr || new Error('Không đọc được dữ liệu file');
}

/**
 * Chuyển 1 URL ảnh hoặc PDF DMS (bao gồm blob: URL và S3 signed URL) sang base64 trong bộ nhớ trình duyệt (không tải xuống máy).
 */
export async function fetchImageAsBase64InBrowser(url, maxDim = 1280) {
  const blob = await fetchMediaBlobSmart(url);
  const isPdf = (blob.type || '').toLowerCase().includes('pdf') || /\.pdf(\?|$)/i.test(String(url || ''));

  if (!isPdf && typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      return { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] };
    } catch (_) {
      // Fallback sang FileReader nếu browser không hỗ trợ bitmap định dạng này
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const parts = dataUrl.split(',');
      resolve({ mimeType: blob.type || (isPdf ? 'application/pdf' : 'image/jpeg'), data: parts[1] || '' });
    };
    reader.onerror = () => reject(new Error('Không chuyển được file sang base64'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Gọi Gemini API để soi tối đa 6 ảnh/PDF (kể cả báo cáo DTC PDF trên DTR) được chọn của 1 đề xuất WC/DTR hoặc WT.
 */
export async function runGeminiImageInspection({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  evalResult,
  imageItems,
  maxImages = 6,
  fetchFn = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null,
  imageToBase64Fn = fetchImageAsBase64InBrowser,
}) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('Chưa nhập Gemini API Key. Hãy nhập key của anh ở tab ⚙️ Cấu hình.');
  }
  if (!fetchFn) {
    throw new Error('Thiếu hàm fetch() để gọi Gemini API.');
  }

  const inspectable = (imageItems || [])
    .filter((it) => (it.kind === 'image' || it.kind === 'pdf') && Boolean(it.resolvedBlobUrl || it.resolvedUrl || it.url))
    .slice(0, maxImages);
  if (inspectable.length === 0) {
    throw new Error('Không có ảnh hoặc PDF nào tải được dữ liệu để AI phân tích.');
  }

  const encodedParts = [];
  const loadedItems = [];
  const skipped = [];

  for (const img of inspectable) {
    const targetUrl = img.resolvedBlobUrl || img.resolvedUrl || img.url;
    try {
      const b64 = await imageToBase64Fn(targetUrl);
      if (b64 && b64.data) {
        encodedParts.push({ inline_data: { mime_type: b64.mimeType, data: b64.data } });
        loadedItems.push(img);
      }
    } catch (err) {
      skipped.push({ name: img.name, reason: err.message });
    }
  }

  if (loadedItems.length === 0) {
    const detail = skipped[0]?.reason ? ` (${skipped[0].reason})` : '';
    throw new Error(`Trình duyệt không đọc được dữ liệu ảnh từ DMS${detail}. Hãy cập nhật Userscript v1.3.6 (bật quyền GM_xmlhttpRequest trong Stay) hoặc xem trực tiếp trên lưới ảnh.`);
  }

  const promptText = buildGeminiInspectionPrompt(evalResult, loadedItems);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  // Truyền key qua header x-goog-api-key theo chuẩn mới của Google AI Studio (hỗ trợ cả key AQ. mới và AIza cũ)
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: promptText }, ...encodedParts],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API lỗi HTTP ${response.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`);
  }

  const data = await response.json();
  const parsed = parseGeminiInspectionResponse(data);
  return {
    ...parsed,
    inspectedCount: loadedItems.length,
    skipped,
  };
}
