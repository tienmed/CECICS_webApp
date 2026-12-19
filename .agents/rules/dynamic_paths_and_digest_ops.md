# Quy Tắc Đường Dẫn Động Đa Máy, Kiểm Thử & Vận Hành Bản Tin CECICS

> Phạm vi: Dự án `CECICS_WebApp` (đồng bộ đa máy qua OneDrive).

## 1. Bắt Buộc Dùng Đường Dẫn Động Trên Toàn Dự Án
- **Script Windows (`.bat`) trong `scripts/`:**
  - Tuyệt đối không ghi cứng ổ đĩa hoặc tên tài khoản (`cd /d "E:\CECICS_webApp"`, `C:\Users\<user>\...`).
  - Luôn dùng mẫu chuẩn:
    ```bat
    setlocal
    set "REPO_DIR=%~dp0.."
    cd /d "%REPO_DIR%"
    ```
  - Luôn tự tạo thư mục đầu ra/log (`if not exist "..." mkdir "..."`) trước khi chuyển hướng log `>>`.
- **Mã nguồn TypeScript / Python:**
  - Khi gọi công cụ ở thư mục người dùng (như `markitdown.cmd`), bắt buộc ưu tiên biến môi trường rồi fallback `os.homedir()` (VD: `process.env.MARKITDOWN_CMD || path.join(os.homedir(), '.gemini', 'scripts', 'markitdown.cmd')`).
- **Tài liệu & Skill (`GEMINI.md`, `.agent/**`, `.agents/**`):**
  - Chỉ dùng đường dẫn tương đối trong repo hoặc biến môi trường (`%USERPROFILE%`, `%OneDrive%`), không dùng `file:///e:/...` hay `C:\Users\<user>\...`.

## 2. Quy Chuẩn Chạy Kiểm Thử Vitest Cục Bộ (`/speed`)
- Trên Windows PowerShell 5.1, luôn chạy **`npm.cmd test -- <file...>`** trực tiếp qua `run_command` (không dùng `npm test` vì bị chặn `npm.ps1` ExecutionPolicy, không dùng `npx vitest run` hay chạy Vitest 5 bên trong `agy-fast run_checks`/`apply_edits(verify)` vì gây lỗi `Cannot read properties of undefined (reading 'config')`). Chạy targeted `< 1s`.

## 3. Quy Chuẩn Kiểm Chứng & Phát Hành Bản Tin Chuyên Trang Mô Phỏng Lâm Sàng
- **Tần suất chuẩn:** **1 tuần / 1 số** vào **08:00 sáng Thứ 7 hàng tuần** (`scripts/run_simulation_digest.bat` / `scripts/simulation_digest_cron.ts`).
- **Xác minh đã gửi thật hay chưa:**
  - Không chỉ dựa vào `lastSentAt` trong `data/simulation_digest_history.json` (vì `tests/simulation-digest-history.test.ts` có thể làm thay đổi file này).
  - Bắt buộc đối chiếu sự tồn tại của `public/digests/simulation_digest_YYYY-MM-DD.html` và log `public/digests/digest_cron.log`.
- **Pre-flight `.env.local` trước khi chạy thật:**
  - Đồng bộ hoạt động thực tế từ Google Sheets cần đủ: `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`.
  - Gửi email từ `cecics@pnt.edu.vn` cần đủ: `SMTP_USER`, `SMTP_PASS`.
  - Luôn ưu tiên chạy `--dry-run` kiểm tra trước khi phát hành thật tới 18 CBNV chính thức CECICS.
