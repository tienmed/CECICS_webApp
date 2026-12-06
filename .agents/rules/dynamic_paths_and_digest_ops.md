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

## 2. Quy Chuẩn Chạy Kiểm Thử Vitest Cục Bộ
- Luôn chạy **`npm test`** thay vì `npx vitest run` để sử dụng đúng binary Vitest cục bộ của dự án, tránh lỗi xung đột phiên bản/cấu hình (`Cannot read properties of undefined (reading 'config')`).

## 3. Quy Chuẩn Kiểm Chứng & Phát Hành Bản Tin Chuyên Trang Mô Phỏng Lâm Sàng
- **Tần suất chuẩn:** **1 tuần / 1 số** vào **08:00 sáng Thứ 7 hàng tuần** (`scripts/run_simulation_digest.bat` / `scripts/simulation_digest_cron.ts`).
- **Xác minh đã gửi thật hay chưa:**
  - Không chỉ dựa vào `lastSentAt` trong `data/simulation_digest_history.json` (vì `tests/simulation-digest-history.test.ts` có thể làm thay đổi file này).
  - Bắt buộc đối chiếu sự tồn tại của `public/digests/simulation_digest_YYYY-MM-DD.html` và log `public/digests/digest_cron.log`.
- **Pre-flight `.env.local` trước khi chạy thật:**
  - Đồng bộ hoạt động thực tế từ Google Sheets cần đủ: `GOOGLE_SHEETS_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`.
  - Gửi email từ `cecics@pnt.edu.vn` cần đủ: `SMTP_USER`, `SMTP_PASS`.
  - Luôn ưu tiên chạy `--dry-run` kiểm tra trước khi phát hành thật tới 18 CBNV chính thức CECICS.
