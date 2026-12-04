/**
 * Đồng bộ sự kiện lên Google Calendar của tài khoản trung tâm cecics@pnt.edu.vn,
 * Tự động add người liên quan vào event và TUYỆT ĐỐI KHÔNG GỬI EMAIL MỜI (sendInvites: false).
 */
var CECICS_ORGANIZER = 'cecics@pnt.edu.vn';
var CECICS_SESSION_TAG = 'cecics_session_id';
var CECICS_CLASS_GOOGLE_COLORS_ = ['7', '2', '3', '6', '9', '4', '10', '1', '5', '11', '8'];

/**
 * Chọn Google Calendar EventColor ID ('1'..'11') ổn định theo tên lớp.
 * Ưu tiên dùng chung CECICS_CORE.getSessionGoogleColorId (bundle từ src/core/calendar-colors.ts).
 */
function resolveSessionColorId_(session) {
  if (typeof CECICS_CORE !== 'undefined' && CECICS_CORE && typeof CECICS_CORE.getSessionGoogleColorId === 'function') {
    return String(CECICS_CORE.getSessionGoogleColorId(session));
  }
  var key = String((session && session.lop) || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (key) {
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return CECICS_CLASS_GOOGLE_COLORS_[(h >>> 0) % CECICS_CLASS_GOOGLE_COLORS_.length];
  }
  if (session && session.loai === 'Coi thi') return '3';
  if (session && session.loai === 'Họp') return '9';
  if (!String((session && session.room_id) || '').trim()) return '6';
  return '2';
}

/** Organizer duy nhất: script BẮT BUỘC chạy dưới cecics@pnt.edu.vn. */
function getCenterCalendar_() {
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (me !== CECICS_ORGANIZER) {
    throw new Error('Calendar sync phải chạy dưới tài khoản ' + CECICS_ORGANIZER + ' (hiện tại: ' + (me || 'không xác định') + ')');
  }
  return CalendarApp.getCalendarById(CECICS_ORGANIZER) || CalendarApp.getDefaultCalendar();
}

/** 1 người = 1 email: ưu tiên email công vụ @pnt.edu.vn, chỉ fallback email cá nhân khi không có. */
function pickPrimaryEmail_(user) {
  if (!user) return '';
  var pnt = String(user.email || '').trim().toLowerCase();
  if (pnt.indexOf('@') !== -1) return pnt;
  return String(user.email_ca_nhan || '').trim().toLowerCase();
}

/** Chỉ nhận event do chính tài khoản cecics@pnt.edu.vn tạo (tránh đụng event khách mời từ tài khoản khác). */
function isOwnedEvent_(ev) {
  if (!ev) return false;
  if (typeof ev.isOwnedByMe === 'function') {
    try { return !!ev.isOwnedByMe(); } catch (e) { return false; }
  }
  return true;
}

/** Tìm event duy nhất của buổi do cecics@ sở hữu: theo calendar_event_id, sau đó theo tag cecics_session_id trong ngày. */
function findEventsForSession_(cal, s) {
  var found = [];
  var seen = {};
  if (s.calendar_event_id) {
    try {
      var byId = cal.getEventById(s.calendar_event_id);
      if (byId && isOwnedEvent_(byId)) { found.push(byId); seen[byId.getId()] = true; }
    } catch (e) {}
  }
  var dayEvents = cal.getEvents(parseVnDateTime_(s.ngay, '00:00'), parseVnDateTime_(s.ngay, '23:59'));
  for (var i = 0; i < dayEvents.length; i++) {
    var e = dayEvents[i];
    if (seen[e.getId()]) continue;
    if (!isOwnedEvent_(e)) continue;
    var tag = e.getTag(CECICS_SESSION_TAG);
    var desc = tag ? '' : String(e.getDescription() || '');
    if (tag === s.session_id || (!tag && desc.indexOf('Mã buổi: ' + s.session_id + '\n') !== -1)) {
      found.push(e); seen[e.getId()] = true;
    }
  }
  return found;
}

function parseVnDateTime_(ymd, hhmm) {
  var parts = String(ymd).split('-');
  var t = String(hhmm).split(':');
  // Apps Script project đặt timeZone Asia/Ho_Chi_Minh nên new Date(y, m-1, d, h, min) dùng giờ VN
  return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), Number(t[0]), Number(t[1]), 0);
}

/**
 * Lấy danh sách email cần add vào event tùy theo loại buổi học/họp/coi thi.
 */
