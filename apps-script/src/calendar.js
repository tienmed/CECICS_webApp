/**
 * Đồng bộ sự kiện lên Google Calendar của tài khoản trung tâm cecics@pnt.edu.vn,
 * Tự động add người liên quan vào event và TUYỆT ĐỐI KHÔNG GỬI EMAIL MỜI (sendInvites: false).
 */
var CECICS_ORGANIZER = 'cecics@pnt.edu.vn';
var CECICS_SESSION_TAG = 'cecics_session_id';
var CECICS_CLASS_GOOGLE_COLORS_ = ['7', '2', '3', '6', '9', '4', '10', '1', '5', '11', '8'];
/**
 * Danh sách chuẩn 18 nhân sự chính thức Trung tâm CECICS ([P0-CECICS-OFFICIAL-STAFF-INVARIANT]).
 * Ưu tiên lấy từ CECICS_CORE.CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS khi bundle, fallback mảng chuẩn này.
 */
var CECICS_OFFICIAL_STAFF_FALLBACK_ = [
  'nguyenngocphuongthu@pnt.edu.vn',
  'bsquynhphuong@pnt.edu.vn',
  'linhntm@pnt.edu.vn',
  'bstien@pnt.edu.vn',
  'bichctn@pnt.edu.vn',
  'bsminhluan@pnt.edu.vn',
  'thuyntt.ttmpls@pnt.edu.vn',
  'chinhctk.ttmpls@pnt.edu.vn',
  'vanpnt@pnt.edu.vn',
  'quynhnn@pnt.edu.vn',
  'trinhtt@pnt.edu.vn',
  'taict@pnt.edu.vn',
  'huu_nhan@pnt.edu.vn',
  'trangntk@pnt.edu.vn',
  'cuongnt.ttmpls@pnt.edu.vn',
  'anhntl@pnt.edu.vn',
  'phapmtt@pnt.edu.vn',
  'thuttt@pnt.edu.vn',
];

function getOfficialCecicsMeetingEmails_() {
  if (
    typeof CECICS_CORE !== 'undefined' &&
    CECICS_CORE &&
    Array.isArray(CECICS_CORE.CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS) &&
    CECICS_CORE.CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS.length > 0
  ) {
    return CECICS_CORE.CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS.slice();
  }
  return CECICS_OFFICIAL_STAFF_FALLBACK_.slice();
}

function isAdvancedCalendarAvailable_() {
  return (
    typeof Calendar !== 'undefined' &&
    Calendar &&
    Calendar.Events &&
    typeof Calendar.Events.insert === 'function' &&
    typeof Calendar.Events.patch === 'function' &&
    typeof Calendar.Events.remove === 'function'
  );
}

function stripGoogleEventSuffix_(id) {
  return String(id || '').replace(/@google\.com$/i, '').trim();
}

function toStoredEventId_(apiId) {
  var clean = String(apiId || '').trim();
  if (!clean) return '';
  return clean.indexOf('@') !== -1 ? clean : clean + '@google.com';
}

function formatVnIsoDateTime_(ymd, hhmm) {
  var t = String(hhmm || '00:00').trim().split(':');
  var hh = ('0' + Number(t[0] || 0)).slice(-2);
  var mm = ('0' + Number(t[1] || 0)).slice(-2);
  return String(ymd).trim() + 'T' + hh + ':' + mm + ':00+07:00';
}

function isOwnedApiEvent_(ev) {
  if (!ev || ev.status === 'cancelled') return false;
  var orgEmail = ev.organizer && ev.organizer.email ? String(ev.organizer.email).toLowerCase() : '';
  if (orgEmail && orgEmail !== CECICS_ORGANIZER) return false;
  return true;
}

