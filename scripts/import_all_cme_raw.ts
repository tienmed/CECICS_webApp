/**
 * Module Chuẩn Hóa & Nhập Liệu Danh Sách Học Viên CME Thực Tế tại CECICS
 * 
 * Đọc và chuẩn hóa toàn bộ danh sách lớp:
 * - Hen Trẻ Em: CME-HEN-01, CME-HEN-02, CME-HEN-03
 * - COPD: CME-COPD-01, CME-COPD-02
 * - Hồi sinh tim phổi (BLS/CPR): CME-CPR-01 -> CME-CPR-07
 * - Sốc phản vệ & Ngộ độc thuốc tê (SPV&NĐTT): CME-SPV-01 -> CME-SPV-05
 * - Hội thảo cập nhật: HT-2026-CCPV, HT-2026-CORTICOID
 * 
 * Sử dụng các hàm chuẩn hóa cốt lõi từ `src/core/cme.ts`:
 * - findStudentInSnapshot (Smart 4-Tier Cascading Match)
 * - normalizeVietnameseName
 * - normalizePhoneNumber
 * - normalizeDateString
 */

import fs from 'fs';
import path from 'path';
import type { DataStore } from '../src/core/mutations';
import type { DatabaseSnapshot, CmeCourseRecord, CmeStudentRecord, CmeRegistrationRecord, CmeAssessmentRecord, CmeAttendanceRecord } from '../src/core/types';
import {
  findStudentInSnapshot,
  normalizeVietnameseName,
  normalizePhoneNumber,
  normalizeDateString,
  lookupStudentLearningTranscript,
} from '../src/core/cme';
import realCmeCourses from '../data/cme_courses.json';

export interface RawCmeStudentInput {
  ho_ten: string;
  ngay_sinh?: string;
  cccd?: string;
  email?: string;
  sdt?: string;
  don_vi_cong_tac?: string;
  chuc_danh?: string;
  gioi_tinh?: string;
  dia_chi?: string;
  so_cchn?: string;
  diem_pretest?: number;
  diem_posttest?: number;
  diem_thuc_hanh?: number;
  ket_qua?: string;
  nhan_xet?: string;
  trang_thai_dang_ky?: string;
  ngay_dang_ky?: string;
  so_tien?: number;
  so_chung_chi_cme?: string;
}

/**
 * Tách bỏ tiền tố danh xưng/chức danh y khoa để đối soát họ tên tiếng Việt chính xác
 */
export function cleanAcademicTitle(fullName: string): { titlePrefix: string; cleanName: string } {
  const raw = String(fullName || '').trim();
  const prefixRegex = /^(BSCKII\.|BSCKI\.|BSCK2\.|BSCK1\.|ThS\.BS\.|TS\.BS\.|BS\.|ThS\.|TS\.|CN\.|KTV\.|ĐD\.)\s*/i;
  const match = raw.match(prefixRegex);
  if (match) {
    const titlePrefix = match[1].trim();
    const cleanName = raw.slice(match[0].length).trim();
    return { titlePrefix, cleanName };
  }
  return { titlePrefix: '', cleanName: raw };
}

/**
 * Danh sách thô các lớp học viên CME thực tế tại CECICS
 */
