# Trợ lý duyệt cấp 1 – WC & WT (XDV VinFast S42001)

🌐 **Link mở Web App (GitHub Pages):** https://nguyentaiduc97.github.io/tro-ly-duyet-cap-1-s42001/

Ứng dụng hỗ trợ kiểm tra trước khi duyệt cấp 1 (CHỈ ĐỌC `GET`) đối với:
- **WC** – Đề xuất bảo hành ô tô
- **WT** – Đề xuất chi phí cứu hộ

**Đơn vị:** XDV VinFast Huy Tiến Dũng Sa Đéc (`S42001`), 48 QL80, Sa Đéc, Đồng Tháp – QLV phụ trách: Trần Quốc Toản.

---

## Ràng buộc an toàn bắt buộc

1. **Chỉ đọc (`GET`)**: Chặn cứng `POST`/`PUT`/`PATCH`/`DELETE`; không tự bấm Duyệt hay Trả về.
2. **Không lưu / không nhập mật khẩu**: Chạy trực tiếp trên phiên DMS bạn đã tự đăng nhập (`fetch(..., { credentials: 'include' })`).
3. **Không bịa dữ liệu**: Trường không đọc được hiển thị rõ `"KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay"`.
4. **Không tự tải file/ảnh**: Chỉ tải xuống khi người dùng chủ động bấm nút.
5. **Cấu hình tách rời**: Toàn bộ ngưỡng, đơn giá, hệ số nằm trong [`config/rules.json`](config/rules.json).

---

## Trạng thái hiện tại: Bước 0 – Khám phá dữ liệu (`dumpSample`)

Theo kế hoạch triển khai:
- [x] **Bước 0 (Đã xong công cụ):** Xây dựng `api.js` (GET-only, phân trang đầy đủ, giới hạn 5–6 request song song) + `dumpSample()` (quét 3 WC + 3 WT gồm đã duyệt / chờ cấp 1 / bị trả về + WO / BCKT / Asset / WCS, tự động ẩn SĐT, CCCD, email, tên KH, URL có token).
- [ ] **Bước 1:** Chạy `dumpSample()` trên phiên DMS thật → hoàn thiện & duyệt bảng ánh xạ trường [`docs/field-mapping.md`](docs/field-mapping.md).
- [ ] **Bước 2:** Xây dựng Rule Engine (`rules_wc.js`, `rules_wt.js`, `report.js`) + đủ 9 ca unit test nghiệm thu.
- [ ] **Bước 3:** Xây dựng UI Panel đầy đủ (Tab Tổng quan, WC, WT, Bài học cấp 2, Copy TSV, Xuất Excel SheetJS, Bản nhắn Zalo theo CVDV, ô nhập km Google Maps) và đối chiếu tay trên 5 WC + 5 WT thật gần nhất.

---

## Hướng dẫn chạy Bước 0 (`dumpSample`)

### Cách 1: Cài Tampermonkey (khuyến nghị)
1. Cài tiện ích **Tampermonkey** trên Chrome/Edge.
2. Tạo script mới trong Tampermonkey và dán toàn bộ nội dung file [`dist/step0-dump-sample.user.js`](dist/step0-dump-sample.user.js), sau đó **Save**.
3. Mở và đăng nhập `https://dealer-portal.vinfast.com`.
4. Bấm nút nổi **🔎 Bước 0: Dump Sample** ở góc dưới bên phải → bấm **▶ Chạy dumpSample()**.
5. Khi chạy xong, bấm **📋 Copy JSON** (hoặc **💾 Tải file JSON**) và gửi lại kết quả để lập bảng ánh xạ trường.

### Cách 2: Chạy nhanh bằng DevTools Console (không cần cài Tampermonkey)
1. Mở và đăng nhập `https://dealer-portal.vinfast.com`.
2. Nhấn **F12** → chọn tab **Console**.
3. Dán toàn bộ nội dung [`dist/step0-console-snippet.js`](dist/step0-console-snippet.js) và nhấn **Enter**.
4. Chạy tiếp lệnh:
   ```js
   const res = await window.dumpSample();
   copy(JSON.stringify(res, null, 2));
   ```
5. Dán kết quả JSON (đã tự động ẩn toàn bộ PII) vào chat để hoàn thiện [`docs/field-mapping.md`](docs/field-mapping.md).

---

## Cấu trúc mã nguồn

```text
├── config/rules.json               # Cấu hình ngưỡng, đơn giá, hệ số & bài học cấp 2 seed sẵn
├── docs/
│   ├── SPEC.md                     # Đặc tả nghiệp vụ WC & WT
│   └── field-mapping.md            # Bảng ánh xạ trường DMS (chờ điền từ Bước 0)
├── src/
│   ├── config.js                   # Hằng số & chuẩn hóa cấu hình
│   ├── api.js                      # DMS API client chỉ đọc (GET-only, full pagination, max 5-6 req song song)
│   ├── dump-sample.js              # Bước 0: dumpSample() + ẩn PII + dựng schema tree + gom enum
│   ├── rules_wc.js                 # (Bước 2) 15 rule WC
│   ├── rules_wt.js                 # (Bước 2) 12 rule WT
│   └── report.js                   # (Bước 2-3) Xuất bảng TSV / Excel / Zalo / Bài học cấp 2
├── scripts/build.js                # Đóng gói userscript đơn file (zero dependencies)
├── dist/
│   ├── step0-dump-sample.user.js   # Tampermonkey userscript Bước 0
│   └── step0-console-snippet.js    # Console snippet Bước 0
└── test/
    ├── api.test.js                 # Unit test cho API client
    └── dump-sample.test.js         # Unit test cho dumpSample() & ẩn PII
```

## Chạy build & unit test (Node 20+)

```bash
npm run build
npm test
```