function getSessionAttendeesEmails_(session, db, additionalEmail) {
  var emails = [];
  var seen = {};

  function addEmail(em) {
    if (!em) return;
    var clean = String(em).trim().toLowerCase();
    if (clean && clean.indexOf('@') !== -1 && !seen[clean]) {
      seen[clean] = true;
      emails.push(clean);
    }
  }

  // 1. Nếu là Cuộc họp CECICS hoặc phân công U-CECICS-ALL: Thêm toàn bộ nhân sự CECICS và Lãnh đạo
  if (session.loai === 'Họp' || session.giang_vien_id === 'U-CECICS-ALL') {
    if (db && db.Users) {
      for (var u = 0; u < db.Users.length; u++) {
        var user = db.Users[u];
        var roles = user.vai_tro || [];
        var isCecics = user.don_vi === 'CECICS' ||
                       user.don_vi === 'BAN_LANH_DAO' ||
                       roles.indexOf('ADMIN') !== -1 ||
                       roles.indexOf('LANH_DAO') !== -1 ||
                       roles.indexOf('DIEU_PHOI') !== -1;
        if (isCecics) addEmail(pickPrimaryEmail_(user));
      }
    }
    return emails.filter(function (e) { return e !== CECICS_ORGANIZER; });
  }

  // 2. Nếu là Giảng dạy hoặc Coi thi thông thường
  if (db && db.Users && session.giang_vien_id) {
    for (var i = 0; i < db.Users.length; i++) {
      if (db.Users[i].user_id === session.giang_vien_id) {
        addEmail(pickPrimaryEmail_(db.Users[i]));
        break;
      }
    }
  }

  // additionalEmail chỉ dùng khi chưa xác định được giảng viên (tránh 2 email cho 1 người)
  if (additionalEmail && emails.length === 0) {
    addEmail(additionalEmail);
  }

  return emails.filter(function (e) { return e !== CECICS_ORGANIZER; });
}

function applyCalendarEffects_(store, calendarSyncList) {
  if (!calendarSyncList || !calendarSyncList.length) return;
  var cal = getCenterCalendar_();
  if (!cal) return;

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    applyCalendarEffectsLocked_(store, cal, calendarSyncList);
  } finally {
    lock.releaseLock();
  }
}