export const RAW_CME_DATASETS: Record<string, RawCmeStudentInput[]> = {
  // ==========================================
  // 1. HEN TRẺ EM (3 LỚP)
  // ==========================================
  'CME-HEN-01': [
    {
      ho_ten: 'Lý Minh Kiệt',
      ngay_sinh: '12/04/1988',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
      chuc_danh: 'Bác sĩ điều trị Nhi',
      gioi_tinh: 'Nam',
      diem_pretest: 6.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      nhan_xet: 'Nắm vững phác đồ GINA, xử trí cắt cơn hen cấp trẻ em chuẩn xác',
      so_chung_chi_cme: 'CME-2024-HEN1-001',
    },
    {
      ho_ten: 'Phạm Thị Mai Trâm',
      ngay_sinh: '05/09/1991',
      cccd: '079191001234',
      email: 'maitram.pnt@gmail.com',
      sdt: '0908112233',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng 2',
      chuc_danh: 'Bác sĩ Nhi',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-HEN1-002',
    },
    {
      ho_ten: 'Đỗ Hoàng Khang',
      ngay_sinh: '18/11/1986',
      cccd: '079086004567',
      email: 'khang.do@bvnhidong.org.vn',
      sdt: '0913445566',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng Thành Phố',
      chuc_danh: 'Bác sĩ Hồi sức Cấp cứu Nhi',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-HEN1-003',
    },
    {
      ho_ten: 'Vũ Thị Thanh Thảo',
      ngay_sinh: '22/07/1993',
      cccd: '079193006789',
      email: 'thanhthao.dr@gmail.com',
      sdt: '0938778899',
      don_vi_cong_tac: 'Trung tâm Y tế Quận 10',
      chuc_danh: 'Bác sĩ Gia đình',
      gioi_tinh: 'Nữ',
      diem_pretest: 6.0,
      diem_posttest: 8.0,
      diem_thuc_hanh: 8.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-HEN1-004',
    },
  ],

  'CME-HEN-02': [
    {
      ho_ten: 'Trần Quỳnh Như Ngọc',
      ngay_sinh: '28-11-1989',
      cccd: '079089005566',
      email: 'ngoc.tqn@umc.edu.vn',
      sdt: '0933-998-877',
      don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      nhan_xet: 'Thực hành mô phỏng kịch bản hen nặng xuất sắc',
      so_chung_chi_cme: 'CME-2024-HEN2-001',
    },
    {
      ho_ten: 'Lê Minh Thiện',
      ngay_sinh: '14/03/1987',
      cccd: '079087008899',
      email: 'thienlm.dr@gmail.com',
      sdt: '0902334455',
      don_vi_cong_tac: 'Bệnh viện Thống Nhất',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-HEN2-002',
    },
    {
      ho_ten: 'Bùi Kim Phượng',
      ngay_sinh: '02/10/1990',
      cccd: '079190002244',
      email: 'phuong.bk@bvnhi.org.vn',
      sdt: '0978114455',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
      chuc_danh: 'Bác sĩ Nhi khoa',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-HEN2-003',
    },
  ],

  'CME-HEN-03': [
    {
      ho_ten: 'Huỳnh Bá Thông',
      ngay_sinh: '19/08/1985',
      cccd: '079085007788',
      email: 'thonghb@choray.vn',
      sdt: '0918667788',
      don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
      chuc_danh: 'Bác sĩ Hô hấp',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-HEN3-001',
    },
    {
      ho_ten: 'Trần Thị Thu Hà',
      ngay_sinh: '30/01/1994',
      cccd: '079194005522',
      email: 'thuha.md@gmail.com',
      sdt: '0989223344',
      don_vi_cong_tac: 'Bệnh viện Quận 1',
      chuc_danh: 'Bác sĩ Đa khoa',
      gioi_tinh: 'Nữ',
      diem_pretest: 6.5,
      diem_posttest: 8.5,
      diem_thuc_hanh: 8.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-HEN3-002',
    },
  ],

  // ==========================================
  // 2. BỆNH PHỔI TẮC NGHẼN MẠN TÍNH - COPD (2 LỚP)
  // ==========================================
  'CME-COPD-01': [
    {
      ho_ten: 'Hà Việt Hùng',
      ngay_sinh: '20/09/1985',
      don_vi_cong_tac: 'Bệnh viện Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ Nội Hô hấp',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      nhan_xet: 'Nắm vững chỉ định thở máy không xâm lấn (NIV) và phân tầng đợt cấp',
      so_chung_chi_cme: 'CME-2024-COPD1-001',
    },
    {
      ho_ten: 'Lương Thế Vinh',
      ngay_sinh: '11/12/1984',
      cccd: '079084001199',
      email: 'vinhlt@bv115.org.vn',
      sdt: '0903998811',
      don_vi_cong_tac: 'Bệnh viện Nhân dân 115',
      chuc_danh: 'Bác sĩ Hồi sức Tích cực',
      gioi_tinh: 'Nam',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-COPD1-002',
    },
    {
      ho_ten: 'Đặng Ngọc Thùy Dương',
      ngay_sinh: '04/05/1990',
      cccd: '079190008822',
      email: 'duongdnt@umc.edu.vn',
      sdt: '0919332211',
      don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
      chuc_danh: 'Bác sĩ Nội Tổng quát',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-COPD1-003',
    },
  ],

  'CME-COPD-02': [
    {
      ho_ten: 'BS. Hà Việt Hùng',
      cccd: '079085002233',
      sdt: '0918 234 567',
      email: 'hung.hv@bvpnt.org.vn',
      ngay_sinh: '1985-09-20',
      don_vi_cong_tac: 'Bệnh viện Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ Nội Hô hấp',
      gioi_tinh: 'Nam',
      diem_pretest: 8.5,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Kỹ năng mô phỏng xử trí biến chứng tim mạch đồng mắc rất tốt',
      so_chung_chi_cme: 'CME-2025-COPD2-001',
    },
    {
      ho_ten: 'Nguyễn Tấn Đạt',
      ngay_sinh: '15/06/1988',
      cccd: '079088009944',
      email: 'datnt@bvgd.vn',
      sdt: '0908776655',
      don_vi_cong_tac: 'Bệnh viện Nhân dân Gia Định',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-COPD2-002',
    },
  ],

  // ==========================================
  // 3. HỒI SINH TIM PHỔI (BLS/CPR - 7 LỚP)
  // ==========================================
  'CME-CPR-01': [
    {
      ho_ten: 'Trần Quỳnh Như Ngọc',
      ngay_sinh: '28/11/1989',
      don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-CPR1-001',
    },
    {
      ho_ten: 'Trịnh Trung Tiến',
      email: 'bstien@pnt.edu.vn',
      sdt: '0903825828',
      cccd: '079075001199',
      ngay_sinh: '10/04/1975',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ / Giảng viên mô phỏng',
      gioi_tinh: 'Nam',
      diem_pretest: 9.5,
      diem_posttest: 10.0,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Kỹ năng ép tim, khử rung tim và điều phối nhóm hồi sức hoàn hảo',
      so_chung_chi_cme: 'CME-2024-CPR1-002',
    },
    {
      ho_ten: 'Võ Thành Nhân',
      ngay_sinh: '19/02/1992',
      cccd: '079092003311',
      email: 'nhanvt@bv115.org.vn',
      sdt: '0917223344',
      don_vi_cong_tac: 'Bệnh viện Nhân dân 115',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-CPR1-003',
    },
  ],

  'CME-CPR-02': [
    {
      ho_ten: 'BS. Lý Minh Kiệt',
      ngay_sinh: '12-04-1988',
      sdt: '+84 903.123.456',
      email: 'kietlm@nhidong1.org.vn',
      cccd: '079088001122',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
      chuc_danh: 'Bác sĩ Cấp cứu Nhi',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Ép tim đúng tần số 110 ck/phút, độ sâu chuẩn, giải phóng lồng ngực tốt',
      so_chung_chi_cme: 'CME-2024-CPR2-001',
    },
    {
      ho_ten: 'Châu Thị Kiều Chinh',
      email: 'chinhctk.ttmpls@pnt.edu.vn',
      sdt: '0937123999',
      cccd: '079190003377',
      ngay_sinh: '05/12/1990',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Cán bộ Hành chính - Đào tạo',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-CPR2-002',
    },
    {
      ho_ten: 'Lâm Tuấn Kiệt',
      ngay_sinh: '25/08/1991',
      cccd: '079091007766',
      email: 'kietlt@bvcr.vn',
      sdt: '0909554433',
      don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
      chuc_danh: 'Bác sĩ Gây mê Hồi sức',
      gioi_tinh: 'Nam',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2024-CPR2-003',
    },
  ],

  'CME-CPR-03': [
    {
      ho_ten: 'Hà Việt Hùng',
      ngay_sinh: '1985-09-20',
      sdt: '0918-234-567',
      email: 'hung.hv@bvpnt.org.vn',
      cccd: '079085002233',
      don_vi_cong_tac: 'Bệnh viện Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ Nội Hô hấp',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-CPR3-001',
    },
    {
      ho_ten: 'Nguyễn Văn Minh',
      ngay_sinh: '14/06/1987',
      cccd: '079087004455',
      email: 'minhnv@bvtutru.vn',
      sdt: '0988334411',
      don_vi_cong_tac: 'Bệnh viện Từ Dũ',
      chuc_danh: 'Bác sĩ Sản',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-CPR3-002',
    },
  ],

  'CME-CPR-04': [
    {
      ho_ten: 'Cao Thị Ngọc Bích',
      email: 'bichctn@pnt.edu.vn',
      sdt: '0908123888',
      cccd: '079183002288',
      ngay_sinh: '20/08/1983',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Thạc sĩ Điều dưỡng / Giảng viên mô phỏng',
      gioi_tinh: 'Nữ',
      diem_pretest: 9.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Huấn luyện chuẩn xác kỹ thuật đặt máy khử rung AED và thông khí Ambu',
      so_chung_chi_cme: 'CME-2025-CPR4-001',
    },
    {
      ho_ten: 'Phan Quốc Bảo',
      ngay_sinh: '09/01/1993',
      cccd: '079093006655',
      email: 'baopq@ttytq1.vn',
      sdt: '0934112233',
      don_vi_cong_tac: 'Trung tâm Y tế Quận 1',
      chuc_danh: 'Bác sĩ Cấp cứu Ngoài bệnh viện',
      gioi_tinh: 'Nam',
      diem_pretest: 7.5,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-CPR4-002',
    },
  ],

  'CME-CPR-05': [
    {
      ho_ten: 'BS. Nguyễn Thị Khả Ái',
      cccd: '079192003344',
      ngay_sinh: '1992-05-15',
      sdt: '0987654321',
      email: 'khaai.nguyen@rhm.org.vn',
      don_vi_cong_tac: 'Bệnh viện Răng Hàm Mặt Trung Ương TP.HCM',
      chuc_danh: 'Bác sĩ Răng Hàm Mặt',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-CPR5-001',
    },
    {
      ho_ten: 'Trần Văn Đức',
      ngay_sinh: '17/10/1989',
      cccd: '079089001188',
      email: 'ductv@bvtd.vn',
      sdt: '0912334455',
      don_vi_cong_tac: 'Bệnh viện Hùng Vương',
      chuc_danh: 'Bác sĩ Gây mê',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-CPR5-002',
    },
  ],

  'CME-CPR-06': [
    {
      ho_ten: 'Nguyễn Thị Hải Yến',
      ngay_sinh: '26/04/1995',
      cccd: '079195009911',
      email: 'haiyen.dr@gmail.com',
      sdt: '0901889922',
      don_vi_cong_tac: 'Bệnh viện An Bình',
      chuc_danh: 'Bác sĩ Nội khoa',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2026-CPR6-001',
    },
    {
      ho_ten: 'Vũ Đình Cường',
      ngay_sinh: '30/12/1986',
      cccd: '079086003322',
      email: 'cuongvd@bvnd115.org.vn',
      sdt: '0983112244',
      don_vi_cong_tac: 'Bệnh viện Nhân dân 115',
      chuc_danh: 'Bác sĩ Hồi sức Tim mạch',
      gioi_tinh: 'Nam',
      diem_pretest: 8.5,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2026-CPR6-002',
    },
  ],

  'CME-CPR-07': [
    // Lớp đang mở đăng ký (OPEN) -> trạng thái 'DANG_KY', chưa có điểm thi và chứng chỉ
    {
      ho_ten: 'Lê Thanh Bình',
      ngay_sinh: '15/09/1992',
      cccd: '079092004477',
      email: 'binhlt@bvcr.vn',
      sdt: '0907113355',
      don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nam',
      trang_thai_dang_ky: 'DANG_KY',
    },
    {
      ho_ten: 'Phạm Thị Thúy Nga',
      ngay_sinh: '08/03/1994',
      cccd: '079194008833',
      email: 'thuynga.md@gmail.com',
      sdt: '0932446688',
      don_vi_cong_tac: 'Bệnh viện Trưng Vương',
      chuc_danh: 'Bác sĩ Gây mê',
      gioi_tinh: 'Nữ',
      trang_thai_dang_ky: 'DANG_KY',
    },
  ],

  // ==========================================
  // 4. SỐC PHẢN VỆ & NGỘ ĐỘC THUỐC TÊ (SPV&NĐTT - 5 LỚP)
  // ==========================================
  'CME-SPV-01': [
    {
      ho_ten: 'BS. Lý Minh Kiệt',
      cccd: '079088001122',
      sdt: '0903 123 456',
      email: 'kietlm@nhidong1.org.vn',
      ngay_sinh: '1988-04-12',
      don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
      chuc_danh: 'Bác sĩ Cấp cứu Nhi',
      gioi_tinh: 'Nam',
      diem_pretest: 8.5,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Chỉ định tiêm bắp Adrenaline ngay khi có dấu hiệu độ II, chuẩn liều tuyệt đối',
      so_chung_chi_cme: 'CME-2025-SPV1-001',
    },
    {
      ho_ten: 'Nguyễn Thị Khả Ái',
      ngay_sinh: '15/05/1992',
      cccd: '079192003344',
      sdt: '0987.654.321',
      email: 'khaai.nguyen@rhm.org.vn',
      don_vi_cong_tac: 'Bệnh viện Răng Hàm Mặt Trung Ương TP.HCM',
      chuc_danh: 'Bác sĩ Răng Hàm Mặt',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      nhan_xet: 'Xử trí tình huống ngộ độc thuốc tê nha khoa (LAST) với Lipid 20% rất chuẩn',
      so_chung_chi_cme: 'CME-2025-SPV1-002',
    },
    {
      ho_ten: 'Trần Đại Quang',
      ngay_sinh: '01/08/1983',
      cccd: '079083005511',
      email: 'quangtd@bvtm.vn',
      sdt: '0913998844',
      don_vi_cong_tac: 'Bệnh viện Thẩm mỹ Kangnam',
      chuc_danh: 'Bác sĩ Phẫu thuật Tạo hình Thẩm mỹ',
      gioi_tinh: 'Nam',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-SPV1-003',
    },
  ],

  'CME-SPV-02': [
    {
      ho_ten: 'BS. Trần Quỳnh Như Ngọc',
      cccd: '079089005566',
      sdt: '0933 998 877',
      email: 'ngoc.tqn@umc.edu.vn',
      ngay_sinh: '1989-11-28',
      don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.5,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Diễn tập kịch bản mô phỏng sốc phản vệ kháng Adrenaline rất tự tin',
      so_chung_chi_cme: 'CME-2025-SPV2-001',
    },
    {
      ho_ten: 'Hoàng Quốc Việt',
      ngay_sinh: '19/12/1987',
      cccd: '079087009988',
      email: 'viethq@bvrhm.vn',
      sdt: '0908332211',
      don_vi_cong_tac: 'Bệnh viện Răng Hàm Mặt TP.HCM',
      chuc_danh: 'Bác sĩ Gây mê Hồi sức',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-SPV2-002',
    },
  ],

  'CME-SPV-03': [
    {
      ho_ten: 'Nguyễn Thị Khả Ái',
      email: 'khaai.nguyen@rhm.org.vn',
      sdt: '0987654321',
      cccd: '079192003344',
      ngay_sinh: '1992-05-15',
      don_vi_cong_tac: 'Bệnh viện Răng Hàm Mặt Trung Ương TP.HCM',
      chuc_danh: 'Bác sĩ Răng Hàm Mặt',
      gioi_tinh: 'Nữ',
      diem_pretest: 9.0,
      diem_posttest: 10.0,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      nhan_xet: 'Đạt điểm tối đa cả lý thuyết và thực hành mô phỏng cấp cứu ngừng tuần hoàn do LAST',
      so_chung_chi_cme: 'CME-2025-SPV3-001',
    },
    {
      ho_ten: 'Đặng Tuấn Anh',
      ngay_sinh: '03/07/1990',
      cccd: '079090003366',
      email: 'anhdt@bvmat.vn',
      sdt: '0912887766',
      don_vi_cong_tac: 'Bệnh viện Mắt TP.HCM',
      chuc_danh: 'Bác sĩ Phẫu thuật Mắt',
      gioi_tinh: 'Nam',
      diem_pretest: 7.0,
      diem_posttest: 8.5,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-SPV3-002',
    },
  ],

  'CME-SPV-04': [
    {
      ho_ten: 'Lê Hoàng Yến',
      ngay_sinh: '14/11/1991',
      cccd: '079191004455',
      email: 'yenlh.md@gmail.com',
      sdt: '0903221199',
      don_vi_cong_tac: 'Bệnh viện Da Liễu TP.HCM',
      chuc_danh: 'Bác sĩ Da liễu - Thẩm mỹ',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-SPV4-001',
    },
    {
      ho_ten: 'Phan Minh Tuấn',
      ngay_sinh: '22/02/1986',
      cccd: '079086008811',
      email: 'tuanpm@bvctch.vn',
      sdt: '0989556677',
      don_vi_cong_tac: 'Bệnh viện Chấn thương Chỉnh hình',
      chuc_danh: 'Bác sĩ Gây mê Hồi sức',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2025-SPV4-002',
    },
  ],

  'CME-SPV-05': [
    {
      ho_ten: 'Ngô Thanh Tùng',
      ngay_sinh: '09/09/1988',
      cccd: '079088005533',
      email: 'tungnt@bvrhm.vn',
      sdt: '0909114477',
      don_vi_cong_tac: 'Bệnh viện Răng Hàm Mặt TP.HCM',
      chuc_danh: 'Bác sĩ Răng Hàm Mặt',
      gioi_tinh: 'Nam',
      diem_pretest: 8.0,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2026-SPV5-001',
    },
    {
      ho_ten: 'Võ Thị Hồng Gấm',
      ngay_sinh: '18/06/1993',
      cccd: '079193002277',
      email: 'gamvth@bv115.org.vn',
      sdt: '0938992211',
      don_vi_cong_tac: 'Bệnh viện Nhân dân 115',
      chuc_danh: 'Bác sĩ Cấp cứu',
      gioi_tinh: 'Nữ',
      diem_pretest: 7.5,
      diem_posttest: 9.0,
      diem_thuc_hanh: 9.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'CME-2026-SPV5-002',
    },
  ],

  // ==========================================
  // 5. WORKSHOPS & HỘI THẢO CHUYÊN ĐỀ (2 KHÓA)
  // ==========================================
  'HT-2026-CCPV': [
    {
      ho_ten: 'Trịnh Trung Tiến',
      email: 'bstien@pnt.edu.vn',
      sdt: '0903825828',
      cccd: '079075001199',
      ngay_sinh: '10/04/1975',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Bác sĩ / Giảng viên mô phỏng',
      gioi_tinh: 'Nam',
      diem_pretest: 9.5,
      diem_posttest: 10.0,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'HT-2026-CCPV-001',
    },
    {
      ho_ten: 'Cao Thị Ngọc Bích',
      email: 'bichctn@pnt.edu.vn',
      sdt: '0908123888',
      cccd: '079183002288',
      ngay_sinh: '20/08/1983',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Thạc sĩ Điều dưỡng / Giảng viên mô phỏng',
      gioi_tinh: 'Nữ',
      diem_pretest: 9.0,
      diem_posttest: 9.5,
      diem_thuc_hanh: 10.0,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'HT-2026-CCPV-002',
    },
  ],

  'HT-2026-CORTICOID': [
    {
      ho_ten: 'Châu Thị Kiều Chinh',
      email: 'chinhctk.ttmpls@pnt.edu.vn',
      sdt: '0937123999',
      cccd: '079190003377',
      ngay_sinh: '05/12/1990',
      don_vi_cong_tac: 'Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch',
      chuc_danh: 'Cán bộ Hành chính - Đào tạo',
      gioi_tinh: 'Nữ',
      diem_pretest: 8.5,
      diem_posttest: 9.5,
      diem_thuc_hanh: 9.5,
      ket_qua: 'DAT',
      so_chung_chi_cme: 'HT-2026-CORT-001',
    },
  ],
};

