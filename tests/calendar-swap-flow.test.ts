import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import tls from 'node:tls';
import { generateSessionIcs } from '@/lib/calendar-sync';
import * as mailer from '@/lib/mailer';
import nodemailer from 'nodemailer';

describe('1. GAS calendar description swap link (apps-script/src/calendar.js)', () => {
  const ctx: Record<string, any> = {};
  vm.createContext(ctx);
  vm.runInContext(readFileSync('apps-script/src/calendar.js', 'utf8'), ctx);

  it('tạo description có link hoán đổi lịch khi loai === "Giảng dạy"', () => {
    const createdEvents: any[] = [];
    const mockCal = {
      getEvents: () => [],
      createEvent: (title: string, start: any, end: any, options: any) => {
        const ev = {
          title,
          start,
          end,
          options,
          description: options?.description || '',
          setTag: vi.fn(),
          setGuestsCanModify: vi.fn(),
          setGuestsCanInviteOthers: vi.fn(),
          setGuestsCanSeeGuests: vi.fn(),
          getId: () => 'ev-mock-gd-1',
        };
        createdEvents.push(ev);
        return ev;
      },
    };

    const mockStore = {
      getAll: () => ({
        Users: [
          { user_id: 'U_BS_TIEN', email: 'bstien@pnt.edu.vn', don_vi: 'CECICS', vai_tro: [] },
        ],
        Rooms: [{ room_id: 'R701', ten: 'Phòng Cấp cứu Mô phỏng 7.01' }],
        Sessions: [],
      }),
      update: vi.fn(),
    };

    const syncList = [
      {
        op: 'upsert',
        session: {
          session_id: 'SESS-GD-001',
          loai: 'Giảng dạy',
          he: 'Chính quy',
          hoc_phan: 'Kỹ năng tiền lâm sàng 2',
          bai_giang: 'Kỹ năng hồi sức ngưng tuần hoàn hô hấp cơ bản (BLS)',
          lop: 'Y2023A',
          ngay: '2026-12-05',
          gio_bd: '08:00',
          gio_kt: '11:30',
          campus_id: 'HH',
          room_id: 'R701',
          giang_vien_id: 'U_BS_TIEN',
          ghi_chu: 'Mang áo blouse và ống nghe',
        },
        lecturerEmail: 'bstien@pnt.edu.vn',
        roomName: 'Phòng Cấp cứu Mô phỏng 7.01',
      },
    ];

    ctx.applyCalendarEffectsLocked_(mockStore, mockCal, syncList);

    expect(createdEvents.length).toBe(1);
    const desc = createdEvents[0].description;
    expect(desc).toContain('doi-lich?session_id=SESS-GD-001&action=swap');
    expect(desc).toContain('https://cecicswebapp.vercel.app/doi-lich?session_id=SESS-GD-001&action=swap');
    expect(desc).not.toContain('https://cecics.pnt.edu.vn/doi-lich?session_id=SESS-GD-001&action=swap');
    expect(desc).toContain('🔄 YÊU CẦU HOÁN ĐỔI LỊCH GIẢNG (CÙNG MÔN / LỚP)');
    expect(desc).toContain('Kỹ năng tiền lâm sàng 2');
  });

  it('không tạo link hoán đổi khi loai === "Coi thi" hoặc "Họp"', () => {
    const createdEvents: any[] = [];
    const mockCal = {
      getEvents: () => [],
      createEvent: (title: string, start: any, end: any, options: any) => {
        const ev = {
          title,
          start,
          end,
          options,
          description: options?.description || '',
          setTag: vi.fn(),
          setGuestsCanModify: vi.fn(),
          setGuestsCanInviteOthers: vi.fn(),
          setGuestsCanSeeGuests: vi.fn(),
          getId: () => 'ev-mock-ct-1',
        };
        createdEvents.push(ev);
        return ev;
      },
    };

    const mockStore = {
      getAll: () => ({ Users: [], Rooms: [], Sessions: [] }),
      update: vi.fn(),
    };

    const syncList = [
      {
        op: 'upsert',
        session: {
          session_id: 'SESS-CT-002',
          loai: 'Coi thi',
          he: 'Chính quy',
          hoc_phan: 'OSCE Ngoại khoa',
          bai_giang: 'Trạm thi khám bụng cấp cứu',
          lop: 'Y2021B',
          ngay: '2026-12-06',
          gio_bd: '13:30',
          gio_kt: '16:30',
          campus_id: 'TN',
          room_id: '',
          giang_vien_id: 'U_BS_LUAN',
        },
      },
      {
        op: 'upsert',
        session: {
          session_id: 'SESS-HOP-003',
          loai: 'Họp',
          he: 'Nội bộ',
          hoc_phan: 'Giao ban',
          bai_giang: 'Họp giao ban chuyên môn CECICS đầu tuần',
          lop: '',
          ngay: '2026-12-07',
          gio_bd: '07:30',
          gio_kt: '08:30',
          campus_id: 'HH',
          room_id: '',
          giang_vien_id: 'U-CECICS-ALL',
        },
      },
    ];

    ctx.applyCalendarEffectsLocked_(mockStore, mockCal, syncList);

    expect(createdEvents.length).toBe(2);
    expect(createdEvents[0].description).not.toContain('action=swap');
    expect(createdEvents[1].description).not.toContain('action=swap');
  });
});

