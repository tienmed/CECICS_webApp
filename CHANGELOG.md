# Changelog

## [v0.10.0] - 18/12/2026, 07:47:00 (GMT+7)

### Added & Improved
- **Multi-add thành viên tham dự thêm (Attendees Google Calendar)** (`src/core/schema.ts`, `src/core/mutations.ts`, `src/components/SessionAttendeesPicker.tsx`, `src/app/(app)/lich-giang/page.tsx`, `apps-script/src/calendar.js`, `apps-script/src/store.js`):
  - Bổ sung cột tùy chọn `khach_moi_emails` (`list`) vào cuối bảng `Sessions` (tương thích ngược 100% với dòng 18 cột cũ trên Google Sheets & JSON local) kèm hàm chuẩn hóa `normalizeAttendeeEmails` (dedup, chữ thường, loại organizer `cecics@pnt.edu.vn`).
  - Hỗ trợ lưu & bảo toàn `khach_moi_emails` trong `createSession` / `updateSession` (kéo thả đổi giờ/phòng hoặc email-sync không làm mất khách mời đã thêm).
  - Tạo thành phần `SessionAttendeesPicker` tích hợp trực tiếp trong modal *Tạo / Cập nhật buổi* tại `/lich-giang`: cho phép chọn nhiều nhân sự cùng lúc từ danh sách (ưu tiên hiển thị người ngoài danh sách mặc định ở đầu, gắn nhãn `Mặc định` / `Ngoài CECICS`), nhập nhanh nhiều email ngăn cách dấu phẩy, gỡ từng chip hoặc xóa tất cả; hiển thị huy hiệu `+N khách mời` trên danh sách lịch.
  - Đồng bộ im lặng (`sendUpdates: 'none'`) danh sách `khach_moi_emails` lên Google Calendar (`getSessionAttendeesEmails_`) cho cả buổi `Họp`, `Giảng dạy` và `Coi thi`; `apps-script/src/store.js` tự động mở rộng header cột mới khi cần.
- **Quy chuẩn dự án** (`.agents/rules/gas_calendar_silent_sync_and_time_drift.md`): Ghi nhận quy chuẩn cột `Sessions.khach_moi_emails` và đồng bộ im lặng.
- **Kiểm thử & Xác minh**: `tsc --noEmit` PASS (0 lỗi), Vitest full suite PASS (45/45 file, 250/250 test), `@verifier` độc lập PASS, GAS bundle `apps-script/dist/ALL_IN_ONE_CODE.js` đã đồng bộ.

## [v0.9.2] - 17/12/2026, 11:42:00 (GMT+7)

### Fixed & Improved
- **Danh sách KTV cụ thể để chọn** (`src/core/cecics-staff.ts`, `src/app/(app)/lich-giang/page.tsx`, `src/app/(app)/lop-mo-phong/page.tsx`, `src/core/analytics.ts`):
  - Bổ sung hàm dùng chung `isGroupAccount`, `isDedicatedTechnician`, `getAssignableTechnicians` loại bỏ tài khoản nhóm `U-CECICS-ALL` (`cecics@pnt.edu.vn`), tài khoản ngừng kích hoạt và người ngoài (`la_nguoi_ngoai: true`).
  - Phân nhóm rõ ràng `<optgroup>` giữa **Kỹ thuật viên (KTV) chuyên trách** và **Nhân sự Trung tâm CECICS hỗ trợ**; tự động hiển thị danh sách nhân sự CECICS cá nhân cụ thể ngay cả khi tab `Users` trên Google Sheets chưa gắn cờ `KY_THUAT`.
  - Bảo toàn giá trị KTV cũ đang gán (`(đang gán)`) tại cả `/lich-giang` và `/lop-mo-phong` (kể cả KTV riêng từng buổi).
  - Loại bỏ `U-CECICS-ALL` khỏi biểu đồ cân bằng tải KTV (`techBalance`).
- **Quy chuẩn dự án** (`.agents/rules/action_registry_seam.md`): Bổ sung quy tắc dùng chung `getAssignableTechnicians` cho mọi màn hình chọn KTV.
- **Kiểm thử & Xác minh**: Vitest full suite PASS, `tsc --noEmit` PASS, `npm run build` PASS, GAS bundle `apps-script/dist/ALL_IN_ONE_CODE.js` đã đồng bộ.
