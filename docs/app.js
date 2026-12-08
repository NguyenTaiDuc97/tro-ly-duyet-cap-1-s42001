(function () {
  'use strict';

  const STORAGE_KEY = 's42001_duyet_cap_1_config_v1';
  const GMAPS_DEST = 'VinFast Huy Tiến Dũng - Sa Đéc, 48 QL80, Sa Đéc';

  let baseRules = null;
  let lastParsedStep0 = null;

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  async function copyText(text, okMsg = 'Đã copy!') {
    if (!text || text === '--') {
      showToast('Chưa có nội dung để copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(okMsg);
    }
  }

  function formatVnd(n) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return '--';
    return `${Math.round(Number(n)).toLocaleString('vi-VN')}đ`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadLocalOverrides() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveLocalOverrides(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (_) {
      return false;
    }
  }

  // ===== TABS (Desktop + Mobile Bottom Nav) =====
  function switchTab(target) {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === target));
    document.querySelectorAll('.mobile-bnav-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === target));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function initTabs() {
    document.querySelectorAll('.tab-btn, .mobile-bnav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        if (target) switchTab(target);
      });
    });
  }

  // ===== STEP 0: COPY CONSOLE SNIPPET & INSPECT JSON =====
  function flattenSchema(schema, prefix = '', out = []) {
    if (!schema || typeof schema !== 'object') return out;
    if (schema.properties) {
      for (const [key, node] of Object.entries(schema.properties)) {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        const typeStr = Array.isArray(node.type) ? node.type.join(' | ') : (node.type || 'unknown');
        const extra = node.enumSamples
          ? `Enum: ${node.enumSamples.slice(0, 6).join(', ')}`
          : node.format
          ? `Mẫu: ${Array.isArray(node.format) ? node.format.join(', ') : node.format}`
          : node.arrayLength
          ? `Mảng [${node.arrayLength.min}..${node.arrayLength.max}]`
          : '';
        out.push({ key: fullKey, type: typeStr, extra });
        if (node.properties) {
          flattenSchema(node, fullKey, out);
        } else if (node.items && node.items.properties) {
          flattenSchema(node.items, `${fullKey}[]`, out);
        }
      }
    }
    return out;
  }

  function renderSchemaSection(title, schema) {
    const rows = flattenSchema(schema);
    if (rows.length === 0) {
      return `<div class="muted" style="margin-bottom:12px;"><strong>${escapeHtml(title)}:</strong> Không có dữ liệu schema.</div>`;
    }
    return `
      <div style="margin-bottom:16px;">
        <h3 style="margin:0 0 8px;font-size:14px;">${escapeHtml(title)} (${rows.length} trường)</h3>
        <div class="table-wrap" style="max-height:280px;overflow:auto;">
          <table>
            <thead><tr><th>Key JSON</th><th>Kiểu dữ liệu</th><th>Enum / Khuôn dạng</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) =>
                    `<tr><td><code>${escapeHtml(r.key)}</code></td><td><code>${escapeHtml(r.type)}</code></td><td>${escapeHtml(r.extra)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function buildMappingMarkdown(report) {
    const lines = ['# Kết quả khám phá trường DMS (Bước 0 – S42001)', ''];
    const addBlock = (title, schema) => {
      lines.push(`## ${title}`);
      lines.push('| Key JSON | Kiểu | Enum / Mẫu |');
      lines.push('|---|---|---|');
      for (const r of flattenSchema(schema)) {
        lines.push(`| \`${r.key}\` | \`${r.type}\` | ${r.extra || ''} |`);
      }
      lines.push('');
    };
    if (report.wc?.detailSchema) addBlock('WC Detail (warranty/claims/{id})', report.wc.detailSchema);
    if (report.wt?.detailSchema) addBlock('WT Detail (warranty/towings/{id})', report.wt.detailSchema);
    if (report.linked?.workOrder?.schema) addBlock('WO Detail', report.linked.workOrder.schema);
    if (report.linked?.asset?.schema) addBlock('Asset', report.linked.asset.schema);
    if (report.linked?.claimSubmission?.detailSchema) addBlock('WCS Detail', report.linked.claimSubmission.detailSchema);
    return lines.join('\n');
  }

  function renderStep0Analysis(report) {
    lastParsedStep0 = report;
    const out = $('step0-analysis-output');
    $('btn-copy-mapping-md').disabled = false;

    const wcCount = report.wc?.listMeta?.scannedCount ?? 0;
    const wtCount = report.wt?.listMeta?.scannedCount ?? 0;
    const errCount = (report.errors || []).length;

    const wcEnums = report.wc?.listMeta?.distinctEnums || {};
    const wtEnums = report.wt?.listMeta?.distinctEnums || {};

    const renderEnums = (label, obj) => {
      const entries = Object.entries(obj);
      if (entries.length === 0) return '';
      return `
        <div style="margin-bottom:12px;">
          <strong style="font-size:13px;">${escapeHtml(label)}:</strong>
          <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
            ${entries
              .map(
                ([k, vals]) =>
                  `<div><code>${escapeHtml(k)}</code>: ${vals.map((v) => `<span class="pill pill-wc" style="margin-right:4px;">${escapeHtml(v)}</span>`).join('')}</div>`
              )
              .join('')}
          </div>
        </div>
      `;
    };

    out.innerHTML = `
      <div class="kpi-strip">
        <div class="kpi-item"><div class="kpi-label">WC đã quét</div><div class="kpi-value">${wcCount}</div></div>
        <div class="kpi-item"><div class="kpi-label">WT đã quét</div><div class="kpi-value">${wtCount}</div></div>
        <div class="kpi-item"><div class="kpi-label">Cảnh báo / Lỗi API</div><div class="kpi-value">${errCount}</div></div>
      </div>
      ${renderEnums('Enum trạng thái / loại hình WC phát hiện', wcEnums)}
      ${renderEnums('Enum trạng thái / loại hình WT phát hiện', wtEnums)}
      ${renderSchemaSection('WC Detail (warranty/claims/{id})', report.wc?.detailSchema)}
      ${renderSchemaSection('WT Detail (warranty/towings/{id})', report.wt?.detailSchema)}
      ${renderSchemaSection('Work Order liên kết', report.linked?.workOrder?.schema)}
      ${renderSchemaSection('Asset liên kết', report.linked?.asset?.schema)}
      ${renderSchemaSection('Bảng kê WCS', report.linked?.claimSubmission?.detailSchema)}
    `;
  }

  function initStep0() {
    $('btn-copy-snippet').addEventListener('click', async () => {
      try {
        const res = await fetch('./step0-console-snippet.js');
        if (!res.ok) throw new Error('Không tải được snippet');
        const text = await res.text();
        await copyText(text, 'Đã copy lệnh F12 Console! Dán vào Console trên tab DMS.');
      } catch (err) {
        showToast('Lỗi tải snippet: ' + err.message);
      }
    });

    $('btn-parse-step0').addEventListener('click', () => {
      const raw = $('step0-json-input').value.trim();
      if (!raw) {
        showToast('Hãy dán JSON từ dumpSample() trước.');
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        renderStep0Analysis(parsed);
        showToast('Phân tích schema Bước 0 thành công!');
      } catch (err) {
        showToast('JSON không hợp lệ: ' + err.message);
      }
    });

    $('step0-file-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        $('step0-json-input').value = String(reader.result || '');
        $('btn-parse-step0').click();
      };
      reader.readAsText(file);
    });

    $('btn-copy-mapping-md').addEventListener('click', () => {
      if (!lastParsedStep0) return;
      copyText(buildMappingMarkdown(lastParsedStep0), 'Đã copy bảng Mapping Markdown!');
    });
  }

  // ===== WT CALCULATOR (RULES WT-01..WT-12) =====
  function calcAllowedArrivalMinutes(km) {
    if (!Number.isFinite(km) || km <= 0) return 60;
    if (km <= 30) return 60;
    const extraBlocks = Math.ceil((km - 30) / 10);
    return 60 + extraBlocks * 10;
  }

  function buildGmapsUrl(origin) {
    const cleanOrigin = encodeURIComponent((origin || '').trim() || 'Sa Đéc, Đồng Tháp');
    const cleanDest = encodeURIComponent(GMAPS_DEST);
    return `https://www.google.com/maps/dir/${cleanOrigin}/${cleanDest}/?hl=vi`;
  }

  function evaluateWt() {
    const wtCode = $('wt-code').value.trim() || '[Mã WT]';
    const cvdv = $('wt-cvdv').value.trim() || '[Họ tên đầy đủ CVDV]';
    const rsa = $('wt-rsa').value.trim();
    const vehicleType = $('wt-vehicle-type').value;
    const cause = $('wt-cause').value;
    const origin = $('wt-origin').value.trim();

    $('btn-open-gmaps').href = buildGmapsUrl(origin);

    const kmGmaps = parseFloat($('wt-km-gmaps').value);
    const kmDms = parseFloat($('wt-km-dms').value);
    const arrivalMin = parseFloat($('wt-arrival-min').value);
    const a1 = parseFloat($('wt-a1').value);
    const slotVal = $('wt-time-slot').value;
    const reqD = slotVal.startsWith('2') ? 2 : parseFloat(slotVal);
    const reqE = parseFloat($('wt-dispatch').value);

    const pull = Math.max(0, parseFloat($('wt-pull').value) || 0);
    const crane = Math.max(0, parseFloat($('wt-crane').value) || 0);
    const rollers = Math.max(0, parseInt($('wt-rollers').value, 10) || 0);
    const toll = Math.max(0, parseFloat($('wt-toll').value) || 0);
    const proposed = parseFloat($('wt-proposed').value);

    const hasDelayProof = $('wt-customer-delay-proof').checked;
    const hasBatteryFee = $('wt-has-battery-fee').checked;
    const missingNearestNote = $('wt-not-nearest-missing-note').checked;
    const odoInvalid = $('wt-odo-invalid').checked;
    const missingSignatures = $('wt-missing-signatures').checked;

    const checklistBoxes = document.querySelectorAll('.wt-photo-chk');
    const uncheckedPhotos = [];
    checklistBoxes.forEach((chk) => {
      if (!chk.checked) uncheckedPhotos.push(chk.getAttribute('data-label'));
    });

    const issues = [];
    const comments = [];

    // WT-01: RSA 12 ký tự
    if (rsa && rsa.length !== 12) {
      issues.push({ sev: 'red', code: 'WT-01', msg: `Mã RSA "${rsa}" dài ${rsa.length} ký tự (chuẩn là 12 ký tự).`, fix: 'Kiểm tra lại mã RSA đúng với VIN/biển số.' });
      comments.push(`Kiểm tra lại mã RSA "${rsa}" (chuẩn 12 ký tự, khớp VIN/biển số).`);
    }

    // WT-04: GSM / biển vàng
    if (vehicleType === 'gsm_yellow' && (cause === 'out_of_battery' || cause === 'jumpstart_12v')) {
      issues.push({ sev: 'red', code: 'WT-04', msg: 'Xe GSM / biển vàng doanh nghiệp KHÔNG được miễn phí kích bình 12V hoặc kéo xe hết pin.', fix: 'Không duyệt miễn phí theo phạm vi bảo hành.' });
      comments.push('Xe GSM / biển vàng doanh nghiệp không thuộc diện miễn phí kéo hết pin / kích bình 12V (WT-04).');
    }

    // WT-03
    if (missingNearestNote) {
      issues.push({ sev: 'red', code: 'WT-03', msg: 'Kéo về XDV không phải gần nhất nhưng thiếu ghi chú "+ĐL gần nhất x km".', fix: 'Bổ sung "+ĐL gần nhất x km" vào ô Nguyên nhân cứu hộ.' });
      comments.push('Bổ sung "+ĐL gần nhất x km" vào ô Nguyên nhân cứu hộ (WT-03).');
    }

    // WT-05
    if (odoInvalid) {
      issues.push({ sev: 'red', code: 'WT-05', msg: 'Ảnh ODO không đạt (mờ / chụp Trip A-B / sai số ODO).', fix: 'Bổ sung ảnh ODO rõ nét, đúng số ODO khớp WO/biên bản.' });
      comments.push('Bổ sung lại ảnh ODO rõ nét, đúng ODO (không chụp Trip A/B) khớp WO/biên bản.');
    }

    // WT-02: Km ±2%
    let effectiveKm = Number.isFinite(kmGmaps) ? kmGmaps : kmDms;
    let kmDiffText = '--';
    if (Number.isFinite(kmGmaps) && kmGmaps > 0 && Number.isFinite(kmDms)) {
      const diffPct = ((kmDms - kmGmaps) / kmGmaps) * 100;
      kmDiffText = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%`;
      if (diffPct > 2) {
        const roundedB = Math.round(kmGmaps);
        issues.push({
          sev: 'red',
          code: 'WT-02',
          msg: `Km khai DMS (${kmDms} km) cao hơn Google Maps (${kmGmaps} km) là +${diffPct.toFixed(1)}% (vượt ±2%).`,
          fix: `Sửa km tính phí B = ${roundedB} km theo tuyến ngắn nhất Google Maps (không chấp nhận lý do đường sửa/đi vòng).`,
        });
        comments.push(`Km Google Maps ${kmGmaps} km, WT khai ${kmDms} km → sửa B = ${roundedB}, tính lại CPCH.`);
      } else if (diffPct < -2) {
        issues.push({
          sev: 'yellow',
          code: 'WT-02',
          msg: `Km DMS (${kmDms} km) thấp hơn Google Maps (${kmGmaps} km) ${diffPct.toFixed(1)}%.`,
          fix: 'Cảnh báo nhẹ (không chặn – cấp 2 vẫn duyệt theo km thực tế, đối chiếu lại biên bản).',
        });
      } else {
        issues.push({ sev: 'green', code: 'WT-02', msg: `Km hợp lệ: DMS ${kmDms} km vs Google Maps ${kmGmaps} km (lệch ${diffPct.toFixed(1)}% trong ngưỡng ±2%).` });
      }
    }

    // WT-06: Thời gian tiếp cận
    let allowedMin = null;
    let arrivalPassed = true;
    if (Number.isFinite(effectiveKm) && effectiveKm > 0) {
      allowedMin = calcAllowedArrivalMinutes(effectiveKm);
      $('wt-kpi-allowed-min').textContent = `${allowedMin} phút`;
      if (Number.isFinite(arrivalMin)) {
        if (arrivalMin > allowedMin && !hasDelayProof) {
          arrivalPassed = false;
          issues.push({
            sev: 'red',
            code: 'WT-06',
            msg: `CHV tới nơi sau ${arrivalMin} phút > ${allowedMin} phút cho phép (quãng ${effectiveKm} km) và không có bằng chứng khách đồng ý lùi giờ.`,
            fix: 'Bỏ toàn bộ phụ phí: ép D = 1 (bỏ cao điểm/đêm/lễ) và E = 1 (bỏ điều phối 15%).',
          });
          if (reqD > 1 || reqE > 1) {
            comments.push(`CHV tới nơi sau ${arrivalMin} phút > ${allowedMin} phút cho phép → bỏ toàn bộ phụ phí (D = 1, E = 1).`);
          }
        } else {
          issues.push({
            sev: 'green',
            code: 'WT-06',
            msg: arrivalMin <= allowedMin
              ? `Đạt thời gian tiếp cận (${arrivalMin}/${allowedMin} phút).`
              : `Khách hẹn lùi giờ có bằng chứng (${arrivalMin} phút vs ${allowedMin} phút).`,
          });
        }
      }
    } else {
      $('wt-kpi-allowed-min').textContent = '--';
    }

    // WT-07 & WT-08: Công thức CPCH
    if (pull > 1000000) {
      issues.push({ sev: 'red', code: 'WT-07', msg: `Phí kéo xe ${formatVnd(pull)} vượt trần 1.000.000đ.`, fix: 'Điều chỉnh phí kéo xe ≤ 1.000.000đ.' });
      comments.push('Phí kéo xe vượt mức trần 1.000.000đ → điều chỉnh đúng định mức.');
    }
    if (crane > 3000000) {
      issues.push({ sev: 'red', code: 'WT-07', msg: `Phí cẩu xe ${formatVnd(crane)} vượt trần 3.000.000đ.`, fix: 'Điều chỉnh phí cẩu ≤ 3.000.000đ.' });
      comments.push('Phí cẩu vượt mức trần 3.000.000đ → điều chỉnh đúng định mức.');
    }
    if (hasBatteryFee) {
      issues.push({ sev: 'red', code: 'WT-09', msg: 'Có khoản chi phí câu bình (không thuộc danh mục được phép, rất dễ bị cấp 2 từ chối).', fix: 'Loại bỏ chi phí câu bình khỏi đề xuất.' });
      comments.push('Loại bỏ chi phí câu bình (bị cấp 2 từ chối theo WT-09).');
    }
    if (missingSignatures) {
      issues.push({ sev: 'red', code: 'WT-11', msg: 'Biên bản giao nhận chưa đủ 3 chữ ký (KH – XDV – ĐV cứu hộ).', fix: 'Bổ sung đủ 3 chữ ký trên biên bản giao nhận.' });
      comments.push('Bổ sung biên bản giao nhận có đủ 3 chữ ký (khách hàng – XDV – đơn vị cứu hộ).');
    }

    const effD = arrivalPassed ? reqD : 1;
    const effE = arrivalPassed ? reqE : 1;
    let cpch = null;
    let cpchNote = '--';

    if (Number.isFinite(effectiveKm) && effectiveKm > 0) {
      const B = Math.round(effectiveKm);
      const extraKm = Math.max(0, B - 10);
      if (extraKm > 0 && !Number.isFinite(a1)) {
        issues.push({
          sev: 'yellow',
          code: 'WT-07',
          msg: `Quãng đường B = ${B} km (> 10 km) nhưng chưa nhập đơn giá A1 nên chưa tự tính được CPCH.`,
          fix: 'Nhập đơn giá A1 (đ/km từ km thứ 11) ở ô bên trái hoặc tab Cấu hình.',
        });
      } else {
        const A = 850000;
        const extraCost = extraKm > 0 ? extraKm * a1 : 0;
        const rollerCost = rollers * 100000;
        const C = pull + crane + rollerCost + toll;
        cpch = Math.round((A + extraCost + C) * effD * effE);

        const parts = ['850k (10km đầu)'];
        if (extraKm > 0) parts.push(`${Math.round(extraCost / 1000)}k (${extraKm}km vượt × ${Math.round(a1 / 1000)}k)`);
        if (toll > 0) parts.push(`${Math.round(toll / 1000)}k (vé chưa VAT)`);
        if (pull > 0) parts.push(`${Math.round(pull / 1000)}k (kéo xe)`);
        if (crane > 0) parts.push(`${Math.round(crane / 1000)}k (cẩu xe)`);
        if (rollers > 0) parts.push(`${Math.round(rollerCost / 1000)}k (${rollers} con lăn)`);
        let formulaStr = `CPCH = ${parts.join(' + ')}`;
        if (effD > 1 || effE > 1) {
          formulaStr = `CPCH = (${parts.join(' + ')})`;
          if (effD > 1) formulaStr += ` × ${effD}`;
          if (effE > 1) formulaStr += ` × ${effE}`;
        }
        cpchNote = `${formulaStr} = ${formatVnd(cpch)} (trước VAT 8%)`;

        if (Number.isFinite(proposed) && Math.abs(proposed - cpch) > 1000) {
          issues.push({
            sev: 'red',
            code: 'WT-07',
            msg: `Số tiền đề xuất (${formatVnd(proposed)}) lệch quá 1.000đ so với số tính đúng (${formatVnd(cpch)}).`,
            fix: `Điều chỉnh tổng CPCH trước VAT về đúng ${formatVnd(cpch)} và cập nhật ghi chú CPCH.`,
          });
          comments.push(`Tính lại CPCH đúng = ${formatVnd(cpch)} (trước VAT), hiện đề xuất ${formatVnd(proposed)}.`);
        }
      }
    }

    // WT-10: Checklist ảnh
    if (uncheckedPhotos.length > 0) {
      issues.push({
        sev: 'yellow',
        code: 'WT-10',
        msg: `Còn ${uncheckedPhotos.length}/9 mục ảnh/video chưa xác nhận tick đủ.`,
        fix: `Kiểm tra ảnh: ${uncheckedPhotos.slice(0, 3).join('; ')}${uncheckedPhotos.length > 3 ? '...' : ''}.`,
      });
    }

    $('wt-kpi-km-diff').textContent = kmDiffText;
    $('wt-kpi-cpch').textContent = cpch !== null ? formatVnd(cpch) : 'Cần nhập A1';
    $('wt-cpch-note').textContent = cpchNote;

    const hasRed = issues.some((i) => i.sev === 'red');
    const hasYellow = issues.some((i) => i.sev === 'yellow');
    const banner = $('wt-verdict-banner');
    banner.className = 'status-banner ' + (hasRed ? 'status-danger' : hasYellow ? 'status-warn' : 'status-ok');
    banner.textContent = hasRed ? 'CHƯA ĐỦ – Cần trả về chỉnh sửa' : hasYellow ? 'CẦN XEM ẢNH / KIỂM TRA THÊM' : 'ĐỦ ĐIỀU KIỆN DUYỆT CẤP 1';

    $('wt-issues-list').innerHTML = issues
      .map(
        (i) => `
        <li class="issue-item sev-${i.sev}">
          <div class="issue-head">[${escapeHtml(i.code)}] ${escapeHtml(i.msg)}</div>
          ${i.fix ? `<div>→ ${escapeHtml(i.fix)}</div>` : ''}
        </li>`
      )
      .join('');

    const commentText =
      comments.length > 0
        ? comments.map((c, idx) => `${idx + 1}. ${c}`).join(' ')
        : 'Đề xuất đạt các điều kiện tính toán; kiểm tra chất lượng ảnh trước khi duyệt.';
    $('wt-comment-out').textContent = commentText;

    const zaloText =
      comments.length > 0
        ? `Anh/chị ${cvdv} ơi, đề xuất cứu hộ ${wtCode} cần chỉnh sửa trước khi duyệt cấp 1:\n` +
          comments.map((c, idx) => `- ${idx + 1}. ${c}`).join('\n')
        : `Anh/chị ${cvdv} ơi, đề xuất ${wtCode} hiện đã đạt phần tính toán (lưu ý kiểm tra đủ 9 mục ảnh/video trước khi chốt).`;
    $('wt-zalo-out').textContent = zaloText;
  }

  function initWtChecker() {
    const checklistEl = $('wt-photo-checklist');
    const items = (baseRules && baseRules.wt && baseRules.wt.requiredAttachmentChecklist) || [];
    checklistEl.innerHTML = items
      .map(
        (it) => `
        <label class="checkbox-row">
          <input type="checkbox" class="wt-photo-chk" data-label="${escapeHtml(it.label)}" />
          <span><strong>(${it.id})</strong> ${escapeHtml(it.label)}</span>
        </label>`
      )
      .join('');

    const panel = $('panel-wt');
    panel.addEventListener('input', evaluateWt);
    panel.addEventListener('change', evaluateWt);

    $('btn-copy-wt-cpch-note').addEventListener('click', () => copyText($('wt-cpch-note').textContent, 'Đã copy ghi chú CPCH!'));
    $('btn-copy-wt-comment').addEventListener('click', () => copyText($('wt-comment-out').textContent, 'Đã copy Comment trả về!'));
    $('btn-copy-wt-zalo').addEventListener('click', () => copyText($('wt-zalo-out').textContent, 'Đã copy tin nhắn Zalo!'));

    evaluateWt();
  }

  // ===== WC CHECKER (RULES WC-01..WC-15) =====
  function evaluateWc() {
    const wcCode = $('wc-code').value.trim() || '[Mã WC]';
    const cvdv = $('wc-cvdv').value.trim() || '[Họ tên đầy đủ CVDV]';
    const amount = parseFloat($('wc-amount').value);
    const wcType = $('wc-type').value;
    const submitMode = $('wc-submit-mode').value;
    const baseDateStr = $('wc-base-date').value;
    const checkDateStr = $('wc-check-date').value;

    const hasFam = $('wc-has-fam').checked;
    const hasDtc = $('wc-has-dtc').checked;
    const dtcAttached = $('wc-dtc-attached').checked;
    const bcktAttached = $('wc-bckt-attached').checked;
    const inWcs = $('wc-in-wcs').checked;
    const recallPart = $('wc-recall-part').checked;

    const threshold = (baseRules && baseRules.wc && baseRules.wc.approvalThresholdVnd) || 5000000;
    const issues = [];
    const comments = [];

    // WC-01: Phân quyền 5 triệu
    if (Number.isFinite(amount)) {
      if (amount >= threshold) {
        $('wc-kpi-auth').textContent = 'Thẩm định – VF duyệt';
        issues.push({
          sev: 'yellow',
          code: 'WC-01',
          msg: `Tổng tiền ${formatVnd(amount)} ≥ ${formatVnd(threshold)} → Đại lý chỉ Thẩm định, VinFast phê duyệt.`,
          fix: 'Xuất kèm bảng đối chiếu: số LSC/WC – CVDV – vấn đề cần đối chiếu.',
        });
      } else {
        $('wc-kpi-auth').textContent = 'GĐDV phê duyệt';
        issues.push({ sev: 'green', code: 'WC-01', msg: `Tổng tiền ${formatVnd(amount)} < ${formatVnd(threshold)} → GĐDV đại lý phê duyệt.` });
      }
    } else {
      $('wc-kpi-auth').textContent = '--';
    }

    // WC-02: Thời hạn 7 ngày / 3 ngày
    if (baseDateStr && checkDateStr) {
      const d0 = new Date(baseDateStr + 'T00:00:00');
      const d1 = new Date(checkDateStr + 'T00:00:00');
      const elapsed = Math.floor((d1 - d0) / 86400000);
      const limitDays = submitMode === 'resubmit' ? 3 : 7;
      const remaining = limitDays - elapsed;
      $('wc-kpi-deadline').textContent = `${remaining} ngày`;
      if (remaining < 0) {
        issues.push({
          sev: 'red',
          code: 'WC-02',
          msg: `Đã quá hạn ${Math.abs(remaining)} ngày (giới hạn ${limitDays} ngày).`,
          fix: submitMode === 'resubmit' ? 'Quá 3 ngày nộp lại có nguy cơ bị khóa đề xuất!' : 'Nộp quá 7 ngày từ ngày hoàn thành LSC.',
        });
        comments.push(`Đề xuất quá hạn ${Math.abs(remaining)} ngày (giới hạn ${limitDays} ngày theo WC-02).`);
      } else if (remaining <= 1) {
        issues.push({ sev: 'yellow', code: 'WC-02', msg: `Sắp quá hạn: chỉ còn ${remaining} ngày!`, fix: 'Ưu tiên xử lý và nộp ngay trong ngày.' });
      } else {
        issues.push({ sev: 'green', code: 'WC-02', msg: `Còn ${remaining}/${limitDays} ngày trong hạn.` });
      }
    } else {
      $('wc-kpi-deadline').textContent = '--';
    }

    // WC-03: Sai loại hình chiến dịch
    if (hasFam && wcType !== 'campaign') {
      issues.push({
        sev: 'red',
        code: 'WC-03',
        msg: 'Xe có FAM No / chiến dịch nhưng lại chọn loại hình không phải "Chiến dịch" (bài học càng chữ I).',
        fix: 'Đổi loại hình bảo hành sang Bảo hành chiến dịch và làm BCKT theo bản tin.',
      });
      comments.push('Xe có FAM No / thuộc chiến dịch → đổi sang loại hình Bảo hành chiến dịch và đính kèm BCKT theo bản tin (WC-03).');
    }

    // WC-07: DTC & BCKT
    if (hasDtc && !dtcAttached) {
      issues.push({
        sev: 'red',
        code: 'WC-07',
        msg: 'Hư hỏng có mã DTC nhưng thiếu Báo cáo DTC đọc tại thời điểm lỗi (trước khi xóa lỗi).',
        fix: 'Bổ sung file/ảnh kết quả chẩn đoán DTC tại thời điểm lỗi có đầy đủ VIN và ngày giờ.',
      });
      comments.push('Bổ sung báo cáo chẩn đoán DTC đọc tại thời điểm lỗi (trước khi xóa lỗi), thể hiện rõ VIN và ngày giờ (WC-07).');
    }

    if (!bcktAttached) {
      issues.push({
        sev: 'red',
        code: 'WC-07',
        msg: 'Thiếu Báo cáo kỹ thuật (BCKT) hoặc quyết toán có chữ ký KH + ĐL.',
        fix: 'Bổ sung đầy đủ BCKT và quyết toán có đủ chữ ký.',
      });
      comments.push('Bổ sung Báo cáo kỹ thuật (BCKT) và quyết toán có chữ ký khách hàng + đại lý.');
    }

    // WC-15: Đang nằm trong WCS
    if (inWcs) {
      issues.push({
        sev: 'yellow',
        code: 'WC-15',
        msg: 'WC đang nằm trong bảng kê WCS – nếu bị cấp 2 trả về sẽ làm kẹt xuất bảng kê (bài học WCS-26-11-0001).',
        fix: 'Rà soát thật kỹ toàn bộ hồ sơ trước khi chốt.',
      });
    }

    // WC-13: Phụ tùng thu hồi
    if (recallPart) {
      $('wc-kpi-retention').textContent = 'KHÔNG HỦY (thu hồi)';
      issues.push({
        sev: 'yellow',
        code: 'WC-13',
        msg: 'Có phụ tùng diện thu hồi (pin lithium, túi khí, động cơ, PDU, bộ sạc).',
        fix: 'Nhắc kho lưu giữ nguyên trạng, KHÔNG HỦY, chờ VinFast thu hồi.',
      });
    } else {
      $('wc-kpi-retention').textContent = '60 ngày (12V: 30 ngày)';
    }

    const hasRed = issues.some((i) => i.sev === 'red');
    const hasYellow = issues.some((i) => i.sev === 'yellow');
    const banner = $('wc-verdict-banner');
    banner.className = 'status-banner ' + (hasRed ? 'status-danger' : hasYellow ? 'status-warn' : 'status-ok');
    banner.textContent = hasRed ? 'CHƯA ĐỦ – Cần trả về chỉnh sửa' : hasYellow ? 'CẦN XEM ẢNH / ĐỐI CHIẾU THÊM' : 'ĐỦ ĐIỀU KIỆN DUYỆT CẤP 1';

    $('wc-issues-list').innerHTML = issues
      .map(
        (i) => `
        <li class="issue-item sev-${i.sev}">
          <div class="issue-head">[${escapeHtml(i.code)}] ${escapeHtml(i.msg)}</div>
          ${i.fix ? `<div>→ ${escapeHtml(i.fix)}</div>` : ''}
        </li>`
      )
      .join('');

    const commentText =
      comments.length > 0
        ? comments.map((c, idx) => `${idx + 1}. ${c}`).join(' ')
        : 'Hồ sơ WC đạt các điều kiện cơ bản; đối chiếu thêm STP và ảnh thực tế trước khi duyệt.';
    $('wc-comment-out').textContent = commentText;

    const zaloText =
      comments.length > 0
        ? `Anh/chị ${cvdv} ơi, đề xuất bảo hành ${wcCode} cần bổ sung/chỉnh sửa trước khi duyệt cấp 1:\n` +
          comments.map((c, idx) => `- ${idx + 1}. ${c}`).join('\n')
        : `Anh/chị ${cvdv} ơi, đề xuất ${wcCode} đã đạt các kiểm tra chính.`;
    $('wc-zalo-out').textContent = zaloText;
  }

  function initWcChecker() {
    const today = new Date().toISOString().slice(0, 10);
    $('wc-check-date').value = today;

    const panel = $('panel-wc');
    panel.addEventListener('input', evaluateWc);
    panel.addEventListener('change', evaluateWc);

    $('btn-copy-wc-comment').addEventListener('click', () => copyText($('wc-comment-out').textContent, 'Đã copy Comment WC!'));
    $('btn-copy-wc-zalo').addEventListener('click', () => copyText($('wc-zalo-out').textContent, 'Đã copy tin nhắn Zalo!'));
    evaluateWc();
  }

  // ===== TIER 2 LESSONS =====
  function renderLessons() {
    const typeFilter = $('lessons-filter-type').value;
    const q = $('lessons-search').value.trim().toLowerCase();
    const cases = (baseRules && baseRules.tier2Lessons && baseRules.tier2Lessons.seededCases) || [];

    const filtered = cases.filter((c) => {
      if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
      if (!q) return true;
      const hay = `${c.type} ${c.ruleId} ${c.issue} ${(c.codes || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    $('lessons-tbody').innerHTML =
      filtered
        .map(
          (c) => `
          <tr>
            <td><span class="pill ${c.type === 'WC' ? 'pill-wc' : 'pill-wt'}">${escapeHtml(c.type)}</span></td>
            <td><code>${escapeHtml(c.ruleId)}</code></td>
            <td>${escapeHtml(c.issue)}</td>
            <td><code>${escapeHtml((c.codes || []).join(', '))}</code></td>
          </tr>`
        )
        .join('') || '<tr><td colspan="4" class="muted">Không tìm thấy bài học phù hợp.</td></tr>';

    const kwGroups = (baseRules && baseRules.tier2Lessons && baseRules.tier2Lessons.keywordGroups) || [];
    $('keywords-tbody').innerHTML = kwGroups
      .map(
        (g) => `
        <tr>
          <td><strong>${escapeHtml(g.group)}</strong></td>
          <td>${(g.keywords || []).map((k) => `<code style="margin-right:6px;">${escapeHtml(k)}</code>`).join('')}</td>
          <td><code>${escapeHtml(g.ruleId)}</code></td>
        </tr>`
      )
      .join('');
  }

  // ===== CONFIG TAB =====
  function getMergedConfig() {
    const clone = JSON.parse(JSON.stringify(baseRules || {}));
    const ov = loadLocalOverrides();
    if (clone.wt && clone.wt.pricing) {
      if (ov.extraKmUnitPriceVnd !== undefined && ov.extraKmUnitPriceVnd !== null && ov.extraKmUnitPriceVnd !== '') {
        clone.wt.pricing.extraKmUnitPriceVnd = Number(ov.extraKmUnitPriceVnd);
      }
      if (ov.allowedExtraCosts) {
        clone.wt.pricing.allowedExtraCosts = ov.allowedExtraCosts;
      }
    }
    if (clone.wt && ov.holidays) {
      clone.wt.holidays = ov.holidays;
    }
    if (clone.wc && ov.approvalThresholdVnd) {
      clone.wc.approvalThresholdVnd = Number(ov.approvalThresholdVnd);
    }
    return clone;
  }

  function initConfigTab() {
    const ov = loadLocalOverrides();
    if (ov.extraKmUnitPriceVnd) {
      $('cfg-a1').value = ov.extraKmUnitPriceVnd;
      if (!$('wt-a1').value) $('wt-a1').value = ov.extraKmUnitPriceVnd;
    }
    if (ov.approvalThresholdVnd) $('cfg-threshold').value = ov.approvalThresholdVnd;
    if (Array.isArray(ov.allowedExtraCosts)) $('cfg-extra-costs').value = ov.allowedExtraCosts.join(', ');
    if (Array.isArray(ov.holidays)) $('cfg-holidays').value = ov.holidays.join(', ');

    const refreshPreview = () => {
      $('cfg-raw-json').value = JSON.stringify(getMergedConfig(), null, 2);
    };
    refreshPreview();

    $('btn-save-local-config').addEventListener('click', () => {
      const a1Val = $('cfg-a1').value.trim();
      const thrVal = $('cfg-threshold').value.trim();
      const extraList = $('cfg-extra-costs').value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const holidayList = $('cfg-holidays').value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const next = {
        extraKmUnitPriceVnd: a1Val ? Number(a1Val) : null,
        approvalThresholdVnd: thrVal ? Number(thrVal) : 5000000,
        allowedExtraCosts: extraList.length ? extraList : null,
        holidays: holidayList.length ? holidayList : null,
      };
      const ok = saveLocalOverrides(next);
      if (next.extraKmUnitPriceVnd) {
        $('wt-a1').value = next.extraKmUnitPriceVnd;
        evaluateWt();
      }
      refreshPreview();
      showToast(ok ? 'Đã lưu cấu hình vào trình duyệt!' : 'Không lưu được localStorage.');
    });

    $('btn-download-rules').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(getMergedConfig(), null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rules.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Đã tải file rules.json!');
    });
  }

  // ===== LIVE MOBILE SYNC TAB (Secret GitHub Gist + Quick Paste JSON) =====
  const LIVE_AUTH_KEY = 's42001_mobile_sync_auth_v1';
  const LIVE_CACHE_KEY = 's42001_mobile_sync_cache_v1';
  const SYNC_FILENAME = 's42001-duyet-cap-1-live.json';

  let livePayload = null;
  let liveViewMode = 'zalo';

  function loadJsonStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveJsonStorage(key, val) {
    try {
      if (val === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function renderVerdictBadge(v) {
    if (v === 'CHƯA ĐỦ') return '<span class="pill pill-red">🔴 CHƯA ĐỦ</span>';
    if (v === 'CẦN XEM ẢNH') return '<span class="pill pill-yellow">🟡 CẦN XEM ẢNH</span>';
    return '<span class="pill pill-green">🟢 ĐỦ</span>';
  }

  function renderLiveDashboard() {
    const area = $('live-content-area');
    const statusEl = $('live-sync-status');

    if (!livePayload) {
      $('live-kpi-wc').textContent = '--';
      $('live-kpi-wt').textContent = '--';
      $('live-kpi-urgent').textContent = '--';
      $('live-cnt-zalo').textContent = '0';
      $('live-cnt-wc').textContent = '0';
      $('live-cnt-wt').textContent = '0';
      area.innerHTML = `
        <div class="callout">
          <strong>Chưa có dữ liệu đồng bộ trên điện thoại.</strong>
          <ol class="step-list" style="margin-top:6px;">
            <li>Trên máy tính ở xưởng (đang đăng nhập DMS), cài Userscript ở mục <strong>Cài PC &amp; Đồng bộ</strong> → bật <strong>Đồng bộ sang App Điện thoại</strong> (dùng Secret Gist riêng tư).</li>
            <li>Mở mục <strong>⚙️ Kết nối đồng bộ</strong> ngay bên dưới → dán <strong>Secret Gist ID + Token</strong> 1 lần duy nhất.</li>
            <li>Từ đó về sau, mở App trên điện thoại là thấy ngay danh sách WC/WT chờ duyệt cấp 1 và bấm 1 chạm <strong>📋 Copy tin nhắn Zalo</strong>!</li>
          </ol>
        </div>
      `;
      return;
    }

    const wcItems = livePayload.wcItems || [];
    const wtItems = livePayload.wtItems || [];
    const zaloGroups = livePayload.zaloGroups || [];
    const urgent = livePayload.stats?.urgentCount ?? 0;

    $('live-kpi-wc').textContent = `${wcItems.length} (${livePayload.stats?.wc?.notOk ?? 0} đỏ)`;
    $('live-kpi-wt').textContent = `${wtItems.length} (${livePayload.stats?.wt?.notOk ?? 0} đỏ)`;
    $('live-kpi-urgent').textContent = `${zaloGroups.length} CVDV / ${urgent} gấp`;
    $('live-cnt-zalo').textContent = String(zaloGroups.length);
    $('live-cnt-wc').textContent = String(wcItems.length);
    $('live-cnt-wt').textContent = String(wtItems.length);

    const ts = livePayload.syncedAt || livePayload.scannedAt;
    statusEl.textContent = ts
      ? `Dữ liệu S42001 cập nhật lúc ${new Date(ts).toLocaleString('vi-VN')} • ${wcItems.length} WC, ${wtItems.length} WT.`
      : 'Đã nạp dữ liệu đồng bộ S42001.';

    document.querySelectorAll('.sub-pill').forEach((p) => {
      p.classList.toggle('active', p.getAttribute('data-live-view') === liveViewMode);
    });

    if (liveViewMode === 'zalo') {
      if (zaloGroups.length === 0) {
        area.innerHTML = '<div class="status-banner status-ok">Không có đề xuất lỗi đỏ nào cần gửi nhắc CVDV!</div>';
        return;
      }
      area.innerHTML =
        `<div style="margin-bottom:10px;"><button class="btn btn-sm" id="btn-live-copy-all-zalo" type="button">📋 Copy tất cả (${zaloGroups.length} CVDV)</button></div>` +
        zaloGroups
          .map(
            (g, idx) => `
            <div class="mobile-zalo-card">
              <div class="mobile-zalo-head">
                <div>
                  <div class="mobile-zalo-name">${escapeHtml(g.cvdvFullName)}</div>
                  <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;">
                    ${g.redCount > 0 ? `<span class="pill pill-red">${g.redCount} CHƯA ĐỦ</span>` : ''}
                    ${g.yellowCount > 0 ? `<span class="pill pill-yellow">${g.yellowCount} CẦN XEM ẢNH</span>` : ''}
                  </div>
                </div>
                <button class="btn btn-primary btn-block-mobile btn-live-copy-zalo" data-idx="${idx}" type="button">📋 Copy tin nhắn Zalo</button>
              </div>
              <div class="output-box" id="live-zalo-msg-${idx}">${escapeHtml(g.zaloMessage)}</div>
            </div>`
          )
          .join('');

      area.querySelectorAll('.btn-live-copy-zalo').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = btn.getAttribute('data-idx');
          const txt = $('live-zalo-msg-' + idx)?.textContent || '';
          copyText(txt, 'Đã copy tin nhắn! Chuyển sang Zalo dán gửi ngay.');
        });
      });
      const copyAll = $('btn-live-copy-all-zalo');
      if (copyAll) {
        copyAll.addEventListener('click', () => {
          const allText = zaloGroups.map((g) => g.zaloMessage).join('\n\n---\n\n');
          copyText(allText, `Đã copy toàn bộ ${zaloGroups.length} tin nhắn Zalo!`);
        });
      }
      return;
    }

    const list = liveViewMode === 'wc' ? wcItems : wtItems;
    if (list.length === 0) {
      area.innerHTML = `<div class="muted">Không có đề xuất ${liveViewMode.toUpperCase()} nào trong lần đồng bộ này.</div>`;
      return;
    }

    area.innerHTML = list
      .map(
        (item, idx) => `
        <div class="mobile-claim-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
            <div>
              <code style="font-weight:700;font-size:13px;">${escapeHtml(item.code)}</code>
              <div style="font-size:12.5px;margin-top:2px;">
                <strong>${escapeHtml(item.licensePlate)}</strong> • CVDV: <strong>${escapeHtml(item.cvdvFullName)}</strong>
              </div>
              <div class="muted" style="font-size:12px;">
                WO: ${escapeHtml(item.workOrderNumber)} • Tiền ĐX: <strong>${formatVnd(item.proposedAmount)}</strong>
                ${item.expectedAmount !== null && item.expectedAmount !== undefined ? ` • Đúng: <strong style="color:#0d8a55;">${formatVnd(item.expectedAmount)}</strong>` : ''}
                ${item.authorityLabel ? ` • ${escapeHtml(item.authorityLabel)}` : ''}
                ${item.remainingDays !== null && item.remainingDays !== undefined ? ` • Hạn còn: <strong>${item.remainingDays} ngày</strong>` : ''}
              </div>
            </div>
            <div>${renderVerdictBadge(item.verdict)}</div>
          </div>
          ${
            (item.issues || []).length > 0
              ? `<ul class="issue-list" style="margin-top:8px;margin-bottom:8px;">
                  ${item.issues
                    .map(
                      (f) =>
                        `<li class="issue-item ${f.severity === 'RED' ? 'sev-red' : 'sev-yellow'}">
                          <strong>[${escapeHtml(f.ruleId)}]</strong> ${escapeHtml(f.message)}
                          ${f.action ? `<div>→ ${escapeHtml(f.action)}</div>` : ''}
                        </li>`
                    )
                    .join('')}
                </ul>`
              : ''
          }
          <div class="btn-row">
            ${item.returnComment ? `<button class="btn btn-sm btn-live-copy-comment" data-idx="${idx}" type="button">📋 Copy Comment DMS</button>` : ''}
            ${item.gmapsUrl ? `<a class="btn btn-sm" href="${escapeHtml(item.gmapsUrl)}" target="_blank" rel="noopener">🗺️ Mở Google Maps</a>` : ''}
          </div>
        </div>`
      )
      .join('');

    area.querySelectorAll('.btn-live-copy-comment').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = list[Number(btn.getAttribute('data-idx'))];
        if (it && it.returnComment) copyText(it.returnComment, 'Đã copy Comment trả về DMS!');
      });
    });
  }

  async function pullLiveFromGist(silent = false) {
    const auth = loadJsonStorage(LIVE_AUTH_KEY);
    if (!auth || !auth.gistId || !auth.token) {
      if (!silent) {
        const det = $('live-connect-details');
        if (det) det.open = true;
        showToast('Hãy nhập Secret Gist ID & Token (hoặc dán JSON) để xem dữ liệu mới nhất.');
      }
      return;
    }

    const btn = $('btn-live-refresh');
    if (btn) btn.disabled = true;
    $('live-sync-status').textContent = 'Đang tải dữ liệu mới nhất từ Secret Gist...';

    try {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(auth.gistId)}`, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${auth.token}`,
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const file = data?.files?.[SYNC_FILENAME] || Object.values(data?.files || {})[0];
      if (!file || !file.content) throw new Error('Gist chưa có dữ liệu đồng bộ');
      livePayload = JSON.parse(file.content);
      saveJsonStorage(LIVE_CACHE_KEY, livePayload);
      renderLiveDashboard();
      if (!silent) showToast('Đã cập nhật danh sách chờ duyệt cấp 1 mới nhất!');
    } catch (err) {
      $('live-sync-status').textContent = 'Không tải được dữ liệu đồng bộ: ' + err.message;
      if (!silent) showToast('Lỗi tải dữ liệu: ' + err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function initLiveMobileTab() {
    const auth = loadJsonStorage(LIVE_AUTH_KEY);
    if (auth) {
      if (auth.gistId) $('live-gist-id').value = auth.gistId;
      if (auth.token) $('live-gist-token').value = auth.token;
    }

    const cached = loadJsonStorage(LIVE_CACHE_KEY);
    if (cached) livePayload = cached;
    renderLiveDashboard();

    if (auth && auth.gistId && auth.token) {
      pullLiveFromGist(true);
    }

    document.querySelectorAll('.sub-pill').forEach((p) => {
      p.addEventListener('click', () => {
        liveViewMode = p.getAttribute('data-live-view') || 'zalo';
        renderLiveDashboard();
      });
    });

    $('btn-live-refresh').addEventListener('click', () => pullLiveFromGist(false));

    $('btn-live-save-connect').addEventListener('click', () => {
      const gistId = $('live-gist-id').value.trim();
      const token = $('live-gist-token').value.trim();
      if (!gistId || !token) {
        showToast('Hãy nhập đủ Secret Gist ID và GitHub Token (quyền gist).');
        return;
      }
      saveJsonStorage(LIVE_AUTH_KEY, { gistId, token });
      pullLiveFromGist(false);
    });

    $('btn-live-clear-connect').addEventListener('click', () => {
      saveJsonStorage(LIVE_AUTH_KEY, null);
      $('live-gist-id').value = '';
      $('live-gist-token').value = '';
      showToast('Đã ngắt kết nối đồng bộ trên điện thoại.');
    });

    $('btn-live-import-json').addEventListener('click', () => {
      const raw = $('live-paste-json').value.trim();
      if (!raw) return showToast('Hãy dán gói JSON trước.');
      try {
        const parsed = JSON.parse(raw);
        if (!parsed.wcItems && !parsed.wtItems && !parsed.zaloGroups) {
          throw new Error('Không đúng định dạng gói đồng bộ S42001');
        }
        livePayload = parsed;
        saveJsonStorage(LIVE_CACHE_KEY, livePayload);
        $('live-paste-json').value = '';
        renderLiveDashboard();
        showToast('Đã nạp dữ liệu chờ duyệt cấp 1 lên điện thoại!');
      } catch (err) {
        showToast('JSON không hợp lệ: ' + err.message);
      }
    });
  }

  // ===== BOOTSTRAP =====
  async function boot() {
    initTabs();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    try {
      const res = await fetch('./rules.json');
      if (res.ok) baseRules = await res.json();
    } catch (_) {
      baseRules = {};
    }

    initLiveMobileTab();
    initStep0();
    initConfigTab();
    initWtChecker();
    initWcChecker();
    renderLessons();

    $('lessons-filter-type').addEventListener('change', renderLessons);
    $('lessons-search').addEventListener('input', renderLessons);
  }

  boot();
})();