describe('2. generateSessionIcs swap link (src/lib/calendar-sync.ts)', () => {
  it('tạo tệp ICS đính kèm link hoán đổi lịch đối với buổi Giảng dạy', () => {
    const icsContent = generateSessionIcs({
      session_id: 'SESS-ICS-001',
      ngay: '2026-12-10',
      gio_bd: '08:00',
      gio_kt: '11:30',
      hoc_phan: 'Khám Nội khoa Mô phỏng',
      bai_giang: 'Nghe tim và phân tích tiếng T1, T2, âm thổi',
      giang_vien_id: 'U_BS_PHUONG',
      loai: 'Giảng dạy',
      lop: 'Y2022C',
      he: 'Chính quy',
      campus_id: 'HH',
      room_id: 'P.802',
      trang_thai: 'Đã duyệt',
    } as any);

    expect(icsContent).toContain('BEGIN:VCALENDAR');
    expect(icsContent).toContain('BEGIN:VEVENT');
    expect(icsContent).toContain('doi-lich?session_id=SESS-ICS-001&action=swap');
    expect(icsContent).toContain('https://cecicswebapp.vercel.app/doi-lich?session_id=SESS-ICS-001&action=swap');
    expect(icsContent).not.toContain('https://cecics.pnt.edu.vn/doi-lich?session_id=SESS-ICS-001&action=swap');
    expect(icsContent).toContain('YÊU CẦU HOÁN ĐỔI LỊCH GIẢNG');
    expect(icsContent).toContain('[Lịch giảng] [Y2022C] Nghe tim và phân tích tiếng T1');
  });

  it('không gắn link hoán đổi trong ICS đối với buổi Coi thi hoặc Họp', () => {
    const icsCoiThi = generateSessionIcs({
      session_id: 'SESS-ICS-002',
      ngay: '2026-12-11',
      gio_bd: '13:00',
      gio_kt: '16:00',
      hoc_phan: 'Thi kết thúc học phần',
      bai_giang: 'Coi thi trạm OSCE số 3',
      giang_vien_id: 'U_BS_QUYNH',
      loai: 'Coi thi',
      lop: 'Y2020A',
      he: 'Chính quy',
      campus_id: 'TN',
      room_id: 'P.101',
      trang_thai: 'Đã xếp phòng',
    } as any);

    expect(icsCoiThi).not.toContain('action=swap');
    expect(icsCoiThi).not.toContain('YÊU CẦU HOÁN ĐỔI LỊCH GIẢNG');
  });
});

