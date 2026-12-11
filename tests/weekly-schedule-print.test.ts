import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  getAcademicWeekNumber,
  getNextWeekRange,
  generateWeeklySchedulePrintHtml,
  extractWeeklyScheduleItems,
  resolveWeeklyScheduleRange,
} from '../src/lib/weekly-schedule-print';
import { findStaticWeeklySchedulePdf } from '../src/lib/weekly-schedule-archive';

describe('getAcademicWeekNumber', () => {
  it('tính đúng số tuần học', () => {
    expect(getAcademicWeekNumber('2026-11-23')).toBe(12);
    expect(getAcademicWeekNumber('2026-11-30')).toBe(13);
    expect(getAcademicWeekNumber('2026-12-07')).toBe(14);
    expect(getAcademicWeekNumber('2026-12-06')).toBe(13); // CN thuộc tuần 13
  });
});

describe('getNextWeekRange', () => {
  it('trả về T2 và CN của tuần sau', () => {
    for (const d of ['2026-11-30', '2026-12-02', '2026-12-06']) {
      const r = getNextWeekRange(d);
      expect(r.mondayYmd).toBe('2026-12-07');
      expect(r.sundayYmd).toBe('2026-12-13');
    }
    expect(getNextWeekRange('2026-12-07').mondayYmd).toBe('2026-12-14');
  });
});

describe('generateWeeklySchedulePrintHtml', () => {
  const base = { weekNumber: 13, mondayYmd: '2026-11-30', sundayYmd: '2026-12-06', items: [] };
  it('có tiêu đề, CSS landscape, ô ký', () => {
    const html = generateWeeklySchedulePrintHtml(base);
    expect(html).toMatch(/LỊCH HOẠT ĐỘNG TUẦN/);
    expect(html).toMatch(/TẠI CECICS/);
    expect(html).toContain('@page { size: A4 landscape;');
    expect(html).toContain('NGƯỜI LẬP BẢNG');
    expect(html).toContain('TRƯỞNG TRUNG TÂM');
  });
  it('print=true chèn script in, mặc định thì không', () => {
    const s = '<script>window.onload = function() { window.print(); };</script>';
    expect(generateWeeklySchedulePrintHtml({ ...base, print: true })).toContain(s);
    expect(generateWeeklySchedulePrintHtml(base)).not.toContain(s);
  });
  it('merge dọc cột Thứ cho các dòng cùng ngày và cột Buổi khi cùng ngày cùng buổi', () => {
    const html = generateWeeklySchedulePrintHtml({
      weekNumber: 14,
      mondayYmd: '2026-12-07',
      sundayYmd: '2026-12-13',
      items: [
        { thu: 'THỨ 5', ngay: '10/12/2026', buoi: 'SÁNG', gio: '8g - 11g30', nhom_lop: 'K54', phong: 'P1', noi_dung: 'LỚP 1', giang_vien: 'GV1', chuan_bi: '', ktv: '' },
        { thu: 'THỨ 5', ngay: '10/12/2026', buoi: 'CHIỀU', gio: '13g16 - 16g46', nhom_lop: 'CKI', phong: '', noi_dung: 'LỚP 2', giang_vien: 'GV2', chuan_bi: '', ktv: '' },
        { thu: 'THỨ 6', ngay: '11/12/2026', buoi: 'SÁNG', gio: '8g - 11g30', nhom_lop: 'K54', phong: 'P1', noi_dung: 'LỚP 3', giang_vien: 'GV1', chuan_bi: '', ktv: '' },
        { thu: 'THỨ 6', ngay: '11/12/2026', buoi: 'SÁNG', gio: '9g - 11g', nhom_lop: 'Y5', phong: 'P2', noi_dung: 'LỚP 4', giang_vien: 'GV3', chuan_bi: '', ktv: '' },
      ],
    });
    expect(html).toContain('<td class="c b day-cell" rowspan="2">THỨ 5<br><span class="d">10/12/2026</span></td>');
    expect(html).toContain('<td class="c b day-cell" rowspan="2">THỨ 6<br><span class="d">11/12/2026</span></td>');
    expect(html).toContain('<td class="c buoi-cell" rowspan="2">SÁNG</td>');
    // Chỉ có đúng 2 ô day-cell (T5 và T6), không sinh ô trống ở dòng thứ 2 cùng ngày
    expect(html.match(/class="c b day-cell"/g)?.length).toBe(2);
  });
});

