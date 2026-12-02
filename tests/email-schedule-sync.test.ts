import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  classifyIncomingScheduleEmail,
  computeScheduleDiff,
  isSelfSentCecicsEmail,
  parseScheduleFromExcelBuffer,
  parseScheduleFromMarkdown,
  parseTimeRange,
  parseVnDate,
  type IncomingScheduleEmailMeta,
} from '@/lib/email-schedule-sync';
import {
  buildVanWeeklyPreviewEmailHtml,
  getNextWeekRangeVn,
  VAN_RECIPIENT_EMAIL,
  type EmailScheduleCrawlCache,
} from '@/lib/email-schedule-digest';
import type { DatabaseSnapshot } from '@/core/types';

describe('email-schedule-sync filters', () => {
  it('luôn loại trừ email lịch tuần do chính CECICS hoặc AppCECICS tự gửi', () => {
    expect(isSelfSentCecicsEmail('CECICS - UPNT <cecics@pnt.edu.vn>', 'LỊCH TUẦN 13 (30/11/2026 - 06/12/2026)')).toBe(true);
    expect(
      isSelfSentCecicsEmail(
        '"Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch" <nghiepvupk@pnt.edu.vn>',
        '[AppCECICS] LỊCH HOẠT ĐỘNG TUẦN 12 TẠI CECICS'
      )
    ).toBe(true);
    expect(
      classifyIncomingScheduleEmail('CECICS - UPNT <cecics@pnt.edu.vn>', 'LỊCH TUẦN 13 (30/11/2026 - 06/12/2026)', [
        'TUẦN 13 (30.11 - 06.12) - R.xlsx',
      ])
    ).toBeNull();
  });

  it('nhận diện đúng email lịch giảng / thực hành / giảng đường gửi đến từ Bộ môn và P.QLĐT', () => {
    const bmRes = classifyIncomingScheduleEmail(
      'BM Chan Doan Hinh Anh <bmchandoan@pnt.edu.vn>',
      'Bộ môn Chẩn đoán hình ảnh - Kế hoạch thực hành SATQTH khóa 54 tại Trung tâm CECICS',
      ['DỰ TRÙ DỤNG CỤ - VẬT TƯ TRANG BỊ TẠI CECICS k54.xls', 'KH sử dụng mô hình tại Cecics k54.pdf']
    );
    expect(bmRes?.sourceType).toBe('both');

    const qldtRes = classifyIncomingScheduleEmail(
      'P.QLĐT ĐH_KHỐI Y KHOA-RHM-DƯỢC <qldt_ycq@pnt.edu.vn>',
      '[LỚP Y KHOA+Y VIỆT ĐỨC+RHM+DƯỢC] LỊCH HỌC & GIẢNG ĐƯỜNG TUẦN 41 (8/7 - 13/7/2024)',
      ['LICH TUAN Y KHOA 41.pdf', 'LICH RHM TUAN 41.pdf']
    );
    expect(qldtRes?.sourceType).toBe('pdf');
  });

  it('loại bỏ nhiễu hành chính, kiểm kê tài sản, chữ ký số', () => {
    expect(
      classifyIncomingScheduleEmail(
        'Phong Tai chinh Ke toan <taichinh@pnt.edu.vn>',
        'P.TCKT - BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH NĂM 2025',
        ['TTHL KỸ NĂNG LÂM SÀNG (CECICSS).xlsx']
      )
    ).toBeNull();
  });
});