describe('3. Mailer moveSentEmailToTrash & sendNotificationEmail / sendEmail (src/lib/mailer.ts)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function setupMockTls() {
    const tlsSpy = vi.spyOn(tls, 'connect').mockImplementation(((options: any, callback?: () => void) => {
      const socket = new EventEmitter() as any;
      socket.setEncoding = vi.fn();
      socket.end = vi.fn(() => socket.emit('end'));
      socket.write = vi.fn((data: string) => {
        if (data.startsWith('a001 LOGIN')) {
          socket.emit('data', 'a001 OK user authenticated\r\n');
        } else if (data.startsWith('a002 SELECT')) {
          socket.emit('data', 'a002 OK [READ-WRITE] Select completed\r\n');
        } else if (data.startsWith('a003 UID SEARCH')) {
          socket.emit('data', '* SEARCH 101 102\r\na003 OK SEARCH completed\r\n');
        } else if (data.startsWith('a004 UID MOVE')) {
          socket.emit('data', 'a004 OK MOVE completed\r\n');
        } else if (data.startsWith('a005 LOGOUT')) {
          socket.emit('data', '* BYE LOGOUT\r\na005 OK LOGOUT completed\r\n');
        }
      });

      if (callback) setTimeout(callback, 5);
      setTimeout(() => socket.emit('data', '* OK Gimap ready\r\n'), 5);
      return socket;
    }) as any);

    return tlsSpy;
  }

  it('export sendEmail đồng nhất với sendNotificationEmail', () => {
    expect(mailer.sendEmail).toBeDefined();
    expect(mailer.sendEmail).toBe(mailer.sendNotificationEmail);
  });

  it('sendNotificationEmail kích hoạt moveSentEmailToTrash (kết nối IMAP) khi gửi thành công', async () => {
    const mockSendMail = vi.fn().mockResolvedValue({
      messageId: '<mock-msg-id-1234@pnt.edu.vn>',
    });

    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: mockSendMail,
    } as any);

    const tlsSpy = setupMockTls();

    const result = await mailer.sendNotificationEmail({
      to: 'bsquynhphuong@pnt.edu.vn',
      subject: 'Thông báo phân công giảng dạy mô phỏng',
      htmlContent: '<p>Nội dung giảng dạy thực hành</p>',
    });

    expect(result.ok).toBe(true);
    expect(result.messageId).toBe('<mock-msg-id-1234@pnt.edu.vn>');
    expect(mockSendMail).toHaveBeenCalledTimes(1);

    // Xác nhận TLS connect tới cổng IMAP 993 để dọn email vào trash
    expect(tlsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'imap.gmail.com',
        port: 993,
      }),
      expect.any(Function)
    );
    expect(result.movedToTrash).toBe(true);
  });

  it('sendEmail hoạt động chính xác và tôn trọng cờ keepInSent = true khi không muốn chuyển Trash', async () => {
    const mockSendMail = vi.fn().mockResolvedValue({
      messageId: '<mock-msg-id-keep-sent@pnt.edu.vn>',
    });

    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: mockSendMail,
    } as any);

    const tlsSpy = setupMockTls();

    const result = await mailer.sendEmail({
      to: 'bstien@pnt.edu.vn',
      subject: '[AppCECICS] Email lưu trữ bắt buộc',
      html: '<p>Email không di chuyển vào trash</p>',
      keepInSent: true,
    });

    expect(result.ok).toBe(true);
    expect(tlsSpy).not.toHaveBeenCalled();
    expect(result.movedToTrash).toBe(false);
  });
});

