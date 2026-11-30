import { describe, it, expect } from 'vitest';
import { buildMockSeed } from '@/lib/mock-seed';
import { lookupStudentLearningTranscript } from '@/core/cme';

describe('CME Digital Transcript & Lookup Portal (Cổng Tra cứu Sổ tay Học viên CME)', () => {
  it('1. Tra cứu bằng Số điện thoại (SĐT)', () => {
    const seed = buildMockSeed();
    const result = lookupStudentLearningTranscript(seed, { query: '0903123456' });

    expect(result.found).toBe(true);
    expect(result.student).not.toBeNull();
    expect(result.student?.ho_ten).toBe('BS. Lê Hoàng Long');
    expect(result.student?.don_vi_cong_tac).toBe('Bệnh viện Đa khoa Khu vực Hóc Môn');
    expect(result.total_courses_enrolled).toBeGreaterThan(0);
    expect(result.total_cme_hours_accumulated).toBeGreaterThan(0);
  });

  it('2. Tra cứu bằng Email', () => {
    const seed = buildMockSeed();
    const result = lookupStudentLearningTranscript(seed, { query: 'thuthao.dr@gmail.com' });

    expect(result.found).toBe(true);
    expect(result.student).not.toBeNull();
    expect(result.student?.ho_ten).toBe('ThS.BS. Nguyễn Thị Thu Thảo');
    expect(result.student?.don_vi_cong_tac).toBe('Bệnh viện Nhi Đồng 1');
  });

  it('3. Tra cứu bằng CCCD + Ngày sinh bảo mật', () => {
    const seed = buildMockSeed();
    
    // Đúng CCCD và đúng Ngày sinh
    const validResult = lookupStudentLearningTranscript(seed, { query: '079090001234', dob: '15/08/1990' });
    expect(validResult.found).toBe(true);
    expect(validResult.student?.cccd).toBe('079090001234');

    // Đúng CCCD nhưng sai Ngày sinh -> Không tìm thấy (Bảo mật thông tin y khoa)
    const invalidResult = lookupStudentLearningTranscript(seed, { query: '079090001234', dob: '01/01/2000' });
    expect(invalidResult.found).toBe(false);
    expect(invalidResult.student).toBeNull();
  });

  it('4. Xác nhận Huy hiệu Cán bộ Trung tâm CECICS cho 18 nhân sự chính thức', () => {
    const seed = buildMockSeed();
    
    // Thêm 1 học viên là cán bộ CECICS vào danh sách
    const staffEmail = 'bstien@pnt.edu.vn';
    seed.CmeStudents.push({
      student_id: 'STU-CECICS-01',
      cccd: '079088889999',
      ngay_sinh: '01/01/1988',
      ho_ten: 'BS. Trịnh Trung Tiến',
      gioi_tinh: 'Nam',
      don_vi_cong_tac: 'Trung tâm CECICS — ĐHYK Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ Điều phối',
      email: staffEmail,
      sdt: '0988776655',
      dia_chi: 'CECICS Lầu 8 Khu C',
      so_cchn: '099999/HCM-CCHN',
      anh_bang_cap_url: '',
      ngay_tao: '2025-01-01',
      cap_nhat_luc: '2025-01-01',
    });

    seed.CmeRegistrations.push({
      reg_id: 'REG-STAFF-01',
      course_id: 'CME-2025-01',
      student_id: 'STU-CECICS-01',
      ngay_dang_ky: '2025-10-10',
      trang_thai: 'HOAN_THANH',
      so_tien: 0,
      ma_giao_dich: 'INTERNAL_CECICS',
      minh_chung_ck_url: '',
      ngay_chuyen_khoan: '2025-10-10',
      xac_nhan_boi: 'cecics@pnt.edu.vn',
      xac_nhan_luc: '2025-10-10 10:00:00',
      ly_do_tu_choi: '',
      so_chung_chi_cme: 'CME-2025-TTT-001',
      ngay_cap_chung_chi: '2025-11-20',
    });

    const result = lookupStudentLearningTranscript(seed, { query: staffEmail });
    expect(result.found).toBe(true);
    expect(result.la_nhan_su_cecics).toBe(true);

    // Học viên bên ngoài không phải cán bộ CECICS
    const externalResult = lookupStudentLearningTranscript(seed, { query: 'lehoanglong.dr@gmail.com' });
    expect(externalResult.la_nhan_su_cecics).toBe(false);
  });

  it('5. Đảm bảo Timeline có thông tin lượng giá, số tiết CME và chứng chỉ', () => {
    const seed = buildMockSeed();
    const result = lookupStudentLearningTranscript(seed, { query: '0903123456' });

    expect(result.historyRegistrations.length).toBeGreaterThan(0);
    const reg = result.historyRegistrations[0];

    expect(reg.course_name).toBeDefined();
    expect(reg.so_tiet_cme).toBeGreaterThan(0);
    expect(reg.so_chung_chi_cme).toBe('CME-2025-ACLS-001');
    expect(reg.assessment).toBeDefined();
    expect(reg.assessment?.ket_qua).toBe('DAT');
    expect(reg.assessment?.diem_thuc_hanh).toBe(9.5);
  });
});
