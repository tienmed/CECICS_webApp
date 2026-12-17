# Changelog

## [v0.9.2] - 17/12/2026, 11:42:00 (GMT+7)

### Fixed & Improved
- **Danh sách KTV cụ thể để chọn** (`src/core/cecics-staff.ts`, `src/app/(app)/lich-giang/page.tsx`, `src/app/(app)/lop-mo-phong/page.tsx`, `src/core/analytics.ts`):
  - Bổ sung hàm dùng chung `isGroupAccount`, `isDedicatedTechnician`, `getAssignableTechnicians` loại bỏ tài khoản nhóm `U-CECICS-ALL` (`cecics@pnt.edu.vn`), tài khoản ngừng kích hoạt và người ngoài (`la_nguoi_ngoai: true`).
  - Phân nhóm rõ ràng `<optgroup>` giữa **Kỹ thuật viên (KTV) chuyên trách** và **Nhân sự Trung tâm CECICS hỗ trợ**; tự động hiển thị danh sách nhân sự CECICS cá nhân cụ thể ngay cả khi tab `Users` trên Google Sheets chưa gắn cờ `KY_THUAT`.
  - Bảo toàn giá trị KTV cũ đang gán (`(đang gán)`) tại cả `/lich-giang` và `/lop-mo-phong` (kể cả KTV riêng từng buổi).
  - Loại bỏ `U-CECICS-ALL` khỏi biểu đồ cân bằng tải KTV (`techBalance`).
- **Quy chuẩn dự án** (`.agents/rules/action_registry_seam.md`): Bổ sung quy tắc dùng chung `getAssignableTechnicians` cho mọi màn hình chọn KTV.
- **Kiểm thử & Xác minh**: Vitest full suite PASS, `tsc --noEmit` PASS, `npm run build` PASS, GAS bundle `apps-script/dist/ALL_IN_ONE_CODE.js` đã đồng bộ.
