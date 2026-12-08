# Bảng ánh xạ trường dữ liệu DMS (Bước 0 – Khám phá dữ liệu)

> **Trạng thái:** ⏳ Chờ chạy `dumpSample()` trên phiên DMS đã đăng nhập của XDV S42001 để điền key thật và trình QLV xác nhận trước khi code Rule Engine (Bước 2).
>
> Nguyên tắc: Trường nào không tồn tại hoặc không đọc được từ API thì ghi **`CẦN XEM TAY`** (tuyệt đối không suy đoán hay bỏ qua).

---

## 1. Đề xuất bảo hành (WC) – `warranty/claims` & `warranty/claims/{id}`

| Trường nghiệp vụ cần dùng | Dùng cho Rule | Key thật trên List | Key thật trên Detail | Kiểu dữ liệu / Enum thực tế | Trạng thái xác nhận |
|---|---|---|---|---|---|
| ID nội bộ | Chung | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã đề xuất WC | Báo cáo, WC-01..15 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Trạng thái đề xuất | Lọc chờ cấp 1, WC-02 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Cấp duyệt hiện tại | Lọc chờ cấp 1 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số tiền đề xuất (trước/sau VAT) | WC-01, WC-10 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Họ tên đầy đủ CVDV | Báo cáo, Zalo | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| ID / Mã lệnh sửa chữa (WO) | Liên kết WO, WC-10 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Biển số xe | Báo cáo, WC-09 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số VIN | Báo cáo, WC-03, WC-09, WC-10, WC-12 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số ODO | WC-09, WC-10 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Ngày hoàn thành sửa chữa | WC-02, WC-09 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Ngày nộp lần đầu / nộp lại | WC-02 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số lần bị trả về theo cấp | WC-02 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Loại hình bảo hành | WC-03, WC-04, WC-07, WC-08, WC-14 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| FAM No / Chiến dịch | WC-03, WC-08 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã CCC (Causal / Condition / Complaint) | WC-06 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã phụ tùng chính | WC-05, WC-12, WC-13 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Danh sách phụ tùng (`partLineItems`) | WC-05, WC-10, WC-13, WC-14 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã công việc chính & danh sách công (`workOrderLineItems`) | WC-05, WC-10, WC-11, WC-14 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| ID Báo cáo kỹ thuật (BCKT) | WC-06, WC-07 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| File đính kèm (ảnh, video, quyết toán, DTC, BCKT) | WC-07, WC-08 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Lịch sử duyệt (`approvalHistory`: người, cấp, hành động, comment, thời gian) | WC-02, Bài học cấp 2 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Bảng kê WCS chứa WC này | WC-15 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |

---

## 2. Đề xuất cứu hộ (WT) – `warranty/towings` & `warranty/towings/{id}`

| Trường nghiệp vụ cần dùng | Dùng cho Rule | Key thật trên List | Key thật trên Detail | Kiểu dữ liệu / Enum thực tế | Trạng thái xác nhận |
|---|---|---|---|---|---|
| ID nội bộ | Chung | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã đề xuất WT | Báo cáo, WT-01..12 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Trạng thái & Cấp duyệt | Lọc chờ cấp 1, Bài học cấp 2 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số tiền đề xuất (trước/sau VAT) | WT-07 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Họ tên đầy đủ CVDV | Báo cáo, Zalo | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| ID / Mã lệnh sửa chữa (WO) | Liên kết WO, WT-05 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Biển số xe / Loại biển (trắng/vàng/GSM) | WT-01, WT-04, WT-10 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số VIN | WT-01 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Số ODO | WT-05 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Mã RSA (12 ký tự) | WT-01 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Giờ khởi tạo RSA | WT-06, WT-12 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Giờ cứu hộ viên (CHV) tới nơi | WT-06, WT-12 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Km App (RSA App) | WT-02, WT-03 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Km DMS (km tính phí) | WT-02, WT-07 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Vị trí cứu hộ (địa chỉ / tọa độ lat,lng) | WT-02, WT-03, Link Google Maps | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Nguyên nhân cứu hộ | WT-03, WT-04 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Ô "Khách hàng ghi chú" | WT-01 (RSA tạo bù) | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Các khoản chi phí chi tiết (10km đầu, km vượt, kéo, cẩu, con lăn, vé cầu đường/phà, câu bình, phụ phí D/E) | WT-07, WT-08, WT-09 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Ghi chú CPCH | WT-08 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| File đính kèm (ảnh/video theo 9 mục) | WT-05, WT-09, WT-10, WT-11 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |
| Lịch sử duyệt (`approvalHistory`) | Bài học cấp 2 | *(chờ dump)* | *(chờ dump)* | | ⏳ Chờ |

---

## 3. Dữ liệu liên kết đã xác nhận / cần xác nhận thêm

### 3.1 Lệnh sửa chữa (WO) – `work-orders?search=` & `work-orders/{id}`
Các trường đã xác nhận từ trước:
- `workOrderNumber`
- `assignedServiceAdvisorName`
- `customerRequest`
- `currentOdo`
- `licensePlate`
- `vin`
- `serviceEndTime`
- `invoicedDate`
- `warrantyStartDate`
- `warrantyEndDate`
- `lineItems[]` (`laborName`, `laborCode`, `status`)

### 3.2 Báo cáo kỹ thuật – `detail-technician-reports/{id}`
- *(Chờ kết quả dump Bước 0 để xác nhận cấu trúc trường DTC, hiện tượng, nguyên nhân, file đính kèm)*

### 3.3 Xe / Tài sản – `assets?search=VIN`
- Đã biết: `warrantyStartDate`, `batterySerialPin`
- Cần kiểm tra thêm trong dump Bước 0: `warrantyEndDate`, `famNo` / chiến dịch mở (`campaigns`), cờ xe dịch vụ / GSM / biển vàng.

### 3.4 Bảng kê WCS – `warranty/claim-submissions` & `warranty/claim-submissions/{id}`
- *(Chờ kết quả dump Bước 0 để xác nhận trường danh sách WC nằm trong từng WCS cho Rule WC-15)*
