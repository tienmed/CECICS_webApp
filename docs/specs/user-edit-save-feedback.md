# Spec: Khắc Phục Lưu & Điều Chỉnh Tức Thì Người Dùng (Admin Users)

## 1. Problem Statement
Tại giao diện **Quản trị Danh mục & Cấu hình** (`/quan-tri`), khi quản trị viên thực hiện chỉnh sửa người dùng (cụ thể với tài khoản `U-2026-0034` / `U-2026-0030` — Mai Trần Thái Pháp, `phapmtt@pnt.edu.vn`) và ấn nút **"Lưu người dùng"**:
1. **Không thấy lưu & điều chỉnh tức thì (Optimistic UI & Cache Stale)**: Form đóng nhưng bảng người dùng không cập nhật ngay giá trị mới.
2. **Không có thông báo lưu thành công hoặc phản hồi trạng thái**: Nút submit không có visual loading (`Đang lưu...`), không disabled để chặn double click; khi refresh thất bại hoặc chậm, toast thông báo không thể hiện kịp thời.
3. **Lỗi ngầm chặn đồng bộ dữ liệu khi `DATA_MODE=sheets`**: `readAllFromSheets()` trong `src/lib/sheets.ts` thực hiện `values:batchGet` truy vấn cứng toàn bộ bảng trong `TABLE_NAMES`. Tuy nhiên, 2 bảng mới `MeetingMinutes` và `MeetingTasks` chưa có tab tương ứng trên Google Sheets công vụ của CECICS, dẫn đến Google Sheets API trả về lỗi HTTP 400 (`Unable to parse range: MeetingMinutes!A2:M`). Khi đó hệ thống tự fallback về Local Store nhưng không làm mới được dữ liệu từ Sheets, hoặc gây lỗi làm đứt chuỗi phản hồi.

## 2. Proposed Solution
1. **Lớp Giao Tiếp Google Sheets Thông Minh (Dynamic Table Querying & Fault Tolerance)**:
   - Cập nhật `src/lib/sheets.ts`: Lọc danh sách `TABLE_NAMES` dựa trên các tab thực tế tồn tại trên Google Spreadsheet (`spreadsheet.sheets.map(s => s.properties.title)`), chỉ `batchGet` các tab có thật trên Sheet, với các bảng còn thiếu sẽ khởi tạo mảng rỗng `[]` thay vì làm nổ request HTTP 400.
2. **Trạng Thái Loading & Visual Feedback Khi Lưu Người Dùng**:
   - Thêm trạng thái `savingUser` trong `AdminPage`.
   - Nút **"Lưu người dùng"** hiển thị spinner / text `Đang lưu...` và bị `disabled` trong suốt quá trình gọi API.
3. **Cập Nhật Tức Thì Trên Giao Diện (Optimistic State Update / Fast Sync)**:
   - Khi API `upsertUser` trả về `ok: true` và `data` bản ghi cập nhật, cập nhật ngay lập tức `db.Users` trong local state hoặc thông qua mutation callback để bảng render ngay lập tức mà không phải chờ đợi network refresh.
   - Kích hoạt thông báo Toast thành công rõ ràng: *"Đã lưu thông tin người dùng thành công."*

## 3. User Stories & Acceptance Criteria
- **US-01**: Khi Admin mở modal sửa người dùng `U-2026-0034` (hoặc bất kỳ người dùng nào) và bấm **"Lưu người dùng"**:
  - *Acceptance Criteria*:
    - [ ] Nút chuyển sang trạng thái disabled và hiển thị `Đang lưu...`.
    - [ ] Khi hoàn tất, modal tự đóng, toast màu xanh hiện thông báo thành công.
    - [ ] Bảng danh sách người dùng hiển thị ngay lập tức các trường vừa sửa (Họ tên, Đơn vị, Cơ sở, Vai trò, Trạng thái) mà không cần reload trang.
    - [ ] Request không bị lỗi HTTP 400 từ Google Sheets do thiếu tab `MeetingMinutes` / `MeetingTasks`.

## 4. Architectural & Implementation Decisions
- **Seams & Modules**:
  - `src/lib/sheets.ts`: Bổ sung cơ chế phát hiện tab khả dụng hoặc danh sách bảng hợp lệ trên Sheets, loại bỏ lỗi 400.
  - `src/app/(app)/quan-tri/page.tsx`: Thêm `savingUser`, thông báo toast và cập nhật nhanh local snapshot sau khi `execute` thành công.
- **Error Handling**: Nếu có lỗi mạng hoặc lỗi thẩm quyền (DomainError), hiển thị toast lỗi đỏ và khôi phục nút bấm để người dùng chỉnh sửa lại.

## 5. Testing Strategy
- Unit test Vitest kiểm tra quy trình `upsertUser` với các vai trò và thuộc tính.
- Kiểm tra `readAllFromSheets` hoạt động an toàn kể cả khi bảng chưa được tạo trên Google Sheets.
- Kiểm tra build Next.js (`npm run build`).

## 6. Out of Scope
- Thay đổi cấu trúc cơ sở dữ liệu của hệ thống.