function findApiEventsForSession_(s) {
  var found = [];
  var seen = {};
  if (s.calendar_event_id) {
    var apiId = stripGoogleEventSuffix_(s.calendar_event_id);
    if (apiId && apiId.indexOf('gcal-') !== 0) {
      try {
        var byId = Calendar.Events.get(CECICS_ORGANIZER, apiId);
        if (byId && isOwnedApiEvent_(byId)) {
          found.push(byId);
          seen[byId.id] = true;
        }
      } catch (e) {}
    }
  }
  try {
    var byTag = Calendar.Events.list(CECICS_ORGANIZER, {
      privateExtendedProperty: CECICS_SESSION_TAG + '=' + s.session_id,
      singleEvents: true,
      maxResults: 20,
    });
    var tagItems = (byTag && byTag.items) || [];
    for (var i = 0; i < tagItems.length; i++) {
      var item = tagItems[i];
      if (!seen[item.id] && isOwnedApiEvent_(item)) {
        found.push(item);
        seen[item.id] = true;
      }
    }
  } catch (e) {}
  if (found.length === 0 && s.ngay) {
    try {
      var dayList = Calendar.Events.list(CECICS_ORGANIZER, {
        timeMin: formatVnIsoDateTime_(s.ngay, '00:00'),
        timeMax: formatVnIsoDateTime_(s.ngay, '23:59'),
        singleEvents: true,
        maxResults: 100,
      });
      var dayItems = (dayList && dayList.items) || [];
      for (var j = 0; j < dayItems.length; j++) {
        var ev = dayItems[j];
        if (seen[ev.id] || !isOwnedApiEvent_(ev)) continue;
        var priv = ev.extendedProperties && ev.extendedProperties.private ? ev.extendedProperties.private : null;
        var tag = priv ? priv[CECICS_SESSION_TAG] : '';
        var desc = tag ? '' : String(ev.description || '');
        if (tag === s.session_id || (!tag && desc.indexOf('Mã buổi: ' + s.session_id + '\n') !== -1)) {
          found.push(ev);
          seen[ev.id] = true;
        }
      }
    } catch (e) {}
  }
  return found;
}

function sameSortedEmails_(a, b) {
  var sa = (a || []).map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean).sort();
  var sb = (b || []).map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean).sort();
  if (sa.length !== sb.length) return false;
  for (var i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

function sameInstant_(isoA, isoB) {
  if (!isoA || !isoB) return false;
  return new Date(isoA).getTime() === new Date(isoB).getTime();
}

function upsertEventViaAdvancedApi_(s, title, location, desc, attendeeEmails, colorId) {
  var startIso = formatVnIsoDateTime_(s.ngay, s.gio_bd);
  var endIso = formatVnIsoDateTime_(s.ngay, s.gio_kt);
  var matches = findApiEventsForSession_(s);
  var ev = matches.length ? matches[0] : null;
  for (var m = 1; m < matches.length; m++) {
    try {
      Calendar.Events.remove(CECICS_ORGANIZER, matches[m].id, { sendUpdates: 'none' });
    } catch (e) {}
  }

  var attendeesPayload = attendeeEmails.map(function (em) { return { email: em }; });
  if (ev) {
    var existingEmails = (ev.attendees || [])
      .map(function (att) { return String((att && att.email) || '').trim().toLowerCase(); })
      .filter(function (em) { return em && em !== CECICS_ORGANIZER; });
    var existingTag = ev.extendedProperties && ev.extendedProperties.private ? ev.extendedProperties.private[CECICS_SESSION_TAG] : '';
    var needsPatch =
      String(ev.summary || '') !== title ||
      !sameInstant_(ev.start && ev.start.dateTime, startIso) ||
      !sameInstant_(ev.end && ev.end.dateTime, endIso) ||
      String(ev.location || '') !== location ||
      String(ev.description || '') !== desc ||
      String(ev.colorId || '') !== String(colorId || '') ||
      existingTag !== s.session_id ||
      !sameSortedEmails_(existingEmails, attendeeEmails) ||
      ev.guestsCanModify !== false ||
      ev.guestsCanInviteOthers !== false ||
      ev.guestsCanSeeOtherGuests !== true;

    if (needsPatch) {
      var patchBody = {
        summary: title,
        location: location,
        description: desc,
        start: { dateTime: startIso, timeZone: 'Asia/Ho_Chi_Minh' },
        end: { dateTime: endIso, timeZone: 'Asia/Ho_Chi_Minh' },
        attendees: attendeesPayload,
        guestsCanModify: false,
        guestsCanInviteOthers: false,
        guestsCanSeeOtherGuests: true,
        extendedProperties: { private: {} },
      };
      patchBody.extendedProperties.private[CECICS_SESSION_TAG] = s.session_id;
      if (colorId) patchBody.colorId = String(colorId);
      ev = Calendar.Events.patch(patchBody, CECICS_ORGANIZER, ev.id, { sendUpdates: 'none' });
    }
  } else {
    var insertBody = {
      summary: title,
      location: location,
      description: desc,
      start: { dateTime: startIso, timeZone: 'Asia/Ho_Chi_Minh' },
      end: { dateTime: endIso, timeZone: 'Asia/Ho_Chi_Minh' },
      attendees: attendeesPayload,
      guestsCanModify: false,
      guestsCanInviteOthers: false,
      guestsCanSeeOtherGuests: true,
      extendedProperties: { private: {} },
    };
    insertBody.extendedProperties.private[CECICS_SESSION_TAG] = s.session_id;
    if (colorId) insertBody.colorId = String(colorId);
    ev = Calendar.Events.insert(insertBody, CECICS_ORGANIZER, { sendUpdates: 'none' });
  }
  return toStoredEventId_(ev && ev.id);
}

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

function parseExtraAttendeeEmails_(raw) {
  var list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;\n\s]+/) : [];
  var seen = {};
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var clean = String(list[i] || '').trim().toLowerCase();
    if (!clean || clean === CECICS_ORGANIZER || clean.indexOf('@') === -1 || seen[clean]) continue;
    seen[clean] = true;
    out.push(clean);
  }
  return out;
}