describe('4. Swap Request & Response Email Builders (src/lib/mailer.ts)', () => {
  it('buildSwapRequestEmailHtml kết xuất đầy đủ thông tin hoán đổi lâm sàng 2 chiều đối ứng', () => {
    const html = mailer.buildSwapRequestEmailHtml({
      requesterName: 'BS. Trịnh Trung Tiến',
      receiverName: 'BS. Bùi Phan Quỳnh Phương',
      sessionA: {
        ngay: '10/12/2026',
        gio: '08:00 - 11:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'Cấp cứu ngừng tuần hoàn nâng cao (ACLS)',
        phong: 'Phòng 7.02',
      },
      sessionB: {
        ngay: '15/12/2026',
        gio: '13:30 - 16:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'Đặt nội khí quản khó có video laryngoscope',
        phong: 'Phòng 7.03',
      },
      message: 'Tôi có lịch trực cấp cứu đột xuất tại bệnh viện, kính nhờ Thầy/Cô hoán đổi ngày giúp.',
      reviewUrl: 'https://cecics.pnt.edu.vn/doi-lich?request_id=REQ-999',
    });

    expect(html).toContain('BS. Trịnh Trung Tiến');
    expect(html).toContain('BS. Bùi Phan Quỳnh Phương');
    expect(html).toContain('CHI TIẾT ĐỀ NGHỊ HOÁN ĐỔI NGÀY');
    expect(html).toContain('Cấp cứu ngừng tuần hoàn nâng cao (ACLS)');
    expect(html).toContain('Đặt nội khí quản khó có video laryngoscope');
    expect(html).toContain('10/12/2026');
    expect(html).toContain('15/12/2026');
    expect(html).toContain('Tôi có lịch trực cấp cứu đột xuất');
    expect(html).toContain('https://cecics.pnt.edu.vn/doi-lich?request_id=REQ-999');
    expect(html).toContain('Xem và Phản hồi Đổi lịch tại WebApp CECICS');
  });

  it('buildSwapResponseEmailHtml kết xuất khi Đồng ý hoán đổi lịch', () => {
    const html = mailer.buildSwapResponseEmailHtml({
      requesterName: 'BS. Trịnh Trung Tiến',
      responderName: 'BS. Bùi Phan Quỳnh Phương',
      sessionA: {
        ngay: '10/12/2026',
        gio: '08:00 - 11:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'ACLS',
      },
      sessionB: {
        ngay: '15/12/2026',
        gio: '13:30 - 16:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'Nội khí quản khó',
      },
      decision: 'Đồng ý',
      reviewUrl: 'https://cecics.pnt.edu.vn/lich-giang',
    });

    expect(html).toContain('BS. Trịnh Trung Tiến');
    expect(html).toContain('BS. Bùi Phan Quỳnh Phương');
    expect(html).toContain('ĐỒNG Ý');
    expect(html).toContain('Hoán đổi ngày thành công');
    expect(html).toContain('Hệ thống và lịch cá nhân đã tự động cập nhật');
    expect(html).toContain('https://cecics.pnt.edu.vn/lich-giang');
  });

  it('buildSwapResponseEmailHtml kết xuất lý do từ chối rõ ràng khi Từ chối', () => {
    const html = mailer.buildSwapResponseEmailHtml({
      requesterName: 'BS. Trịnh Trung Tiến',
      responderName: 'BS. Bùi Phan Quỳnh Phương',
      sessionA: {
        ngay: '10/12/2026',
        gio: '08:00 - 11:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'ACLS',
      },
      sessionB: {
        ngay: '15/12/2026',
        gio: '13:30 - 16:30',
        hoc_phan: 'Hồi sức cấp cứu',
        bai_giang: 'Nội khí quản khó',
      },
      decision: 'Từ chối',
      rejectionReason: 'Trùng lịch tham gia hội chẩn ngoại viện',
      reviewUrl: 'https://cecics.pnt.edu.vn/lich-giang',
    });

    expect(html).toContain('TỪ CHỐI');
    expect(html).toContain('Yêu cầu hoán đổi ngày không được đồng ý');
    expect(html).toContain('Trùng lịch tham gia hội chẩn ngoại viện');
    expect(html).toContain('Lý do từ chối của Thầy/Cô BS. Bùi Phan Quỳnh Phương');
  });
});
