import { describe, it, expect } from 'vitest';
import {
  generateCmeTransferMemo,
  generateVietQrUrl,
  generateCmeIcsContent,
  OFFICIAL_CME_BANK,
} from '../src/lib/cme-utils';

describe('CME Utilities & Calendar Attendee Sync Tests', () => {
  it('sinh cú pháp chuyển khoản chuẩn hóa cho học viên', () => {
    const memo = generateCmeTransferMemo('CME-2026-CC01', '0903123456');
    expect(memo).toBe('CME CME-2026-CC01 0903123456');

    const memoSpecialChars = generateCmeTransferMemo('CME/2026/02', '0790-8800-1122');
    expect(memoSpecialChars).toBe('CME CME202602 079088001122');
  });

  it('sinh URL VietQR hợp lệ với đầy đủ cấu hình ngân hàng Vietcombank CN Hùng Vương ĐHYK Phạm Ngọc Thạch', () => {
    expect(OFFICIAL_CME_BANK.bankId).toBe('970436');
    expect(OFFICIAL_CME_BANK.accountNo).toBe('1727728888');
    expect(OFFICIAL_CME_BANK.swiftCode).toBe('BFTVVNVX');
    expect(OFFICIAL_CME_BANK.accountName).toBe('TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH');
    expect(OFFICIAL_CME_BANK.bankName).toContain('Vietcombank');
    expect(OFFICIAL_CME_BANK.bankName).toContain('Chi nhánh Hùng Vương');

    const qrUrl = generateVietQrUrl({
      amount: 2500000,
      memo: 'CME CME-2026-02 0903123456',
    });

    expect(qrUrl).toContain('https://img.vietqr.io/image/970436-1727728888-compact2.png');
    expect(qrUrl).toContain('amount=2500000');
    expect(qrUrl).toContain('accountName=TRUONG%20DAI%20HOC%20Y%20KHOA%20PHAM%20NGOC%20THACH');
  });

  it('thêm email học viên và giảng viên trực tiếp vào ATTENDEE của sự kiện calendar cecics@pnt.edu.vn', () => {
    const ics = generateCmeIcsContent({
      courseName: 'Cấp Cứu Ngừng Tuần Hoàn Nâng Cao 2026',
      courseCode: 'CME-2026-CC01',
      studentName: 'TS.BS. Lê Hoàng Long',
      studentEmail: 'bs.lehoanglong@pnt.edu.vn',
      lecturerEmail: 'giangvien@pnt.edu.vn',
      sessions: [
        {
          buoi_so: 1,
          tieu_de: 'Lý thuyết Tiếp cận ACLS & Hồi sức tim phổi',
          ngay: '2026-12-05',
          gio_bat_dau: '08:00',
          gio_ket_thuc: '11:30',
          phong: 'Phòng A3-401',
          giang_vien: 'TS.BS. Phan Văn B',
        },
      ],
    });

    // Xác nhận tài khoản chủ trì là cecics@pnt.edu.vn
    expect(ics).toContain('ORGANIZER;CN="Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch":mailto:cecics@pnt.edu.vn');
    // Xác nhận email học viên được thêm vào ATTENDEE trực tiếp
    expect(ics).toContain('ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=TRUE;CN="TS.BS. Lê Hoàng Long":mailto:bs.lehoanglong@pnt.edu.vn');
    // Xác nhận điều phối viên cecics@pnt.edu.vn luôn có trong ATTENDEE
    expect(ics).toContain('ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=TRUE;CN="Điều phối CECICS":mailto:cecics@pnt.edu.vn');
  });
});
