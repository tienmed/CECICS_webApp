---
trigger: model_decision
description: Áp dụng khi chỉnh sửa Google Apps Script Calendar sync, danh sách khách mời họp CECICS, hoặc logic đọc/ghi ngày giờ Google Sheets (src/core/schema.ts, apps-script/src/store.js, apps-script/src/calendar.js).
---

# GAS Calendar Silent Sync, Official Meeting Attendees & 1899 LMT Time-Drift Invariants

1. **Im lặng 100% khi đồng bộ Google Calendar (`Calendar.Events` v3 `sendUpdates: 'none'`)**:
   - Không dựa vào `CalendarApp` (`setTime`, `addGuest`, `removeGuest`, `deleteEvent`) cho thao tác cập nhật/xóa vì Google Workspace vẫn tự gửi email thông báo.
   - Luôn giữ Advanced Service `Calendar` (`v3`) trong `apps-script/appsscript.json` và dùng `Calendar.Events.insert/patch/remove` với `{ sendUpdates: 'none' }`; bỏ đuôi `@google.com` khi truyền `eventId` vào REST API v3 và chỉ `patch` khi có diff thực sự.
   - `retrofitCalendarEventsFromDate_` phải đưa cả các buổi `trang_thai === 'Đã hủy'` (còn `calendar_event_id`) vào danh sách `op: 'delete'` để xóa im lặng sự kiện đã hủy trên Calendar.
2. **Danh sách khách mời họp `[Họp CECICS]` / `U-CECICS-ALL` (18 nhân sự chính thức) & Khách mời bổ sung (`khach_moi_emails`)**:
   - Bắt buộc lấy mặc định từ `CECICS_CORE.CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS` (18 email công vụ `@pnt.edu.vn` chuẩn hóa, không lặp alias `thunnp@pnt.edu.vn`, loại trừ organizer `cecics@pnt.edu.vn`).
   - Tuyệt đối không quét `db.Users` theo `don_vi === 'BAN_LANH_DAO'` hay `vai_tro` chứa `LANH_DAO` vì sẽ mời nhầm người ngoài CECICS (như `thanhdtn@pnt.edu.vn`) và bỏ sót nhân sự nội bộ.
   - Các thành viên tham dự thêm được người dùng chủ động multi-add lưu ở cột cuối `Sessions.khach_moi_emails` (`list`, tùy chọn trong `Rec<'Sessions'>`), chuẩn hóa qua `normalizeAttendeeEmails`, giữ nguyên khi `updateSession` cập nhật cục bộ (kéo thả đổi giờ), và được `getSessionAttendeesEmails_` cộng thêm (dedup, loại `cecics@pnt.edu.vn`) cùng `sendUpdates: 'none'`. `apps-script/src/store.js` tự bổ sung tên cột mới vào header row 1 nếu tab cũ thiếu cột.
   - **Bền vững hai lớp khi GAS chưa redeploy & chống chớp UI khi tick nhiều**: Trong `src/lib/repository.ts` (`ensureSessionAttendeesPersistedInSheets`) + `src/lib/sheets.ts` (`patchSessionExtraAttendeesInSheets`), sau `createSession`/`updateSession` ở `DATA_MODE=sheets`, nếu kết quả từ GAS chưa phản ánh đúng `khach_moi_emails` thì backend tự ghi dự phòng trực tiếp cột `khach_moi_emails` (và tự thêm header/mở rộng cột nếu thiếu) qua Sheets API v4 (no-op khi GAS đã chạy bản mới). Tại `SessionAttendeesPicker.tsx`, tuyệt đối không sort lại danh sách theo `selectedSet` và phải đặt vùng chip đã chọn ở dưới danh sách checkbox + dùng functional `setForm(prev => ...)` để tick liên tiếp nhiều người không bị chớp/nhảy dòng.
3. **Chống trôi giờ `-7 phút` (Saigon LMT 1899) trên Google Sheets**:
   - Trong `src/core/schema.ts` (`parseCell`), cả nhánh `v instanceof Date` lẫn chuỗi ISO mốc `<= 1900` bắt buộc cộng bù `7h06m30s` và làm tròn về phút gần nhất (`Math.round(ms / 60000) * 60000`).
   - Trong `apps-script/src/store.js`, bắt buộc đặt `setNumberFormat('@')` (Plain Text) cho các cột `ngay*` và `gio_*` trước khi `setValues`; các script ghi trực tiếp qua Sheets API phải dùng `valueInputOption: 'RAW'`.
