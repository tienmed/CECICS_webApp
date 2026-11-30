import { describe, it, expect } from 'vitest';
import { buildCleanDb } from '../src/lib/mock-seed';
import type { DataStore } from '../src/core/mutations';
import {
  findStudentInSnapshot,
  lookupStudentLearningTranscript,
  registerCmeCourseAction,
  importLegacyCmeData,
  normalizeVietnameseName,
  normalizePhoneNumber,
  normalizeDateString,
} from '../src/core/cme';
import type { Rec, TableName } from '../src/core/schema';
import type { DatabaseSnapshot, CmeCourseRecord, CmeStudentRecord, CmeRegistrationRecord } from '../src/core/types';

class MemoryDataStore implements DataStore {
  db: DatabaseSnapshot;
  constructor(seed: DatabaseSnapshot) {
    this.db = JSON.parse(JSON.stringify(seed));
  }
  getAll(): DatabaseSnapshot {
    return this.db;
  }
  append<T extends TableName>(table: T, record: Rec<T>): void {
    (this.db[table] as unknown[]).push(record);
  }
  update<T extends TableName>(table: T, id: string, patch: Partial<Rec<T>>): Rec<T> {
    const arr = this.db[table] as Array<Record<string, unknown>>;
    const idField =
      table === 'Users'
        ? 'user_id'
        : table === 'CmeCourses'
          ? 'course_id'
          : table === 'CmeStudents'
            ? 'student_id'
            : table === 'CmeRegistrations'
              ? 'reg_id'
              : table === 'CmeAttendance'
                ? 'att_id'
                : table === 'CmeAssessments'
                  ? 'asm_id'
                  : table === 'CmeSurveys'
                    ? 'survey_id'
                    : table === 'CmeSettlements'
                      ? 'settlement_id'
                      : 'id';
    const idx = arr.findIndex((x) => x[idField] === id);
    if (idx === -1) throw new Error(`Not found ${id} in ${table}`);
    arr[idx] = { ...arr[idx], ...patch };
    return arr[idx] as Rec<T>;
  }
  removeByPredicate<T extends TableName>(table: T, predicate: (rec: Rec<T>) => boolean): void {
    const arr = this.db[table] as Array<Rec<T>>;
    this.db[table] = arr.filter((x) => !predicate(x)) as any;
  }
}

