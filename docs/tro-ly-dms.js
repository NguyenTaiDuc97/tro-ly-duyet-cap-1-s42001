/* ==========================================================================
   TRỢ LÝ DUYỆT CẤP 1 & KHO XE MỚI — Module tích hợp Quản trị XDV 3S (S42001)
   100% client-side, đồng bộ 1 chạm từ Userscript DMS (Gist / JSON) + tự đọc DB nội bộ.
   ========================================================================== */
(function () {
  'use strict';

  const TL_STORAGE_KEY = 's42001_xdv3s_troly_v1';
  const TL_USERSCRIPT_URL = 'https://nguyentaiduc97.github.io/tro-ly-duyet-cap-1-s42001/tro-ly-duyet-cap-1.user.js';
  const TL_DEALER_GMAPS_DEST = 'VinFast+Huy+Tiến+Dũng+-+Sa+Đéc,+48+QL80,+Sa+Đéc';
  const TL_MS_DAY = 24 * 60 * 60 * 1000;

  const TL_DEFAULT_REV_TARGETS = {
    visitsTotal: 600,
    visitsWarranty: 250,
    visitsRepair: 300,
    visitsBodyPaint: 50,
    revTotal: 1570000000,
    revWarranty: 600000000,
    revWarrantyParts: 500000000,
    revWarrantyLabor: 100000000,
    revRepair: 300000000,
    revRepairParts: 160000000,
    revRepairLabor: 140000000,
    revBodyPaint: 630000000,
    revBodyPaintParts: 460000000,
    revBodyPaintLabor: 170000000,
    revInternal: 30000000,
    revAccessories: 10000000,
  };

  const TL_ACTIVE_CVDVS = [
    { key: 'chanh', label: 'DT CVDV Chánh', fullName: 'Dương Châu Chánh', target: 500000000 },
    { key: 'y', label: 'DT CVDV Ý', fullName: 'Ngô Thị Như Ý', target: 400000000 },
    { key: 'hoang_phuc', label: 'DT CVDV Nguyễn Hoàng Phúc', fullName: 'Nguyễn Hoàng Phúc', target: 250000000 },
    { key: 'thien', label: 'DT CVDV Thiện', fullName: 'Hà Thủ Thiện', target: 250000000 },
    { key: 'duy', label: 'DT CVDV Duy', fullName: 'Võ Nguyễn Anh Duy', target: 250000000 },
  ];

  const TL_SEED_LESSONS = [
    {
      id: 'wc-03-campaign',
      type: 'WC',
      ruleId: 'WC-03',
      severity: 'RED',
      title: 'Càng chữ I / Chiến dịch FAM nhưng chọn sai loại hình "Bảo hành khác"',
      example: 'WC-S42001-26-11-17-39-0001 (kẹt bảng kê WCS-26-11-0001)',
      action: 'Xe có FAM No / chiến dịch cải tiến liên tục bắt buộc chọn loại hình Chiến dịch & làm BCKT theo bản tin.',
      enabled: true,
    },
    {
      id: 'wc-07-dtc',
      type: 'WC',
      ruleId: 'WC-07',
      severity: 'RED',
      title: 'Thiếu báo cáo DTC đọc tại thời điểm lỗi (trước khi xóa lỗi)',
      example: 'WC-S42001-26-27-26-0001',
      action: 'Lỗi điện / pin / cảm biến có mã DTC bắt buộc đính kèm file đọc lỗi có VIN & ngày giờ trước khi xóa lỗi.',
      enabled: true,
    },
    {
      id: 'wc-02-deadline',
      type: 'WC',
      ruleId: 'WC-02',
      severity: 'RED',
      title: 'Quá hạn nộp WC lần đầu (7 ngày) hoặc nộp lại sau trả về (3 ngày)',
      example: 'Quy trình VF_HM13.1 (ĐC 06/05/2026)',
      action: 'Kiểm tra WO hạng mục W đã quyết toán mỗi ngày; hồ sơ bị trả về phải nộp lại trong 3 ngày kẻo DMS tự khóa.',
      enabled: true,
    },
    {
      id: 'wt-06-late-surcharge',
      type: 'WT',
      ruleId: 'WT-06',
      severity: 'RED',
      title: 'Không đạt thời gian tiếp cận nhưng vẫn tính phụ phí điều phối / đêm / cao điểm',
      example: 'WT-26-10-0022, 10-0036, 09-0040, 09-0035, 08-0002 (9 ca bị khóa)',
      action: 'Trễ giờ cho phép (60p/30km + 10p mỗi 10km) phải bỏ sạch phụ phí điều phối (E=1) và giờ đêm/cao điểm/lễ (D=1).',
      enabled: true,
    },
    {
      id: 'wt-02-km-over',
      type: 'WT',
      ruleId: 'WT-02 / WT-07',
      severity: 'RED',
      title: 'Khai km cao hơn Google Maps ngắn nhất > ±2% (lý do đường sửa / đi vòng bị loại)',
      example: 'WT-26-10-0031 (41 vs 15,8km), 09-0039 (58 vs 18km), 11-0007',
      action: 'Lấy tuyến ngắn nhất 1 chiều trên Google Maps từ vị trí RSA về Sa Đéc, làm tròn nguyên tính phần vượt > 10km.',
      enabled: true,
    },
    {
      id: 'wt-03-location',
      type: 'WT',
      ruleId: 'WT-03',
      severity: 'WARN',
      title: 'Km khai lệch lớn nghi sai vị trí RSA (trùng tên xã khác tỉnh)',
      example: 'WT-26-09-0049 (App 71,9km vs thực tế 25,2km)',
      action: 'Đối chiếu kỹ địa chỉ xã/tỉnh trên ảnh RSA và biên bản; nếu có đại lý gần hơn phải ghi "+ĐL gần nhất x km".',
      enabled: true,
    },
    {
      id: 'wt-08-roller',
      type: 'WT',
      ruleId: 'WT-08',
      severity: 'RED',
      title: 'Nhập sai ô chi phí con lăn hoặc thiếu mẫu ghi chú CPCH',
      example: 'WT-26-09-0013',
      action: 'Nhập đúng từng ô (con lăn 100k/cái, kéo ≤1tr, cẩu ≤3tr, vé chưa VAT) và ghi chú công thức CPCH đầy đủ.',
      enabled: true,
    },
    {
      id: 'wt-09-jumpstart',
      type: 'WT',
      ruleId: 'WT-09',
      severity: 'RED',
      title: 'Tính phí câu bình 12V hoặc phát sinh không có ảnh phương tiện + biển số',
      example: 'WT-26-08-0002',
      action: 'Loại khoản câu bình bị từ chối; mọi khoản cẩu/kéo/con lăn phải có ảnh chụp rõ xe & phương tiện thực hiện.',
      enabled: true,
    },
    {
      id: 'wt-05-odo',
      type: 'WT',
      ruleId: 'WT-05',
      severity: 'RED',
      title: 'Ảnh ODO mờ, chụp nhầm Trip A/B hoặc không khớp ODO trên WO',
      example: 'WT-26-12-0001, WT-26-11-0040',
      action: 'Yêu cầu CVDV chụp lại ảnh đồng hồ ODO rõ số (không phải Trip), khớp ODO biên bản & WO.',
      enabled: true,
    },
    {
      id: 'wt-06-reschedule',
      type: 'WT',
      ruleId: 'WT-06',
      severity: 'RED',
      title: 'Khách hẹn lùi giờ cứu hộ nhưng không đính kèm bằng chứng khách đồng ý',
      example: 'WT-26-11-0037',
      action: 'Bổ sung ảnh chụp tin nhắn / ghi âm xác nhận khách chủ động hẹn lùi giờ; thiếu thì không tính đạt thời gian.',
      enabled: true,
    },
  ];

  // State persisted in localStorage
  function tlLoadStore() {
    try {
      const raw = localStorage.getItem(TL_STORAGE_KEY);
      if (!raw) return {};
      return JSON.parse(raw) || {};
    } catch (_) {
      return {};
    }
  }

  function tlSaveStore(data) {
    try {
      localStorage.setItem(TL_STORAGE_KEY, JSON.stringify(data));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  const saved = tlLoadStore();
  const TL = {
    tab: 'overview',
    woFilter: 'ALL',
    lessonFilter: 'ALL',
    vehTab: 'models',
    vehModelFilter: 'ALL',
    vehSearch: '',
    gistId: String(saved.gistId || ''),
    gistToken: String(saved.gistToken || ''),
    syncPayload: saved.syncPayload || null,
    isDemoMode: Boolean(saved.isDemoMode || false),
    revTargets: Object.assign({}, TL_DEFAULT_REV_TARGETS, saved.revTargets || {}),
    revCvdvTargets: Object.assign(
      {},
      Object.fromEntries(TL_ACTIVE_CVDVS.map((c) => [c.key, c.target])),
      saved.revCvdvTargets || {}
    ),
    revEditMode: false,
    lessons:
      Array.isArray(saved.lessons) && saved.lessons.length > 0
        ? saved.lessons
        : TL_SEED_LESSONS.map((x) => Object.assign({}, x)),
    manualVehicles: Array.isArray(saved.manualVehicles) ? saved.manualVehicles : [],
    wtCalc: {
      gmapsKm: 20,
      dmsKm: 20,
      a1: 25000,
      arrivalMin: 45,
      timeSlot: 'normal',
      pullFee: 0,
      craneFee: 0,
      rollers: 0,
      tollFee: 0,
      proposed: 1100000,
      rsaLocation: '',
    },
  };

  function tlPersist() {
    tlSaveStore({
      gistId: TL.gistId,
      gistToken: TL.gistToken,
      syncPayload: TL.syncPayload,
      isDemoMode: TL.isDemoMode,
      revTargets: TL.revTargets,
      revCvdvTargets: TL.revCvdvTargets,
      lessons: TL.lessons,
      manualVehicles: TL.manualVehicles,
    });
  }

  function tlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function tlVnd(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v === 0) return '—';
    return Math.round(v).toLocaleString('vi-VN') + 'đ';
  }

  function tlNum(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v === 0) return '—';
    return Math.round(v).toLocaleString('vi-VN');
  }

  function tlFmtDate(d) {
    if (!d) return '—';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return String(d);
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
  }

  function tlDiffDays(fromDate, toDate) {
    const a = new Date(fromDate);
    const b = new Date(toDate || Date.now());
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
    a.setHours(0, 0, 0, 0);
    b.setHours(0, 0, 0, 0);
    return Math.floor((b.getTime() - a.getTime()) / TL_MS_DAY);
  }

  function tlToast(msg, type) {
    if (typeof window.toast === 'function') {
      window.toast(msg, type || 'ok');
    } else {
      alert(msg);
    }
  }

  function tlCopy(text, okMsg) {
    const str = String(text || '');
    if (!str.trim()) return tlToast('Chưa có nội dung để copy', 'warn');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(
        () => tlToast(okMsg || '✅ Đã copy vào bộ nhớ tạm!'),
        () => fallbackCopy(str, okMsg)
      );
    } else {
      fallbackCopy(str, okMsg);
    }
  }

  function fallbackCopy(str, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      tlToast(okMsg || '✅ Đã copy!');
    } catch (_) {
      tlToast('⚠️ Không copy tự động được, anh bôi đen copy giúp em nhé', 'warn');
    }
    ta.remove();
  }

  // ============================================================
  // DATA ADAPTER: Kết hợp dữ liệu DMS Sync + DB nội bộ App 3S
  // ============================================================
  function getAppDb() {
    return typeof window.DB === 'object' && window.DB ? window.DB : {};
  }

  function getUnifiedData() {
    const db = getAppDb();
    const p = TL.syncPayload || null;
    const now = new Date();

    // 1. WC & WT đang chờ duyệt cấp 1
    let wcItems = Array.isArray(p?.wcItems) ? p.wcItems : [];
    let wtItems = Array.isArray(p?.wtItems) ? p.wtItems : [];

    // Nếu chưa có DMS Sync, tự tổng hợp từ DB.ycbh & DB.rsa của App 3S
    if (!p) {
      const ycbhList = Array.isArray(db.ycbh) ? db.ycbh : [];
      wcItems = ycbhList
        .filter((r) => r && (r.tt === 'Đã gửi - chờ PD' || r.tt === 'Bị trả về'))
        .map((r) => {
          const amt = Number(r.gt) || 0;
          const baseDate = r.tt === 'Bị trả về' ? r.ngayTV || r.guiYCBH : r.guiYCBH || r.htLSC;
          const limit = r.tt === 'Bị trả về' ? 3 : 3;
          const elapsed = baseDate ? tlDiffDays(baseDate, now) : null;
          const rem = elapsed !== null ? limit - elapsed : null;
          const issues = [];
          if (r.tt === 'Bị trả về') {
            issues.push({
              ruleId: 'WC-02',
              severity: 'RED',
              message: `Hồ sơ bị trả về (lần ${r.traVe || 1}/3)`,
              action: 'Soát kỹ lý do trả về và nộp lại trước hạn 3 ngày kẻo DMS khóa.',
            });
          }
          if (r.loaiYCBH && /recall|chiến dịch/i.test(r.loaiYCBH) && !r.soYCBH) {
            issues.push({
              ruleId: 'WC-03',
              severity: 'RED',
              message: 'Thiếu số WC chiến dịch',
              action: 'Kiểm tra loại hình chiến dịch FAM trên DMS.',
            });
          }
          const verdict = issues.some((i) => i.severity === 'RED') ? 'CHƯA ĐỦ' : 'CẦN XEM ẢNH';
          return {
            entityType: 'WC',
            code: r.soYCBH || r.wo || r.id || 'Chưa có mã WC',
            workOrderNumber: r.wo || '—',
            licensePlate: r.bienSo || r.model || '—',
            vin: r.vin || '—',
            cvdvFullName: r.cvdv || 'Chưa rõ CVDV',
            proposedAmount: amt,
            expectedAmount: null,
            authorityLabel: amt >= 5000000 ? 'Thẩm định – VF duyệt' : 'GĐDV phê duyệt',
            remainingDays: rem,
            verdict,
            issues,
            returnComment:
              issues.length > 0
                ? issues.map((x, idx) => `${idx + 1}. ${x.action}`).join(' ')
                : 'Kiểm tra ảnh DTR & DTC trước khi duyệt cấp 1.',
            source: 'App 3S',
          };
        });

      const rsaList = Array.isArray(db.rsa) ? db.rsa : [];
      wtItems = rsaList
        .filter((r) => r && r.tt === 'Đang xử lý')
        .map((r) => {
          const prop = Number(r.tienDMS || r.daDeXuat || r.gt) || 0;
          const calc = Number(r.tamTinh) || null;
          const issues = [];
          if (calc && prop && Math.abs(prop - calc) > 1000) {
            issues.push({
              ruleId: 'WT-07',
              severity: 'RED',
              message: `Lệch tiền CPCH (${tlVnd(prop)} vs tạm tính ${tlVnd(calc)})`,
              action: `Tính lại CPCH theo đúng công thức = ${tlVnd(calc)}.`,
            });
          }
          return {
            entityType: 'WT',
            code: r.wt || r.maRSA || r.id || 'Chưa có mã WT',
            workOrderNumber: r.wo || '—',
            licensePlate: r.bienSo || '—',
            vin: r.vin || '—',
            cvdvFullName: r.cvdv || 'Chưa rõ CVDV',
            proposedAmount: prop,
            expectedAmount: calc,
            authorityLabel: 'Cứu hộ WT',
            remainingDays: null,
            verdict: issues.some((i) => i.severity === 'RED') ? 'CHƯA ĐỦ' : 'CẦN XEM ẢNH',
            issues,
            returnComment:
              issues.length > 0
                ? issues.map((x, idx) => `${idx + 1}. ${x.action}`).join(' ')
                : 'Kiểm tra ảnh ODO, ảnh Google Maps & biên bản đủ 3 chữ ký.',
            source: 'App 3S',
          };
        });
    }

    // 2. WO tồn hạng mục W đã quyết toán chưa úp WC
    let woMissing = Array.isArray(p?.woMissingWc) ? p.woMissingWc : [];
    if (!p) {
      const ycbhList = Array.isArray(db.ycbh) ? db.ycbh : [];
      woMissing = ycbhList
        .filter((r) => {
          if (!r) return false;
          const noUpload = r.tt === 'Chưa tạo YCBH' || (!r.guiYCBH && r.tt !== 'Đã phê duyệt' && r.tt !== 'Đã thanh toán');
          const hasSettled = Boolean(r.qtLSC || r.htLSC);
          return noUpload && hasSettled;
        })
        .map((r) => {
          const baseDt = r.qtLSC || r.htLSC;
          const elapsed = tlDiffDays(baseDt, now);
          const rem = elapsed !== null ? 7 - elapsed : 0;
          const isDraft = Boolean(r.soYCBH);
          return {
            workOrderNumber: r.wo || r.id || '—',
            licensePlate: r.bienSo || r.model || '—',
            vin: r.vin || '—',
            cvdvFullName: r.cvdv || 'Chưa rõ CVDV',
            settledLabel: r.qtLSC ? 'Đã quyết toán' : 'Đã hoàn thành',
            settledAt: baseDt,
            daysSinceCompleted: elapsed ?? 0,
            remainingDays: rem,
            wCount: 1,
            wSummary: r.hm || r.loaiYCBH || 'Hạng mục W (Bảo hành)',
            wTotalAmount: Number(r.gt) || 0,
            wcUploadStatus: isDraft ? 'DRAFT_NOT_SUBMITTED' : 'NO_WC',
            draftWcNumber: isDraft ? r.soYCBH : null,
            isOverdue: rem < 0,
            severity: rem <= 2 ? 'RED' : 'YELLOW',
          };
        })
        .sort((a, b) => a.remainingDays - b.remainingDays);
    }

    // 3. Hồ sơ bị trả về 3 ngày
    const returnedWatch = Array.isArray(p?.returnedWatch)
      ? p.returnedWatch
      : (Array.isArray(db.ycbh) ? db.ycbh : [])
          .filter((r) => r && r.tt === 'Bị trả về')
          .map((r) => {
            const elapsed = r.ngayTV ? tlDiffDays(r.ngayTV, now) : null;
            return {
              entityType: 'WC',
              code: r.soYCBH || r.wo || '—',
              cvdvFullName: r.cvdv || 'Chưa rõ CVDV',
              remainingDays: elapsed !== null ? 3 - elapsed : null,
              returnCount: Number(r.traVe) || 1,
              reason: r.ghiChu || '',
            };
          });

    // 4. Phụ tùng VOR (DMS Snapshot + DB.ksdh* nội bộ)
    let partsItems = Array.isArray(p?.partsItems) ? p.partsItems : [];
    if (partsItems.length === 0) {
      const ksdhKhan = (Array.isArray(db.ksdhKhan) ? db.ksdhKhan : []).map((r) => ({
        orderNumber: r.soDon || r.soLenh || r.id || '—',
        orderType: 'URGENT_VOR',
        plate: r.bienSo || '—',
        workOrderNumber: r.soLenh || '—',
        cvdvFullName: r.cvdv || '—',
        partSummary: [r.maPT, r.tenPT].filter(Boolean).join(' - ') || 'Phụ tùng khẩn',
        statusLabel: r.trangThaiKho || r.pheDuyet || 'Đang theo dõi',
        etaDate: r.ngayDuKien || r.ngayVe || '',
        severity: /chờ|trễ|từ chối/i.test(String(r.trangThaiKho || r.pheDuyet || '')) ? 'RED' : 'YELLOW',
        source: 'App 3S (Đơn khẩn)',
      }));
      const ksdhBh = (Array.isArray(db.ksdhBaoHanh) ? db.ksdhBaoHanh : []).slice(0, 40).map((r) => ({
        orderNumber: r.soDon || r.soLenh || r.id || '—',
        orderType: 'VOR',
        plate: r.bienSo || '—',
        workOrderNumber: r.soLenh || '—',
        cvdvFullName: r.cvdv || '—',
        partSummary: [r.maPT, r.tenPT].filter(Boolean).join(' - ') || 'Phụ tùng bảo hành',
        statusLabel: r.trangThaiKho || r.pheDuyet || 'Đang theo dõi',
        etaDate: r.ngayDuKien || r.ngayVe || '',
        severity: /trễ|quá hạn|chưa/i.test(String(r.trangThaiKho || '')) ? 'RED' : 'GREEN',
        source: 'App 3S (Đặt BH)',
      }));
      partsItems = [...ksdhKhan, ...ksdhBh];
    }

    // 5. Doanh thu tháng hiện tại
    const dailyRevenue = p?.dailyRevenue || null;

    // 6. Kho xe mới (DMS Snapshot + thủ công)
    const syncedVeh = p?.vehicleStock || null;

    return {
      hasSync: Boolean(p),
      syncedAt: p?.syncedAt || null,
      wcItems,
      wtItems,
      woMissing,
      returnedWatch,
      partsItems,
      dailyRevenue,
      syncedVeh,
      zaloGroups: Array.isArray(p?.zaloGroups) ? p.zaloGroups : null,
    };
  }

  // Tạo tin nhắn Zalo tự nhiên gom theo HỌ TÊN ĐẦY ĐỦ từng CVDV
  function buildNaturalZaloGroups(wcItems, wtItems, woMissing) {
    const map = new Map();
    const ensure = (name) => {
      const k = name && name.trim() ? name.trim() : 'Chưa rõ CVDV';
      if (!map.has(k)) map.set(k, { claims: [], woMissing: [] });
      return map.get(k);
    };

    for (const item of [...wcItems, ...wtItems]) {
      if (item.verdict === 'ĐỦ') continue;
      ensure(item.cvdvFullName).claims.push(item);
    }
    for (const w of woMissing) {
      ensure(w.cvdvFullName).woMissing.push(w);
    }

    const out = [];
    for (const [cvdvFullName, grp] of map.entries()) {
      const totalCnt = grp.claims.length + grp.woMissing.length;
      if (totalCnt === 0) continue;
      const lines = [];
      if (cvdvFullName === 'Chưa rõ CVDV') {
        lines.push(`Có ${totalCnt} hồ sơ cần xử lý gấp (chưa rõ tên CVDV, anh em check lại giúp a nha):`);
      } else {
        lines.push(`${cvdvFullName} ơi, check xử lý dùm a ${totalCnt} hồ sơ này nha:`);
      }
      let idx = 1;
      for (const c of grp.claims) {
        const meta = [c.licensePlate && c.licensePlate !== '—' ? c.licensePlate : '', c.workOrderNumber && c.workOrderNumber !== '—' ? `WO ${c.workOrderNumber}` : ''].filter(Boolean).join(' - ');
        const fix = c.returnComment || 'kiểm tra lại hồ sơ & ảnh đính kèm giúp a';
        lines.push(`${idx++}. ${c.code}${meta ? ` (${meta})` : ''}: ${fix}`);
      }
      for (const w of grp.woMissing) {
        const dl =
          w.remainingDays < 0
            ? `quá hạn 7 ngày mất ${Math.abs(w.remainingDays)} ngày rồi`
            : w.remainingDays === 0
            ? 'hôm nay hạn chót 7 ngày rồi'
            : `còn ${w.remainingDays} ngày trước hạn 7 ngày`;
        const st = w.wcUploadStatus === 'DRAFT_NOT_SUBMITTED' ? `mới tạo WC nháp (${w.draftWcNumber || 'DRAFT'}) chưa bấm nộp` : 'chưa tạo hồ sơ WC';
        lines.push(`${idx++}. WO ${w.workOrderNumber} (${w.licensePlate}): có ${w.wSummary || 'hạng mục W'}, đã quyết toán ${w.daysSinceCompleted} ngày trước mà ${st} (${dl}).`);
      }
      lines.push('Xong nhắn lại a vào duyệt liền nha!');
      out.push({
        cvdvFullName,
        count: totalCnt,
        claimCount: grp.claims.length,
        woMissingCount: grp.woMissing.length,
        zaloMessage: lines.join('\n'),
      });
    }
    return out;
  }

  function buildMorningBriefingText(data) {
    const redL1 = [...data.wcItems, ...data.wtItems].filter((x) => x.verdict === 'CHƯA ĐỦ').length;
    const totalL1 = data.wcItems.length + data.wtItems.length;
    const overdueWo = data.woMissing.filter((x) => x.remainingDays < 0).length;
    const redParts = data.partsItems.filter((x) => x.severity === 'RED').length;
    const lines = [
      `CHÀO BUỔI SÁNG ANH EM XDV S42001 (${tlFmtDate(new Date())})`,
      `1. Duyệt cấp 1 (WC/WT): đang chờ ${totalL1} ca (${redL1} ca cần sửa gấp).`,
      `2. WO hạng mục W đã quyết toán chưa úp WC: ${data.woMissing.length} lệnh (${overdueWo} lệnh quá hạn 7 ngày).`,
      `3. Hồ sơ bị trả về (hạn 3 ngày): ${data.returnedWatch.length} hồ sơ cần nộp lại sớm kẻo khóa.`,
      `4. Phụ tùng VOR / Khẩn cần theo dõi: ${redParts} đơn ưu tiên.`,
      `Anh em soát theo danh sách bên dưới làm xong sớm báo lại a duyệt liền nha!`,
    ];
    return lines.join('\n');
  }

  // ============================================================
  // RENDER: PANE TRỢ LÝ DUYỆT CẤP 1 (pane-troly)
  // ============================================================
  function renderTroLyDms() {
    const root = document.getElementById('pane-troly');
    if (!root) return;

    const data = getUnifiedData();
    const allClaims = [...data.wcItems, ...data.wtItems];
    const redClaims = allClaims.filter((x) => x.verdict === 'CHƯA ĐỦ').length;
    const overdueWo = data.woMissing.filter((x) => x.remainingDays < 0).length;
    const activeLessons = TL.lessons.filter((l) => l.enabled !== false).length;

    const syncLabel = data.hasSync
      ? `${TL.isDemoMode ? '🧪 Đang xem dữ liệu mẫu minh họa' : '✅ Đã đồng bộ từ DMS'}${data.syncedAt ? ` lúc ${new Date(data.syncedAt).toLocaleString('vi-VN')}` : ''}`
      : '📊 Đang phân tích trực tiếp dữ liệu nội bộ App 3S (chưa nạp gói DMS live)';

    const tabs = [
      { id: 'overview', label: '☀️ Việc gấp & Duyệt cấp 1', cnt: allClaims.length, danger: redClaims > 0 },
      { id: 'wo_missing', label: '🔎 WO tồn W chưa úp WC', cnt: data.woMissing.length, danger: data.woMissing.length > 0 },
      { id: 'revenue', label: '💰 Doanh thu tháng', cnt: null },
      { id: 'parts', label: '📦 Phụ tùng VOR', cnt: data.partsItems.length },
      { id: 'tier2', label: '🧠 Bài học Cấp 2', cnt: activeLessons },
      { id: 'wt_calc', label: '🧮 Máy tính WT (Cứu hộ)', cnt: null },
    ];

    let tabBody = '';
    if (TL.tab === 'overview') tabBody = renderTabOverview(data);
    else if (TL.tab === 'wo_missing') tabBody = renderTabWoMissing(data);
    else if (TL.tab === 'revenue') tabBody = renderTabRevenue(data);
    else if (TL.tab === 'parts') tabBody = renderTabParts(data);
    else if (TL.tab === 'tier2') tabBody = renderTabTier2();
    else if (TL.tab === 'wt_calc') tabBody = renderTabWtCalc();

    root.innerHTML = `
      <div class="tl-shell">
        <div class="tl-hero">
          <div>
            <div class="tl-hero-title">
              <span>🤖 Trợ lý Duyệt Cấp 1 &amp; Kiểm soát DMS</span>
              <span class="tl-hero-ver">S42001 · v1.7</span>
            </div>
            <div class="tl-hero-sub">
              Kiểm tra WC/WT trước duyệt cấp 1 • Săn lệnh WO tồn W chưa úp WC • Doanh thu tháng • Phụ tùng VOR • Bài học Cấp 2
            </div>
            <div class="tl-hero-meta">
              <span>${tlEsc(syncLabel)}</span>
              ${TL.isDemoMode ? `<button class="tl-btn-hero" style="padding:3px 10px;font-size:11px" onclick="window.TLApp.clearSync()">✕ Tắt dữ liệu mẫu</button>` : ''}
            </div>
          </div>
          <div class="tl-hero-actions">
            <button class="tl-btn-hero tl-btn-solid" onclick="window.TLApp.openSyncModal()">☁️ Đồng bộ DMS</button>
            <button class="tl-btn-hero tl-btn-amber" onclick="window.TLApp.setTab('wo_missing')">🔎 WO chưa úp WC (${data.woMissing.length})</button>
            <button class="tl-btn-hero" onclick="window.TLApp.copyMorningZalo()">📋 Giao việc sáng</button>
            <button class="tl-btn-hero" onclick="window.TLApp.exportAllExcel()">📥 Xuất Excel</button>
          </div>
        </div>

        <div class="tl-tabs-wrap">
          ${tabs
            .map(
              (t) => `<button class="tl-tab ${TL.tab === t.id ? 'active' : ''}" onclick="window.TLApp.setTab('${t.id}')">
                <span>${t.label}</span>
                ${t.cnt !== null ? `<span class="tl-tab-cnt ${t.danger ? 'danger' : ''}">${t.cnt}</span>` : ''}
              </button>`
            )
            .join('')}
        </div>

        ${tabBody}
      </div>
    `;

    updateTroLyBadges();
  }

  function renderTabOverview(data) {
    const allClaims = [...data.wcItems, ...data.wtItems];
    const redCnt = allClaims.filter((x) => x.verdict === 'CHƯA ĐỦ').length;
    const yellowCnt = allClaims.filter((x) => x.verdict === 'CẦN XEM ẢNH').length;
    const okCnt = allClaims.filter((x) => x.verdict === 'ĐỦ').length;
    const overdueWo = data.woMissing.filter((x) => x.remainingDays < 0).length;
    const zaloGroups = data.zaloGroups || buildNaturalZaloGroups(data.wcItems, data.wtItems, data.woMissing);

    const claimRows =
      allClaims.length > 0
        ? allClaims
            .map((c, idx) => {
              const vCls = c.verdict === 'ĐỦ' ? 'ok' : c.verdict === 'CHƯA ĐỦ' ? 'danger' : 'warn';
              const issuesTxt =
                (c.issues || []).length > 0
                  ? c.issues
                      .map(
                        (i) =>
                          `<div style="margin-bottom:3px"><span class="tl-tag ${i.severity === 'RED' ? 'danger' : 'warn'}">${tlEsc(i.ruleId)}</span> ${tlEsc(i.message)}</div>`
                      )
                      .join('')
                  : '<span class="tl-tag ok">Không phát hiện lỗi tự động</span>';
              const dlTxt =
                c.remainingDays != null
                  ? `<span class="tl-tag ${c.remainingDays <= 1 ? 'danger' : 'blue'}">${c.remainingDays < 0 ? `Quá hạn ${Math.abs(c.remainingDays)}d` : `Còn ${c.remainingDays}d`}</span>`
                  : '—';
              return `<tr>
                <td><span class="tl-tag ${c.entityType === 'WT' ? 'warn' : 'blue'}">${tlEsc(c.entityType)}</span></td>
                <td><strong class="mono">${tlEsc(c.code)}</strong><div class="fs11 fc-muted">WO: ${tlEsc(c.workOrderNumber)}</div></td>
                <td><strong>${tlEsc(c.licensePlate)}</strong><div class="fs10 fc-muted mono">${tlEsc(c.vin)}</div></td>
                <td><strong>${tlEsc(c.cvdvFullName)}</strong></td>
                <td style="text-align:right"><strong>${tlVnd(c.proposedAmount)}</strong><div class="fs10 fc-muted">${tlEsc(c.authorityLabel || '')}</div></td>
                <td>${dlTxt}</td>
                <td><span class="tl-tag ${vCls}">${tlEsc(c.verdict)}</span></td>
                <td style="min-width:220px">${issuesTxt}</td>
                <td><button class="btn btn-ghost btn-sm" onclick="window.TLApp.copyClaimComment(${idx})">📋 Copy trả về</button></td>
              </tr>`;
            })
            .join('')
        : `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--muted)">
            Hiện chưa có hồ sơ WC/WT chờ duyệt cấp 1. Bấm <strong>☁️ Đồng bộ DMS</strong> ở trên để kéo dữ liệu live từ DMS VinFast (hoặc bật <strong>Dữ liệu mẫu</strong> xem thử giao diện).
          </td></tr>`;

    return `
      <div class="tl-kpi-row">
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Chờ duyệt cấp 1 (WC/WT)</div>
          <div class="tl-kpi-num ${redCnt > 0 ? 'danger' : 'blue'}">${allClaims.length}</div>
          <div class="tl-kpi-sub">🔴 Chưa đủ: <b>${redCnt}</b> · 🟡 Xem ảnh: <b>${yellowCnt}</b> · 🟢 Đủ: <b>${okCnt}</b></div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">WO tồn W chưa úp WC</div>
          <div class="tl-kpi-num ${data.woMissing.length > 0 ? 'danger' : 'green'}">${data.woMissing.length}</div>
          <div class="tl-kpi-sub">Quá hạn 7 ngày: <b>${overdueWo}</b> lệnh</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Trả về sắp khóa (3 ngày)</div>
          <div class="tl-kpi-num ${data.returnedWatch.length > 0 ? 'warn' : 'green'}">${data.returnedWatch.length}</div>
          <div class="tl-kpi-sub">Nộp lại trong 3 ngày kẻo khóa</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Phụ tùng VOR / Khẩn</div>
          <div class="tl-kpi-num blue">${data.partsItems.length}</div>
          <div class="tl-kpi-sub">Cần chú ý: <b>${data.partsItems.filter((x) => x.severity === 'RED').length}</b> đơn</div>
        </div>
      </div>

      ${
        zaloGroups.length > 0
          ? `<div class="tl-panel">
              <div class="tl-panel-hdr">
                <div class="tl-panel-title">💬 Tin nhắn Zalo soạn sẵn theo HỌ TÊN ĐẦY ĐỦ từng CVDV (${zaloGroups.length} CVDV)</div>
                <span class="fs11 fc-muted">Giọng nội bộ tự nhiên — bấm 1 chạm để copy dán gửi Zalo</span>
              </div>
              <div class="tl-panel-body">
                <div class="tl-zalo-grid">
                  ${zaloGroups
                    .map(
                      (g, i) => `<div class="tl-zalo-item">
                        <div class="tl-zalo-head">
                          <div>
                            <strong style="font-size:13px">${tlEsc(g.cvdvFullName)}</strong>
                            <span class="tl-tag blue" style="margin-left:6px">${g.count} việc</span>
                          </div>
                          <button class="btn btn-primary btn-sm" onclick="window.TLApp.copyTa('tl-zalo-ov-${i}')">📋 Copy Zalo</button>
                        </div>
                        <textarea id="tl-zalo-ov-${i}" class="tl-zalo-ta" rows="4">${tlEsc(g.zaloMessage)}</textarea>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>
            </div>`
          : ''
      }

      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">📋 Danh sách đề xuất WC &amp; WT chờ duyệt cấp 1 (${allClaims.length})</div>
          <div class="tl-filter-bar">
            <button class="btn btn-ghost btn-sm" onclick="window.TLApp.openSyncModal()">☁️ Cập nhật từ DMS</button>
          </div>
        </div>
        <div class="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Loại</th>
                <th>Mã WC / WT</th>
                <th>Biển số / VIN</th>
                <th>CVDV (đầy đủ)</th>
                <th style="text-align:right">Số tiền &amp; Quyền duyệt</th>
                <th>Hạn còn</th>
                <th>Kết luận</th>
                <th>Lỗi phát hiện</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>${claimRows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTabWoMissing(data) {
    const all = data.woMissing || [];
    const noWcCnt = all.filter((x) => x.wcUploadStatus !== 'DRAFT_NOT_SUBMITTED').length;
    const draftCnt = all.filter((x) => x.wcUploadStatus === 'DRAFT_NOT_SUBMITTED').length;
    const overdueCnt = all.filter((x) => x.remainingDays < 0).length;
    const totalAmt = all.reduce((s, x) => s + (Number(x.wTotalAmount) || 0), 0);

    const filtered = all.filter((m) => {
      if (TL.woFilter === 'NO_WC') return m.wcUploadStatus !== 'DRAFT_NOT_SUBMITTED';
      if (TL.woFilter === 'DRAFT') return m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED';
      if (TL.woFilter === 'OVERDUE') return m.remainingDays < 0;
      return true;
    });

    const zaloGroups = buildNaturalZaloGroups([], [], filtered);

    return `
      <div class="tl-kpi-row">
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Tổng lệnh W chưa úp WC</div>
          <div class="tl-kpi-num ${all.length > 0 ? 'danger' : 'green'}">${all.length}</div>
          <div class="tl-kpi-sub">Đã quyết toán có hạng mục W</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Chưa tạo / Mới nháp</div>
          <div class="tl-kpi-num warn">${noWcCnt} / ${draftCnt}</div>
          <div class="tl-kpi-sub">Chưa tạo WC: <b>${noWcCnt}</b> · Nháp: <b>${draftCnt}</b></div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Quá hạn 7 ngày</div>
          <div class="tl-kpi-num ${overdueCnt > 0 ? 'danger' : 'green'}">${overdueCnt}</div>
          <div class="tl-kpi-sub">Sắp chạm hạn (≤2d): <b>${all.filter((x) => x.remainingDays >= 0 && x.remainingDays <= 2).length}</b></div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Tổng giá trị W ước tính</div>
          <div class="tl-kpi-num blue" style="font-size:20px">${tlVnd(totalAmt)}</div>
          <div class="tl-kpi-sub">Cần úp sớm tránh mất tiền BH</div>
        </div>
      </div>

      ${
        zaloGroups.length > 0
          ? `<div class="tl-panel">
              <div class="tl-panel-hdr">
                <div class="tl-panel-title">💬 Copy Zalo nhắc CVDV úp hồ sơ WC (${zaloGroups.length} CVDV)</div>
              </div>
              <div class="tl-panel-body">
                <div class="tl-zalo-grid">
                  ${zaloGroups
                    .map(
                      (g, i) => `<div class="tl-zalo-item">
                        <div class="tl-zalo-head">
                          <strong>${tlEsc(g.cvdvFullName)} (${g.woMissingCount} WO)</strong>
                          <button class="btn btn-primary btn-sm" onclick="window.TLApp.copyTa('tl-zalo-wo-${i}')">📋 Copy Zalo</button>
                        </div>
                        <textarea id="tl-zalo-wo-${i}" class="tl-zalo-ta" rows="4">${tlEsc(g.zaloMessage)}</textarea>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>
            </div>`
          : ''
      }

      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">🔎 Danh sách WO hạng mục W đã quyết toán chưa úp lên WC (${filtered.length})</div>
          <div class="tl-filter-bar">
            ${[
              { id: 'ALL', lbl: `Tất cả (${all.length})` },
              { id: 'NO_WC', lbl: `Chưa tạo WC (${noWcCnt})` },
              { id: 'DRAFT', lbl: `WC nháp (${draftCnt})` },
              { id: 'OVERDUE', lbl: `Quá hạn >7d (${overdueCnt})` },
            ]
              .map(
                (f) =>
                  `<button class="tl-pill ${TL.woFilter === f.id ? 'active' : ''}" onclick="window.TLApp.setWoFilter('${f.id}')">${f.lbl}</button>`
              )
              .join('')}
            <button class="btn btn-ghost btn-sm" onclick="window.TLApp.copyWoTsv()">📋 Copy TSV</button>
          </div>
        </div>
        <div class="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Mã WO</th>
                <th>Biển số / VIN</th>
                <th>CVDV (đầy đủ)</th>
                <th>Hạng mục W (Bảo hành)</th>
                <th>Quyết toán</th>
                <th>Trạng thái WC</th>
                <th>Hạn 7 ngày</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length > 0
                  ? filtered
                      .map((m) => {
                        const wcBadge =
                          m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED'
                            ? `<span class="tl-tag warn">WC nháp chưa nộp</span><div class="fs10 fc-muted mono">${tlEsc(m.draftWcNumber || 'DRAFT')}</div>`
                            : `<span class="tl-tag danger">Chưa tạo WC</span>`;
                        const dlBadge =
                          m.remainingDays < 0
                            ? `<span class="tl-tag danger">Quá hạn ${Math.abs(m.remainingDays)}d</span>`
                            : m.remainingDays === 0
                            ? `<span class="tl-tag danger">Hôm nay (0d)</span>`
                            : `<span class="tl-tag ${m.remainingDays <= 2 ? 'danger' : m.remainingDays <= 4 ? 'warn' : 'ok'}">Còn ${m.remainingDays}d</span>`;
                        return `<tr class="${m.remainingDays <= 2 ? 'row-danger' : ''}">
                          <td><strong class="mono">${tlEsc(m.workOrderNumber)}</strong></td>
                          <td><strong>${tlEsc(m.licensePlate)}</strong><div class="fs10 fc-muted mono">${tlEsc(m.vin)}</div></td>
                          <td><strong>${tlEsc(m.cvdvFullName)}</strong></td>
                          <td><span class="tl-tag blue">W</span> ${tlEsc(m.wSummary || 'Hạng mục W')}${m.wTotalAmount > 0 ? `<div class="fs11" style="color:var(--ok);font-weight:700">${tlVnd(m.wTotalAmount)}</div>` : ''}</td>
                          <td><strong>${tlFmtDate(m.settledAt)}</strong><div class="fs10 fc-muted">${tlEsc(m.settledLabel || '')} (${m.daysSinceCompleted}d trước)</div></td>
                          <td>${wcBadge}</td>
                          <td>${dlBadge}</td>
                        </tr>`;
                      })
                      .join('')
                  : `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--muted)">Không có lệnh WO tồn W nào khớp bộ lọc.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTabRevenue(data) {
    const now = new Date();
    const monthNum = now.getMonth() + 1;
    const rev = data.dailyRevenue || {
      reportDate: now.toISOString().slice(0, 10),
      day: {},
      mtd: {},
      cvdv: {},
    };
    const day = rev.day || {};
    const mtd = rev.mtd || {};
    const t = TL.revTargets;

    const pctHtml = (actual, target) => {
      const a = Number(actual) || 0;
      const tg = Number(target) || 0;
      if (!tg) return '<span class="fc-muted">—</span>';
      const pct = (a / tg) * 100;
      const w = Math.min(100, Math.max(0, pct));
      return `<div class="tl-prog-wrap">
        <div class="tl-prog-track"><div class="tl-prog-fill ${pct >= 100 ? 'done' : ''}" style="width:${w.toFixed(1)}%"></div></div>
        <span class="tl-prog-pct">${pct.toFixed(1).replace('.', ',')}%</span>
      </div>`;
    };

    const targetCell = (key, val) => {
      if (!TL.revEditMode) return tlNum(val);
      return `<input type="number" class="fi" style="width:120px;padding:4px 6px;font-size:12px;text-align:right" value="${Number(val) || 0}" onchange="window.TLApp.setRevTarget('${key}', this.value)">`;
    };

    const rows = [
      { sec: true, label: 'I. LƯỢT XE VÀO XDV' },
      { label: '1. Lượt xe Bảo hành', d: day.visitsWarranty, m: mtd.visitsWarranty, tk: 'visitsWarranty' },
      { sub: true, label: 'Trong đó: Lượt xe Update PM', d: day.visitsUpdatePm, m: mtd.visitsUpdatePm },
      { label: '2. Lượt xe Sửa chữa (SC)', d: day.visitsRepair, m: mtd.visitsRepair, tk: 'visitsRepair' },
      { label: '3. Lượt xe Đồng sơn (ĐS)', d: day.visitsBodyPaint, m: mtd.visitsBodyPaint, tk: 'visitsBodyPaint' },
      { total: true, label: 'TỔNG LƯỢT XE', d: day.visitsTotal, m: mtd.visitsTotal, tk: 'visitsTotal' },

      { sec: true, label: 'II. DOANH THU DỊCH VỤ PHỤ TÙNG (TRƯỚC VAT)' },
      { label: '1. Doanh thu xe Bảo hành', d: day.revWarranty, m: mtd.revWarranty, tk: 'revWarranty' },
      { sub: true, label: '1.1 DT phụ tùng bảo hành', d: day.revWarrantyParts, m: mtd.revWarrantyParts, tk: 'revWarrantyParts' },
      { sub: true, label: '1.2 CLĐ bảo hành', d: day.revWarrantyLabor, m: mtd.revWarrantyLabor, tk: 'revWarrantyLabor' },
      { sub: true, label: 'Trong đó: DT xe Update PM', d: day.revUpdatePm, m: mtd.revUpdatePm },
      { label: '2. Doanh thu xe Sửa chữa (SC)', d: day.revRepair, m: mtd.revRepair, tk: 'revRepair' },
      { sub: true, label: '2.1 DT phụ tùng sửa chữa', d: day.revRepairParts, m: mtd.revRepairParts, tk: 'revRepairParts' },
      { sub: true, label: '2.2 CLĐ sửa chữa', d: day.revRepairLabor, m: mtd.revRepairLabor, tk: 'revRepairLabor' },
      { label: '3. Doanh thu xe Đồng sơn (ĐS)', d: day.revBodyPaint, m: mtd.revBodyPaint, tk: 'revBodyPaint' },
      { sub: true, label: '3.1 DT PT & vật tư sơn', d: day.revBodyPaintParts, m: mtd.revBodyPaintParts, tk: 'revBodyPaintParts' },
      { sub: true, label: '3.2 CLĐ đồng sơn', d: day.revBodyPaintLabor, m: mtd.revBodyPaintLabor, tk: 'revBodyPaintLabor' },
      { label: '4. Doanh thu Nội bộ', d: day.revInternal, m: mtd.revInternal, tk: 'revInternal' },
      { total: true, label: 'TỔNG DOANH THU DVPT', d: day.revTotal, m: mtd.revTotal, tk: 'revTotal' },

      { sec: true, label: 'III. PHỤ KIỆN · VỎ XE · CARCARE' },
      { label: 'Doanh thu Phụ kiện', d: day.revAccessories, m: mtd.revAccessories, tk: 'revAccessories' },
      { label: 'Doanh thu Vỏ xe (Lốp)', d: day.revTires, m: mtd.revTires },
      { label: 'Doanh thu Carcare', d: day.revCarcare, m: mtd.revCarcare },
    ];

    const cvdvRows = TL_ACTIVE_CVDVS.map((c) => {
      const rec = (rev.cvdv && rev.cvdv[c.key]) || { day: 0, mtd: 0 };
      const tg = Number(TL.revCvdvTargets[c.key] ?? c.target) || 0;
      const tgHtml = TL.revEditMode
        ? `<input type="number" class="fi" style="width:120px;padding:4px 6px;font-size:12px;text-align:right" value="${tg}" onchange="window.TLApp.setCvdvTarget('${c.key}', this.value)">`
        : tlNum(tg);
      return `<tr>
        <td><strong>${tlEsc(c.label)}</strong><div class="fs10 fc-muted">${tlEsc(c.fullName)}</div></td>
        <td style="text-align:right">${tlNum(rec.day)}</td>
        <td style="text-align:right;font-weight:700;color:var(--vf)">${tlNum(rec.mtd)}</td>
        <td style="text-align:right">${tgHtml}</td>
        <td>${pctHtml(rec.mtd, tg)}</td>
      </tr>`;
    }).join('');

    return `
      ${
        !data.dailyRevenue
          ? `<div class="tl-callout">
              <div><strong>💡 Chưa nạp số liệu Doanh thu ngày từ DMS:</strong> Bấm <strong>☁️ Đồng bộ DMS</strong> (sau khi quét tab 💰 Doanh thu trên Userscript DMS) để tự động đổ toàn bộ số liệu tháng ${monthNum} vào bảng 5 cột này.</div>
              <button class="btn btn-primary btn-sm" onclick="window.TLApp.openSyncModal()">☁️ Đồng bộ ngay</button>
            </div>`
          : ''
      }

      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">💰 BÁO CÁO DỊCH VỤ PHỤ TÙNG THÁNG ${monthNum}/${now.getFullYear()} (5 CỘT CHUẨN S42001)</div>
          <div class="tl-filter-bar">
            <button class="btn btn-ghost btn-sm" onclick="window.TLApp.toggleRevEdit()">${TL.revEditMode ? '✅ Xong chỉnh chỉ tiêu' : '✏️ Sửa chỉ tiêu tháng'}</button>
            <button class="btn btn-primary btn-sm" onclick="window.TLApp.copyRevZalo()">📋 Copy Zalo cuối ngày</button>
          </div>
        </div>
        <div class="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>XDV XE VINFAST SA ĐÉC</th>
                <th style="text-align:right">TỔNG PS TRONG NGÀY</th>
                <th style="text-align:right">LUỸ KẾ T.${monthNum}</th>
                <th style="text-align:right">CHỈ TIÊU T.${monthNum}</th>
                <th>% THỰC HIỆN</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((r) => {
                  if (r.sec) return `<tr class="tl-rev-sec"><td colspan="5">${r.label}</td></tr>`;
                  const cls = r.total ? 'tl-rev-total' : r.sub ? 'tl-rev-sub' : '';
                  const tgVal = r.tk ? t[r.tk] : null;
                  return `<tr class="${cls}">
                    <td>${r.label}</td>
                    <td style="text-align:right">${tlNum(r.d)}</td>
                    <td style="text-align:right;font-weight:${r.total ? '800' : '600'}">${tlNum(r.m)}</td>
                    <td style="text-align:right">${r.tk ? targetCell(r.tk, tgVal) : '—'}</td>
                    <td>${r.tk ? pctHtml(r.m, tgVal) : '—'}</td>
                  </tr>`;
                })
                .join('')}
              <tr class="tl-rev-sec"><td colspan="5">IV. DOANH THU 5 CVDV ĐANG LÀM VIỆC (ĐÃ LOẠI CVDV ĐÃ NGHỈ)</td></tr>
              ${cvdvRows}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTabParts(data) {
    const items = data.partsItems || [];
    const red = items.filter((x) => x.severity === 'RED').length;
    const vor = items.filter((x) => /VOR/i.test(String(x.orderType))).length;

    return `
      <div class="tl-kpi-row">
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Tổng đơn phụ tùng theo dõi</div>
          <div class="tl-kpi-num blue">${items.length}</div>
          <div class="tl-kpi-sub">Từ DMS &amp; Kho PT nội bộ</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Đơn VOR / Urgent VOR</div>
          <div class="tl-kpi-num warn">${vor}</div>
          <div class="tl-kpi-sub">Đơn khách / bảo hành ưu tiên</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Cảnh báo đỏ (PT-01..06)</div>
          <div class="tl-kpi-num ${red > 0 ? 'danger' : 'green'}">${red}</div>
          <div class="tl-kpi-sub">Quá ETA / Chưa lắp / Sai loại đơn</div>
        </div>
        <div class="tl-kpi">
          <div class="tl-kpi-lbl">Liên kết Kho PT 3S</div>
          <div class="tl-kpi-num green" style="font-size:15px;margin-top:10px">
            <button class="btn btn-primary btn-sm" onclick="typeof goPane==='function'&&goPane('pane-kho')">📦 Mở Kho PT →</button>
          </div>
          <div class="tl-kpi-sub">Đồng bộ dữ liệu đặt hàng kho</div>
        </div>
      </div>

      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">📦 Danh sách kiểm soát đơn đặt hàng Phụ tùng (${items.length})</div>
        </div>
        <div class="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Mã đơn (PO)</th>
                <th>Loại đơn</th>
                <th>Biển số / WO</th>
                <th>CVDV</th>
                <th>Chi tiết / Phụ tùng</th>
                <th>ETA / Dự kiến</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              ${
                items.length > 0
                  ? items
                      .slice(0, 80)
                      .map(
                        (p) => `<tr class="${p.severity === 'RED' ? 'row-danger' : ''}">
                          <td><strong class="mono">${tlEsc(p.orderNumber)}</strong></td>
                          <td><span class="tl-tag ${/URGENT/i.test(p.orderType) ? 'danger' : /VOR/i.test(p.orderType) ? 'warn' : 'blue'}">${tlEsc(p.orderType)}</span></td>
                          <td><strong>${tlEsc(p.plate)}</strong><div class="fs10 fc-muted mono">${tlEsc(p.workOrderNumber)}</div></td>
                          <td>${tlEsc(p.cvdvFullName)}</td>
                          <td>${tlEsc(p.partSummary)}</td>
                          <td>${tlFmtDate(p.etaDate)}</td>
                          <td><span class="tl-tag ${p.severity === 'RED' ? 'danger' : p.severity === 'YELLOW' ? 'warn' : 'ok'}">${tlEsc(p.statusLabel)}</span></td>
                        </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--muted)">Chưa có đơn phụ tùng VOR cần cảnh báo.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTabTier2() {
    const filtered = TL.lessons.filter((l) => TL.lessonFilter === 'ALL' || l.type === TL.lessonFilter);

    return `
      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">🧠 Sổ tay Bài học Cấp 2 trả về (${TL.lessons.filter((x) => x.enabled !== false).length}/${TL.lessons.length} đang bật)</div>
          <div class="tl-filter-bar">
            ${['ALL', 'WC', 'WT']
              .map(
                (t) =>
                  `<button class="tl-pill ${TL.lessonFilter === t ? 'active' : ''}" onclick="window.TLApp.setLessonFilter('${t}')">${t === 'ALL' ? 'Tất cả' : t === 'WC' ? 'Bảo hành (WC)' : 'Cứu hộ (WT)'}</button>`
              )
              .join('')}
            <button class="btn btn-primary btn-sm" onclick="window.TLApp.addLessonPrompt()">＋ Thêm bài học mới</button>
          </div>
        </div>
        <div class="tl-panel-body">
          <div class="tl-lesson-grid">
            ${filtered
              .map(
                (l) => `<div class="tl-lesson-card ${l.enabled === false ? 'off' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                    <div style="display:flex;gap:6px;align-items:center">
                      <span class="tl-tag ${l.type === 'WT' ? 'warn' : 'blue'}">${tlEsc(l.type)}</span>
                      <span class="tl-tag ${l.severity === 'RED' ? 'danger' : 'warn'}">${tlEsc(l.ruleId)}</span>
                    </div>
                    <label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;cursor:pointer;color:var(--muted)">
                      <input type="checkbox" ${l.enabled !== false ? 'checked' : ''} onchange="window.TLApp.toggleLesson('${tlEsc(l.id)}')">
                      <span>Áp dụng</span>
                    </label>
                  </div>
                  <div style="font-size:13px;font-weight:800;color:var(--text)">${tlEsc(l.title)}</div>
                  <div style="font-size:12px;color:var(--dim);line-height:1.45">👉 ${tlEsc(l.action)}</div>
                  ${l.example ? `<div class="fs11 fc-muted">Ví dụ S42001: ${tlEsc(l.example)}</div>` : ''}
                </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  function computeWtCalc(c) {
    const gmapsKm = Math.max(0, Number(c.gmapsKm) || 0);
    const dmsKm = Math.max(0, Number(c.dmsKm) || 0);
    const a1 = Math.max(0, Number(c.a1) || 0);
    const arrivalMin = Math.max(0, Number(c.arrivalMin) || 0);
    const pullFee = Math.max(0, Number(c.pullFee) || 0);
    const craneFee = Math.max(0, Number(c.craneFee) || 0);
    const rollers = Math.max(0, Math.round(Number(c.rollers) || 0));
    const tollFee = Math.max(0, Number(c.tollFee) || 0);
    const proposed = Math.max(0, Number(c.proposed) || 0);

    // WT-02: So lệch km ±2%
    const kmDiffPct = gmapsKm > 0 ? ((dmsKm - gmapsKm) / gmapsKm) * 100 : 0;
    const kmOver = gmapsKm > 0 && kmDiffPct > 2;
    const kmUnder = gmapsKm > 0 && kmDiffPct < -2;

    // WT-06: Thời gian cho phép (60p cho 30km đầu + 10p mỗi block 10km làm tròn lên)
    const refKm = gmapsKm > 0 ? gmapsKm : dmsKm;
    const extraBlocks = refKm > 30 ? Math.ceil((refKm - 30) / 10) : 0;
    const allowedMin = 60 + extraBlocks * 10;
    const onTime = arrivalMin <= allowedMin;

    // WT-07: CPCH = (A + A1 * max(0, round(B) - 10) + C) * D * E
    const B = Math.round(refKm);
    const A = 850000;
    const overKm = Math.max(0, B - 10);
    const overKmFee = overKm * a1;
    const rollerFee = rollers * 100000;
    const C = pullFee + craneFee + rollerFee + tollFee;

    const rawD = c.timeSlot === 'peak' ? 1.5 : c.timeSlot === 'night' || c.timeSlot === 'holiday' ? 2 : 1;
    const D = onTime ? rawD : 1;
    const E = onTime ? 1.15 : 1;

    const baseSum = A + overKmFee + C;
    const expectedBeforeVat = Math.round(baseSum * D * E);
    const expectedAfterVat = Math.round(expectedBeforeVat * 1.08);
    const diff = proposed - expectedBeforeVat;

    const errors = [];
    if (kmOver) errors.push(`Km Google Maps ${gmapsKm}km, WT khai ${dmsKm}km (lệch +${kmDiffPct.toFixed(1)}% > 2%) -> sửa B = ${B}km.`);
    if (!onTime) errors.push(`CHV tới nơi sau ${arrivalMin} phút > ${allowedMin} phút cho phép -> bỏ toàn bộ phụ phí điều phối (E=1) và phụ phí giờ (D=1).`);
    if (pullFee > 1000000) errors.push(`Chi phí kéo xe ${tlVnd(pullFee)} vượt trần 1.000.000đ.`);
    if (craneFee > 3000000) errors.push(`Chi phí cẩu xe ${tlVnd(craneFee)} vượt trần 3.000.000đ.`);
    if (proposed > 0 && Math.abs(diff) > 1000) {
      errors.push(`Số tiền đề xuất ${tlVnd(proposed)} lệch ${tlVnd(Math.abs(diff))} so với CPCH chuẩn (${tlVnd(expectedBeforeVat)} trước VAT).`);
    }

    const noteParts = ['850k (10km đầu)'];
    if (overKm > 0) noteParts.push(`${Math.round(overKmFee / 1000)}k (${overKm}km vượt x ${Math.round(a1 / 1000)}k)`);
    if (tollFee > 0) noteParts.push(`${Math.round(tollFee / 1000)}k (vé chưa VAT)`);
    if (pullFee > 0) noteParts.push(`${Math.round(pullFee / 1000)}k (kéo xe)`);
    if (craneFee > 0) noteParts.push(`${Math.round(craneFee / 1000)}k (cẩu xe)`);
    if (rollerFee > 0) noteParts.push(`${Math.round(rollerFee / 1000)}k (${rollers} con lăn)`);
    let cpchNote = `CPCH = ${noteParts.join(' + ')}`;
    if (D > 1 || E > 1) cpchNote = `CPCH = (${noteParts.join(' + ')}) x ${D} x ${E}`;
    cpchNote += ` = ${tlVnd(expectedBeforeVat)} (trước VAT 8%)`;

    const returnComment =
      errors.length > 0
        ? errors.map((e, i) => `${i + 1}. ${e}`).join(' ')
        : 'Đạt công thức CPCH & thời gian tiếp cận (kiểm tra đủ 9 nhóm ảnh + biên bản 3 chữ ký).';

    return {
      B,
      overKm,
      overKmFee,
      rollerFee,
      C,
      allowedMin,
      onTime,
      D,
      E,
      kmDiffPct,
      kmOver,
      kmUnder,
      expectedBeforeVat,
      expectedAfterVat,
      diff,
      errors,
      cpchNote,
      returnComment,
    };
  }

  function renderTabWtCalc() {
    const c = TL.wtCalc;
    const r = computeWtCalc(c);
    const gmapsUrl = c.rsaLocation
      ? `https://www.google.com/maps/dir/${encodeURIComponent(c.rsaLocation)}/${TL_DEALER_GMAPS_DEST}/?hl=vi`
      : `https://www.google.com/maps/dir//${TL_DEALER_GMAPS_DEST}/?hl=vi`;

    return `
      <div class="tl-panel">
        <div class="tl-panel-hdr">
          <div class="tl-panel-title">🧮 Máy tính nhanh CPCH &amp; Kiểm tra thời gian tiếp cận (VF_HM57)</div>
          <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm" style="text-decoration:none">🗺️ Mở Google Maps về Sa Đéc</a>
        </div>
        <div class="tl-panel-body">
          <div class="tl-calc-grid">
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
              <div class="form-group" style="grid-column:1 / -1">
                <label class="form-label">Vị trí xe trên RSA (để mở nhanh Google Maps)</label>
                <input class="fi" value="${tlEsc(c.rsaLocation)}" placeholder="VD: Tân Long, Thanh Bình, Đồng Tháp hoặc tọa độ" onchange="window.TLApp.setWtCalc('rsaLocation', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Km Google Maps (1 chiều ngắn nhất)</label>
                <input type="number" step="0.1" class="fi" value="${c.gmapsKm}" oninput="window.TLApp.setWtCalc('gmapsKm', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Km CVDV khai trên DMS</label>
                <input type="number" step="0.1" class="fi" value="${c.dmsKm}" oninput="window.TLApp.setWtCalc('dmsKm', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Đơn giá km vượt A1 (VNĐ/km)</label>
                <input type="number" step="1000" class="fi" value="${c.a1}" oninput="window.TLApp.setWtCalc('a1', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Thời gian CHV tiếp cận (phút)</label>
                <input type="number" class="fi" value="${c.arrivalMin}" oninput="window.TLApp.setWtCalc('arrivalMin', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Khung giờ thực hiện (hệ số D)</label>
                <select class="fi" onchange="window.TLApp.setWtCalc('timeSlot', this.value)">
                  <option value="normal" ${c.timeSlot === 'normal' ? 'selected' : ''}>Bình thường (D = 1)</option>
                  <option value="peak" ${c.timeSlot === 'peak' ? 'selected' : ''}>Cao điểm 07–09h / 16–19h (D = 1,5)</option>
                  <option value="night" ${c.timeSlot === 'night' ? 'selected' : ''}>Ban đêm 21–07h (D = 2)</option>
                  <option value="holiday" ${c.timeSlot === 'holiday' ? 'selected' : ''}>Ngày lễ (D = 2)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Số tiền XDV đề xuất (trước VAT)</label>
                <input type="number" step="1000" class="fi" value="${c.proposed}" oninput="window.TLApp.setWtCalc('proposed', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Kéo xe (≤ 1.000.000đ)</label>
                <input type="number" step="50000" class="fi" value="${c.pullFee}" oninput="window.TLApp.setWtCalc('pullFee', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Cẩu xe (≤ 3.000.000đ)</label>
                <input type="number" step="50000" class="fi" value="${c.craneFee}" oninput="window.TLApp.setWtCalc('craneFee', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Số con lăn (100k/cái)</label>
                <input type="number" min="0" class="fi" value="${c.rollers}" oninput="window.TLApp.setWtCalc('rollers', this.value)">
              </div>
              <div class="form-group">
                <label class="form-label">Vé cầu đường / phà (chưa VAT)</label>
                <input type="number" step="1000" class="fi" value="${c.tollFee}" oninput="window.TLApp.setWtCalc('tollFee', this.value)">
              </div>
            </div>

            <div class="tl-calc-result">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <span class="tl-kpi-lbl">Kết quả thẩm định nhanh WT</span>
                <span class="tl-tag ${r.errors.length === 0 ? 'ok' : 'danger'}">${r.errors.length === 0 ? '🟢 HỢP LỆ' : `🔴 ${r.errors.length} LỖI CẦN SỬA`}</span>
              </div>
              <div class="tl-calc-big">${tlVnd(r.expectedBeforeVat)}</div>
              <div class="fs11 fc-muted" style="margin-bottom:10px">Trước VAT 8% · Sau VAT 8%: <strong>${tlVnd(r.expectedAfterVat)}</strong></div>

              <div class="tl-calc-row"><span>Km làm tròn (B) / Lệch ±2%</span><strong>${r.B} km (${r.kmDiffPct >= 0 ? '+' : ''}${r.kmDiffPct.toFixed(1)}%)</strong></div>
              <div class="tl-calc-row"><span>Thời gian cho phép (WT-06)</span><span class="tl-tag ${r.onTime ? 'ok' : 'danger'}">${c.arrivalMin}p / ${r.allowedMin}p (${r.onTime ? 'Đạt' : 'Trễ -> D=1, E=1'})</span></div>
              <div class="tl-calc-row"><span>Hệ số D × E áp dụng</span><strong>D = ${r.D} × E = ${r.E}</strong></div>
              <div class="tl-calc-row"><span>Chi phí phát sinh C</span><strong>${tlVnd(r.C)}</strong></div>
              <div class="tl-calc-row"><span>Chênh lệch với số đề xuất</span><strong style="color:${Math.abs(r.diff) > 1000 ? 'var(--danger)' : 'var(--ok)'}">${r.diff >= 0 ? '+' : ''}${tlVnd(r.diff)}</strong></div>

              <div style="margin-top:12px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                  <strong class="fs11">Mẫu ghi chú CPCH chuẩn (WT-08):</strong>
                  <button class="btn btn-ghost btn-sm" onclick="window.TLApp.copyTa('tl-wt-note')">📋 Copy mẫu</button>
                </div>
                <textarea id="tl-wt-note" class="tl-zalo-ta" rows="2">${tlEsc(r.cpchNote)}</textarea>
              </div>
              <div style="margin-top:10px">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
                  <strong class="fs11">Comment trả về DMS / nhắc CVDV:</strong>
                  <button class="btn btn-primary btn-sm" onclick="window.TLApp.copyTa('tl-wt-cmt')">📋 Copy comment</button>
                </div>
                <textarea id="tl-wt-cmt" class="tl-zalo-ta" rows="3">${tlEsc(r.returnComment)}</textarea>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ============================================================
  // RENDER: PANE KHO XE MỚI (pane-khoxemoi)
  // ============================================================
  function getCombinedVehicles() {
    const synced = TL.syncPayload?.vehicleStock || null;
    const inStock = [...(synced?.inStockList || [])];
    const onOrder = [...(synced?.onOrderList || [])];
    const reserved = [...(synced?.reservedList || [])];
    const receivable = [...(synced?.receivableList || [])];

    for (const mv of TL.manualVehicles || []) {
      const row = Object.assign({ sourceType: 'manual' }, mv);
      if (row.bucket === 'IN_STOCK') inStock.push(row);
      else if (row.bucket === 'RESERVED') reserved.push(row);
      else onOrder.push(row);
    }

    const modelMap = new Map();
    const add = (it, field) => {
      const key = it.model || 'Chưa rõ dòng xe';
      if (!modelMap.has(key)) modelMap.set(key, { model: key, inStock: 0, onOrder: 0, reserved: 0, total: 0, colors: new Map() });
      const m = modelMap.get(key);
      const q = Number(it.quantity) || 1;
      m[field] += q;
      m.total += q;
      if (it.color && it.color !== '--') m.colors.set(it.color, (m.colors.get(it.color) || 0) + q);
    };
    inStock.forEach((x) => add(x, 'inStock'));
    onOrder.forEach((x) => add(x, 'onOrder'));
    reserved.forEach((x) => add(x, 'reserved'));

    const byModel = [...modelMap.values()]
      .map((m) => ({
        model: m.model,
        inStock: m.inStock,
        onOrder: m.onOrder,
        reserved: m.reserved,
        total: m.total,
        colorsText: [...m.colors.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} (${n})`).join(', ') || '—',
      }))
      .sort((a, b) => b.total - a.total || a.model.localeCompare(b.model));

    const inStockCount = inStock.reduce((s, x) => s + (Number(x.quantity) || 1), 0);
    const onOrderCount = onOrder.reduce((s, x) => s + (Number(x.quantity) || 1), 0);
    const reservedCount = reserved.reduce((s, x) => s + (Number(x.quantity) || 1), 0);
    const totalAll = inStockCount + onOrderCount + reservedCount;

    const zaloLines = [
      `BÁO CÁO TỒN KHO XE MỚI — VINFAST HUY TIẾN DŨNG SA ĐÉC (${tlFmtDate(new Date())})`,
      `Tổng xe: ${totalAll} xe (Sẵn kho: ${inStockCount} | Đang đặt/chờ về: ${onOrderCount} | Giữ chỗ: ${reservedCount})`,
      '',
      ...byModel.map((m, i) => `${i + 1}. ${m.model}: ${m.total} xe (Kho ${m.inStock} · Đặt ${m.onOrder}${m.reserved ? ` · Giữ ${m.reserved}` : ''})${m.colorsText !== '—' ? ` [${m.colorsText}]` : ''}`),
    ];

    return { inStock, onOrder, reserved, receivable, byModel, inStockCount, onOrderCount, reservedCount, totalAll, zaloMessage: zaloLines.join('\n') };
  }

  function renderKhoXeMoi() {
    const root = document.getElementById('pane-khoxemoi');
    if (!root) return;

    const v = getCombinedVehicles();
    const vTabs = [
      { id: 'models', label: `📊 Theo dòng xe (${v.byModel.length})` },
      { id: 'on_order', label: `🚚 Xe đang đặt (${v.onOrderCount})` },
      { id: 'in_stock', label: `🏢 Sẵn kho & Giữ chỗ (${v.inStockCount + v.reservedCount})` },
      { id: 'receivable', label: `💳 Công nợ đối chiếu (${v.receivable.length})` },
    ];

    const q = String(TL.vehSearch || '').trim().toLowerCase();
    const matchItem = (it) => {
      if (TL.vehModelFilter !== 'ALL' && it.model !== TL.vehModelFilter) return false;
      if (q) {
        const hay = `${it.model} ${it.color} ${it.vin || ''} ${it.orderNumber || ''} ${it.statusLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    let bodyHtml = '';
    if (TL.vehTab === 'models') {
      bodyHtml = `
        <div class="tl-panel">
          <div class="tl-panel-hdr">
            <div class="tl-panel-title">📊 Bảng tổng hợp số lượng theo từng Dòng xe</div>
            <button class="btn btn-primary btn-sm" onclick="window.TLApp.openAddVehicleModal()">＋ Thêm xe / đơn đặt</button>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dòng xe</th>
                  <th style="text-align:right">Sẵn kho</th>
                  <th style="text-align:right">Đang đặt</th>
                  <th style="text-align:right">Giữ chỗ</th>
                  <th style="text-align:right">Tổng</th>
                  <th>Tỷ lệ</th>
                  <th>Phân bổ màu sắc</th>
                </tr>
              </thead>
              <tbody>
                ${
                  v.byModel.length > 0
                    ? v.byModel
                        .map((m) => {
                          const pStock = m.total ? (m.inStock / m.total) * 100 : 0;
                          const pOrd = m.total ? (m.onOrder / m.total) * 100 : 0;
                          const pRes = m.total ? (m.reserved / m.total) * 100 : 0;
                          return `<tr>
                            <td><strong>${tlEsc(m.model)}</strong></td>
                            <td style="text-align:right;color:var(--ok);font-weight:700">${m.inStock}</td>
                            <td style="text-align:right;color:var(--warn);font-weight:700">${m.onOrder}</td>
                            <td style="text-align:right;color:var(--vf)">${m.reserved}</td>
                            <td style="text-align:right"><span class="tl-tag blue">${m.total}</span></td>
                            <td><div class="tl-model-bar"><div class="tl-mb-stock" style="width:${pStock}%"></div><div class="tl-mb-order" style="width:${pOrd}%"></div><div class="tl-mb-res" style="width:${pRes}%"></div></div></td>
                            <td class="fs11">${tlEsc(m.colorsText)}</td>
                          </tr>`;
                        })
                        .join('') +
                      `<tr class="tl-rev-total"><td>TỔNG CỘNG</td><td style="text-align:right;color:var(--ok)">${v.inStockCount}</td><td style="text-align:right;color:var(--warn)">${v.onOrderCount}</td><td style="text-align:right;color:var(--vf)">${v.reservedCount}</td><td style="text-align:right">${v.totalAll}</td><td></td><td></td></tr>`
                    : `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--muted)">Chưa có dữ liệu xe mới. Bấm <strong>＋ Thêm xe / đơn đặt</strong> hoặc <strong>☁️ Đồng bộ từ DMS</strong> (hoặc thử Dữ liệu mẫu).</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (TL.vehTab === 'on_order' || TL.vehTab === 'in_stock') {
      const list = (TL.vehTab === 'on_order' ? v.onOrder : [...v.inStock, ...v.reserved]).filter(matchItem);
      const modelOpts = ['ALL', ...v.byModel.map((m) => m.model)];
      bodyHtml = `
        <div class="tl-panel">
          <div class="tl-panel-hdr">
            <div class="tl-panel-title">${TL.vehTab === 'on_order' ? '🚚 Danh sách xe đang đặt / chờ về' : '🏢 Danh sách xe sẵn kho & giữ chỗ'} (${list.reduce((s, x) => s + (Number(x.quantity) || 1), 0)} xe)</div>
            <div class="tl-filter-bar">
              <select class="fi" style="width:auto;padding:5px 8px;font-size:12px" onchange="window.TLApp.setVehModel(this.value)">
                ${modelOpts.map((m) => `<option value="${tlEsc(m)}" ${TL.vehModelFilter === m ? 'selected' : ''}>${m === 'ALL' ? 'Tất cả dòng xe' : tlEsc(m)}</option>`).join('')}
              </select>
              <input class="fi" style="width:170px;padding:5px 8px;font-size:12px" value="${tlEsc(TL.vehSearch)}" placeholder="Tìm VIN, mã đơn, màu..." oninput="window.TLApp.setVehSearch(this.value)">
              <button class="btn btn-primary btn-sm" onclick="window.TLApp.openAddVehicleModal()">＋ Thêm</button>
            </div>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã đơn / VIN</th>
                  <th>Dòng xe &amp; Màu</th>
                  <th style="text-align:right">SL</th>
                  <th>Trạng thái</th>
                  <th>ETA / Kho</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                ${
                  list.length > 0
                    ? list
                        .map(
                          (x) => `<tr>
                            <td><strong class="mono">${tlEsc(x.orderNumber || x.vin || '—')}</strong>${x.orderNumber && x.vin ? `<div class="fs10 fc-muted mono">${tlEsc(x.vin)}</div>` : ''}</td>
                            <td><strong>${tlEsc(x.model)}</strong><div class="fs11 fc-muted">Màu: ${tlEsc(x.color || '—')}</div></td>
                            <td style="text-align:right"><strong>${x.quantity || 1}</strong></td>
                            <td><span class="tl-tag ${x.bucket === 'IN_STOCK' ? 'ok' : x.bucket === 'RESERVED' ? 'blue' : 'warn'}">${tlEsc(x.statusLabel || x.bucket)}</span></td>
                            <td class="fs11">${x.etaDate ? `ETA: <b>${tlFmtDate(x.etaDate)}</b>` : tlEsc(x.warehouse || '—')}</td>
                            <td>${x.sourceType === 'manual' ? `<button class="btn btn-ghost btn-sm" onclick="window.TLApp.delManualVehicle('${tlEsc(x.id)}')">🗑️</button>` : '<span class="fs10 fc-muted">DMS</span>'}</td>
                          </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">Không có xe nào khớp bộ lọc.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="tl-panel">
          <div class="tl-panel-hdr">
            <div class="tl-panel-title">💳 Đối chiếu công nợ bán hàng (receivable-reconciliations)</div>
          </div>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Mã chứng từ / VIN</th><th>Dòng xe</th><th>Trạng thái</th><th style="text-align:right">Tổng tiền</th><th style="text-align:right">Còn lại</th></tr></thead>
              <tbody>
                ${
                  v.receivable.length > 0
                    ? v.receivable
                        .map(
                          (r) => `<tr>
                            <td><strong class="mono">${tlEsc(r.orderNumber || r.vin || '—')}</strong></td>
                            <td>${tlEsc(r.model || '—')}</td>
                            <td><span class="tl-tag blue">${tlEsc(r.statusLabel || '—')}</span></td>
                            <td style="text-align:right">${tlVnd(r.amount)}</td>
                            <td style="text-align:right;color:var(--danger);font-weight:700">${tlVnd(r.outstandingAmount)}</td>
                          </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">Chưa có dòng đối chiếu công nợ từ DMS.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="tl-shell">
        <div class="tl-hero tl-hero-sales">
          <div>
            <div class="tl-hero-title">
              <span>🚗 Quản lý Tồn Kho Xe Mới &amp; Xe Đang Đặt</span>
              <span class="tl-hero-ver">Bán Hàng 3S</span>
            </div>
            <div class="tl-hero-sub">Theo dõi tổng tồn kho xe mới, phân bổ theo dòng xe &amp; màu sắc, xe đang đặt nhà máy &amp; đối chiếu công nợ DMS</div>
          </div>
          <div class="tl-hero-actions">
            <button class="tl-btn-hero tl-btn-solid" onclick="window.TLApp.openAddVehicleModal()">＋ Thêm xe / đơn đặt</button>
            <button class="tl-btn-hero" onclick="window.TLApp.openSyncModal()">☁️ Đồng bộ DMS</button>
            <button class="tl-btn-hero" onclick="window.TLApp.copyVehZalo()">📋 Báo cáo Zalo</button>
            <button class="tl-btn-hero" onclick="window.TLApp.exportVehExcel()">📥 Xuất Excel</button>
          </div>
        </div>

        <div class="tl-kpi-row">
          <div class="tl-kpi">
            <div class="tl-kpi-lbl">Tổng xe mới &amp; đang đặt</div>
            <div class="tl-kpi-num blue">${v.totalAll}</div>
            <div class="tl-kpi-sub">${v.byModel.length} dòng xe</div>
          </div>
          <div class="tl-kpi">
            <div class="tl-kpi-lbl">Sẵn tại kho / Showroom</div>
            <div class="tl-kpi-num green">${v.inStockCount}</div>
            <div class="tl-kpi-sub">Sẵn sàng giao ngay</div>
          </div>
          <div class="tl-kpi">
            <div class="tl-kpi-lbl">Xe đang đặt / Chờ về</div>
            <div class="tl-kpi-num warn">${v.onOrderCount}</div>
            <div class="tl-kpi-sub">${v.onOrder.length} đơn / xe chờ về</div>
          </div>
          <div class="tl-kpi">
            <div class="tl-kpi-lbl">Đã giữ chỗ / Đặt cọc</div>
            <div class="tl-kpi-num">${v.reservedCount}</div>
            <div class="tl-kpi-sub">Công nợ: <b>${v.receivable.length}</b> dòng</div>
          </div>
        </div>

        <div class="tl-tabs-wrap">
          ${vTabs.map((t) => `<button class="tl-tab ${TL.vehTab === t.id ? 'active' : ''}" onclick="window.TLApp.setVehTab('${t.id}')">${t.label}</button>`).join('')}
        </div>

        ${bodyHtml}
      </div>
    `;
    updateTroLyBadges();
  }

  // ============================================================
  // MODALS: Đồng bộ DMS (Gist / JSON / Demo) & Thêm Xe Mới
  // ============================================================
  function ensureModals() {
    if (!document.getElementById('modal-tl-sync')) {
      const m1 = document.createElement('div');
      m1.className = 'overlay';
      m1.id = 'modal-tl-sync';
      m1.innerHTML = `
        <div class="modal modal-lg">
          <div class="modal-hdr">
            <span class="modal-title">☁️ Đồng bộ dữ liệu từ Trợ lý DMS VinFast (S42001)</span>
            <span class="modal-close" onclick="closeModal('modal-tl-sync')">✕</span>
          </div>
          <div class="modal-body">
            <div class="tl-callout" style="margin-bottom:14px">
              <div>
                <strong>🔒 An toàn 100% chỉ đọc DMS:</strong> Trợ lý Userscript chạy trên trình duyệt đã đăng nhập DMS đẩy dữ liệu sang đây qua <strong>Secret GitHub Gist</strong> hoặc <strong>Copy / Dán JSON</strong> — không lưu mật khẩu DMS.
              </div>
              <a href="${TL_USERSCRIPT_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="text-decoration:none">⬇️ Cài / Cập nhật Userscript DMS</a>
            </div>

            <div class="form-grid g2 mb12">
              <div class="form-group">
                <label class="form-label">GitHub Gist ID (đồng bộ tự động)</label>
                <input class="fi mono" id="tl-sync-gist-id" placeholder="Dán Gist ID từ tab Cấu hình Userscript">
              </div>
              <div class="form-group">
                <label class="form-label">GitHub Token (quyền gist)</label>
                <input type="password" class="fi mono" id="tl-sync-gist-token" placeholder="ghp_... hoặc github_pat_...">
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
              <button class="btn btn-primary" onclick="window.TLApp.pullFromGist()">🔄 Tải mới nhất từ Secret Gist</button>
              <button class="btn btn-ghost" onclick="window.TLApp.loadDemoData()">🧪 Nạp dữ liệu mẫu xem thử giao diện</button>
              <button class="btn btn-ghost" onclick="window.TLApp.clearSync()">🗑️ Xóa bản đồng bộ đang lưu</button>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:14px">
              <label class="form-label">Hoặc dán trực tiếp gói JSON từ nút "Copy gói dữ liệu" trên Userscript DMS:</label>
              <textarea class="tl-zalo-ta mono" id="tl-sync-json-input" rows="5" placeholder='{"schemaVersion":2,"dealerCode":"S42001",...}'></textarea>
              <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                <button class="btn btn-primary btn-sm" onclick="window.TLApp.importPastedJson()">✅ Nạp gói JSON này</button>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" onclick="closeModal('modal-tl-sync')">Đóng</button>
          </div>
        </div>
      `;
      document.body.appendChild(m1);
    }

    if (!document.getElementById('modal-tl-veh')) {
      const m2 = document.createElement('div');
      m2.className = 'overlay';
      m2.id = 'modal-tl-veh';
      m2.innerHTML = `
        <div class="modal">
          <div class="modal-hdr">
            <span class="modal-title">🚗 Thêm Xe Mới / Đơn Đặt Xe</span>
            <span class="modal-close" onclick="closeModal('modal-tl-veh')">✕</span>
          </div>
          <div class="modal-body">
            <div class="form-grid g2 mb12">
              <div class="form-group">
                <label class="form-label req">Dòng xe</label>
                <select class="fi" id="tl-v-model">
                  <option>VF 3</option><option>VF 5 Plus</option><option>VF 6 Eco</option><option>VF 6 Plus</option>
                  <option>VF 7 Eco</option><option>VF 7 Plus</option><option>VF 8 Eco</option><option>VF 8 Plus</option>
                  <option>VF 9 Plus</option><option>Minio Green</option><option>Herio Green</option><option>Nerio Green</option><option>Limo Green</option><option>EC Van</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label req">Trạng thái</label>
                <select class="fi" id="tl-v-bucket">
                  <option value="IN_STOCK">🟢 Sẵn tại kho / Showroom</option>
                  <option value="ON_ORDER">🟡 Đang đặt / Chờ về</option>
                  <option value="RESERVED">🔵 Đã giữ chỗ / Đặt cọc</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Màu ngoại thất</label>
                <input class="fi" id="tl-v-color" placeholder="VD: Trắng, Đỏ, Vàng, Xanh...">
              </div>
              <div class="form-group">
                <label class="form-label">Số lượng</label>
                <input type="number" min="1" class="fi" id="tl-v-qty" value="1">
              </div>
              <div class="form-group">
                <label class="form-label">Mã đơn đặt / Số VIN</label>
                <input class="fi mono" id="tl-v-code" placeholder="VD: S42001-VO-2612-01 hoặc RLLV...">
              </div>
              <div class="form-group">
                <label class="form-label">Dự kiến về (ETA)</label>
                <input type="date" class="fi" id="tl-v-eta">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Kho / Ghi chú</label>
              <input class="fi" id="tl-v-wh" placeholder="VD: Showroom Sa Đéc / Kho QL80">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" onclick="closeModal('modal-tl-veh')">Hủy</button>
            <button class="btn btn-primary" onclick="window.TLApp.saveManualVehicle()">💾 Lưu xe</button>
          </div>
        </div>
      `;
      document.body.appendChild(m2);
    }
  }

  function buildDemoPayload() {
    const todayIso = new Date().toISOString();
    const dAgo = (n) => new Date(Date.now() - n * TL_MS_DAY).toISOString();
    return {
      schemaVersion: 2,
      dealerCode: 'S42001',
      syncedAt: todayIso,
      wcItems: [
        {
          entityType: 'WC',
          code: 'WC-S42001-26-12-19-01',
          workOrderNumber: 'S42001-WO-261215-0012',
          licensePlate: '66A54880',
          vin: 'RLLV6000000001234',
          cvdvFullName: 'Nguyễn Hoàng Phúc',
          proposedAmount: 6850000,
          authorityLabel: 'Thẩm định – VF duyệt',
          remainingDays: 1,
          verdict: 'CHƯA ĐỦ',
          issues: [
            { ruleId: 'WC-03', severity: 'RED', message: 'Xe có chiến dịch FAM nhưng đang chọn Bảo hành khác', action: 'Đổi sang loại hình Bảo hành chiến dịch' },
            { ruleId: 'WC-07', severity: 'RED', message: 'Thiếu file báo cáo DTC đọc tại thời điểm lỗi', action: 'Bổ sung file DTC đọc trước khi xóa lỗi' },
          ],
          returnComment: '1. Đổi sang loại hình Bảo hành chiến dịch theo FAM. 2. Bổ sung file báo cáo DTC đọc tại thời điểm lỗi.',
        },
        {
          entityType: 'WC',
          code: 'WC-S42001-26-12-20-04',
          workOrderNumber: 'S42001-WO-261218-0041',
          licensePlate: '66A14493',
          vin: 'RLLV5000000005678',
          cvdvFullName: 'Dương Châu Chánh',
          proposedAmount: 2450000,
          authorityLabel: 'GĐDV phê duyệt',
          remainingDays: 3,
          verdict: 'ĐỦ',
          issues: [],
          returnComment: '',
        },
      ],
      wtItems: [
        {
          entityType: 'WT',
          code: 'S42001-WT-26-12-0018',
          workOrderNumber: 'S42001-WO-261217-0029',
          licensePlate: '66H03773',
          vin: 'RLLV8000000009988',
          cvdvFullName: 'Ngô Thị Như Ý',
          proposedAmount: 2650000,
          expectedAmount: 1450000,
          authorityLabel: 'Cứu hộ WT',
          remainingDays: 1,
          verdict: 'CHƯA ĐỦ',
          issues: [
            { ruleId: 'WT-06', severity: 'RED', message: 'CHV tiếp cận 88 phút > 60 phút cho phép nhưng vẫn tính phụ phí điều phối 15%', action: 'Bỏ phụ phí điều phối (E=1) & tính lại CPCH' },
            { ruleId: 'WT-02', severity: 'RED', message: 'Km khai 38km lệch Google Maps 24km', action: 'Sửa B = 24km theo tuyến ngắn nhất Google Maps' },
          ],
          returnComment: '1. Km Google Maps 24km, WT khai 38km -> sửa B = 24km. 2. CHV tới sau 88 phút > 60 phút cho phép -> bỏ phụ phí điều phối 15%, tính lại CPCH = 1.450.000đ.',
        },
      ],
      woMissingWc: [
        {
          workOrderNumber: 'S42001-WO-261212-0008',
          licensePlate: '66A88991',
          vin: 'RLLV3000000007711',
          cvdvFullName: 'Hà Thủ Thiện',
          settledLabel: 'Đã quyết toán',
          settledAt: dAgo(8),
          daysSinceCompleted: 8,
          remainingDays: -1,
          wCount: 2,
          wSummary: '2 hạng mục W: Thay càng chữ I; [PT] Càng chữ I sau',
          wTotalAmount: 3850000,
          wcUploadStatus: 'NO_WC',
          isOverdue: true,
        },
        {
          workOrderNumber: 'S42001-WO-261216-0021',
          licensePlate: '66A22109',
          vin: 'RLLV5000000004422',
          cvdvFullName: 'Võ Nguyễn Anh Duy',
          settledLabel: 'Đã quyết toán',
          settledAt: dAgo(5),
          daysSinceCompleted: 5,
          remainingDays: 2,
          wCount: 1,
          wSummary: '1 hạng mục W: Cập nhật phần mềm BMS',
          wTotalAmount: 420000,
          wcUploadStatus: 'DRAFT_NOT_SUBMITTED',
          draftWcNumber: 'WC-S42001-26-12-17-0005',
          isOverdue: false,
        },
        {
          workOrderNumber: 'S42001-WO-261219-0055',
          licensePlate: '66A66712',
          vin: 'RLLV7000000003311',
          cvdvFullName: 'Nguyễn Hoàng Phúc',
          settledLabel: 'Đã quyết toán',
          settledAt: dAgo(1),
          daysSinceCompleted: 1,
          remainingDays: 6,
          wCount: 2,
          wSummary: '2 hạng mục W: Thay cảm biến áp suất lốp',
          wTotalAmount: 1680000,
          wcUploadStatus: 'NO_WC',
          isOverdue: false,
        },
      ],
      returnedWatch: [
        {
          entityType: 'WC',
          code: 'WC-S42001-26-12-16-0009',
          cvdvFullName: 'Nguyễn Hoàng Phúc',
          remainingDays: 1,
          returnCount: 2,
          reason: 'Bổ sung ảnh số serial phụ tùng mới',
        },
      ],
      partsItems: [
        {
          orderNumber: 'S42001PO26121802',
          orderType: 'URGENT_VOR',
          plate: '66A54880',
          workOrderNumber: 'S42001-WO-261215-0012',
          cvdvFullName: 'Nguyễn Hoàng Phúc',
          partSummary: 'Cụm đèn pha LED trái VF 6 (quá ETA 2 ngày)',
          statusLabel: 'Quá hạn ETA / Backorder',
          etaDate: dAgo(2),
          severity: 'RED',
        },
        {
          orderNumber: 'S42001PO26121905',
          orderType: 'VOR',
          plate: '66A14493',
          workOrderNumber: 'S42001-WO-261218-0041',
          cvdvFullName: 'Dương Châu Chánh',
          partSummary: 'Cảm biến ABS trước phải',
          statusLabel: 'Đang giao từ kho hãng',
          etaDate: new Date(Date.now() + 2 * TL_MS_DAY).toISOString(),
          severity: 'GREEN',
        },
      ],
      dailyRevenue: {
        reportDate: todayIso.slice(0, 10),
        day: {
          visitsTotal: 28, visitsWarranty: 12, visitsUpdatePm: 4, visitsRepair: 13, visitsBodyPaint: 3,
          revTotal: 78500000, revWarranty: 31000000, revWarrantyParts: 25500000, revWarrantyLabor: 5500000, revUpdatePm: 2800000,
          revRepair: 18500000, revRepairParts: 10200000, revRepairLabor: 8300000,
          revBodyPaint: 27000000, revBodyPaintParts: 19000000, revBodyPaintLabor: 8000000,
          revInternal: 2000000, revAccessories: 1500000, revTires: 3200000, revCarcare: 900000,
        },
        mtd: {
          visitsTotal: 412, visitsWarranty: 178, visitsUpdatePm: 46, visitsRepair: 196, visitsBodyPaint: 38,
          revTotal: 1185000000, revWarranty: 462000000, revWarrantyParts: 382000000, revWarrantyLabor: 80000000, revUpdatePm: 38000000,
          revRepair: 245000000, revRepairParts: 132000000, revRepairLabor: 113000000,
          revBodyPaint: 454000000, revBodyPaintParts: 332000000, revBodyPaintLabor: 122000000,
          revInternal: 24000000, revAccessories: 11200000, revTires: 28500000, revCarcare: 14500000,
        },
        cvdv: {
          chanh: { day: 26500000, mtd: 412000000 },
          y: { day: 19200000, mtd: 318000000 },
          hoang_phuc: { day: 12800000, mtd: 185000000 },
          thien: { day: 10500000, mtd: 148000000 },
          duy: { day: 9500000, mtd: 122000000 },
        },
      },
      vehicleStock: {
        inStockList: [
          { vin: 'RLLV300000000101', model: 'VF 3', color: 'Vàng', quantity: 1, bucket: 'IN_STOCK', statusLabel: 'Sẵn tại kho', warehouse: 'Showroom Sa Đéc' },
          { vin: 'RLLV300000000102', model: 'VF 3', color: 'Trắng', quantity: 1, bucket: 'IN_STOCK', statusLabel: 'Sẵn tại kho', warehouse: 'Kho QL80' },
          { vin: 'RLLV500000000201', model: 'VF 5 Plus', color: 'Đỏ', quantity: 1, bucket: 'IN_STOCK', statusLabel: 'Sẵn tại kho', warehouse: 'Showroom Sa Đéc' },
          { vin: 'RLLV600000000301', model: 'VF 6 Plus', color: 'Xanh rêu', quantity: 1, bucket: 'IN_STOCK', statusLabel: 'Sẵn tại kho', warehouse: 'Showroom Sa Đéc' },
        ],
        onOrderList: [
          { orderNumber: 'S42001-VO-2612-01', model: 'VF 3', color: 'Xanh dương', quantity: 4, bucket: 'ON_ORDER', statusLabel: 'Đang vận chuyển', etaDate: new Date(Date.now() + 3 * TL_MS_DAY).toISOString(), warehouse: 'Kho QL80' },
          { orderNumber: 'S42001-VO-2612-02', model: 'Limo Green', color: 'Trắng', quantity: 3, bucket: 'ON_ORDER', statusLabel: 'Đã phân bổ', etaDate: new Date(Date.now() + 6 * TL_MS_DAY).toISOString(), warehouse: 'Kho QL80' },
          { orderNumber: 'S42001-VO-2612-03', model: 'VF 5 Plus', color: 'Xám', quantity: 2, bucket: 'ON_ORDER', statusLabel: 'Chờ nhà máy giao', etaDate: new Date(Date.now() + 8 * TL_MS_DAY).toISOString(), warehouse: 'Showroom Sa Đéc' },
        ],
        reservedList: [
          { vin: 'RLLV700000000401', model: 'VF 7 Plus', color: 'Đen', quantity: 1, bucket: 'RESERVED', statusLabel: 'Đã giữ cọc', warehouse: 'Showroom Sa Đéc' },
        ],
        receivableList: [
          { orderNumber: 'RR-2612-001', vin: 'RLLV600000000301', model: 'VF 6 Plus', statusLabel: 'Chờ đối chiếu', amount: 745000000, outstandingAmount: 145000000 },
        ],
      },
    };
  }

  function updateTroLyBadges() {
    try {
      const data = getUnifiedData();
      const urgentCnt =
        data.wcItems.filter((x) => x.verdict === 'CHƯA ĐỦ').length +
        data.wtItems.filter((x) => x.verdict === 'CHƯA ĐỦ').length +
        data.woMissing.length;
      const b1 = document.getElementById('badge-troly');
      if (b1) {
        if (urgentCnt > 0) {
          b1.textContent = String(urgentCnt);
          b1.classList.remove('hidden');
        } else {
          b1.classList.add('hidden');
        }
      }
      const v = getCombinedVehicles();
      const b2 = document.getElementById('badge-khoxemoi');
      if (b2) {
        if (v.totalAll > 0) {
          b2.textContent = String(v.totalAll);
          b2.classList.remove('hidden');
        } else {
          b2.classList.add('hidden');
        }
      }
    } catch (_) {
      // ignore badge errors before DOM ready
    }
  }

  // ============================================================
  // PUBLIC CONTROLLER (window.TLApp + global pane renderers)
  // ============================================================
  window.TLApp = {
    setTab(t) {
      TL.tab = t;
      renderTroLyDms();
    },
    setWoFilter(f) {
      TL.woFilter = f;
      renderTroLyDms();
    },
    setLessonFilter(f) {
      TL.lessonFilter = f;
      renderTroLyDms();
    },
    toggleLesson(id) {
      const it = TL.lessons.find((x) => x.id === id);
      if (it) {
        it.enabled = it.enabled === false ? true : false;
        tlPersist();
        renderTroLyDms();
      }
    },
    addLessonPrompt() {
      const type = (prompt('Loại đề xuất (nhập WC hoặc WT):', 'WC') || '').trim().toUpperCase();
      if (type !== 'WC' && type !== 'WT') return;
      const title = (prompt('Lỗi cấp 2 trả về (ngắn gọn):', '') || '').trim();
      if (!title) return;
      const action = (prompt('Cách khắc phục / lưu ý lần sau:', '') || '').trim() || 'Kiểm tra kỹ trước khi duyệt cấp 1.';
      TL.lessons.unshift({
        id: 'custom-' + Date.now(),
        type,
        ruleId: type === 'WT' ? 'WT-CUSTOM' : 'WC-CUSTOM',
        severity: 'RED',
        title,
        example: 'Tự ghi nhận ' + tlFmtDate(new Date()),
        action,
        enabled: true,
      });
      tlPersist();
      renderTroLyDms();
      tlToast('✅ Đã thêm bài học cấp 2 mới!');
    },
    setWtCalc(key, val) {
      TL.wtCalc[key] = key === 'timeSlot' || key === 'rsaLocation' ? String(val) : Number(val);
      renderTroLyDms();
    },
    toggleRevEdit() {
      TL.revEditMode = !TL.revEditMode;
      renderTroLyDms();
    },
    setRevTarget(key, val) {
      TL.revTargets[key] = Number(val) || 0;
      tlPersist();
    },
    setCvdvTarget(key, val) {
      TL.revCvdvTargets[key] = Number(val) || 0;
      tlPersist();
    },
    copyTa(id) {
      const el = document.getElementById(id);
      if (el) tlCopy(el.value, '✅ Đã copy tin nhắn!');
    },
    copyClaimComment(idx) {
      const data = getUnifiedData();
      const all = [...data.wcItems, ...data.wtItems];
      const item = all[idx];
      if (!item) return;
      tlCopy(item.returnComment || 'Kiểm tra hồ sơ trước khi duyệt.', `✅ Đã copy comment trả về cho ${item.code}!`);
    },
    copyMorningZalo() {
      tlCopy(buildMorningBriefingText(getUnifiedData()), '✅ Đã copy bản giao việc sáng gửi Zalo!');
    },
    copyWoTsv() {
      const list = getUnifiedData().woMissing || [];
      if (!list.length) return tlToast('Chưa có WO tồn W để copy', 'warn');
      const head = ['STT', 'Mã WO', 'Biển số', 'VIN', 'CVDV', 'Hạng mục W', 'Giá trị W', 'Trạng thái WC', 'Còn lại (ngày)'].join('\t');
      const rows = list.map((m, i) =>
        [
          i + 1,
          m.workOrderNumber,
          m.licensePlate,
          m.vin,
          m.cvdvFullName,
          m.wSummary || '',
          m.wTotalAmount || 0,
          m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED' ? `Nháp (${m.draftWcNumber || 'DRAFT'})` : 'Chưa tạo WC',
          m.remainingDays,
        ].join('\t')
      );
      tlCopy([head, ...rows].join('\n'), `✅ Đã copy bảng ${list.length} WO tồn W (TSV)!`);
    },
    copyRevZalo() {
      const data = getUnifiedData();
      const m = new Date().getMonth() + 1;
      const rev = data.dailyRevenue || { day: {}, mtd: {}, cvdv: {} };
      const pct = (a, tg) => (tg ? `${((Number(a || 0) / tg) * 100).toFixed(1)}%` : '--');
      const lines = [
        `BÁO CÁO DOANH THU DVPT VINFAST SA ĐÉC (${tlFmtDate(new Date())})`,
        `- Lượt xe hôm nay: ${rev.day?.visitsTotal || 0} | Lũy kế T.${m}: ${rev.mtd?.visitsTotal || 0}/${TL.revTargets.visitsTotal} (${pct(rev.mtd?.visitsTotal, TL.revTargets.visitsTotal)})`,
        `- Doanh thu hôm nay: ${tlVnd(rev.day?.revTotal)} | Lũy kế T.${m}: ${tlVnd(rev.mtd?.revTotal)} (${pct(rev.mtd?.revTotal, TL.revTargets.revTotal)})`,
        `  + Bảo hành: ${tlVnd(rev.mtd?.revWarranty)} | SC: ${tlVnd(rev.mtd?.revRepair)} | ĐS: ${tlVnd(rev.mtd?.revBodyPaint)}`,
        `- Doanh thu 5 CVDV lũy kế T.${m}:`,
        ...TL_ACTIVE_CVDVS.map((c) => {
          const rec = (rev.cvdv && rev.cvdv[c.key]) || { mtd: 0 };
          const tg = TL.revCvdvTargets[c.key] ?? c.target;
          return `  • ${c.fullName}: ${tlVnd(rec.mtd)} (${pct(rec.mtd, tg)})`;
        }),
      ];
      tlCopy(lines.join('\n'), '✅ Đã copy báo cáo Doanh thu Zalo!');
    },
    exportAllExcel() {
      if (typeof window.XLSX === 'undefined') return tlToast('⚠️ Đang tải thư viện Excel, thử lại sau 2 giây', 'warn');
      const data = getUnifiedData();
      const wb = window.XLSX.utils.book_new();
      const allClaims = [...data.wcItems, ...data.wtItems];
      window.XLSX.utils.book_append_sheet(
        wb,
        window.XLSX.utils.json_to_sheet(
          allClaims.map((c, i) => ({
            STT: i + 1,
            Loại: c.entityType,
            'Mã đề xuất': c.code,
            'Mã WO': c.workOrderNumber,
            'Biển số': c.licensePlate,
            VIN: c.vin,
            'CVDV (đầy đủ)': c.cvdvFullName,
            'Số tiền': c.proposedAmount || 0,
            'Kết luận': c.verdict,
            'Comment trả về': c.returnComment || '',
          }))
        ),
        'DuyetCap1'
      );
      window.XLSX.utils.book_append_sheet(
        wb,
        window.XLSX.utils.json_to_sheet(
          data.woMissing.map((m, i) => ({
            STT: i + 1,
            'Mã WO': m.workOrderNumber,
            'Biển số': m.licensePlate,
            'CVDV (đầy đủ)': m.cvdvFullName,
            'Hạng mục W': m.wSummary || '',
            'Giá trị W': m.wTotalAmount || 0,
            'Trạng thái WC': m.wcUploadStatus === 'DRAFT_NOT_SUBMITTED' ? `Nháp (${m.draftWcNumber || ''})` : 'Chưa tạo WC',
            'Còn lại (ngày)': m.remainingDays,
          }))
        ),
        'WO_TonW_ChuaUpWC'
      );
      window.XLSX.writeFile(wb, `S42001_TroLyDuyetCap1_${new Date().toISOString().slice(0, 10)}.xlsx`);
      tlToast('✅ Đã xuất file Excel Trợ lý Duyệt cấp 1!');
    },
    openSyncModal() {
      ensureModals();
      const idEl = document.getElementById('tl-sync-gist-id');
      const tokEl = document.getElementById('tl-sync-gist-token');
      if (idEl) idEl.value = TL.gistId;
      if (tokEl) tokEl.value = TL.gistToken;
      if (typeof window.openModal === 'function') window.openModal('modal-tl-sync');
    },
    async pullFromGist() {
      const gistId = (document.getElementById('tl-sync-gist-id')?.value || '').trim();
      const token = (document.getElementById('tl-sync-gist-token')?.value || '').trim();
      if (!gistId || !token) return tlToast('⚠️ Vui lòng nhập đủ Gist ID và GitHub Token', 'warn');
      TL.gistId = gistId;
      TL.gistToken = token;
      tlPersist();
      try {
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
          headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const file = json?.files?.['s42001-duyet-cap-1-live.json'] || Object.values(json?.files || {})[0];
        if (!file || !file.content) throw new Error('Không tìm thấy dữ liệu trong Gist');
        TL.syncPayload = JSON.parse(file.content);
        TL.isDemoMode = false;
        tlPersist();
        if (typeof window.closeModal === 'function') window.closeModal('modal-tl-sync');
        renderTroLyDms();
        renderKhoXeMoi();
        tlToast('✅ Đã đồng bộ dữ liệu mới nhất từ DMS thành công!');
      } catch (err) {
        tlToast('❌ Đồng bộ Gist thất bại: ' + err.message, 'err');
      }
    },
    importPastedJson() {
      const raw = (document.getElementById('tl-sync-json-input')?.value || '').trim();
      if (!raw) return tlToast('⚠️ Hãy dán gói JSON trước khi bấm Nạp', 'warn');
      try {
        const parsed = JSON.parse(raw);
        TL.syncPayload = parsed;
        TL.isDemoMode = false;
        tlPersist();
        if (typeof window.closeModal === 'function') window.closeModal('modal-tl-sync');
        renderTroLyDms();
        renderKhoXeMoi();
        tlToast('✅ Đã nạp gói dữ liệu DMS thành công!');
      } catch (err) {
        tlToast('❌ JSON không hợp lệ: ' + err.message, 'err');
      }
    },
    loadDemoData() {
      TL.syncPayload = buildDemoPayload();
      TL.isDemoMode = true;
      tlPersist();
      if (typeof window.closeModal === 'function') window.closeModal('modal-tl-sync');
      renderTroLyDms();
      renderKhoXeMoi();
      tlToast('🧪 Đã nạp dữ liệu mẫu để anh xem trước toàn bộ giao diện!');
    },
    clearSync() {
      TL.syncPayload = null;
      TL.isDemoMode = false;
      tlPersist();
      renderTroLyDms();
      renderKhoXeMoi();
      tlToast('✅ Đã xóa bản đồng bộ, quay về dữ liệu nội bộ App 3S');
    },
    // Kho xe mới actions
    setVehTab(t) {
      TL.vehTab = t;
      renderKhoXeMoi();
    },
    setVehModel(m) {
      TL.vehModelFilter = m || 'ALL';
      renderKhoXeMoi();
    },
    setVehSearch(s) {
      TL.vehSearch = s || '';
      renderKhoXeMoi();
    },
    openAddVehicleModal() {
      ensureModals();
      if (typeof window.openModal === 'function') window.openModal('modal-tl-veh');
    },
    saveManualVehicle() {
      const model = document.getElementById('tl-v-model')?.value || 'VF 3';
      const bucket = document.getElementById('tl-v-bucket')?.value || 'IN_STOCK';
      const color = (document.getElementById('tl-v-color')?.value || '').trim() || 'Chưa rõ';
      const quantity = Math.max(1, Number(document.getElementById('tl-v-qty')?.value) || 1);
      const code = (document.getElementById('tl-v-code')?.value || '').trim();
      const eta = document.getElementById('tl-v-eta')?.value || '';
      const wh = (document.getElementById('tl-v-wh')?.value || '').trim();
      const isVin = /^[A-HJ-NPR-Z0-9]{17}$/i.test(code);
      TL.manualVehicles.unshift({
        id: 'mv-' + Date.now(),
        model,
        bucket,
        color,
        quantity,
        vin: isVin ? code.toUpperCase() : '',
        orderNumber: isVin ? '' : code,
        etaDate: eta ? new Date(eta).toISOString() : null,
        warehouse: wh || 'Showroom Sa Đéc',
        statusLabel: bucket === 'IN_STOCK' ? 'Sẵn tại kho' : bucket === 'RESERVED' ? 'Đã giữ chỗ' : 'Đang đặt / Chờ về',
      });
      tlPersist();
      if (typeof window.closeModal === 'function') window.closeModal('modal-tl-veh');
      renderKhoXeMoi();
      tlToast(`✅ Đã thêm ${quantity} xe ${model} (${color})!`);
    },
    delManualVehicle(id) {
      TL.manualVehicles = TL.manualVehicles.filter((x) => x.id !== id);
      tlPersist();
      renderKhoXeMoi();
      tlToast('🗑️ Đã xóa dòng xe');
    },
    copyVehZalo() {
      tlCopy(getCombinedVehicles().zaloMessage, '✅ Đã copy báo cáo Tồn kho xe mới gửi Zalo!');
    },
    exportVehExcel() {
      if (typeof window.XLSX === 'undefined') return tlToast('⚠️ Đang tải thư viện Excel, thử lại sau 2 giây', 'warn');
      const v = getCombinedVehicles();
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(
        wb,
        window.XLSX.utils.json_to_sheet(
          v.byModel.map((m, i) => ({
            STT: i + 1,
            'Dòng xe': m.model,
            'Sẵn kho': m.inStock,
            'Đang đặt': m.onOrder,
            'Giữ chỗ': m.reserved,
            Tổng: m.total,
            'Màu sắc': m.colorsText,
          }))
        ),
        'TongHop_DongXe'
      );
      window.XLSX.utils.book_append_sheet(
        wb,
        window.XLSX.utils.json_to_sheet(
          v.onOrder.map((o, i) => ({
            STT: i + 1,
            'Mã đơn / VIN': o.orderNumber || o.vin || '—',
            'Dòng xe': o.model,
            Màu: o.color,
            SL: o.quantity || 1,
            'Trạng thái': o.statusLabel,
            ETA: tlFmtDate(o.etaDate),
          }))
        ),
        'Xe_DangDat'
      );
      window.XLSX.writeFile(wb, `S42001_KhoXeMoi_${new Date().toISOString().slice(0, 10)}.xlsx`);
      tlToast('✅ Đã xuất file Excel Tồn kho xe mới!');
    },
  };

  window.renderTroLyDms = renderTroLyDms;
  window.renderKhoXeMoi = renderKhoXeMoi;
  window.updateTroLyBadges = updateTroLyBadges;
})();
