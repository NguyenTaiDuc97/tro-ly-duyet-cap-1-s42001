# Đặc tả hệ thống: Trợ lý duyệt cấp 1 (WC & WT) – XDV VinFast S42001

- **Đơn vị:** XDV VinFast Huy Tiến Dũng Sa Đéc (mã NPP `S42001`, 48 QL80, Sa Đéc, Đồng Tháp)
- **QLV phụ trách:** Trần Quốc Toản
- **Mục tiêu:** Kiểm tra tự động (chỉ đọc) trước khi duyệt cấp 1 đối với Đề xuất bảo hành (**WC**) và Đề xuất cứu hộ (**WT**), nhằm kéo tỷ lệ bị cấp 2 (VinFast) trả về / khóa xuống ≤ 1%.

## Ràng buộc bắt buộc

1. **Chỉ đọc (`GET`).** Không gọi `POST`/`PUT`/`PATCH`/`DELETE` lên DMS, không tự bấm Duyệt hay Trả về.
2. **Không lưu, không nhập mật khẩu.** Dùng phiên DMS người dùng đã đăng nhập (`fetch(..., { credentials: 'include' })`).
3. **Không bịa dữ liệu.** Trường không đọc được ghi rõ `"KHÔNG ĐỌC ĐƯỢC – cần kiểm tra tay"`.
4. **Không tự tải file/ảnh xuống máy** trừ khi người dùng bấm nút yêu cầu.
5. **Tách cấu hình:** Mọi ngưỡng, đơn giá, hệ số nằm trong `config/rules.json`.
6. **Không viết tắt tên CVDV:** Luôn hiển thị đầy đủ họ tên để tránh nhầm các CVDV trùng tên.

## Lộ trình triển khai

- **Bước 0 (Hiện tại):** Khám phá dữ liệu thật qua `dumpSample()` → lập và duyệt bảng ánh xạ trường (`docs/field-mapping.md`) + chốt các tham số chính sách còn trống trong `config/rules.json`.
- **Bước 1–2:** Xây dựng Rule Engine (`src/rules_wc.js`, `src/rules_wt.js`, `src/report.js`) kèm đủ unit test theo 9 ca nghiệm thu bắt buộc.
- **Bước 3:** Xây dựng UI Panel Tampermonkey (Tab Tổng quan, WC, WT, Bài học cấp 2, Copy TSV, Xuất Excel SheetJS, Bản nhắn Zalo theo CVDV, ô nhập km Google Maps) và chạy thử đối chiếu tay trên 5 WC + 5 WT thật gần nhất của S42001.
