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

  it('họp: không trùng, không add organizer làm khách', () => {
    expect(ctx.getSessionAttendeesEmails_({ loai: 'Họp' }, db)).toEqual(['bstien@pnt.edu.vn']);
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
});