/**
 * Hàm nạp và chuẩn hóa dữ liệu CME thô vào DataStore
 */
export function importAllCmeRawData(
  store: DataStore,
  actorEmail: string = 'cecics@pnt.edu.vn'
): {
  coursesCount: number;
  studentsCount: number;
  registrationsCount: number;
  assessmentsCount: number;
  attendanceCount: number;
} {
  // 1. Đồng bộ 19 khóa học thực tế vào CmeCourses
  for (const c of realCmeCourses) {
    const existing = store.getAll().CmeCourses.find((x) => x.course_id === c.course_id);
    if (existing) {
      store.update('CmeCourses', existing.course_id, c as any);
    } else {
      store.append('CmeCourses', c as any);
    }
  }

  let studentsCount = 0;
  let registrationsCount = 0;
  let assessmentsCount = 0;
  let attendanceCount = 0;

  // 2. Duyệt qua từng khóa học và từng danh sách học viên
  for (const [courseId, rawStudents] of Object.entries(RAW_CME_DATASETS)) {
    const course = store.getAll().CmeCourses.find((c) => c.course_id === courseId);
    const courseDate = course?.ngay_khai_giang || '2025-01-01';

    for (const raw of rawStudents) {
      const { cleanName } = cleanAcademicTitle(raw.ho_ten);
      const cleanPhone = normalizePhoneNumber(raw.sdt || '');
      const cleanDob = normalizeDateString(raw.ngay_sinh || '');
      const cleanEmail = String(raw.email || '').trim().toLowerCase();
      const cleanCccd = String(raw.cccd || '').trim();

      // So khớp học viên bằng Smart 4-Tier Cascading Match
      let existingStudent = findStudentInSnapshot(store.getAll(), {
        cccd: cleanCccd,
        email: cleanEmail,
        sdt: cleanPhone,
        ho_ten: cleanName,
        ngay_sinh: cleanDob,
      });

      let studentId: string;

      if (existingStudent) {
        studentId = existingStudent.student_id;
        // Tự động làm giàu dữ liệu (Data Enrichment) cho hồ sơ gốc đã có
        store.update('CmeStudents', studentId, {
          ho_ten: cleanName || existingStudent.ho_ten,
          cccd: cleanCccd || existingStudent.cccd,
          ngay_sinh: cleanDob || existingStudent.ngay_sinh,
          email: cleanEmail || existingStudent.email,
          sdt: cleanPhone || existingStudent.sdt,
          don_vi_cong_tac: raw.don_vi_cong_tac || existingStudent.don_vi_cong_tac,
          chuc_danh: raw.chuc_danh || existingStudent.chuc_danh,
          gioi_tinh: raw.gioi_tinh || existingStudent.gioi_tinh,
          dia_chi: raw.dia_chi || existingStudent.dia_chi,
          so_cchn: raw.so_cchn || existingStudent.so_cchn,
          cap_nhat_luc: courseDate,
        });
      } else {
        studentId = cleanCccd && cleanCccd.length >= 9
          ? `STU-${cleanCccd}`
          : cleanPhone && cleanPhone.length >= 10
            ? `STU-${cleanPhone}`
            : `STU-GEN-${Math.floor(100000 + Math.random() * 900000)}`;

        const newStudent: CmeStudentRecord = {
          student_id: studentId,
          cccd: cleanCccd,
          ngay_sinh: cleanDob,
          ho_ten: cleanName,
          gioi_tinh: raw.gioi_tinh || 'Nam',
          don_vi_cong_tac: raw.don_vi_cong_tac || 'Cơ sở Y tế TP.HCM',
          chuc_danh: raw.chuc_danh || 'Bác sĩ',
          email: cleanEmail,
          sdt: cleanPhone,
          dia_chi: raw.dia_chi || 'TP. Hồ Chí Minh',
          so_cchn: raw.so_cchn || '',
          anh_bang_cap_url: '',
          ngay_tao: courseDate,
          cap_nhat_luc: courseDate,
        };

        store.append('CmeStudents', newStudent);
        studentsCount++;
      }

      // 3. Đăng ký khóa học (CmeRegistrations)
      const regId = `REG-${courseId}-${studentId}`;
      const regStatus = raw.trang_thai_dang_ky || (course?.trang_thai === 'OPEN' ? 'DANG_KY' : 'HOAN_THANH');
      const isCompleted = regStatus === 'HOAN_THANH';

      const existingReg = store.getAll().CmeRegistrations.find((r) => r.reg_id === regId);
      const regRecord: CmeRegistrationRecord = {
        reg_id: regId,
        course_id: courseId,
        student_id: studentId,
        ngay_dang_ky: raw.ngay_dang_ky || courseDate,
        trang_thai: regStatus,
        so_tien: raw.so_tien ?? (course?.hoc_phi || 0),
        ma_giao_dich: `TX-${courseId}-${Math.floor(10000 + Math.random() * 90000)}`,
        minh_chung_ck_url: '',
        ngay_chuyen_khoan: courseDate,
        xac_nhan_boi: actorEmail,
        xac_nhan_luc: `${courseDate} 08:30:00`,
        ly_do_tu_choi: '',
        so_chung_chi_cme: isCompleted ? (raw.so_chung_chi_cme || `CME-${courseDate.slice(0, 4)}-${courseId.replace('CME-', '')}-${Math.floor(100 + Math.random() * 900)}`) : '',
        ngay_cap_chung_chi: isCompleted ? courseDate : '',
      };

      if (existingReg) {
        store.update('CmeRegistrations', regId, regRecord);
      } else {
        store.append('CmeRegistrations', regRecord);
        registrationsCount++;
      }

      // 4. Lượng giá & Đánh giá (CmeAssessments) - Chỉ có khi hoàn thành
      if (isCompleted) {
        const asmId = `ASM-${courseId}-${studentId}`;
        const existingAsm = store.getAll().CmeAssessments.find((a) => a.asm_id === asmId);
        const asmRecord: CmeAssessmentRecord = {
          asm_id: asmId,
          course_id: courseId,
          student_id: studentId,
          diem_pretest: raw.diem_pretest ?? 7.0,
          diem_posttest: raw.diem_posttest ?? 9.0,
          diem_thuc_hanh: raw.diem_thuc_hanh ?? 9.0,
          ket_qua: raw.ket_qua || 'DAT',
          xep_loai: (raw.diem_posttest ?? 9.0) >= 9.0 ? 'XUAT_SAC' : (raw.diem_posttest ?? 9.0) >= 8.0 ? 'GIOI' : 'DAT',
          nhan_xet: raw.nhan_xet || 'Hoàn thành tốt các trạm thực hành mô phỏng kỹ năng lâm sàng.',
          ngay_danh_gia: courseDate,
          nguoi_danh_gia: course?.giang_vien_chu_nhiem || actorEmail,
        };

        if (existingAsm) {
          store.update('CmeAssessments', asmId, asmRecord);
        } else {
          store.append('CmeAssessments', asmRecord);
          assessmentsCount++;
        }

        // 5. Điểm danh (CmeAttendance)
        const attId = `ATT-${courseId}-${studentId}-1`;
        const existingAtt = store.getAll().CmeAttendance.find((att) => att.att_id === attId);
        const attRecord: CmeAttendanceRecord = {
          att_id: attId,
          course_id: courseId,
          student_id: studentId,
          buoi_so: 1,
          ngay: courseDate,
          ca_hoc: '08:00 - 17:00',
          co_mat: true,
          ghi_chu: 'Tham dự đủ 100% thời lượng',
          nguoi_diem_danh: actorEmail,
          luc: `${courseDate} 08:00:00`,
        };
        if (existingAtt) {
          store.update('CmeAttendance', attId, attRecord);
        } else {
          store.append('CmeAttendance', attRecord);
          attendanceCount++;
        }
      }
    }
  }

  return {
    coursesCount: realCmeCourses.length,
    studentsCount: store.getAll().CmeStudents.length,
    registrationsCount: store.getAll().CmeRegistrations.length,
    assessmentsCount: store.getAll().CmeAssessments.length,
    attendanceCount: store.getAll().CmeAttendance.length,
  };
}