function applyCalendarEffectsLocked_(store, cal, calendarSyncList) {
  var db = store.getAll();

  for (var i = 0; i < calendarSyncList.length; i++) {
    var item = calendarSyncList[i];
    var s = item.session;
    try {
      if (item.op === 'delete') {
        var dels = findEventsForSession_(cal, s);
        for (var d = 0; d < dels.length; d++) dels[d].deleteEvent();
        continue;
      }

      var badgePrefix = s.loai === 'Coi thi' ? '[Coi thi] ' : s.loai === 'Họp' ? '[Họp CECICS] ' : '[Lịch giảng] ';
      var classLabel = s.lop ? '[' + s.lop + '] ' : '';
      var title = badgePrefix + classLabel + (s.bai_giang || s.hoc_phan);

      var start = parseVnDateTime_(s.ngay, s.gio_bd);
      var end = parseVnDateTime_(s.ngay, s.gio_kt);
      var location = (item.roomName ? item.roomName + ' — ' : '') + (s.campus_id === 'HH' ? 'Cơ sở Hòa Hưng' : 'Trụ sở Tân Nhựt');
      var descLines = [
        'TRUNG TÂM KỸ NĂNG & SÁNG TẠO MÔ PHỎNG LÂM SÀNG (CECICS)',
        'Trường Đại học Y khoa Phạm Ngọc Thạch',
        '--------------------------------------------------',
        '• Mã buổi: ' + s.session_id,
        '• Loại buổi: ' + s.loai + ' (' + s.he + ')',
        '• Học phần: ' + s.hoc_phan,
        '• Nội dung: ' + (s.bai_giang || 'Theo kế hoạch bộ môn'),
        '• Đối tượng / Lớp: ' + (s.lop || 'Chưa phân lớp'),
        '• Địa điểm: ' + location,
        '• Ghi chú: ' + (s.ghi_chu || 'Không có')
      ];

      if (s.loai === 'Giảng dạy') {
        descLines.push(
          '--------------------------------------------------',
          '🔄 YÊU CẦU HOÁN ĐỔI LỊCH GIẢNG (CÙNG MÔN / LỚP):',
          'Quý Thầy/Cô có nhu cầu đổi ngày giảng bài này với đồng nghiệp, vui lòng bấm vào liên kết sau để mở form chọn ngày đổi đối ứng:',
          '👉 https://cecicswebapp.vercel.app/doi-lich?session_id=' + s.session_id + '&action=swap'
        );
      }

      descLines.push(
        '--------------------------------------------------',
        'Sự kiện được đồng bộ tự động từ Hệ thống CECICS Web App.'
      );

      var desc = descLines.join('\n');

      var attendeeEmails = getSessionAttendeesEmails_(s, db, item.lecturerEmail);
      var guestsString = attendeeEmails.join(',');

      var matches = findEventsForSession_(cal, s);
      var ev = matches.length ? matches[0] : null;
      // Xóa bản trùng (xóa từ organizer => biến mất khỏi lịch khách mời)
      for (var m = 1; m < matches.length; m++) {
        try { matches[m].deleteEvent(); } catch (e) {}
      }
      if (ev) {
        if (ev.getTitle() !== title) ev.setTitle(title);
        if (ev.getStartTime().getTime() !== start.getTime() || ev.getEndTime().getTime() !== end.getTime()) {
          ev.setTime(start, end);
        }
        if ((ev.getLocation() || '') !== location) ev.setLocation(location);
        if ((ev.getDescription() || '') !== desc) ev.setDescription(desc);

        // Đồng bộ danh sách khách mà KHÔNG gửi email mời
        var existingGuests = ev.getGuestList();
        var existingMap = {};
        for (var g = 0; g < existingGuests.length; g++) {
          var gem = existingGuests[g].getEmail().toLowerCase();
          existingMap[gem] = true;
          // Nếu khách cũ không còn trong danh sách mới thì xóa
          if (attendeeEmails.indexOf(gem) === -1) {
            try { ev.removeGuest(gem); } catch (e) {}
          }
        }
        for (var a = 0; a < attendeeEmails.length; a++) {
          if (!existingMap[attendeeEmails[a]]) {
            try { ev.addGuest(attendeeEmails[a]); } catch (e) {}
          }
        }
      } else {
        // TẠO EVENT MỚI VỚI sendInvites: false
        ev = cal.createEvent(title, start, end, {
          location: location,
          description: desc,
          guests: guestsString,
          sendInvites: false, // TUYỆT ĐỐI KHÔNG GỬI EMAIL MỜI
        });
        if (calendarSyncList.length > 5 && typeof Utilities !== 'undefined' && Utilities.sleep) {
          Utilities.sleep(450);
        }
      }
      if (!ev.getTag || ev.getTag(CECICS_SESSION_TAG) !== s.session_id) ev.setTag(CECICS_SESSION_TAG, s.session_id);
      var colorId = resolveSessionColorId_(s);
      if (colorId && typeof ev.setColor === 'function') {
        var currentColor = typeof ev.getColor === 'function' ? String(ev.getColor() || '') : '';
        if (currentColor !== colorId) {
          try { ev.setColor(colorId); } catch (e) {}
        }
      }
      if (!ev.guestsCanModify || ev.guestsCanModify()) ev.setGuestsCanModify(false);
      if (!ev.guestsCanInviteOthers || ev.guestsCanInviteOthers()) ev.setGuestsCanInviteOthers(false);
      if (!ev.guestsCanSeeGuests || !ev.guestsCanSeeGuests()) ev.setGuestsCanSeeGuests(true);
      if (s.calendar_event_id !== ev.getId()) {
        store.update('Sessions', s.session_id, { calendar_event_id: ev.getId() });
      }
    } catch (err) {
      Logger.log('Calendar sync error for ' + s.session_id + ': ' + err);
    }
  }
}

/**
 * Hàm quét và cập nhật lại toàn bộ sự kiện từ 1 mốc ngày trở về sau.
 * Gọi trực tiếp trong Apps Script hoặc qua Action 'retrofitCalendar'.
 */
