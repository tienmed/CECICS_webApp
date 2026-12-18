import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx: Record<string, any> = {};
vm.createContext(ctx);
vm.runInContext(readFileSync('apps-script/src/calendar.js', 'utf8'), ctx);

describe('GAS calendar guest list (1 người = 1 email, organizer cecics)', () => {
  const db = {
    Users: [
      { user_id: 'U1', email: 'bstien@pnt.edu.vn', email_ca_nhan: 'tienmed@gmail.com', don_vi: 'CECICS', vai_tro: [] },
      { user_id: 'U2', email: '', email_ca_nhan: 'x@gmail.com', don_vi: 'BM', vai_tro: [] },
      { user_id: 'U3', email: 'cecics@pnt.edu.vn', don_vi: 'CECICS', vai_tro: ['ADMIN'] },
    ],
  };

  it('chỉ add email pnt, bỏ email cá nhân', () => {
    expect(ctx.getSessionAttendeesEmails_({ giang_vien_id: 'U1', loai: 'Giảng dạy' }, db, 'tienmed@gmail.com')).toEqual(['bstien@pnt.edu.vn']);
  });

  it('fallback email cá nhân khi không có email pnt', () => {
    expect(ctx.getSessionAttendeesEmails_({ giang_vien_id: 'U2', loai: 'Giảng dạy' }, db)).toEqual(['x@gmail.com']);
  });

  it('họp: mời đúng đủ 18 nhân sự chính thức CECICS, loại trừ organizer và người ngoài (thanhdtn)', () => {
    const dbWithExternal = {
      Users: [
        ...db.Users,
        { user_id: 'U4', email: 'thanhdtn@pnt.edu.vn', don_vi: 'BAN_LANH_DAO', vai_tro: ['LANH_DAO', 'TRUONG_DON_VI'] },
      ],
    };
    const attendees = ctx.getSessionAttendeesEmails_({ loai: 'Họp', giang_vien_id: 'U-CECICS-ALL' }, dbWithExternal);
    expect(attendees).toHaveLength(18);
    expect(attendees).toContain('bstien@pnt.edu.vn');
    expect(attendees).toContain('nguyenngocphuongthu@pnt.edu.vn');
    expect(attendees).not.toContain('cecics@pnt.edu.vn');
    expect(attendees).not.toContain('thanhdtn@pnt.edu.vn');
    expect(attendees).not.toContain('thunnp@pnt.edu.vn');
  });

  it('Advanced Calendar API (Calendar.Events): tạo/cập nhật/xóa luôn truyền sendUpdates: none', () => {
    const inserted: any[] = [];
    const patched: any[] = [];
    const removed: any[] = [];
    const apiCtx: Record<string, any> = {
      Calendar: {
        Events: {
          get: (_calId: string, id: string) =>
            id === 'existing123'
              ? {
                  id: 'existing123',
                  status: 'confirmed',
                  organizer: { email: 'cecics@pnt.edu.vn' },
                  summary: '[Họp CECICS] Old',
                  start: { dateTime: '2026-12-23T13:46:00+07:00' },
                  end: { dateTime: '2026-12-23T15:46:00+07:00' },
                  location: 'Old',
                  description: 'Old',
                  colorId: '9',
                  attendees: [{ email: 'thanhdtn@pnt.edu.vn' }],
                  extendedProperties: { private: { cecics_session_id: 'B-2026-0003' } },
                }
              : null,
          list: () => ({ items: [] }),
          insert: (body: any, calId: string, opts: any) => {
            inserted.push({ body, calId, opts });
            return { id: 'new456' };
          },
          patch: (body: any, calId: string, id: string, opts: any) => {
            patched.push({ body, calId, id, opts });
            return { id };
          },
          remove: (calId: string, id: string, opts: any) => {
            removed.push({ calId, id, opts });
          },
        },
      },
    };
    vm.createContext(apiCtx);
    vm.runInContext(readFileSync('apps-script/src/calendar.js', 'utf8'), apiCtx);

    const updatedRows: any[] = [];
    const mockStore = {
      getAll: () => ({ Users: [], Rooms: [], Sessions: [] }),
      update: (_table: string, id: string, patch: any) => updatedRows.push({ id, patch }),
    };
    const meetingSession = {
      session_id: 'B-2026-0003',
      loai: 'Họp',
      he: 'Hành chính',
      hoc_phan: 'Họp định kỳ',
      bai_giang: 'Họp định kỳ',
      lop: 'Toàn thể nhân sự Trung tâm CECICS',
      ngay: '2026-12-23',
      gio_bd: '14:00',
      gio_kt: '16:00',
      campus_id: 'TN',
      giang_vien_id: 'U-CECICS-ALL',
      calendar_event_id: 'existing123@google.com',
    };
    const newSession = { ...meetingSession, session_id: 'B-2027-NEW', calendar_event_id: '' };

    apiCtx.applyCalendarEffectsLocked_(mockStore, {}, [
      { op: 'upsert', session: meetingSession, roomName: 'Phòng họp' },
      { op: 'upsert', session: newSession, roomName: 'Phòng họp' },
      { op: 'delete', session: meetingSession },
    ]);

    expect(patched).toHaveLength(1);
    expect(patched[0].opts).toEqual({ sendUpdates: 'none' });
    expect(patched[0].body.attendees).toHaveLength(18);
    expect(patched[0].body.attendees.map((a: any) => a.email)).not.toContain('thanhdtn@pnt.edu.vn');
    expect(patched[0].body.start.dateTime).toBe('2026-12-23T14:00:00+07:00');

    expect(inserted).toHaveLength(1);
    expect(inserted[0].opts).toEqual({ sendUpdates: 'none' });
    expect(updatedRows).toContainEqual({ id: 'B-2027-NEW', patch: { calendar_event_id: 'new456@google.com' } });

    expect(removed).toHaveLength(1);
    expect(removed[0]).toEqual({ calId: 'cecics@pnt.edu.vn', id: 'existing123', opts: { sendUpdates: 'none' } });
  });

  it('parseCell khôi phục chính xác giờ 14:00 từ Date mốc 1899 (Saigon LMT) không trôi -7 phút', async () => {
    const { parseCell } = await import('../src/core/schema');
    // 14:00 giờ Sài Gòn 1899 (UTC+07:06:30) = 06:53:30Z
    const d1899 = new Date('1899-12-30T06:53:30.000Z');
    expect(parseCell('string', d1899, 'gio_bd')).toBe('14:00');
    expect(parseCell('string', '1899-12-30T06:53:30.000Z', 'gio_bd')).toBe('14:00');
    // 16:00 giờ Sài Gòn 1899 = 08:53:30Z
    expect(parseCell('string', new Date('1899-12-30T08:53:30.000Z'), 'gio_kt')).toBe('16:00');
  });

  it('generateSessionIcs: bao gồm liên kết hoán đổi lịch giảng khi loai === Giảng dạy', async () => {
    const { generateSessionIcs } = await import('../src/lib/calendar-sync');
    const icsTeaching = generateSessionIcs({
      session_id: 'SES-001',
      ngay: '2026-11-23',
      gio_bd: '08:00',
      gio_kt: '11:00',
      hoc_phan: 'Tiền lâm sàng',
      bai_giang: 'Kỹ năng hồi sức tim phổi',
      giang_vien_id: 'U1',
      loai: 'Giảng dạy',
      lop: 'Y2023A',
      he: 'Chính quy',
      campus_id: 'TN',
      room_id: 'P.101',
      trang_thai: 'Đã xếp phòng',
    } as any);

    expect(icsTeaching).toContain('doi-lich?session_id=SES-001&action=swap');
    expect(icsTeaching).toContain('YÊU CẦU HOÁN ĐỔI LỊCH GIẢNG');

    const icsExam = generateSessionIcs({
      session_id: 'SES-002',
      ngay: '2026-11-23',
      gio_bd: '08:00',
      gio_kt: '11:00',
      hoc_phan: 'Tiền lâm sàng',
      bai_giang: 'Coi thi trạm 1',
      giang_vien_id: 'U1',
      loai: 'Coi thi',
      lop: 'Y2023A',
      he: 'Chính quy',
      campus_id: 'TN',
      room_id: 'P.101',
      trang_thai: 'Đã xếp phòng',
    } as any);

    expect(icsExam).not.toContain('action=swap');
  });

  it('appsscript.json khai báo đủ scope userinfo.email cho Session.getEffectiveUser()', () => {
    const manifest = JSON.parse(readFileSync('apps-script/appsscript.json', 'utf8'));
    expect(manifest.oauthScopes).toContain('https://www.googleapis.com/auth/userinfo.email');
    expect(manifest.oauthScopes).toContain('https://www.googleapis.com/auth/calendar');
  });

  it('findEventsForSession_ bỏ qua event khách mời (isOwnedByMe=false) từ tài khoản khác', () => {
    const guestEv = {
      getId: () => 'ev-guest-1',
      isOwnedByMe: () => false,
      getTag: () => 'B-2026-0005',
      getDescription: () => 'Mã buổi: B-2026-0005\n',
    };
    const ownedEv = {
      getId: () => 'ev-owned-1',
      isOwnedByMe: () => true,
      getTag: () => 'B-2026-0005',
      getDescription: () => 'Mã buổi: B-2026-0005\n',
    };
    const fakeCal = {
      getEventById: (id: string) => (id === 'ev-guest-1' ? guestEv : null),
      getEvents: () => [guestEv, ownedEv],
    };
    const matches = ctx.findEventsForSession_(fakeCal, {
      session_id: 'B-2026-0005',
      ngay: '2026-11-25',
      calendar_event_id: 'ev-guest-1',
    });
    expect(matches.map((e: any) => e.getId())).toEqual(['ev-owned-1']);
  });

  it('màu sự kiện theo lớp nhất quán 100% giữa WebApp (src/core) và GAS (calendar.js)', async () => {
    const {
      CLASS_CALENDAR_PALETTE,
      getClassCalendarColor,
      getSessionCalendarColor,
      getSessionGoogleColorId,
    } = await import('../src/core/calendar-colors');

    expect(CLASS_CALENDAR_PALETTE).toHaveLength(11);

    const sampleClasses = ['Y2023A', 'Y2023B', 'RHM2024', 'ĐD2025A', 'YK2022C'];
    for (const lop of sampleClasses) {
      const webColor = getClassCalendarColor(lop);
      expect(webColor).not.toBeNull();
      expect(getClassCalendarColor(`  ${lop.toLowerCase()}  `)).toEqual(webColor);
      expect(ctx.resolveSessionColorId_({ lop, loai: 'Giảng dạy', room_id: 'P1' })).toBe(
        getSessionGoogleColorId({ lop, loai: 'Giảng dạy', room_id: 'P1' })
      );
    }

    // Fallback khi không có lớp
    expect(getSessionGoogleColorId({ lop: '', loai: 'Coi thi', room_id: 'P1' })).toBe('3');
    expect(ctx.resolveSessionColorId_({ lop: '', loai: 'Coi thi', room_id: 'P1' })).toBe('3');
    expect(getSessionGoogleColorId({ lop: '', loai: 'Họp', room_id: 'P1' })).toBe('9');
    expect(ctx.resolveSessionColorId_({ lop: '', loai: 'Họp', room_id: 'P1' })).toBe('9');

    // Chế độ 'type' vẫn giữ màu loại/trạng thái phòng
    expect(getSessionCalendarColor({ lop: 'Y2023A', loai: 'Coi thi', room_id: 'P1' }, 'type').bg).toBe('#7c3aed');
    expect(getSessionCalendarColor({ lop: 'Y2023A', loai: 'Giảng dạy', room_id: '' }, 'type').bg).toBe('#d97706');
  });

  it('multi-add khach_moi_emails: cộng thêm vào attendees trên Calendar (Họp & Giảng dạy), dedup & loại organizer', () => {
    const meetingAttendees = ctx.getSessionAttendeesEmails_(
      {
        loai: 'Họp',
        giang_vien_id: 'U-CECICS-ALL',
        khach_moi_emails: ['THANHDTN@pnt.edu.vn', 'guest@gmail.com', 'bstien@pnt.edu.vn', 'cecics@pnt.edu.vn'],
      },
      db
    );
    expect(meetingAttendees).toHaveLength(20); // 18 NV CECICS + thanhdtn + guest (bstien dedup, cecics bị loại)
    expect(meetingAttendees).toContain('thanhdtn@pnt.edu.vn');
    expect(meetingAttendees).toContain('guest@gmail.com');
    expect(meetingAttendees).not.toContain('cecics@pnt.edu.vn');

    const teachAttendees = ctx.getSessionAttendeesEmails_(
      {
        loai: 'Giảng dạy',
        giang_vien_id: 'U1',
        khach_moi_emails: 'co@pnt.edu.vn, observer@gmail.com; bstien@pnt.edu.vn',
      },
      db
    );
    expect(teachAttendees).toEqual(['bstien@pnt.edu.vn', 'co@pnt.edu.vn', 'observer@gmail.com']);
  });

  it('schema & mutations: normalizeAttendeeEmails, fromRow/toRow tương thích ngược và giữ khach_moi_emails khi kéo thả', async () => {
    const { normalizeAttendeeEmails, fromRow, toRow } = await import('../src/core/schema');
    const { executeAction, createMemoryDataStore } = await import('../src/core/mutations');
    const { buildCleanDb } = await import('../src/lib/mock-seed');

    expect(
      normalizeAttendeeEmails(['  A@pnt.edu.vn ', 'b@gmail.com', 'a@pnt.edu.vn', 'cecics@pnt.edu.vn', 'not-an-email'])
    ).toEqual(['a@pnt.edu.vn', 'b@gmail.com']);

    // Dòng cũ trên Google Sheets chưa có cột 19 vẫn parse thành mảng rỗng
    const legacyRow = ['B-2026-9999', 'Họp', 'Hành chính', 'CECICS', 'Họp', 'ALL', '2026-12-23', '14:00', '16:00', 'HH', 'U-CECICS-ALL', 'P1', 'Đã lên lịch', '', 'Chờ phản hồi', '', 'U1', '2026-12-18T00:00:00Z'];
    const parsedLegacy = fromRow('Sessions', legacyRow);
    expect(parsedLegacy.khach_moi_emails).toEqual([]);

    const roundTrip = fromRow('Sessions', toRow('Sessions', { ...parsedLegacy, khach_moi_emails: ['thanhdtn@pnt.edu.vn', 'khach@gmail.com'] }));
    expect(roundTrip.khach_moi_emails).toEqual(['thanhdtn@pnt.edu.vn', 'khach@gmail.com']);

    const dbSnap = buildCleanDb();
    const admin = dbSnap.Users.find((u) => u.vai_tro.includes('ADMIN')) || dbSnap.Users[0];
    const store = createMemoryDataStore(dbSnap);

    const created = executeAction(
      store,
      'createSession',
      {
        loai: 'Họp',
        he: 'Hành chính',
        hoc_phan: 'CECICS',
        bai_giang: 'Họp mở rộng',
        lop: 'Toàn thể nhân sự Trung tâm CECICS',
        ngay: '2026-12-30',
        gio_bd: '14:00',
        gio_kt: '16:00',
        campus_id: 'HH',
        giang_vien_id: 'U-CECICS-ALL',
        room_id: '',
        ghi_chu: '',
        khach_moi_emails: ['thanhdtn@pnt.edu.vn', 'guest@gmail.com'],
      },
      admin.email
    );
    const createdRec = (created.data as any[])[0];
    expect(createdRec.khach_moi_emails).toEqual(['thanhdtn@pnt.edu.vn', 'guest@gmail.com']);

    // Kéo thả đổi giờ (không truyền khach_moi_emails) phải giữ nguyên danh sách khách mời cũ
    const dragged = executeAction(
      store,
      'updateSession',
      { session_id: createdRec.session_id, gio_bd: '14:30', gio_kt: '16:30' },
      admin.email
    );
    expect((dragged.data as any).khach_moi_emails).toEqual(['thanhdtn@pnt.edu.vn', 'guest@gmail.com']);

    // Cập nhật rõ ràng khach_moi_emails sẽ thay thế bằng danh sách mới
    const updated = executeAction(
      store,
      'updateSession',
      { session_id: createdRec.session_id, khach_moi_emails: ['khach2@pnt.edu.vn'] },
      admin.email
    );
    expect((updated.data as any).khach_moi_emails).toEqual(['khach2@pnt.edu.vn']);
  });

  it('patchSessionExtraAttendeesInSheets: tự bổ sung header cột S và ghi bền vững khach_moi_emails khi GAS chưa redeploy', async () => {
    const { patchSessionExtraAttendeesInSheets } = await import('../src/lib/sheets');
    const calls: { url: string; method: string; body?: any }[] = [];
    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });

      if (url.includes('values:batchGet')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [['session_id'], ['B-2026-0001'], ['B-2026-0003']] },
              {
                values: [[
                  'session_id', 'loai', 'he', 'hoc_phan', 'bai_giang', 'lop', 'ngay', 'gio_bd', 'gio_kt',
                  'campus_id', 'giang_vien_id', 'room_id', 'trang_thai', 'calendar_event_id', 'rsvp',
                  'ghi_chu', 'tao_boi', 'cap_nhat_luc',
                ]],
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('fields=sheets.properties')) {
        return new Response(
          JSON.stringify({
            sheets: [{ properties: { sheetId: 123, title: 'Sessions', gridProperties: { columnCount: 26 } } }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('values:batchUpdate')) {
        return new Response(JSON.stringify({ totalUpdatedCells: 2 }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const ok = await patchSessionExtraAttendeesInSheets(
      ['B-2026-0003'],
      ['HUYHQ@pnt.edu.vn', 'tinhntt@pnt.edu.vn', 'cecics@pnt.edu.vn'],
      { fetchImpl: fakeFetch, token: 'test-token', sheetId: 'sheet-123' }
    );
    expect(ok).toBe(true);

    const writeCall = calls.find((c) => c.url.includes('values:batchUpdate'));
    expect(writeCall).toBeDefined();
    expect(writeCall?.body?.data).toEqual([
      { range: 'Sessions!S1', values: [['khach_moi_emails']] },
      { range: 'Sessions!S3', values: [['huyhq@pnt.edu.vn,tinhntt@pnt.edu.vn']] },
    ]);
  });
});