- **Cổng lọc chuyên ngành Mô phỏng Lâm sàng & chọn Tiêu điểm tuần (`[P0-CECICS-DIGEST-CLINICAL-RELEVANCE]`):**
  - Cấm dùng truy vấn Europe PMC lỏng kiểu `ABSTRACT:"simulation" AND ABSTRACT:"in situ"` vì `SRC:PMC` lập chỉ mục cả bài vật liệu, điện hóa, xúc tác, chế tạo laser (từng lọt bài *In-situ Rapid Laser Fabrication / Water Electrolyzer* vào Tiêu điểm tuần 3/12/2026).
  - Bắt buộc khóa truy vấn gọn vào nhóm mô phỏng y khoa (`CLINICAL_SIMULATION_EPMC_QUERY` trong `src/lib/simulation-crawler.ts`) kết hợp cổng `evaluateClinicalSimulationRelevance()` ở cả crawler và `scripts/simulation_digest_cron.ts`: loại trừ cứng từ khóa vật liệu/điện hóa/vật lý kỹ thuật, yêu cầu đồng thời 2 trụ cột *(Sư phạm/Thực hành Mô phỏng lâm sàng + Bối cảnh đào tạo/thực hành y tế)*, chấm điểm xếp hạng giảm dần để bài sát định hướng CECICS nhất lên **Tiêu điểm học thuật tuần**, và dừng gửi email nếu `verifiedArticles.length === 0`.

## 4. Quy Chuẩn Lịch Tự Động Đa Máy (Single Scheduler & Chống Gửi Trùng)
- **Nguyên tắc 1 máy chính duy nhất (Single Scheduler Source of Truth):**
  - Toàn bộ 4 tác vụ gửi email định kỳ (`CECICS_EOffice_DailyReport` 07:00 hằng ngày, `CECICS_EmailSchedule_Crawl_T567` 17:00 T5–T7, `CECICS_SimulationDigest_Weekly` 08:00 T7, `CECICS_EmailSchedule_Preview_Sun` 08:00 CN) **CHỈ ĐƯỢC CHẠY trên máy chủ lịch chính khai báo tại `scripts/scheduler_host.json` (`primaryHost: "DESKTOP-SAV3ME1"`)**.
  - **Cơ chế tự động chặn & xóa schedule trên máy phụ:** Cả 4 file `scripts/run_*.bat` đều gọi `scripts/guard_primary_scheduler.bat` trước khi thực thi. Nếu chạy trên máy có `%COMPUTERNAME% != primaryHost`, guard sẽ **hủy ngay (không gửi email)** và **tự động xóa cả 4 task `CECICS_*`** khỏi Windows Task Scheduler của máy phụ đó (ghi vết tại `public/reports/scheduler_guard.log`).
  - **Quy tắc cho Agent khi mở phiên trên máy phụ:** Nếu phát hiện máy hiện tại có `%COMPUTERNAME% != primaryHost` trong `scripts/scheduler_host.json` mà tồn tại bất kỳ task `CECICS_*` nào trong Task Scheduler, **chạy ngay `powershell -ExecutionPolicy Bypass -File scripts/setup_cecics_scheduler.ps1`** để tự động xóa sạch các task trùng trên máy phụ.
  - Bắt buộc tắt/xóa trên `cron-job.org`; Google Apps Script triggers (`triggerSyncRsvp`, `triggerDailyChecks` trong `apps-script/src/triggers.js`) chạy độc lập, không trùng lặp với 4 tác vụ này.
- **Chuẩn cấu hình chạy ngầm khi khóa/tắt màn hình (Windows Task Scheduler):**
  - Cài đặt chuẩn bằng `scripts/setup_cecics_scheduler.ps1`: bọc gọi file `.bat` qua `wscript.exe //B //NoLogo "<repo>\scripts\run_hidden_task.vbs" "<bat>"` (0 chớp cửa sổ console, tuân thủ `[P0-NO-CONSOLE-FLASH]`).
  - Dùng `LogonType Interactive` (giữ Windows DPAPI cho cookie phiên Playwright E-Office và chạy ngầm khi Lock Screen `Win+L`), bật `WakeToRun`, `StartWhenAvailable`, `AllowStartIfOnBatteries`, `MultipleInstances IgnoreNew`.
