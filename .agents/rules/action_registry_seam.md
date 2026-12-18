---
trigger: always_on
---

# Action Registry, Canonical Memory Store & Side-Effect Adapter Invariants

1. **Single Source of Truth cho Action Allowlist (`ALL_ACTION_NAMES`)**:
   - Mọi domain action phải được khai báo duy nhất trong `ALL_ACTION_NAMES` tại `src/core/actions/types.ts` (re-export qua `src/core/mutations.ts`).
   - `src/app/api/actions/route.ts` bắt buộc dùng `z.enum(ALL_ACTION_NAMES)`, tuyệt đối không hardcode danh sách `ALLOWED_ACTIONS` thủ công.
   - Các domain command mới hoặc tách ra từ `src/core/mutations.ts` đặt tại `src/core/actions/<domain>.ts` và gắn vào `MODULAR_ACTION_HANDLERS`; mọi route chuyển trạng thái nghiệp vụ (như `/api/verification-locks`, `/api/cme/import-legacy`) bắt buộc đi qua `runAction(...)` và ánh xạ `DomainError` bằng `domainErrorToHttpStatus(...)`.
2. **Canonical In-Memory `DataStore` (`createMemoryDataStore`)**:
   - Không tự viết tay `DataStore` fake/mock mới trong `tests/*.test.ts` hoặc `src/lib/`. Dùng duy nhất `createMemoryDataStore(db)` từ `src/core/memory-store.ts` (re-export từ `src/core/mutations.ts` và `src/core/index.ts`).
3. **Injectable Side-Effect Seam (`src/lib/action-effects.ts`)**:
   - Mọi side effect sau mutation ở chế độ local (đồng bộ GAS Calendar, email hoán đổi lịch) phải đi qua `dispatchLocalActionEffects(..., adapter, baseUrl)` với `ActionEffectAdapter` có thể inject spy trong unit test; không hardcode `http://localhost:3000`.
4. **Unified Dual-Mode Storage Module (`src/lib/storage/`)**:
   - Mọi module lưu trữ Google Sheets (`sheets.ts`, `bnc-storage.ts`, `eoffice-storage.ts`, bảng mới) bắt buộc dùng `src/lib/storage/sheets-client.ts` (`getSheetsAccessToken`, `getSheetTitles`, `ensureSheetTab`, `readSheetTabRows`, `replaceSheetTabRows`, `batchGetSheetRanges`) — không tự tạo `new JWT(...)` hay viết lại logic 403/metadata riêng.
   - Mọi module lưu trữ JSON cục bộ (`local-store.ts`, `bnc-storage.ts`, `eoffice-storage.ts`, `meeting-storage.ts`, `research-projects.ts`) bắt buộc dùng `resolveLocalDataPath`, `readJsonArrayFile` và `writeJsonFileAtomic` từ `src/lib/storage/json-file.ts` để đảm bảo ghi nguyên tử và tự động chuyển `os.tmpdir()` trên Vercel/Lambda.
   - Hydration CME và định mức vật tư tiêu hao chỉ nằm duy nhất tại `hydrateSnapshot` trong `src/lib/storage/snapshot-hydration.ts`.
5. **Weekly Schedule Publishing Seam (`src/lib/weekly-schedule-print.ts` & `src/lib/weekly-schedule-archive.ts`)**:
   - Mọi luồng xuất bản lịch tuần (PDF & email) bắt buộc dùng `resolveWeeklyScheduleRange`, `extractWeeklyScheduleItems` từ `src/lib/weekly-schedule-print.ts` (100% isomorphic/client-safe, tuyệt đối không import `node:fs`/`node:path` để tránh lỗi Webpack `UnhandledSchemeError` ở Client Component) và `findStaticWeeklySchedulePdf` từ `src/lib/weekly-schedule-archive.ts` (server-only) — tuyệt đối không hardcode dữ liệu mẫu tuần (như Tuần 12) trong route handler.
   - Khi trích xuất `SimClasses`, bắt buộc đi qua `activeSimSessions`, `resolveSessionRoom`, `resolveSessionKtv` từ `src/core/sim-sessions.ts` và `parseRoomIds` từ `src/core/conflict.ts` để lọc buổi hủy và giữ đúng override phòng/KTV từng buổi.
