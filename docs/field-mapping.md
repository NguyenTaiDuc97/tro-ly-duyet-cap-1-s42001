# Bảng ánh xạ trường dữ liệu DMS (Đã xác nhận từ Bước 0 – S42001)

> **Trạng thái:** ✅ Đã khám phá & ánh xạ từ dữ liệu thật ngày `2026-12-09` (WC: 943 bản ghi, WT: 166 bản ghi, WO, Asset, WCS – đã ẩn PII).

---

## 1. Đề xuất bảo hành (WC) – `warranty/claims` & `warranty/claims/{id}`

| Trường nghiệp vụ | Key thật trên List | Key thật trên Detail | Ghi chú / Enum thực tế |
|---|---|---|---|
| ID nội bộ | `id` | `id` | UUID |
| Mã đề xuất WC | `warrantyClaimNumber` | `warrantyClaimNumber` | `WC-S42001-...` |
| Trạng thái | `status` | `status` | `PENDING_LEVEL_1_APPROVAL`, `PENDING_LEVEL_2_APPROVAL`, `APPROVED`, `DRAFT`, `CANCELLED` |
| Cấp duyệt | `approvalSequence` | `approvalHistory[].approvalSequence` | `1`, `2`, `5` |
| Số tiền đề xuất | `totalRequestedAmountInclTax` | `totalRequestedAmountInclTax`, `totalRequestedAmountExclTax` | Số nguyên (VNĐ) |
| CVDV (họ tên đầy đủ) | `createdByName` | WO `assignedServiceAdvisorName` → fallback `submittedByName` / `createdByName` | Không viết tắt |
| WO liên kết | `workOrderNumber` | `workOrderId`, `workOrderNumber` | `S42001-WO-...` |
| VIN / Biển số / ODO | `vin` | `vin`, `currentOdo` (biển số lấy từ WO `licensePlate`) | `currentOdo` (int) |
| Loại hình bảo hành | `warrantyType`, `requestType` | `warrantyType`, `requestType`, `typeOfWarranty`, `*Labels.labelVi` | `STANDARD`, `SERVICE_CAMPAIGN`; `CUSTOMER_VEHICLE`, `CONTINUOUS_IMPROVEMENT`, `HV_BATTERY`, `SUSPENSION_COMPONENTS` |
| FAM No / Chiến dịch | — | `serviceCampaignNo`, `workOrderLineItems[].campaigns[].campaignNumber`, WO `notAppliedProductServiceCampaignItem[]` | Check WC-03 |
| Mã phụ tùng / công việc chính | — | `mainPart`, `mainPartName`, `mainService`, `mainServiceName` | Check WC-05 |
| Mã CCC / Lỗi | — | `failureCode1`, `failureCode2`, `failureCode3`, `conditionCode`, `damageVerification` | Check WC-06 |
| Báo cáo kỹ thuật (DTR) | — | **`dealerTechnicianReportId`**, **`detailTechnicalReport.id`** (`dtrNumber`, `status`) | Gọi `detail-technician-reports/{id}` lấy ảnh/video & DTC |
| Thời hạn & số lần trả về | `isResubmissionLocked` | `submitedAt`, `returnedAt`, `recordReopen` (`level1ReturnCount`, `level1ReturnLimit`, `resubmitDeadline`), `recordUnlock.isLocked` | Check WC-02 |
| Hạn bảo hành xe | — | `warrantyStartDate`, `warrantyExpirationDate`, `warrantyExpirationMileage`, WO `isGsm` | Check WC-09 |
| Bảng kê WCS | `linkedWcsNumber` | `linkedWcsId`, `linkedWcsNumber` (và WCS `lines[].warrantyClaimId`) | Check WC-15 |
| Hạch toán 50% | — | `partLineItems[].billClassification`, `workOrderLineItems[].billClassification` | Check WC-14 (`C` / `W`) |
| Lịch sử duyệt | — | `approvalHistory[]` (`action`, `approvalSequence`, `approverName`, `createdAt`, `reason`, `status`, `submittedByName`) | Bài học cấp 2 |

---

## 2. Đề xuất cứu hộ (WT) – `warranty/towings` & `warranty/towings/{id}`

| Trường nghiệp vụ | Key thật trên List | Key thật trên Detail | Ghi chú / Enum thực tế |
|---|---|---|---|
| ID nội bộ | `id` | `id` | UUID |
| Mã đề xuất WT | `wtCode` | `wtCode` | `S42001-WT-...` |
| Trạng thái | `status` | `status` | `PENDING_LEVEL_1_APPROVAL`, `PENDING_LEVEL_2_APPROVAL`, `LEVEL_1_RETURNED`, `LEVEL_2_RETURNED`, `APPROVED`, `DRAFT` |
| Phương thức | `method` | `method` | `Program`, `Warranty` |
| CVDV (họ tên đầy đủ) | **`submittedBy`** | `userName`, `updatedByName`, `createdByName` | Merge `submittedBy` từ list vào detail |
| Mã RSA & giờ tạo RSA | `rsaNumber`, `rsaCreatedDate` | `rsaNumber` (12 ký tự), `rsaCreatedDate` | Check WT-01, WT-06 |
| Giờ CHV tới nơi | `rescuerArrivalTime` | `rescuerArrivalTime` | Check WT-06 |
| Biển số / VIN / ODO | `plateNumber`, `vin`, `odoMeter` | `plateNumber`, `plateMatchesAsset`, `vin`, `odoMeter` | Check WT-01, WT-05 |
| Phạm vi miễn phí GSM / Pin | `isRescueBatteryDead`, `isRescue12VBattery` | `isRescueBatteryDead`, `isRescue12VBattery`, `purposeOfUse` | Check WT-04 |
| Km tính phí & vị trí | `distanceTraveled` | `distanceTraveled` (string → number), `customerAddress` | Check WT-02, link Google Maps |
| Các khoản chi phí chi tiết | `rescueCostUnder10km`, `rescueCostOver10km`, `towingCost`, `craneCost`, `rollerCost`, `tollCost`, `peakHourSurcharge`, `nightSurcharge`, `rescueCostHoliday`, `dispatchSurcharge`, `totalProposedAmount` | Giống List | Check WT-06, WT-07, WT-08 |
| Ghi chú CPCH / nguyên nhân | `causeOfRescue` | `dealerNote`, `dealerResponseToVf`, `causeOfRescue`, `vinfastAgentNote` | Check WT-01, WT-03, WT-08 |
| File ảnh / video đính kèm | — | **`documents[]`** (`docType`, `fileId`, `fileName`, `mimeType`, **`sourceUrl`**) | `docType`: `vehicleRegistrationImages`, `odoImages`, `faultConditionImages`, `rescueSceneImages`, `vehicleAtWorkshopImages`, `handoverReportImages` |
| Lịch sử duyệt | `level1ApprovedBy`, `level2ReturnCount` | **`approvalDetails[]`** (`actionBy`, `actionSource`, `actionTimestamp`, `approvalLevel`, `approvalSequence`, `approvedBy`, `newStatus`, `previousStatus`, `remarks`) | Bài học cấp 2 |