- **Xử lý lỗi `ProcessSingleton / lockfile (0x20)` của E-Office Playwright:**
  - Nguyên nhân thường do mở 2 phiên `login_eoffice_session.bat` sát nhau hoặc tiến trình Chromium trước đang flush thư mục `%LOCALAPPDATA%\cecics-eoffice-session`.
  - Trước khi đăng nhập lại, kiểm tra không còn tiến trình giữ khóa và chạy kiểm chứng `python scripts/eoffice_daily_report.py --dry-run --hours=168 --no-local-ai` để xác nhận phiên đã hợp lệ.

## 5. Đồng Bộ Google Apps Script Khi Sửa `src/core/` (Chống Lệch Quyền `DATA_MODE=sheets`)
- Ở chế độ `DATA_MODE=sheets`, mọi mutation (`src/lib/repository.ts` → `invokeGasAction`) thực thi trong **Google Apps Script (`CECICS_CORE.executeAction`)** từ bundle `apps-script/dist/ALL_IN_ONE_CODE.js`.
- Mỗi khi chỉnh sửa `src/core/permissions.ts` hoặc `src/core/mutations.ts`: **bắt buộc chạy `node apps-script/build.mjs`** để đóng gói lại `apps-script/dist/ALL_IN_ONE_CODE.js` và nhắc người dùng cập nhật lên Apps Script Editor (**Deploy → Manage deployments → Edit → New version → Deploy**) để tránh lỗi lệch quyền giữa Frontend và GAS (`403 FORBIDDEN`).
- Khi viết unit test với in-memory store (`createInMemoryStore`), dùng `store.append(...)` (không có `store.insert`).
- **Xử lý lỗi `Apps Script trả lỗi HTTP 500` ở bước `302 -> macros/echo` (Chống tạo trùng dữ liệu):**
  - `invokeGasAction` (`src/lib/gas-client.ts`) bắt buộc tách 2 bước: `POST` với `redirect: 'manual'` → nếu nhận `302` kèm `Location` (`script.googleusercontent.com/macros/echo`) thì **chỉ retry tối đa 3 lần ở bước `GET` `Location`** (idempotent, **tuyệt đối không retry `POST`**).
  - `runAction` (`src/lib/repository.ts`) bắt buộc gọi `invalidateSheetsCache()` trong khối `finally` để giao diện không giữ cache cũ ẩn mất bản ghi vừa ghi.
  - Khi người dùng báo lỗi `Apps Script trả lỗi HTTP 500`, bắt buộc kiểm tra tab đích (`SimClasses`, `AuditLog`, `Notifications`) trên Google Sheets trước khi kết luận thất bại và nhắc người dùng bấm **"Làm mới"** để tránh gửi trùng.

## 6. Hợp Nhất Buổi Mô Phỏng & Gán Nhanh Phòng / KTV Trên `/lich-giang`
- Bảng **Danh sách buổi học** tại `src/app/(app)/lich-giang/page.tsx` bắt buộc hợp nhất cả `db.Sessions` và các buổi mô phỏng đã lên lịch (`activeSimSessions(sc)` từ `db.SimClasses`, lọc theo `canViewSimClass`) để Hành chính / Kỹ thuật theo dõi và gán phòng + KTV trực tiếp trong cùng một lịch tuần.
- Khi gán nhanh Phòng & KTV cho buổi mô phỏng từ `/lich-giang`, bắt buộc dùng action riêng **`assignSimSessionRoomKtv`** (đã khai báo ở `src/core/mutations.ts` và `ALLOWED_ACTIONS` trong `src/app/api/actions/route.ts`) thay vì `reviewSimClassTech` — tránh ghi đè/xóa trắng `SimClassEquipment` đã gán trước đó.
- Lưu ý schema: `SimClassRecord` dùng trường `doi_tuong_hoc_vien` (không phải `doi_tuong`), và `ActionError` (`src/components/AppProvider.tsx`) dùng `err.error` (không phải `err.message`).