describe('extractWeeklyScheduleItems', () => {
  const mk = (id: string, ngay: string, extra: any = {}) => ({
    session_id: id, ngay, gio_bd: '07:30', gio_kt: '11:30', loai: 'Giảng dạy',
    hoc_phan: 'HP', bai_giang: id, lop: 'Y5', room_id: 'R1', giang_vien_id: 'U1', ghi_chu: '', trang_thai: 'Đã lên lịch', ...extra,
  });
  const db: any = {
    Users: [{ user_id: 'U1', ho_ten: 'GV A' }],
    Rooms: [{ room_id: 'R1', ten: 'Phòng 1' }],
    Sessions: [
      mk('IN1', '2026-11-30'),
      mk('IN2', '2026-12-06', { gio_bd: '14:00', gio_kt: '16:00' }),
      mk('OUT1', '2026-11-29'),
      mk('OUT2', '2026-12-07'),
      mk('CANCEL', '2026-12-01', { trang_thai: 'Đã hủy' }),
    ],
    SimClasses: [],
  };
  it('chỉ lấy session trong tuần, bỏ ca đã hủy', () => {
    const items = extractWeeklyScheduleItems(db, '2026-11-30', '2026-12-06');
    expect(items).toHaveLength(2);
    const text = JSON.stringify(items);
    expect(text).toContain('IN1');
    expect(text).toContain('IN2');
    expect(text).not.toContain('OUT');
    expect(text).not.toContain('CANCEL');
    expect(items[0].giang_vien).toBe('GV A');
    expect(items[0].phong).toBe('Phòng 1');
  });

  it('trích xuất SimClasses qua sim-sessions.ts: lọc buổi Hủy và giữ override phòng/KTV từng buổi', () => {
    const simDb: any = {
      Users: [
        { user_id: 'U-KTV-1', ho_ten: 'KTV Mặc Định' },
        { user_id: 'U-KTV-2', ho_ten: 'KTV Riêng Buổi 2' },
      ],
      Rooms: [
        { room_id: 'R1', ten: 'Phòng 1' },
        { room_id: 'R2', ten: 'Phòng 2' },
      ],
      Sessions: [],
      SimClasses: [
        {
          sim_id: 'SIM-2026-0001',
          trang_thai: 'Đã duyệt',
          ngay: '2026-12-01',
          gio_bd: '08:00',
          gio_kt: '11:00',
          room_id: 'R1',
          ktv_phu_trach: 'U-KTV-1',
          doi_tuong_hoc_vien: 'Y5',
          noi_dung: 'Hồi sức tim phổi',
          giang_vien_phu_trach: 'BS. Minh',
          thiet_bi_yeu_cau: 'Mô hình CPR',
          danh_sach_buoi_json: JSON.stringify([
            { buoi_so: 1, ngay: '2026-12-01', gio_bd: '08:00', gio_kt: '11:00', trang_thai_buoi: 'Hủy' },
            {
              buoi_so: 2,
              ngay: '2026-12-02',
              gio_bd: '13:30',
              gio_kt: '16:30',
              room_id: 'R1,R2',
              ktv_phu_trach: 'U-KTV-2',
              trang_thai_buoi: 'Đã lên lịch',
            },
          ]),
        },
      ],
    };

    const items = extractWeeklyScheduleItems(simDb, '2026-11-30', '2026-12-06');
    expect(items).toHaveLength(1);
    expect(items[0].ngay).toBe('02/12/2026');
    expect(items[0].phong).toBe('Phòng 1, Phòng 2');
    expect(items[0].ktv).toBe('KTV Riêng Buổi 2');
  });
});

describe('resolveWeeklyScheduleRange & findStaticWeeklySchedulePdf', () => {
  it('chuẩn hóa phạm vi tuần theo week, date, target=next hoặc tuần hiện tại', () => {
    const byWeek = resolveWeeklyScheduleRange({ week: '12' });
    expect(byWeek.weekNumber).toBe(12);
    expect(byWeek.startDate).toBe('23/11/2026');
    expect(byWeek.endDate).toBe('29/11/2026');

    const byDate = resolveWeeklyScheduleRange({ date: '2026-12-03' });
    expect(byDate.weekNumber).toBe(13);
    expect(byDate.mondayYmd).toBe('2026-11-30');

    const byNext = resolveWeeklyScheduleRange({ target: 'next', nowYmd: '2026-12-03' });
    expect(byNext.weekNumber).toBe(14);
    expect(byNext.mondayYmd).toBe('2026-12-07');
  });

  it('tìm file PDF lưu trữ tĩnh theo số tuần trong thư mục schedules', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cecics-sched-pdf-'));
    const pdfPath = path.join(dir, 'Lich_Tuan_14_CECICS.pdf');
    fs.writeFileSync(pdfPath, Buffer.from('%PDF-1.4 test'));

    const found = findStaticWeeklySchedulePdf(14, dir);
    expect(found).not.toBeNull();
    expect(found?.filename).toBe('Lich_Tuan_14_CECICS.pdf');
    expect(found?.content.toString('utf8')).toBe('%PDF-1.4 test');
    expect(findStaticWeeklySchedulePdf(99, dir)).toBeNull();

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