describe('CME Student History, Identity Resolution & Credit Accumulation', () => {
  function createTestStore(): MemoryDataStore {
    const baseDb = buildCleanDb();
    // Khởi tạo các khóa học mẫu cho kiểm thử
    baseDb.CmeCourses = [
      {
        course_id: 'CME-CPR-01',
        ma_khoa: 'CPR-01',
        ten_khoa: 'Hồi sinh tim phổi cơ bản (BLS/CPR) Khóa 1',
        doi_tuong: 'Bác sĩ, Điều dưỡng',
        so_tiet_cme: 16,
        hoc_phi: 2500000,
        chi_tieu: 30,
        ngay_khai_giang: '2025-01-15',
        ngay_be_giang: '2025-01-16',
        han_dang_ky: '2025-01-10',
        campus_id: 'HH',
        phong_hoc_mac_dinh: 'P.701',
        giang_vien_chu_nhiem: 'BS. Trịnh Trung Tiến',
        noi_dung_tom_tat: 'Kỹ năng ép tim ngoài lồng ngực và thông khí',
        thoi_khoa_bieu_json: '[]',
        ngan_hang_cau_hoi_pretest_json: '[]',
        ngan_hang_cau_hoi_posttest_json: '[]',
        trang_thai: 'COMPLETED',
        ngay_tao: '2025-01-01',
        tao_boi: 'cecics@pnt.edu.vn',
      },
      {
        course_id: 'CME-SPV-01',
        ma_khoa: 'SPV-01',
        ten_khoa: 'Xử trí ngộ độc thuốc tê và sốc phản vệ',
        doi_tuong: 'Bác sĩ Gây mê hồi sức, Cấp cứu',
        so_tiet_cme: 8,
        hoc_phi: 2000000,
        chi_tieu: 25,
        ngay_khai_giang: '2025-03-20',
        ngay_be_giang: '2025-03-20',
        han_dang_ky: '2025-03-15',
        campus_id: 'HH',
        phong_hoc_mac_dinh: 'P.802',
        giang_vien_chu_nhiem: 'BS. Bùi Phan Quỳnh Phương',
        noi_dung_tom_tat: 'Phác đồ Lipid rescue và Adrenaline',
        thoi_khoa_bieu_json: '[]',
        ngan_hang_cau_hoi_pretest_json: '[]',
        ngan_hang_cau_hoi_posttest_json: '[]',
        trang_thai: 'COMPLETED',
        ngay_tao: '2025-02-01',
        tao_boi: 'cecics@pnt.edu.vn',
      },
      {
        course_id: 'CME-COPD-01',
        ma_khoa: 'COPD-01',
        ten_khoa: 'Quản lý và điều trị bệnh phổi tắc nghẽn mạn tính',
        doi_tuong: 'Bác sĩ Hô hấp, Đa khoa',
        so_tiet_cme: 12,
        hoc_phi: 2200000,
        chi_tieu: 30,
        ngay_khai_giang: '2025-05-10',
        ngay_be_giang: '2025-05-11',
        han_dang_ky: '2025-05-05',
        campus_id: 'HH',
        phong_hoc_mac_dinh: 'P.702',
        giang_vien_chu_nhiem: 'TS. Đặng Trần Ngọc Thanh',
        noi_dung_tom_tat: 'Chẩn đoán chức năng hô hấp và dùng bình xịt',
        thoi_khoa_bieu_json: '[]',
        ngan_hang_cau_hoi_pretest_json: '[]',
        ngan_hang_cau_hoi_posttest_json: '[]',
        trang_thai: 'COMPLETED',
        ngay_tao: '2025-04-01',
        tao_boi: 'cecics@pnt.edu.vn',
      },
      {
        course_id: 'CME-HEN-01',
        ma_khoa: 'HEN-01',
        ten_khoa: 'Kiểm soát Hen phế quản trẻ em trong thực hành lâm sàng',
        doi_tuong: 'Bác sĩ Nhi khoa',
        so_tiet_cme: 8,
        hoc_phi: 1800000,
        chi_tieu: 35,
        ngay_khai_giang: '2025-07-05',
        ngay_be_giang: '2025-07-05',
        han_dang_ky: '2025-06-30',
        campus_id: 'HH',
        phong_hoc_mac_dinh: 'P.703',
        giang_vien_chu_nhiem: 'BS. Nguyễn Minh Luân',
        noi_dung_tom_tat: 'Cơn hen cấp và kiểm soát dài hạn',
        thoi_khoa_bieu_json: '[]',
        ngan_hang_cau_hoi_pretest_json: '[]',
        ngan_hang_cau_hoi_posttest_json: '[]',
        trang_thai: 'COMPLETED',
        ngay_tao: '2025-06-01',
        tao_boi: 'cecics@pnt.edu.vn',
      },
    ];
    baseDb.CmeStudents = [];
    baseDb.CmeRegistrations = [];
    baseDb.CmeAttendance = [];
    baseDb.CmeAssessments = [];
    return new MemoryDataStore(baseDb);
  }

  describe('1. Cross-course Identity Resolution (Không bị nhân bản CmeStudents)', () => {
    it('Đối soát và khử trùng lặp cho 4 bác sĩ: Lý Minh Kiệt, Hà Việt Hùng, Nguyễn Thị Khả Ái, Trần Quỳnh Như Ngọc', () => {
      const store = createTestStore();

      // Đăng ký đợt 1: 4 bác sĩ đăng ký Khóa 1 (CME-CPR-01)
      const batch1 = [
        {
          course_id: 'CME-CPR-01',
          student: {
            ho_ten: 'Bác sĩ Lý Minh Kiệt',
            ngay_sinh: '12/05/1988',
            don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
            email: 'lyminhkiet@choray.vn',
            sdt: '0912345678',
          },
        },
        {
          course_id: 'CME-CPR-01',
          student: {
            ho_ten: 'Hà Việt Hùng',
            ngay_sinh: '20/10/1992',
            don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
            email: 'viethung.ha@umc.edu.vn',
            sdt: '0908123456',
          },
        },
        {
          course_id: 'CME-CPR-01',
          student: {
            ho_ten: 'Nguyễn Thị Khả Ái',
            ngay_sinh: '15/03/1995',
            don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
            email: 'khaai.nguyen@nhidong1.org.vn',
            sdt: '0987654321',
          },
        },
        {
          course_id: 'CME-CPR-01',
          student: {
            ho_ten: 'Trần Quỳnh Như Ngọc',
            ngay_sinh: '28/07/1990',
            don_vi_cong_tac: 'Bệnh viện Từ Dũ',
            email: 'nhungoc.tq@tudu.vn',
            sdt: '0934567890',
          },
        },
      ];

      for (const item of batch1) {
        registerCmeCourseAction(store, item);
      }

      const dbAfterBatch1 = store.getAll();
      expect(dbAfterBatch1.CmeStudents.length).toBe(4);
      expect(dbAfterBatch1.CmeRegistrations.length).toBe(4);

      // Lưu lại student_id ban đầu
      const kietId = dbAfterBatch1.CmeStudents.find((s) => s.ho_ten.includes('Kiệt'))?.student_id;
      const hungId = dbAfterBatch1.CmeStudents.find((s) => s.ho_ten.includes('Hùng'))?.student_id;
      const aiId = dbAfterBatch1.CmeStudents.find((s) => s.ho_ten.includes('Khả Ái'))?.student_id;
      const ngocId = dbAfterBatch1.CmeStudents.find((s) => s.ho_ten.includes('Như Ngọc'))?.student_id;

      expect(kietId).toBeDefined();
      expect(hungId).toBeDefined();
      expect(aiId).toBeDefined();
      expect(ngocId).toBeDefined();

      // Đăng ký đợt 2: 4 bác sĩ tiếp tục đăng ký khóa thứ hai với các biến thể định dạng (tên không có tiền tố, ngày sinh ISO/gạch chéo)
      const batch2 = [
        // Bác sĩ Lý Minh Kiệt đăng ký tiếp Khóa SPV-01 (tên không còn chữ "Bác sĩ", ngày sinh dạng YYYY-MM-DD)
        {
          course_id: 'CME-SPV-01',
          student: {
            ho_ten: 'Lý Minh Kiệt',
            ngay_sinh: '1988-05-12',
            don_vi_cong_tac: 'Bệnh viện Chợ Rẫy - Khoa Cấp cứu',
            email: 'lyminhkiet@choray.vn',
            sdt: '0912345678',
          },
        },
        // Hà Việt Hùng đăng ký tiếp Khóa COPD-01
        {
          course_id: 'CME-COPD-01',
          student: {
            ho_ten: 'Hà Việt Hùng',
            ngay_sinh: '20-10-1992',
            don_vi_cong_tac: 'Bệnh viện Đại học Y Dược TP.HCM',
            email: 'viethung.ha@umc.edu.vn',
            sdt: '0908123456',
          },
        },
        // Nguyễn Thị Khả Ái đăng ký tiếp Khóa HEN-01
        {
          course_id: 'CME-HEN-01',
          student: {
            ho_ten: 'BS. Nguyễn Thị Khả Ái',
            ngay_sinh: '1995-03-15',
            don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
            email: 'khaai.nguyen@nhidong1.org.vn',
            sdt: '0987654321',
          },
        },
        // Trần Quỳnh Như Ngọc đăng ký tiếp Khóa SPV-01
        {
          course_id: 'CME-SPV-01',
          student: {
            ho_ten: 'Trần Quỳnh Như Ngọc',
            ngay_sinh: '28/07/1990',
            don_vi_cong_tac: 'Bệnh viện Từ Dũ',
            email: 'nhungoc.tq@tudu.vn',
            sdt: '0934567890',
          },
        },
      ];

      for (const item of batch2) {
        registerCmeCourseAction(store, item);
      }

      const dbAfterBatch2 = store.getAll();

      // RÀNG BUỘC CỐT LÕI: Số lượng bản ghi CmeStudents KHÔNG ĐƯỢC TĂNG (vẫn là 4 bản ghi duy nhất)
      expect(dbAfterBatch2.CmeStudents.length).toBe(4);
      // Số lượng bản ghi đăng ký tăng thành 8 (mỗi bác sĩ có 2 lượt đăng ký)
      expect(dbAfterBatch2.CmeRegistrations.length).toBe(8);

      // RÀNG BUỘC: student_id của từng người giữ nguyên không bị tạo mới
      const kietAfter = dbAfterBatch2.CmeStudents.find((s) => s.ho_ten.includes('Kiệt'));
      const hungAfter = dbAfterBatch2.CmeStudents.find((s) => s.ho_ten.includes('Hùng'));
      const aiAfter = dbAfterBatch2.CmeStudents.find((s) => s.ho_ten.includes('Khả Ái'));
      const ngocAfter = dbAfterBatch2.CmeStudents.find((s) => s.ho_ten.includes('Như Ngọc'));

      expect(kietAfter?.student_id).toBe(kietId);
      expect(hungAfter?.student_id).toBe(hungId);
      expect(aiAfter?.student_id).toBe(aiId);
      expect(ngocAfter?.student_id).toBe(ngocId);
    });

    it('Tái đối soát chính xác qua Legacy CME Import không nhân bản học viên', () => {
      const store = createTestStore();

      // Thêm trước hồ sơ gốc qua đăng ký trực tuyến
      registerCmeCourseAction(store, {
        course_id: 'CME-CPR-01',
        student: {
          ho_ten: 'Lý Minh Kiệt',
          ngay_sinh: '12/05/1988',
          don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
          sdt: '0912345678',
          email: 'lyminhkiet@choray.vn',
        },
      });

      expect(store.getAll().CmeStudents.length).toBe(1);

      // Sau đó nạp dữ liệu cũ từ Excel qua importLegacyCmeData cho cùng bác sĩ Lý Minh Kiệt
      importLegacyCmeData(store, {
        students: [
          {
            ho_ten: 'BS. Lý Minh Kiệt',
            ngay_sinh: '1988-05-12',
            don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
            email: 'lyminhkiet@choray.vn',
            sdt: '0912345678',
            chuc_danh: 'Bác sĩ điều trị',
          },
        ],
        registrations: [
          {
            reg_id: 'REG-LEGACY-01',
            course_id: 'CME-SPV-01',
            student_id: store.getAll().CmeStudents[0].student_id,
            trang_thai: 'HOAN_THANH',
            so_chung_chi_cme: 'CME-2025-SPV-008',
          },
        ],
      });

      const db = store.getAll();
      expect(db.CmeStudents.length).toBe(1);
      expect(db.CmeStudents[0].chuc_danh).toBe('Bác sĩ điều trị');
    });
  });

  describe('2. Cumulative CME Credits (Tính lũy kế số tiết CME)', () => {
    it('Tổng số tiết CME lũy kế tăng chính xác tương ứng với các khóa học đã hoàn thành', () => {
      const store = createTestStore();

      // Bác sĩ Lý Minh Kiệt tham gia 2 khóa:
      // Khóa 1: CME-CPR-01 (16 tiết CME)
      const reg1 = registerCmeCourseAction(store, {
        course_id: 'CME-CPR-01',
        student: {
          ho_ten: 'Lý Minh Kiệt',
          ngay_sinh: '12/05/1988',
          don_vi_cong_tac: 'Bệnh viện Chợ Rẫy',
          email: 'lyminhkiet@choray.vn',
          sdt: '0912345678',
        },
      });

      // Ban đầu đăng ký, chưa hoàn thành: tổng tiết hoàn thành = 0
      let transcript = lookupStudentLearningTranscript(store.getAll(), { query: '0912345678' });
      expect(transcript.found).toBe(true);
      expect(transcript.total_courses_enrolled).toBe(1);
      expect(transcript.total_courses_completed).toBe(0);
      expect(transcript.total_cme_hours_accumulated).toBe(0);

      // Cập nhật hoàn thành Khóa 1 (cấp chứng chỉ CME)
      store.update('CmeRegistrations', reg1.registration.reg_id, {
        trang_thai: 'HOAN_THANH',
        so_chung_chi_cme: 'CME-2025-CPR-001',
        ngay_cap_chung_chi: '2025-01-16',
      });

      transcript = lookupStudentLearningTranscript(store.getAll(), { query: '0912345678' });
      expect(transcript.total_courses_completed).toBe(1);
      expect(transcript.total_cme_hours_accumulated).toBe(16); // 16 tiết từ CPR

      // Bác sĩ Lý Minh Kiệt tiếp tục đăng ký và hoàn thành Khóa 2: CME-SPV-01 (8 tiết CME)
      const reg2 = registerCmeCourseAction(store, {
        course_id: 'CME-SPV-01',
        student: {
          ho_ten: 'Lý Minh Kiệt',
          ngay_sinh: '12/05/1988',
          email: 'lyminhkiet@choray.vn',
          sdt: '0912345678',
        },
      });

      // Khi vừa đăng ký khóa 2: enrolled = 2, completed = 1, hours = 16
      transcript = lookupStudentLearningTranscript(store.getAll(), { query: '0912345678' });
      expect(transcript.total_courses_enrolled).toBe(2);
      expect(transcript.total_courses_completed).toBe(1);
      expect(transcript.total_cme_hours_accumulated).toBe(16);

      // Hoàn thành Khóa 2 qua lượng giá đạt (Assessment DAT)
      store.append('CmeAssessments', {
        asm_id: 'ASM-SPV-001',
        course_id: 'CME-SPV-01',
        student_id: reg2.student.student_id,
        diem_pretest: 6.0,
        diem_posttest: 9.0,
        diem_thuc_hanh: 9.5,
        ket_qua: 'DAT',
        xep_loai: 'XUAT_SAC',
        nhan_xet: 'Thực hành thuần thục',
        ngay_danh_gia: '2025-03-20',
        nguoi_danh_gia: 'BS. Bùi Phan Quỳnh Phương',
      });

      // Lũy kế sau 2 khóa hoàn thành: 16 + 8 = 24 tiết CME
      transcript = lookupStudentLearningTranscript(store.getAll(), { query: '0912345678' });
      expect(transcript.total_courses_completed).toBe(2);
      expect(transcript.total_cme_hours_accumulated).toBe(24);
      expect(transcript.historyRegistrations.length).toBe(2);

      // Bác sĩ Lý Minh Kiệt tiếp tục hoàn thành Khóa 3: CME-COPD-01 (12 tiết CME)
      const reg3 = registerCmeCourseAction(store, {
        course_id: 'CME-COPD-01',
        student: {
          ho_ten: 'Lý Minh Kiệt',
          ngay_sinh: '12/05/1988',
          email: 'lyminhkiet@choray.vn',
          sdt: '0912345678',
        },
      });

      store.update('CmeRegistrations', reg3.registration.reg_id, {
        trang_thai: 'HOAN_THANH',
        so_chung_chi_cme: 'CME-2025-COPD-005',
      });

      // Tổng lũy kế sau 3 khóa: 16 + 8 + 12 = 36 tiết CME
      transcript = lookupStudentLearningTranscript(store.getAll(), { query: 'lyminhkiet@choray.vn' });
      expect(transcript.total_courses_enrolled).toBe(3);
      expect(transcript.total_courses_completed).toBe(3);
      expect(transcript.total_cme_hours_accumulated).toBe(36);
    });

    it('Tính đúng số tiết khi một khóa hoàn thành và một khóa không đạt', () => {
      const store = createTestStore();

      // Bác sĩ Hà Việt Hùng đăng ký 2 khóa:
      // Khóa 1 (COPD - 12 tiết) -> Hoàn thành
      const reg1 = registerCmeCourseAction(store, {
        course_id: 'CME-COPD-01',
        student: {
          ho_ten: 'Hà Việt Hùng',
          ngay_sinh: '20/10/1992',
          sdt: '0908123456',
          email: 'viethung.ha@umc.edu.vn',
        },
      });
      store.update('CmeRegistrations', reg1.registration.reg_id, {
        trang_thai: 'HOAN_THANH',
        so_chung_chi_cme: 'CME-2025-COPD-009',
      });

      // Khóa 2 (HEN - 8 tiết) -> Lượng giá KHONG_DAT, trạng thái DANG_KY
      const reg2 = registerCmeCourseAction(store, {
        course_id: 'CME-HEN-01',
        student: {
          ho_ten: 'Hà Việt Hùng',
          ngay_sinh: '20/10/1992',
          sdt: '0908123456',
          email: 'viethung.ha@umc.edu.vn',
        },
      });
      store.append('CmeAssessments', {
        asm_id: 'ASM-HEN-002',
        course_id: 'CME-HEN-01',
        student_id: reg2.student.student_id,
        diem_pretest: 3.0,
        diem_posttest: 4.5,
        diem_thuc_hanh: 5.0,
        ket_qua: 'KHONG_DAT',
        xep_loai: 'CHUA_DAT',
        nhan_xet: 'Chưa đạt bài thi lý thuyết',
        ngay_danh_gia: '2025-07-05',
        nguoi_danh_gia: 'BS. Nguyễn Minh Luân',
      });

      const transcript = lookupStudentLearningTranscript(store.getAll(), { query: '0908123456' });
      expect(transcript.total_courses_enrolled).toBe(2);
      expect(transcript.total_courses_completed).toBe(1);
      expect(transcript.total_cme_hours_accumulated).toBe(12); // Chỉ cộng 12 tiết của khóa đạt
    });
  });

  describe('3. Data Enrichment (Tự động làm giàu dữ liệu hồ sơ gốc)', () => {
    it('Khóa đầu chỉ có Tên + Ngày sinh + Bệnh viện; khóa sau bổ sung SĐT và Email -> hồ sơ gốc tự động hoàn thiện', () => {
      const store = createTestStore();

      // Đăng ký Khóa 1: Bác sĩ Trần Quỳnh Như Ngọc chỉ có thông tin cơ bản:
      // Tên, Ngày sinh, Đơn vị công tác (chưa có SĐT và Email)
      const reg1 = registerCmeCourseAction(store, {
        course_id: 'CME-CPR-01',
        student: {
          ho_ten: 'Trần Quỳnh Như Ngọc',
          ngay_sinh: '28/07/1990',
          don_vi_cong_tac: 'Bệnh viện Từ Dũ',
          gioi_tinh: 'Nữ',
        },
      });

      // Kiểm tra hồ sơ sau khóa 1
      const studentAfterCourse1 = store.getAll().CmeStudents.find((s) => s.student_id === reg1.student.student_id);
      expect(studentAfterCourse1).toBeDefined();
      expect(studentAfterCourse1?.ho_ten).toBe('Trần Quỳnh Như Ngọc');
      expect(studentAfterCourse1?.don_vi_cong_tac).toBe('Bệnh viện Từ Dũ');
      expect(studentAfterCourse1?.sdt).toBe('');
      expect(studentAfterCourse1?.email).toBe('');

      // Tra cứu lúc này qua Tên + Ngày sinh tìm thấy hồ sơ
      let transcript = lookupStudentLearningTranscript(store.getAll(), {
        query: 'Trần Quỳnh Như Ngọc',
        dob: '28/07/1990',
      });
      expect(transcript.found).toBe(true);
      expect(transcript.student?.don_vi_cong_tac).toBe('Bệnh viện Từ Dũ');
      expect(transcript.student?.email).toBe('');

      // Đăng ký Khóa 2: Bác sĩ đăng ký khóa tiếp theo, lần này cung cấp thêm SĐT và Email
      // Hệ thống nhận diện qua Họ tên + Ngày sinh và TỰ ĐỘNG LÀM GIÀU (Enrichment)
      const reg2 = registerCmeCourseAction(store, {
        course_id: 'CME-SPV-01',
        student: {
          ho_ten: 'BS. Trần Quỳnh Như Ngọc',
          ngay_sinh: '1990-07-28',
          sdt: '0934567890',
          email: 'nhungoc.tq@tudu.vn',
          chuc_danh: 'Bác sĩ Sản phụ khoa',
        },
      });

      // RÀNG BUỘC: Hồ sơ gốc CmeStudents vẫn là 1 người duy nhất, không tạo mới
      expect(store.getAll().CmeStudents.length).toBe(1);
      expect(reg2.student.student_id).toBe(reg1.student.student_id);

      // RÀNG BUỘC: Hồ sơ gốc được làm giàu đầy đủ SĐT + Email + Chức danh, đồng thời GIỮ NGUYÊN Bệnh viện từ khóa đầu
      const enrichedStudent = store.getAll().CmeStudents[0];
      expect(enrichedStudent.don_vi_cong_tac).toBe('Bệnh viện Từ Dũ'); // Giữ nguyên từ khóa 1
      expect(enrichedStudent.sdt).toBe('0934567890'); // Được bổ sung từ khóa 2
      expect(enrichedStudent.email).toBe('nhungoc.tq@tudu.vn'); // Được bổ sung từ khóa 2
      expect(enrichedStudent.chuc_danh).toBe('Bác sĩ Sản phụ khoa'); // Được bổ sung từ khóa 2

      // Giờ đây có thể tra cứu bằng SĐT hoặc Email mới bổ sung, và nhận được ĐẦY ĐỦ lịch sử của cả 2 khóa!
      const lookupByPhone = lookupStudentLearningTranscript(store.getAll(), { query: '0934567890' });
      expect(lookupByPhone.found).toBe(true);
      expect(lookupByPhone.student?.ho_ten).toContain('Trần Quỳnh Như Ngọc');
      expect(lookupByPhone.total_courses_enrolled).toBe(2);
      expect(lookupByPhone.historyRegistrations.map((r) => r.course_id)).toEqual(['CME-CPR-01', 'CME-SPV-01']);

      const lookupByEmail = lookupStudentLearningTranscript(store.getAll(), { query: 'nhungoc.tq@tudu.vn' });
      expect(lookupByEmail.found).toBe(true);
      expect(lookupByEmail.total_courses_enrolled).toBe(2);
    });

    it('Làm giàu dữ liệu số CCCD và Số CCHN khi học viên bổ sung ở khóa thứ 3', () => {
      const store = createTestStore();

      // Bác sĩ Nguyễn Thị Khả Ái:
      // Khóa 1: Chỉ có Tên + Ngày sinh + Bệnh viện
      registerCmeCourseAction(store, {
        course_id: 'CME-HEN-01',
        student: {
          ho_ten: 'Nguyễn Thị Khả Ái',
          ngay_sinh: '15/03/1995',
          don_vi_cong_tac: 'Bệnh viện Nhi Đồng 1',
        },
      });

      // Khóa 2: Bổ sung SĐT + Email
      registerCmeCourseAction(store, {
        course_id: 'CME-CPR-01',
        student: {
          ho_ten: 'Nguyễn Thị Khả Ái',
          ngay_sinh: '15/03/1995',
          sdt: '0987654321',
          email: 'khaai.nguyen@nhidong1.org.vn',
        },
      });

      // Khóa 3: Bổ sung CCCD + Số CCHN + Ảnh bằng cấp
      registerCmeCourseAction(store, {
        course_id: 'CME-SPV-01',
        student: {
          ho_ten: 'Nguyễn Thị Khả Ái',
          ngay_sinh: '1995-03-15',
          cccd: '079195006789',
          so_cchn: '045678/HCM-CCHN',
          anh_bang_cap_url: 'https://cecics.pnt.edu.vn/uploads/bang/khaai.jpg',
        },
      });

      // Hồ sơ vẫn là 1 người duy nhất
      expect(store.getAll().CmeStudents.length).toBe(1);

      const student = store.getAll().CmeStudents[0];
      expect(student.don_vi_cong_tac).toBe('Bệnh viện Nhi Đồng 1'); // Từ khóa 1
      expect(student.sdt).toBe('0987654321'); // Từ khóa 2
      expect(student.email).toBe('khaai.nguyen@nhidong1.org.vn'); // Từ khóa 2
      expect(student.cccd).toBe('079195006789'); // Từ khóa 3
      expect(student.so_cchn).toBe('045678/HCM-CCHN'); // Từ khóa 3

      // Tra cứu bằng CCCD
      const lookupByCccd = lookupStudentLearningTranscript(store.getAll(), { query: '079195006789' });
      expect(lookupByCccd.found).toBe(true);
      expect(lookupByCccd.total_courses_enrolled).toBe(3);
    });
  });

  describe('4. Độ bền bỉ chuẩn hóa (Robust Normalization)', () => {
    it('Chuẩn hóa họ tên tiếng Việt và loại bỏ tiền tố chức danh', () => {
      expect(normalizeVietnameseName('Bác sĩ Lý Minh Kiệt')).toBe('ly minh kiet');
      expect(normalizeVietnameseName('BS. Lý Minh Kiệt')).toBe('ly minh kiet');
      expect(normalizeVietnameseName('BS Lý Minh Kiệt')).toBe('ly minh kiet');
      expect(normalizeVietnameseName('ThS.BS. Nguyễn Thị Khả Ái')).toBe('nguyen thi kha ai');
      expect(normalizeVietnameseName('Lý Minh Kiệt')).toBe('ly minh kiet');
      expect(normalizeVietnameseName('  hà  việt  hùng  ')).toBe('ha viet hung');
    });

    it('Chuẩn hóa ngày sinh từ các định dạng khác nhau', () => {
      expect(normalizeDateString('12/05/1988')).toBe('1988-05-12');
      expect(normalizeDateString('12-05-1988')).toBe('1988-05-12');
      expect(normalizeDateString('1988-05-12')).toBe('1988-05-12');
      expect(normalizeDateString('5/3/1995')).toBe('1995-03-05');
    });

    it('Chuẩn hóa số điện thoại di động Việt Nam', () => {
      expect(normalizePhoneNumber('0912345678')).toBe('0912345678');
      expect(normalizePhoneNumber('84912345678')).toBe('0912345678');
      expect(normalizePhoneNumber('0912 345 678')).toBe('0912345678');
      expect(normalizePhoneNumber('+84 912.345.678')).toBe('0912345678');
    });
  });
});