/**
 * Lấy danh sách email cần add vào event tùy theo loại buổi học/họp/coi thi,
 * cộng thêm danh sách khách mời chỉ định đích danh (session.khach_moi_emails).
 */
function getSessionAttendeesEmails_(session, db, additionalEmail) {
  var emails = [];
  var seen = {};

  function addEmail(em) {
    if (!em) return;
    var clean = String(em).trim().toLowerCase();
    if (clean && clean.indexOf('@') !== -1 && clean !== CECICS_ORGANIZER && !seen[clean]) {
      seen[clean] = true;
      emails.push(clean);
    }
  }

  // 1. Nếu là Cuộc họp CECICS hoặc phân công U-CECICS-ALL:
  // BẮT BUỘC mặc định chỉ mời đúng 18 nhân sự chính thức CECICS ([P0-CECICS-OFFICIAL-STAFF-INVARIANT]),
  // tuyệt đối không quét theo BAN_LANH_DAO/LANH_DAO để tránh gửi nhầm sang người ngoài (như thanhdtn@pnt.edu.vn).
  if (session.loai === 'Họp' || session.giang_vien_id === 'U-CECICS-ALL') {
    var officialList = getOfficialCecicsMeetingEmails_();
    for (var k = 0; k < officialList.length; k++) {
      addEmail(officialList[k]);
    }
  } else {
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
  }

  // 3. Cộng thêm thành viên / khách mời được người dùng chủ động chỉ định (khach_moi_emails)
  var extras = parseExtraAttendeeEmails_(session && session.khach_moi_emails);
  for (var eIdx = 0; eIdx < extras.length; eIdx++) {
    addEmail(extras[eIdx]);
  }

  return emails;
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
      var useAdvancedApi = isAdvancedCalendarAvailable_();
      if (item.op === 'delete') {
        if (useAdvancedApi) {
          var apiDels = findApiEventsForSession_(s);
          for (var ad = 0; ad < apiDels.length; ad++) {
            try { Calendar.Events.remove(CECICS_ORGANIZER, apiDels[ad].id, { sendUpdates: 'none' }); } catch (e) {}
          }
        } else {
          var dels = findEventsForSession_(cal, s);
          for (var d = 0; d < dels.length; d++) dels[d].deleteEvent();
        }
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

      var extraGuests = parseExtraAttendeeEmails_(s.khach_moi_emails);
      if (extraGuests.length > 0) {
        descLines.push('• Thành viên tham dự thêm: ' + extraGuests.join(', '));
      }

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
      var colorId = resolveSessionColorId_(s);

      if (useAdvancedApi) {
        var storedId = upsertEventViaAdvancedApi_(s, title, location, desc, attendeeEmails, colorId);
        if (calendarSyncList.length > 5 && typeof Utilities !== 'undefined' && Utilities.sleep) {
          Utilities.sleep(250);
        }
        if (storedId && s.calendar_event_id !== storedId) {
          store.update('Sessions', s.session_id, { calendar_event_id: storedId });
        }
        continue;
      }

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
    if (s.ngay < targetDate) continue;
    if (s.trang_thai === 'Đã hủy') {
      if (s.calendar_event_id) {
        syncList.push({ op: 'delete', session: s });
      }
      continue;
    }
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
  var useAdvancedApi = isAdvancedCalendarAvailable_();
  var from = fromDateStr || '2026-11-01';
  var report = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    db.Sessions.forEach(function (s) {
      if (!s.ngay || s.ngay < from) return;
      if (useAdvancedApi) {
        var apiMatches = findApiEventsForSession_(s);
        if (apiMatches.length <= 1) return;
        var apiRemoved = apiMatches.slice(1).map(function (e) { return e.id; });
        report.push({ session_id: s.session_id, ngay: s.ngay, keep: apiMatches[0].id, remove: apiRemoved });
        if (!dryRun) {
          for (var ak = 1; ak < apiMatches.length; ak++) {
            try { Calendar.Events.remove(CECICS_ORGANIZER, apiMatches[ak].id, { sendUpdates: 'none' }); } catch (e) {}
          }
          var keptId = toStoredEventId_(apiMatches[0].id);
          if (s.calendar_event_id !== keptId) {
            store.update('Sessions', s.session_id, { calendar_event_id: keptId });
          }
        }
        return;
      }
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