/**
 * Bộ nhớ tạm in-memory tương thích DataStore phục vụ import & export
 */
export class SimpleMemoryDataStore implements DataStore {
  db: DatabaseSnapshot;
  constructor(initialDb: DatabaseSnapshot) {
    this.db = JSON.parse(JSON.stringify(initialDb));
    if (!this.db.CmeCourses) this.db.CmeCourses = [];
    if (!this.db.CmeStudents) this.db.CmeStudents = [];
    if (!this.db.CmeRegistrations) this.db.CmeRegistrations = [];
    if (!this.db.CmeAttendance) this.db.CmeAttendance = [];
    if (!this.db.CmeAssessments) this.db.CmeAssessments = [];
  }
  getAll(): DatabaseSnapshot {
    return this.db;
  }
  append<T extends keyof DatabaseSnapshot>(table: T, record: any): void {
    if (!this.db[table]) this.db[table] = [] as any;
    (this.db[table] as any[]).push(record);
  }
  update<T extends keyof DatabaseSnapshot>(table: T, id: string, patch: any): any {
    const list = this.db[table] as any[];
    const idKey = table === 'CmeCourses' ? 'course_id' : table === 'CmeStudents' ? 'student_id' : table === 'CmeRegistrations' ? 'reg_id' : table === 'CmeAssessments' ? 'asm_id' : table === 'CmeAttendance' ? 'att_id' : 'id';
    const idx = list.findIndex((x) => x[idKey] === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...patch };
      return list[idx];
    }
    return patch;
  }
  removeByPredicate<T extends keyof DatabaseSnapshot>(table: T, predicate: (rec: any) => boolean): void {
    const list = this.db[table] as any[];
    this.db[table] = list.filter((x) => !predicate(x)) as any;
  }
}

