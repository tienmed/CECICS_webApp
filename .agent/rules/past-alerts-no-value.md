# Quy Chuẩn Dự Án CECICS: Cảnh Báo Quá Khứ Không Còn Giá Trị (`[P0-CECICS-PAST-ALERTS-AUTO-EXPIRE]`)

Áp dụng nguyên tắc chung `[P0-PAST-EVENTS-NO-ALERT-VALUE]` cho toàn bộ phân hệ cảnh báo, leo thang (`/leo-thang`), hàng chờ gán phòng (`/gan-phong`), tổng quan (`/tong-quan`) và badge thanh điều hướng (`AppShell`) trong **CECICS WebApp**:

1. **Đơn nguồn sự thật (`src/core/analytics.ts`)**:
   - Dùng chung `isEscalationExpired(esc, db, now)` và `isEscalationActive(esc, db, now)` trên mọi tầng (detector, `runDailyChecks`, `computeDashboardMetrics`, `AppShell`, `/tong-quan`, `/leo-thang`).
   - `CHUA_GAN_PHONG`: hết hiệu lực ngay khi buổi không còn tồn tại, đã hủy, đã gán phòng, hoặc `toVnDateTimeMs(s.ngay, s.gio_bd) <= now.getTime()` (kể cả khi `esc.doi_tuong_id` bị xóa nhưng mô tả `ly_do` ghi ngày đã qua).
   - `LOP_TRE_TON_DONG`: hết hiệu lực ngay khi lớp không tồn tại, không còn trạng thái `Cần xét đặc biệt`, hoặc `toVnDateTimeMs(sc.ngay, sc.gio_bd) <= now.getTime()`.
   - `THIET_BI_HONG`: hết hiệu lực khi thiết bị không tồn tại hoặc không còn trạng thái `Hỏng`.
2. **Tự động đóng mọi trạng thái chưa đóng (`runDailyChecks`)**:
   - Đóng tất cả mục leo thang đã hết hiệu lực ở mọi trạng thái chưa đóng (`Đang mở`, `Đã chỉ đạo`, `Trả lại đơn vị`), bảo toàn `y_kien` chỉ đạo cũ nếu đã có.
3. **Giao diện chỉ hiển thị cảnh báo còn hiệu lực**:
   - `/leo-thang`: mặc định chỉ hiện cảnh báo còn hiệu lực; mục đã qua / đã đóng thu gọn trong mục **Lịch sử đã qua / đã đóng** ở chế độ chỉ đọc (không hiện nút `Cập nhật ý kiến`).
   - `/gan-phong` & `computeDashboardMetrics`: loại bỏ buổi có `toVnDateTimeMs(s.ngay, s.gio_bd) <= now.getTime()` khỏi hàng chờ và cảnh báo gấp.