describe('email-schedule-sync parsers & Smart Diff', () => {
  it('parse đúng ngày giờ tiếng Việt', () => {
    expect(parseVnDate('THỨ 2 (30/11/2026)')).toBe('2026-11-30');
    expect(parseTimeRange('7g30 - 11g30')).toEqual({ gio_bd: '07:30', gio_kt: '11:30' });
    expect(parseTimeRange('13g30 - 16g50')).toEqual({ gio_bd: '13:30', gio_kt: '16:50' });
  });

  it('parse chuẩn file Excel lịch giảng và bỏ qua dòng nghỉ lễ', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('LICH');
    ws.addRow(['LỊCH GIẢNG DẠY BỘ MÔN']);
    ws.addRow(['THỨ', 'BUỔI', 'GIỜ', 'NHÓM-LỚP', 'PHÒNG', 'NỘI DUNG', 'GIẢNG VIÊN', 'CHUẨN BỊ', 'KTV']);
    ws.addRow([
      'THỨ 2 (30/11/2026)',
      'CHIỀU',
      '13g30 - 16g30',
      'ThS. ĐD',
      'P303, lầu 3 khu A2, cơ sở Hòa Hưng',
      'Khám bụng',
      'ThS. BS. Nguyễn Minh Luân',
      '',
      '',
    ]);
    ws.addRow(['THỨ 3 (01/12/2026)', 'SÁNG', '', 'NGHỈ LỄ', 'NGHỈ LỄ', 'NGHỈ LỄ', '', '', '']);
    ws.addRow([
      'THỨ 4 (02/12/2026)',
      'SÁNG',
      '7g30 - 11g30',
      'Y5, RHM3',
      'Phòng huấn luyện kỹ năng 3, lầu 5 khu D',
      'SOI ĐÁY MẮT TRỰC TIẾP',
      'BM MẮT',
      'Mô hình soi đáy mắt',
      'THƯ B',
    ]);

    const arrBuf = await wb.xlsx.writeBuffer();
    const items = await parseScheduleFromExcelBuffer(Buffer.from(arrBuf), 'lich_bo_mon.xlsx', 2026);
    expect(items).toHaveLength(2);
    expect(items[0].ngay).toBe('2026-11-30');
    expect(items[0].gio_bd).toBe('13:30');
    expect(items[1].ktv).toBe('THƯ B');
  });

  it('parse bảng Markdown từ PDF lịch giảng đường P.QLĐT ĐH', () => {
    const md = `
# LỊCH HỌC & GIẢNG ĐƯỜNG TUẦN 41 (08/07/2026 - 13/07/2026)

| Thứ / Ngày | Buổi | Giờ | Học phần | Lớp | Giảng đường |
| --- | --- | --- | --- | --- | --- |
| Thứ 2 (08/07/2026) | Sáng | 07g30 - 11g00 | Kỹ năng giao tiếp lâm sàng | Y3 | Giảng đường A201 |
| Thứ 3 (09/07/2026) | Chiều | 13g30 - 16g30 | Khám tim mạch cơ bản | Y3 | Phòng D910 trụ sở Tân Nhựt |
`;
    const items = parseScheduleFromMarkdown(md, 'LICH TUAN Y KHOA 41.pdf', 2026);
    expect(items).toHaveLength(2);
    expect(items[0].ngay).toBe('2026-07-08');
    expect(items[0].phong).toContain('Giảng đường A201');
    expect(items[1].gio_bd).toBe('13:30');
  });

  it('đối chiếu Smart Diff chính xác, phát hiện lệch giờ và không khớp nhầm (0 false positive)', () => {
    const snapshot = {
      Users: [
        { user_id: 'U-LUAN', ho_ten: 'ThS.BS. Nguyễn Minh Luân', kich_hoat: true },
        { user_id: 'U-HANG', ho_ten: 'ThS.BS. Trần Thị Minh Hằng', kich_hoat: true },
      ],
      Rooms: [
        { room_id: 'P-303', ten: 'P303, lầu 3 khu A2, cơ sở Hòa Hưng', campus_id: 'HH', kich_hoat: true },
        { room_id: 'P-D910', ten: 'Phòng D910 trụ sở Tân Nhựt', campus_id: 'TN', kich_hoat: true },
      ],
      Sessions: [
        {
          session_id: 'B-2026-THSDD09',
          loai: 'Giảng dạy',
          he: 'SĐH',
          hoc_phan: 'Kỹ năng khám lâm sàng',
          bai_giang: 'Khám bụng',
          lop: 'Thạc sĩ Điều dưỡng 2026 - 2028 (Năm 1)',
          ngay: '2026-11-30',
          gio_bd: '13:02',
          gio_kt: '16:32',
          campus_id: 'HH',
          giang_vien_id: 'U-LUAN',
          room_id: 'P-303',
          trang_thai: 'Đã lên lịch',
          calendar_event_id: '',
          rsvp: '',
          ghi_chu: '',
          tao_boi: '',
          cap_nhat_luc: '',
        },
        {
          session_id: 'B-2026-CK1-LT06',
          loai: 'Giảng dạy',
          he: 'SĐH',
          hoc_phan: 'Thần kinh',
          bai_giang: 'CSBN có các bệnh lý liên quan đến hệ thần kinh',
          lop: 'Chuyên khoa I Điều dưỡng 2025-2027',
          ngay: '2026-11-30',
          gio_bd: '13:16',
          gio_kt: '16:46',
          campus_id: 'TN',
          giang_vien_id: 'U-HANG',
          room_id: 'P-D910',
          trang_thai: 'Đã lên lịch',
          calendar_event_id: '',
          rsvp: '',
          ghi_chu: '',
          tao_boi: '',
          cap_nhat_luc: '',
        },
      ],
    } as unknown as DatabaseSnapshot;

    const emailMeta: IncomingScheduleEmailMeta = {
      uid: 999,
      folder: 'INBOX',
      date: 'Mon, 30 Nov 2026 08:00:00 +0700',
      isoDate: '2026-11-30T01:00:00.000Z',
      from: 'BM Noi <bmnoi@pnt.edu.vn>',
      subject: 'Lịch giảng dạy tuần 13',
      attachments: ['lich.xlsx'],
      excelFiles: ['lich.xlsx'],
      pdfFiles: [],
      sourceType: 'excel',
      matchedKeywords: ['lich giang'],
    };

    const diff = computeScheduleDiff(
      emailMeta,
      [
        {
          id: 'EXL-1',
          sourceFile: 'lich.xlsx',
          sourceType: 'excel',
          rowRef: 'Dòng 5',
          ngay: '2026-11-30',
          buoi: 'Chiều',
          gio_bd: '13:30',
          gio_kt: '16:30',
          nhom_lop: 'ThS. ĐD',
          phong: 'P303, lầu 3 khu A2, cơ sở Hòa Hưng',
          noi_dung: 'Khám bụng',
          giang_vien: 'ThS. BS. Nguyễn Minh Luân',
          chuan_bi: '',
          ktv: '',
        },
        {
          id: 'EXL-2',
          sourceFile: 'lich.xlsx',
          sourceType: 'excel',
          rowRef: 'Dòng 6',
          ngay: '2026-11-30',
          buoi: 'Chiều',
          gio_bd: '13:30',
          gio_kt: '16:30',
          nhom_lop: 'SĐH',
          phong: 'Cơ sở Hòa Hưng',
          noi_dung: 'NỘI SOI PHẾ QUẢN ỐNG MỀM',
          giang_vien: 'BM NỘI TỔNG QUÁT',
          chuan_bi: 'Mô hình nội soi',
          ktv: 'NHÂN',
        },
      ],
      [{ filename: 'lich.xlsx', fileType: 'excel', extractedCount: 2 }],
      snapshot
    );

    expect(diff.matched).toHaveLength(1);
    expect(diff.matched[0].session.session_id).toBe('B-2026-THSDD09');
    expect(diff.matched[0].timeDiff).toBe(true);
    expect(diff.matched[0].roomDiff).toBe(false);
    // EXL-2 (BM Nội Tổng quát) KHÔNG được khớp nhầm sang B-2026-CK1-LT06 (BM Nội Thần kinh)
    expect(diff.onlyInEmail).toHaveLength(1);
    expect(diff.onlyInEmail[0].id).toBe('EXL-2');
    expect(diff.onlyInSheets).toHaveLength(1);
    expect(diff.onlyInSheets[0].session.session_id).toBe('B-2026-CK1-LT06');
  });

  it('tính đúng khung Tuần kế tiếp cho T5/T6/T7/CN và tạo email xem trước cho Vân (vanpnt@pnt.edu.vn)', () => {
    expect(VAN_RECIPIENT_EMAIL).toBe('vanpnt@pnt.edu.vn');
    // Thứ 5 03/12/2026 17:00 VN -> tuần kế tiếp là T2 07/12/2026 - CN 13/12/2026
    const thuNext = getNextWeekRangeVn(new Date('2026-12-03T10:00:00.000Z'));
    expect(thuNext.mondayYmd).toBe('2026-12-07');
    expect(thuNext.sundayYmd).toBe('2026-12-13');

    // Chủ Nhật 06/12/2026 08:00 VN -> tuần kế tiếp vẫn là T2 07/12/2026 - CN 13/12/2026
    const sunNext = getNextWeekRangeVn(new Date('2026-12-06T01:00:00.000Z'));
    expect(sunNext.mondayYmd).toBe('2026-12-07');
    expect(sunNext.sundayYmd).toBe('2026-12-13');

    const cache: EmailScheduleCrawlCache = {
      updatedAt: '2026-12-06T01:00:00.000Z',
      weekKey: sunNext.mondayYmd,
      runHistory: [{ ranAt: '2026-12-05T10:00:00.000Z', mode: 'crawl', emailsFound: 1, itemsExtracted: 1 }],
      entries: {},
    };
    const emptySnap = { Users: [], Rooms: [], Sessions: [] } as unknown as DatabaseSnapshot;
    const { subject, html } = buildVanWeeklyPreviewEmailHtml({
      nextWeek: sunNext,
      cache,
      diffResults: [],
      snapshot: emptySnap,
    });
    expect(subject).toContain('07/12/2026');
    expect(html).toContain('Phạm Nguyễn Tường Vân');
    expect(html).toContain('cecics@pnt.edu.vn');
  });
});
