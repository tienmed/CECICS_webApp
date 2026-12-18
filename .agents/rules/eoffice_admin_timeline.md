# Quy chuẩn Phân hệ Hành chính & Theo dõi Phiếu E-Office (`/hanh-chinh`)

> **Phạm vi**: Dự án `CECICS_WebApp` (đồng bộ đa máy qua OneDrive).

## 1. Quy tắc Nguồn kích hoạt & Gom Timeline (`[P0-CECICS-EOFFICE-TIMELINE-INVARIANT]`)
- **Chỉ mở luồng theo dõi (Thread) mới** cho các phiếu có **người khởi tạo gốc** thuộc danh sách **18 nhân sự cơ hữu CECICS** (`data/cecics_official_staff.json`, so khớp chuẩn hóa bỏ học hàm/học vị `TS.`, `BS.`, `ThS.`, `ĐD.`, `CN.`).
- Khi cào E-Office 7h sáng (`scripts/eoffice_daily_report.py`), luôn trích xuất thêm **Lịch sử xử lý / Ý kiến** trên `/app/view-document` để nhận diện chính xác người khởi tạo gốc ngay cả khi phiếu được tạo trước ngày cào, và tự động nối mọi phản hồi mới từ các phòng ban/đơn vị ngoài vào đúng Timeline theo `doc_number` / `normalized_subject`.
- **Bảo toàn chỉnh sửa của người dùng**: Khi hợp nhất (`mergeProposalThreads`) đợt cào mới vào phiếu đã tồn tại, tuyệt đối giữ nguyên `tags` và `status` đã được nhân sự chỉnh tay trên UI; chỉ thêm các `events` mới chưa có `event_id`.
- **Chỉ hiển thị nội dung văn bản gốc từ E-Office (`[P0-CECICS-EOFFICE-ORIGINAL-ONLY]`)**: `dedupeAndSortEvents` tại `src/lib/eoffice-storage.ts` bắt buộc lọc bỏ mọi mốc `Truy ngược từ Email liên quan` và `Thông báo E-Office (Email)`; dữ liệu hiển thị chỉ lấy trực tiếp từ trang chi tiết `/app/view-document` và API `eofficeapi.pnt.edu.vn/api/v1/` (`File VB` `row-1`, `File đính kèm` `row-2`, `Dự thảo văn bản` `row-3`). Khi quét tên tệp PDF trong DOM E-Office, luôn gộp ký tự xuống dòng (`re.sub(r"\s*\n\s*", "", text)`) trước khi kiểm tra `.pdf` vì giao diện tách `<div>name.</div><span>pdf</span>`.

## 2. Phân quyền RBAC & Bảo mật Ingest
- Trang `/hanh-chinh` và các API `/api/eoffice`, `/api/eoffice/[id]` **chỉ cho phép** tài khoản đang kích hoạt thuộc:
  - Ban Lãnh đạo (`ROLES.LANH_DAO` hoặc `UNITS.BAN_LANH_DAO`)
  - Quản trị hệ thống (`ROLES.ADMIN`)
  - Khối Hành chính (`ROLES.HANH_CHINH` hoặc `UNITS.HANH_CHINH`)
- Endpoint `POST /api/eoffice/ingest` bắt buộc xác thực `Authorization: Bearer <EOFFICE_INGEST_SECRET>` bằng `crypto.timingSafeEqual`; trả `503` nếu server chưa cấu hình biến môi trường (tuyệt đối không hardcode secret).

## 3. Lưu trữ Hybrid 2 lớp & Chống Silent Mock
- **Local (`DATA_MODE=local`)**: ghi atomic vào `data/eoffice_proposals.json`.
- **Production (`DATA_MODE=sheets`)**: lưu vào tab độc lập `EofficeProposals` trên Google Sheets qua Service Account (scope `https://www.googleapis.com/auth/spreadsheets`, cần quyền **Editor** trên bảng tính). Không nhồi dữ liệu E-Office vào `DatabaseSnapshot` chung để tránh làm chậm `getSnapshot()`.
- Nếu ghi Google Sheets thất bại (ví dụ lỗi 403 do mới có quyền Viewer), bắt buộc ném lỗi rõ ràng — nghiêm cấm silent mock.