function retrofitCalendarEventsFromDate_(fromDateStr) {
  var targetDate = fromDateStr || '2026-11-23';
  var ss = getTargetSpreadsheet_();
  var store = createSheetsStore_(ss);
  var db = store.getAll();
  var cal = getCenterCalendar_();
  if (!cal) throw new Error('Không tìm thấy Calendar mặc định của tài khoản cecics@pnt.edu.vn');

  var roomMap = {};
  for (var r = 0; r < db.Rooms.length; r++) {
    roomMap[db.Rooms[r].room_id] = db.Rooms[r].ten;
  }
  var userMap = {};
  for (var u = 0; u < db.Users.length; u++) {
    userMap[db.Users[u].user_id] = db.Users[u];
  }

  var syncList = [];
  for (var i = 0; i < db.Sessions.length; i++) {
    var s = db.Sessions[i];
    if (s.trang_thai === 'Đã hủy') continue;
    if (s.ngay >= targetDate) {
      var rids = (s.room_id || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
      var roomName = rids.length > 0 ? rids.map(function(id) { return roomMap[id] || id; }).join(', ') : 'Chưa gán phòng';
      var gv = userMap[s.giang_vien_id];
      syncList.push({
        op: 'upsert',
        session: s,
        lecturerEmail: gv ? pickPrimaryEmail_(gv) : undefined,
        roomName: roomName
      });
    }
  }

  applyCalendarEffects_(store, syncList);
  return {
    ok: true,
    targetDate: targetDate,
    totalProcessed: syncList.length,
    message: 'Đã hoàn tất đồng bộ ' + syncList.length + ' sự kiện trên Google Calendar từ ' + targetDate + ' (không gửi email).'
  };
}

/**
 * Trigger 15 phút/lần: đọc trạng thái xác nhận tham dự (RSVP) từ Calendar về tab Sessions.
 */
function syncCalendarRsvp_() {
  var ss = getTargetSpreadsheet_();
  var store = createSheetsStore_(ss);
  var db = store.getAll();
  var cal = getCenterCalendar_();
  if (!cal) return;

  var userById = {};
  for (var i = 0; i < db.Users.length; i++) {
    userById[db.Users[i].user_id] = db.Users[i];
  }
  var today = CECICS_CORE.todayVnYmd(new Date());

  for (var j = 0; j < db.Sessions.length; j++) {
    var s = db.Sessions[j];
    if (s.trang_thai === 'Đã hủy' || !s.calendar_event_id || s.ngay < today) continue;
    try {
      var ev = cal.getEventById(s.calendar_event_id);
      if (!ev) continue;
      var lec = userById[s.giang_vien_id];
      if (!lec) continue;
      var guest = ev.getGuestByEmail(lec.email);
      if (!guest) continue;
      var st = guest.getGuestStatus();
      var mapped = 'Chờ phản hồi';
      if (st === CalendarApp.GuestStatus.YES) mapped = 'Đã đồng ý';
      else if (st === CalendarApp.GuestStatus.NO) mapped = 'Từ chối';
      else if (st === CalendarApp.GuestStatus.MAYBE) mapped = 'Chưa chắc';
      if (mapped !== s.rsvp) {
        store.update('Sessions', s.session_id, { rsvp: mapped });
      }
    } catch (err) {
      Logger.log('RSVP sync error ' + s.session_id + ': ' + err);
    }
  }
}

/**
 * Đồng bộ đúng các buổi được chỉ định (thay cho retrofit toàn cục sau mỗi thao tác).
 */
function syncCalendarSessionsByIds_(sessionIds) {
  var ids = {};
  (sessionIds || []).forEach(function (x) { ids[String(x)] = true; });
  var store = createSheetsStore_(getTargetSpreadsheet_());
  var db = store.getAll();
  var roomMap = {};
  db.Rooms.forEach(function (r) { roomMap[r.room_id] = r.ten; });
  var userMap = {};
  db.Users.forEach(function (u) { userMap[u.user_id] = u; });
  var list = [];
  db.Sessions.forEach(function (s) {
    if (!ids[s.session_id]) return;
    if (s.trang_thai === 'Đã hủy') { list.push({ op: 'delete', session: s }); return; }
    var rids = String(s.room_id || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var gv = userMap[s.giang_vien_id];
    list.push({
      op: 'upsert', session: s,
      lecturerEmail: gv ? pickPrimaryEmail_(gv) : undefined,
      roomName: rids.length ? rids.map(function (id) { return roomMap[id] || id; }).join(', ') : 'Chưa gán phòng'
    });
  });
  applyCalendarEffects_(store, list);
  return { ok: true, totalProcessed: list.length };
}

/**
 * Dọn event trùng lặp trên lịch cecics@pnt.edu.vn: mỗi buổi giữ đúng 1 event.
 * Chạy từ Editor: dedupeCalendarEventsDryRun() để xem trước, dedupeCalendarEventsApply() để xóa.
 */
function dedupeCalendarEvents_(fromDateStr, dryRun) {
  var store = createSheetsStore_(getTargetSpreadsheet_());
  var db = store.getAll();
  var cal = getCenterCalendar_();
  var from = fromDateStr || '2026-11-01';
  var report = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    db.Sessions.forEach(function (s) {
      if (!s.ngay || s.ngay < from) return;
      var matches = findEventsForSession_(cal, s);
      if (matches.length <= 1) return;
      var removed = matches.slice(1).map(function (e) { return e.getId(); });
      report.push({ session_id: s.session_id, ngay: s.ngay, keep: matches[0].getId(), remove: removed });
      if (!dryRun) {
        for (var k = 1; k < matches.length; k++) { try { matches[k].deleteEvent(); } catch (e) {} }
        matches[0].setTag(CECICS_SESSION_TAG, s.session_id);
        if (s.calendar_event_id !== matches[0].getId()) {
          store.update('Sessions', s.session_id, { calendar_event_id: matches[0].getId() });
        }
      }
    });
  } finally {
    lock.releaseLock();
  }
  Logger.log(JSON.stringify({ dryRun: !!dryRun, sessionsWithDuplicates: report.length, report: report }, null, 2));
  return { dryRun: !!dryRun, sessionsWithDuplicates: report.length, report: report };
}

function dedupeCalendarEventsDryRun() { return dedupeCalendarEvents_('2026-11-01', true); }
function dedupeCalendarEventsApply() { return dedupeCalendarEvents_('2026-11-01', false); }
