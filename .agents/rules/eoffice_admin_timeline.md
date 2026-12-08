# Quy chuẩn Phân hệ Hành chính & Theo dõi Phiếu E-Office (`/hanh-chinh`)

> **Phạm vi**: Dự án `CECICS_WebApp` (đồng bộ đa máy qua OneDrive).

## 1. Quy tắc Nguồn kích hoạt & Gom Timeline (`[P0-CECICS-EOFFICE-TIMELINE-INVARIANT]`)
- **Chỉ mở luồng theo dõi (Thread) mới** cho các phiếu có **người khởi tạo gốc** thuộc danh sách **18 nhân sự cơ hữu CECICS** (`data/cecics_official_staff.json`, so khớp chuẩn hóa bỏ học hàm/học vị `TS.`, `BS.`, `ThS.`, `ĐD.`, `CN.`).
- Khi cào E-Office 7h sáng (`scripts/eoffice_daily_report.py`), luôn trích xuất thêm **Lịch sử xử lý / Ý kiến** trên `/app/view-document` để nhận diện chính xác người khởi tạo gốc ngay cả khi phiếu được tạo trước ngày cào, và tự động nối mọi phản hồi mới từ các phòng ban/đơn vị ngoài vào đúng Timeline theo `doc_number` / `normalized_subject`.
- **Bảo toàn chỉnh sửa của người dùng**: Khi hợp nhất (`mergeProposalThreads`) đợt cào mới vào phiếu đã tồn tại, tuyệt đối giữ nguyên `tags` và `status` đã được nhân sự chỉnh tay trên UI; chỉ thêm các `events` mới chưa có `event_id`.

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

## 4. Lưu ý kỹ thuật PowerShell & Git trên Windows
- Khi chạy `git add` trong Windows PowerShell 5.1 với đường dẫn Next.js App Router chứa ngoặc tròn/vuông như `src/app/(app)/hanh-chinh/page.tsx` hay `src/app/api/eoffice/[id]/route.ts`, bắt buộc bọc dấu nháy đơn `'...'` để tránh PowerShell diễn giải thành biểu thức.