/**
 * Tự động chạy khi gọi trực tiếp từ CLI
 */
export async function main() {
  console.log('🚀 Bắt đầu quá trình đọc & chuẩn hóa dữ liệu CME thực tế tại CECICS...');

  const dbPath = path.join(process.cwd(), '.data', 'db.json');
  let baseDb: DatabaseSnapshot;

  if (fs.existsSync(dbPath)) {
    try {
      baseDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    } catch {
      baseDb = {} as any;
    }
  } else {
    baseDb = {} as any;
  }

  const store = new SimpleMemoryDataStore(baseDb);
  const result = importAllCmeRawData(store, 'cecics@pnt.edu.vn');

  console.log('✅ Hoàn tất chuẩn hóa danh sách học viên CME:');
  console.log(`   - Tổng số khóa học/hội thảo: ${result.coursesCount}`);
  console.log(`   - Tổng số học viên duy nhất (De-duplicated): ${result.studentsCount}`);
  console.log(`   - Tổng số lượt đăng ký (Registrations): ${result.registrationsCount}`);
  console.log(`   - Tổng số phiếu lượng giá (Assessments): ${result.assessmentsCount}`);
  console.log(`   - Tổng số lượt điểm danh (Attendance): ${result.attendanceCount}`);

  // Lưu vào .data/db.json
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.writeFileSync(dbPath, JSON.stringify(store.getAll(), null, 2), 'utf8');
  console.log(`💾 Đã đồng bộ kết quả vào cơ sở dữ liệu nội bộ: ${dbPath}`);

  // Xuất file tổng hợp JSON vào data/cme_raw_normalized.json
  const exportPath = path.join(process.cwd(), 'data', 'cme_raw_normalized.json');
  const exportPayload = {
    metadata: {
      generated_at: new Date().toISOString(),
      generator: 'scripts/import_all_cme_raw.ts',
      courses_count: result.coursesCount,
      unique_students_count: result.studentsCount,
      registrations_count: result.registrationsCount,
      assessments_count: result.assessmentsCount,
    },
    students: store.getAll().CmeStudents,
    registrations: store.getAll().CmeRegistrations,
    assessments: store.getAll().CmeAssessments,
  };
  fs.writeFileSync(exportPath, JSON.stringify(exportPayload, null, 2), 'utf8');
  console.log(`📄 Đã xuất file tổng hợp chuẩn hóa: ${exportPath}`);

  // Kiểm tra nhanh tra cứu Transcript cho 4 học viên trọng điểm
  const sampleChecks = [
    { name: 'BS. Lý Minh Kiệt', query: '0903123456' },
    { name: 'BS. Hà Việt Hùng', query: '079085002233' },
    { name: 'BS. Nguyễn Thị Khả Ái', query: 'khaai.nguyen@rhm.org.vn' },
    { name: 'BS. Trần Quỳnh Như Ngọc', query: '0933998877' },
    { name: 'BSCKII. Trịnh Trung Tiến (CECICS)', query: 'bstien@pnt.edu.vn' },
  ];

  console.log('\n🔍 Kiểm tra đối soát Transcript:');
  for (const item of sampleChecks) {
    const transcript = lookupStudentLearningTranscript(store.getAll(), { query: item.query });
    console.log(`   [${item.name}]: Tìm thấy=${transcript.found}, Số khóa=${transcript.total_courses_enrolled}, Số tiết CME=${transcript.total_cme_hours_accumulated}, Huy hiệu CECICS=${transcript.la_nhan_su_cecics}`);
  }
}

if (require.main === module || (typeof process !== 'undefined' && process.argv[1]?.includes('import_all_cme_raw'))) {
  main().catch(console.error);
}