6. **Route Auth & Capability-Guard Seam (`src/lib/auth.ts` & `src/core/permissions.ts`)**:
   - Mọi kiểm tra quyền nghiệp vụ (`manage_bnc`, `send_department_reports`, v.v.) bắt buộc khai báo trong `PermissionAction` & `canPerform` tại `src/core/permissions.ts` — tuyệt đối không viết hàm/mảng vai trò cục bộ trong route handler.
   - Mọi route API yêu cầu đăng nhập, kiểm tra capability hoặc demo fallback bắt buộc đi qua `requireAuth({ permission?, allowDemoFallback?, snapshot? })` từ `src/lib/auth.ts`.
7. **Escalation Lifecycle & Hours-Report Read-Model (`src/core/escalations.ts` & `src/core/hours-report.ts`)**:
   - Toàn bộ quy tắc hết hiệu lực và quét cảnh báo (`isEscalationExpired`, `isEscalationActive`, `isEscalationCurrent`, `detectPendingEscalations`) nằm duy nhất tại `src/core/escalations.ts` (re-export qua `src/core/analytics.ts` và `src/core/index.ts`).
   - Mọi luồng xuất báo cáo giờ giảng (Excel `/api/export-hours` & email bộ môn `/api/send-department-reports`) bắt buộc dùng `buildHoursReportContext` từ `src/core/hours-report.ts` để thống nhất nhãn cơ sở/bộ môn, trạng thái khóa 2 lớp và email đầu mối; phân tách danh sách phòng đa phòng luôn dùng `parseRoomIds` từ `src/core/conflict.ts`.
8. **Kinh nghiệm `/speed` khi chạy Vitest & GAS build trên Windows**:
   - Chạy Vitest bằng `node ./node_modules/vitest/vitest.mjs run` trực tiếp qua `run_command` (tránh `npx.ps1` bị chặn ExecutionPolicy và tránh `run_checks` gây lỗi `undefined (reading 'config')` trên Vitest v5 worker).
   - Sau mọi thay đổi trong `src/core/`, luôn chạy `node apps-script/build.mjs` để đồng bộ `apps-script/dist/ALL_IN_ONE_CODE.js`.
9. **Canonical Individual KTV Selector Seam (`src/core/cecics-staff.ts`)**:
   - Mọi dropdown chọn KTV phụ trách (`/lich-giang`, `/lop-mo-phong`) và biểu đồ cân bằng tải KTV (`src/core/analytics.ts`) bắt buộc dùng `getAssignableTechnicians(db.Users)` / `isDedicatedTechnician(u)` từ `src/core/cecics-staff.ts` — tuyệt đối không lọc `db.Users` trực tiếp theo `ROLES.KY_THUAT` vì sẽ lọt tài khoản nhóm `U-CECICS-ALL` (`cecics@pnt.edu.vn`) và bị rỗng khi Google Sheets chưa gắn cờ `KY_THUAT` cho từng cá nhân.
   - Luôn loại trừ `U-CECICS-ALL`, tài khoản ngừng kích hoạt (`kich_hoat=false`) và người ngoài (`la_nguoi_ngoai=true`); giữ fallback `<option>` `(đang gán)` khi bản ghi cũ có giá trị ngoài danh sách hiện tại.
10. **Multi-Room OSCE Station Config Seam (`src/core/sim-sessions.ts` & `src/lib/sim-pdf.ts`)**:
   - Cấu hình nội dung từng phòng OSCE lưu tại cột cuối `cau_hinh_phong_osce_json` (`OptionalKeys<'SimClasses'>` trong `src/core/schema.ts`); luôn chuẩn hóa/đồng bộ/kiểm tra qua `parseOsceRoomConfigs`, `syncOsceRoomConfigs`, `validateOsceRoomConfigs` (bắt buộc đủ `kich_ban`, `benh_nhan_chuan`, `thiet_bi_mo_hinh` khi chọn `>= 2` phòng).
   - Khi nội suy text vào HTML in PDF E-Office (`src/lib/sim-pdf.ts`), luôn bọc `escapeHtml(...)` để tránh ký tự y khoa (`<`, `>`, `&`, `"`) làm vỡ bảng hoặc XSS.
