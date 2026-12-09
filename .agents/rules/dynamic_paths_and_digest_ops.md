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

## 4. Quy Chuẩn Lịch Tự Động Đa Máy (Single Scheduler & Chống Gửi Trùng)
- **Nguyên tắc 1 máy chính duy nhất (Single Scheduler Source of Truth):**
  - Toàn bộ 4 tác vụ gửi email định kỳ (`CECICS_EOffice_DailyReport` 07:00 hằng ngày, `CECICS_EmailSchedule_Crawl_T567` 17:00 T5–T7, `CECICS_SimulationDigest_Weekly` 08:00 T7, `CECICS_EmailSchedule_Preview_Sun` 08:00 CN) chỉ được bật trên **duy nhất 1 máy local chính** qua Windows Task Scheduler.
  - Bắt buộc tắt/xóa trên `cron-job.org` và vô hiệu hóa trên các máy Windows khác dùng chung OneDrive để triệt tiêu nguy cơ gửi trùng email từ `cecics@pnt.edu.vn`.
  - Google Apps Script triggers (`triggerSyncRsvp`, `triggerDailyChecks` trong `apps-script/src/triggers.js`) chạy độc lập, không trùng lặp với 4 tác vụ này.
- **Chuẩn cấu hình chạy ngầm khi khóa/tắt màn hình (Windows Task Scheduler):**
  - Bọc gọi file `.bat` qua `wscript.exe //B //NoLogo "%LOCALAPPDATA%\CECICS_Tasks\run_hidden.vbs"` (0 chớp cửa sổ console).
  - Dùng `LogonType Interactive` (giữ Windows DPAPI cho cookie phiên Playwright E-Office), bật `WakeToRun`, `StartWhenAvailable`, `MultipleInstances IgnoreNew`, và bật AC Wake Timers (`powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1`).
- **Xử lý lỗi `ProcessSingleton / lockfile (0x20)` của E-Office Playwright:**
  - Nguyên nhân thường do mở 2 phiên `login_eoffice_session.bat` sát nhau hoặc tiến trình Chromium trước đang flush thư mục `%LOCALAPPDATA%\cecics-eoffice-session`.
  - Trước khi đăng nhập lại, kiểm tra không còn tiến trình giữ khóa và chạy kiểm chứng `python scripts/eoffice_daily_report.py --dry-run --hours=168 --no-local-ai` để xác nhận phiên đã hợp lệ.