## 4. Lưu ý kỹ thuật PowerShell, Git & Junction trên Windows
- Khi chạy `git add` trong Windows PowerShell 5.1 với đường dẫn Next.js App Router chứa ngoặc tròn/vuông như `src/app/(app)/hanh-chinh/page.tsx` hay `src/app/api/eoffice/[id]/route.ts`, bắt buộc bọc dấu nháy đơn `'...'` để tránh PowerShell diễn giải thành biểu thức.
- **Bảo toàn Junction `node_modules` & `.next` (chống lỗi dual React khi `next build`)**: Khi dự án dùng junction cách ly OneDrive (`node_modules` và `.next` trỏ về `C:\DevCache\CECICS_WebApp\...`), lệnh `npm install <pkg>` sẽ thay junction `node_modules` bằng thư mục thật, khiến `next build` bị dual React instance ở bước prerender (`workUnitAsyncStorage` / `useContext` null). Sau khi cài gói mới, bắt buộc chuyển `node_modules` về `C:\DevCache\CECICS_WebApp\node_modules` và tạo lại junction (`cmd /c mklink /J node_modules C:\DevCache\CECICS_WebApp\node_modules`).

## 5. Báo cáo Tháng Tổng hợp Khối Hành chính (`/hanh-chinh?tab=bao-cao-thang`)
- **Phân quyền & Tích hợp**: Dùng chung `canAccessAdminEoffice(user)` ngay trong `/hanh-chinh` (tab `Báo cáo tháng tổng hợp`).
- **Tổng hợp 4 khối dữ liệu thật linh hoạt**: Cho phép tick chọn/bỏ từng khối (`hanh_chinh`, `dao_tao`, `ky_thuat`, `nghien_cuu`); tổng hợp 100% số liệu sống (`getSnapshot`, `readEofficeProposals`, `getStoredMeetingMinutes`, `getStoredMeetingTasks`, `getResearchProjects`).
- **Lưu trữ Hybrid 2 lớp & Chốt sổ Snapshot**: Lưu độc lập tại `data/monthly_admin_reports.json` (Local) và tab `MonthlyAdminReports` trên Google Sheets (`DATA_MODE=sheets`), không phình `DatabaseSnapshot`. Khi `finalized`, khóa `metrics_snapshot` để đối chiếu về sau.
- **Gợi ý nhận định AI Tầng 1 Local & Xuất Word NĐ 30**: Endpoint `/api/monthly-reports/suggest` chỉ gọi AI Local (`PNT_GEMMA_URL`, `0đ`) kèm fallback tức thì về `buildRuleBasedNarrative`; xuất `.docx` chuẩn NĐ 30/2020/NĐ-CP hỗ trợ 2 mẫu (`truong_bgh` và `giao_ban_noi_bo`).

## 6. Luồng Đẩy Văn Bản Đi Từ App Lên E-Office (`outgoing-composed-document`)
- **Kiến trúc Local Bridge (Draft-Only)**: Hàng đợi nằm tại `data/eoffice_outbox.json` (API `/api/eoffice/outbox`, RBAC `canAccessAdminEoffice` hoặc `Bearer EOFFICE_INGEST_SECRET`); script `scripts/eoffice_push_outgoing.py` dùng phiên `%LOCALAPPDATA%\cecics-eoffice-session` điền biểu mẫu tại `/app/outgoing-composed-document` và **chỉ bấm nút `Lưu` (Nháp)** — tuyệt đối không tự bấm `Phát hành`.
- **Dấu hiệu xác nhận lưu Nháp chuẩn**: Sau khi bấm `Lưu`, E-Office chuyển URL sang `?type=edit&vbId=<UUID>` (dùng `extract_vbid_from_url` làm bằng chứng lưu thành công vì Ant Design toast biến mất nhanh); khi kiểm thử kỹ thuật luôn chọn sổ `Test Demo - CV đi 2026` để không làm nhảy số sổ công vụ thật.
