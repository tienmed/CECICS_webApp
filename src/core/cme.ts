import type { DatabaseSnapshot, CmeCourseRecord, CmeStudentRecord, CmeRegistrationRecord, CmeAttendanceRecord, CmeAssessmentRecord, CmeSurveyRecord, CmeSettlementRecord } from './types';
import type { DataStore } from './mutations';
import { DomainError } from './mutations';
import { nowVnIso } from './time';
import { isCecicsInternalStaff } from './cecics-staff';

/**
 * Chuẩn hóa họ tên tiếng Việt (bỏ dấu, chuyển chữ thường, loại bỏ khoảng trắng thừa)
 * để phục vụ so sánh đối soát chính xác giữa các danh sách học viên khác nhau.
 */
export function normalizeVietnameseName(name: string): string {
  const norm = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

  return norm
    .replace(/^(bac si|bs\.|bs|ths\.bs\.|ths\.bs|ts\.bs\.|ts\.bs|ths|ts|pgs\.ts\.|pgs|gs\.ts\.|gs|cn\.|cn|ds\.|ds|duoc si|dieu duong)\s+/i, '')
    .replace(/^(bs|ths|ts|pgs|gs)\./i, '')
    .trim();
}

/**
 * Chuẩn hóa số điện thoại di động Việt Nam về định dạng 10 chữ số (0xxxxxxxxx).
 */
export function normalizePhoneNumber(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  if (digits.length === 9 && !digits.startsWith('0')) {
    return '0' + digits;
  }
  return digits;
}

/**
 * Chuẩn hóa chuỗi ngày tháng năm sinh sang dạng YYYY-MM-DD.
 * Hỗ trợ các định dạng: DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, D/M/YYYY.
 */
export function normalizeDateString(dateStr: string): string {
  if (!dateStr) return '';
  const clean = String(dateStr).trim().replace(/[\.\/]/g, '-');
  const parts = clean.split('-');
  if (parts.length === 3) {
    // Trường hợp DD-MM-YYYY
    if (parts[0].length <= 2 && parts[2].length === 4) {
      const day = parts[0].padStart(2, '0');
      const month = parts[1].padStart(2, '0');
      const year = parts[2];
      return `${year}-${month}-${day}`;
    }
    // Trường hợp YYYY-MM-DD
    if (parts[0].length === 4) {
      const year = parts[0];
      const month = parts[1].padStart(2, '0');
      const day = parts[2].padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }
  return clean;
}

/**
 * Tìm kiếm học viên trong cơ sở dữ liệu theo Quy tắc Thác Nước 4 Cấp (4-Tier Cascading Match):
 * Cấp 1: Số CCCD/CMND (nếu có, tối thiểu 9 số)
 * Cấp 2: Email (chuẩn hóa lowercase)
 * Cấp 3: Số điện thoại (chuẩn hóa 10 số)
 * Cấp 4: Họ tên không dấu + Ngày tháng năm sinh (chuẩn hóa YYYY-MM-DD)
 */
export function findStudentInSnapshot(
  db: DatabaseSnapshot,
  candidate: {
    cccd?: string;
    email?: string;
    sdt?: string;
    ho_ten?: string;
    ngay_sinh?: string;
  }
): CmeStudentRecord | null {
  const students = db.CmeStudents || [];
  const cleanCccd = String(candidate.cccd || '').trim();
  const cleanEmail = String(candidate.email || '').trim().toLowerCase();
  const cleanPhone = normalizePhoneNumber(candidate.sdt || '');
  const normName = candidate.ho_ten ? normalizeVietnameseName(candidate.ho_ten) : '';
  const normDob = candidate.ngay_sinh ? normalizeDateString(candidate.ngay_sinh) : '';

  // 1. Cấp 1: So khớp theo CCCD
  if (cleanCccd && cleanCccd.length >= 9) {
    const byCccd = students.find((s) => String(s.cccd || '').trim() === cleanCccd);
    if (byCccd) {
      if (normDob) {
        const sDob = normalizeDateString(byCccd.ngay_sinh);
        if (sDob === normDob) return byCccd;
        return null;
      }
      return byCccd;
    }
  }

  // 2. Cấp 2: So khớp theo Email (hợp lệ)
  if (cleanEmail && cleanEmail.includes('@')) {
    const byEmail = students.find((s) => String(s.email || '').trim().toLowerCase() === cleanEmail);
    if (byEmail) return byEmail;
  }

  // 3. Cấp 3: So khớp theo Số điện thoại chuẩn hóa
  if (cleanPhone && cleanPhone.length >= 10) {
    const byPhone = students.find((s) => normalizePhoneNumber(s.sdt) === cleanPhone);
    if (byPhone) return byPhone;
  }

  // 4. Cấp 4: So khớp theo Cặp (Họ tên + Ngày sinh)
  if (normName && normDob) {
    const byNameDob = students.find((s) => {
      const sName = normalizeVietnameseName(s.ho_ten);
      const sDob = normalizeDateString(s.ngay_sinh);
      return sName === normName && sDob === normDob;
    });
    if (byNameDob) return byNameDob;
  }

  return null;
}

/**
 * Cấu trúc Transcript lịch sử học tập & giờ CME tích lũy của học viên
 */
export interface StudentLearningTranscript {
  found: boolean;
  student: CmeStudentRecord | null;
  la_nhan_su_cecics: boolean;
  total_courses_enrolled: number;
  total_courses_completed: number;
  total_cme_hours_accumulated: number;
  historyRegistrations: Array<
    CmeRegistrationRecord & {
      course_name?: string;
      so_tiet_cme?: number;
      ngay_khai_giang?: string;
      ngay_be_giang?: string;
      giang_vien_chu_nhiem?: string;
      assessment?: CmeAssessmentRecord | null;
      attendance_summary?: {
        total_sessions: number;
        attended_sessions: number;
      };
    }
  >;
}

/**
 * Tra cứu Sổ tay Lịch sử Học tập Học viên (Student Learning Transcript).
 * Hỗ trợ tra cứu bằng: CCCD, Số điện thoại, Email, hoặc Họ tên + Ngày sinh.
 */
export function lookupStudentLearningTranscript(
  db: DatabaseSnapshot,
  params: {
    query: string;
    dob?: string;
  }
): StudentLearningTranscript {
  const rawQuery = String(params.query || '').trim();
  const rawDob = String(params.dob || '').trim();

  if (!rawQuery) {
    return {
      found: false,
      student: null,
      la_nhan_su_cecics: false,
      total_courses_enrolled: 0,
      total_courses_completed: 0,
      total_cme_hours_accumulated: 0,
      historyRegistrations: [],
    };
  }

  // Phân tích loại query (Email, SĐT, CCCD số, hoặc Tên)
  let student: CmeStudentRecord | null = null;
  if (rawQuery.includes('@')) {
    student = findStudentInSnapshot(db, { email: rawQuery });
  } else if (/^\d{9,12}$/.test(rawQuery)) {
    // Có thể là CCCD hoặc SĐT
    student = findStudentInSnapshot(db, { cccd: rawQuery }) || findStudentInSnapshot(db, { sdt: rawQuery });
    if (student && rawDob) {
      const sDob = normalizeDateString(student.ngay_sinh);
      const qDob = normalizeDateString(rawDob);
      if (sDob && qDob && sDob !== qDob) {
        student = null;
      }
    }
  } else {
    // Tra cứu theo tên + ngày sinh
    student = findStudentInSnapshot(db, { ho_ten: rawQuery, ngay_sinh: rawDob });
  }

  // Dự phòng tìm kiếm mờ theo CCCD + Dob nếu chưa thấy
  if (!student && rawDob) {
    student = findStudentInSnapshot(db, { cccd: rawQuery, ngay_sinh: rawDob });
  }

  if (!student) {
    return {
      found: false,
      student: null,
      la_nhan_su_cecics: false,
      total_courses_enrolled: 0,
      total_courses_completed: 0,
      total_cme_hours_accumulated: 0,
      historyRegistrations: [],
    };
  }

  const courseMap = new Map((db.CmeCourses || []).map((c) => [c.course_id, c]));
  const assessmentMap = new Map((db.CmeAssessments || []).map((a) => [`${a.course_id}_${a.student_id}`, a]));
  const attendances = db.CmeAttendance || [];

  const rawRegs = (db.CmeRegistrations || []).filter((r) => r.student_id === student?.student_id);

  let totalCompleted = 0;
  let totalHours = 0;

  const history = rawRegs.map((r) => {
    const course = courseMap.get(r.course_id);
    const asm = assessmentMap.get(`${r.course_id}_${student?.student_id}`) || null;
    const courseAtt = attendances.filter((att) => att.course_id === r.course_id && att.student_id === student?.student_id);
    const attendedCount = courseAtt.filter((att) => att.co_mat).length;

    const isCompleted = r.trang_thai === 'HOAN_THANH' || !!r.so_chung_chi_cme || asm?.ket_qua === 'DAT';
    if (isCompleted) {
      totalCompleted++;
      totalHours += course?.so_tiet_cme || 0;
    }

    return {
      ...r,
      course_name: course?.ten_khoa || r.course_id,
      so_tiet_cme: course?.so_tiet_cme || 0,
      ngay_khai_giang: course?.ngay_khai_giang || '',
      ngay_be_giang: course?.ngay_be_giang || '',
      giang_vien_chu_nhiem: course?.giang_vien_chu_nhiem || '',
      assessment: asm,
      attendance_summary: courseAtt.length > 0 ? {
        total_sessions: courseAtt.length,
        attended_sessions: attendedCount,
      } : undefined,
    };
  });

  const isStaff = isCecicsInternalStaff(student.email);

  return {
    found: true,
    student,
    la_nhan_su_cecics: isStaff,
    total_courses_enrolled: rawRegs.length,
    total_courses_completed: totalCompleted,
    total_cme_hours_accumulated: totalHours,
    historyRegistrations: history,
  };
}

/**
 * Tra cứu hồ sơ học viên cũ dựa trên CCCD và Ngày sinh (giữ nguyên tương thích ngược).
 */
export function lookupStudentByCccdAndDob(
  db: DatabaseSnapshot,
  cccd: string,
  dob: string
): { student: CmeStudentRecord | null; historyRegistrations: (CmeRegistrationRecord & { course_name?: string })[] } {
  const transcript = lookupStudentLearningTranscript(db, { query: cccd, dob });
  return {
    student: transcript.student,
    historyRegistrations: transcript.historyRegistrations,
  };
}

/**
 * Đăng ký khóa học CME (tạo mới học viên hoặc cập nhật hồ sơ cũ, tạo bản ghi đăng ký).
 */
export function registerCmeCourseAction(
  store: DataStore,
  payload: {
    course_id: string;
    student: {
      cccd?: string;
      ngay_sinh?: string;
      ho_ten: string;
      gioi_tinh?: string;
      don_vi_cong_tac?: string;
      chuc_danh?: string;
      email?: string;
      sdt?: string;
      dia_chi?: string;
      so_cchn?: string;
      anh_bang_cap_url?: string;
    };
    payment?: {
      ma_giao_dich?: string;
      minh_chung_ck_url?: string;
      so_tien?: number;
    };
  },
  now: Date = new Date()
): { student: CmeStudentRecord; registration: CmeRegistrationRecord } {
  const db = store.getAll();
  const course = db.CmeCourses.find((c) => c.course_id === payload.course_id);
  if (!course) {
    throw new DomainError('COURSE_NOT_FOUND', 'Khóa học CME không tồn tại.');
  }

  const nowIso = nowVnIso(now);
  const cleanCccd = String(payload.student.cccd || '').trim();
  const cleanDob = String(payload.student.ngay_sinh || '').trim();

  // 1. Kiểm tra hoặc cập nhật thông tin học viên bằng Smart Cascading Match
  let student = findStudentInSnapshot(db, {
    cccd: cleanCccd,
    email: payload.student.email,
    sdt: payload.student.sdt,
    ho_ten: payload.student.ho_ten,
    ngay_sinh: cleanDob,
  });

  if (student) {
    student = store.update('CmeStudents', student.student_id, {
      ho_ten: payload.student.ho_ten || student.ho_ten,
      cccd: cleanCccd || student.cccd,
      ngay_sinh: cleanDob || student.ngay_sinh,
      gioi_tinh: payload.student.gioi_tinh || student.gioi_tinh,
      don_vi_cong_tac: payload.student.don_vi_cong_tac || student.don_vi_cong_tac,
      chuc_danh: payload.student.chuc_danh || student.chuc_danh,
      email: payload.student.email || student.email,
      sdt: payload.student.sdt || student.sdt,
      dia_chi: payload.student.dia_chi || student.dia_chi,
      so_cchn: payload.student.so_cchn || student.so_cchn,
      anh_bang_cap_url: payload.student.anh_bang_cap_url || student.anh_bang_cap_url,
      cap_nhat_luc: nowIso,
    });
  } else {
    const studentId = cleanCccd && cleanCccd.length >= 9
      ? `STU-${cleanCccd}`
      : payload.student.sdt
        ? `STU-${normalizePhoneNumber(payload.student.sdt)}`
        : `STU-GEN-${Math.floor(100000 + Math.random() * 900000)}`;

    const newStudent: CmeStudentRecord = {
      student_id: studentId,
      cccd: cleanCccd,
      ngay_sinh: cleanDob,
      ho_ten: payload.student.ho_ten,
      gioi_tinh: payload.student.gioi_tinh || '',
      don_vi_cong_tac: payload.student.don_vi_cong_tac || '',
      chuc_danh: payload.student.chuc_danh || '',
      email: payload.student.email || '',
      sdt: payload.student.sdt || '',
      dia_chi: payload.student.dia_chi || '',
      so_cchn: payload.student.so_cchn || '',
      anh_bang_cap_url: payload.student.anh_bang_cap_url || '',
      ngay_tao: nowIso.slice(0, 10),
      cap_nhat_luc: nowIso,
    };
    store.append('CmeStudents', newStudent);
    student = newStudent;
  }

  // 2. Kiểm tra xem đã đăng ký khóa này chưa
  const existingReg = db.CmeRegistrations.find(
    (r) => r.course_id === course.course_id && r.student_id === student.student_id
  );

  const payment = payload.payment || {};
  const hasTrans = !!payment.ma_giao_dich || !!payment.minh_chung_ck_url;

  if (existingReg) {
    const updatedReg = store.update('CmeRegistrations', existingReg.reg_id, {
      trang_thai: hasTrans ? 'DA_CHUYEN_KHOAN' : existingReg.trang_thai,
      so_tien: payment.so_tien || existingReg.so_tien || course.hoc_phi,
      ma_giao_dich: payment.ma_giao_dich || existingReg.ma_giao_dich,
      minh_chung_ck_url: payment.minh_chung_ck_url || existingReg.minh_chung_ck_url,
      ngay_chuyen_khoan: hasTrans ? nowIso.slice(0, 10) : existingReg.ngay_chuyen_khoan,
    });
    return { student, registration: updatedReg };
  }

  // 3. Tạo bản ghi đăng ký mới
  const regId = `REG-${course.course_id.replace(/^CME-/, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
  const newReg: CmeRegistrationRecord = {
    reg_id: regId,
    course_id: course.course_id,
    student_id: student.student_id,
    ngay_dang_ky: nowIso.slice(0, 10),
    trang_thai: hasTrans ? 'DA_CHUYEN_KHOAN' : 'DANG_KY',
    so_tien: payment.so_tien || course.hoc_phi,
    ma_giao_dich: payment.ma_giao_dich || '',
    minh_chung_ck_url: payment.minh_chung_ck_url || '',
    ngay_chuyen_khoan: hasTrans ? nowIso.slice(0, 10) : '',
    xac_nhan_boi: '',
    xac_nhan_luc: '',
    ly_do_tu_choi: '',
    so_chung_chi_cme: '',
    ngay_cap_chung_chi: '',
  };
  store.append('CmeRegistrations', newReg);

  return { student, registration: newReg };
}

/**
 * Nhập dữ liệu các khóa CME cũ (Legacy CME Data Import)
 * Cho phép nạp hàng loạt khóa học, học viên, kết quả đào tạo và chứng chỉ đã cấp trước đây.
 */
export function importLegacyCmeData(
  store: DataStore,
  data: {
    courses?: Partial<CmeCourseRecord>[];
    students?: Partial<CmeStudentRecord>[];
    registrations?: Partial<CmeRegistrationRecord>[];
    assessments?: Partial<CmeAssessmentRecord>[];
  },
  actorEmail: string = 'system'
): { importedCourses: number; importedStudents: number; importedRegistrations: number; importedAssessments: number } {
  const db = store.getAll();
  let countCourses = 0;
  let countStudents = 0;
  let countRegs = 0;
  let countAsms = 0;

  // 1. Import Courses
  if (data.courses && Array.isArray(data.courses)) {
    for (const c of data.courses) {
      if (!c.course_id || !c.ten_khoa) continue;
      const exist = db.CmeCourses.find((x) => x.course_id === c.course_id);
      if (exist) {
        store.update('CmeCourses', exist.course_id, c);
      } else {
        const newC: CmeCourseRecord = {
          course_id: c.course_id,
          ma_khoa: c.ma_khoa || c.course_id,
          ten_khoa: c.ten_khoa,
          doi_tuong: c.doi_tuong || 'Y bác sĩ, nhân viên y tế',
          so_tiet_cme: c.so_tiet_cme || 16,
          hoc_phi: c.hoc_phi || 0,
          chi_tieu: c.chi_tieu || 30,
          ngay_khai_giang: c.ngay_khai_giang || '',
          ngay_be_giang: c.ngay_be_giang || '',
          han_dang_ky: c.han_dang_ky || '',
          campus_id: c.campus_id || 'HH',
          phong_hoc_mac_dinh: c.phong_hoc_mac_dinh || '',
          giang_vien_chu_nhiem: c.giang_vien_chu_nhiem || '',
          noi_dung_tom_tat: c.noi_dung_tom_tat || '',
          thoi_khoa_bieu_json: c.thoi_khoa_bieu_json || '[]',
          ngan_hang_cau_hoi_pretest_json: c.ngan_hang_cau_hoi_pretest_json || '[]',
          ngan_hang_cau_hoi_posttest_json: c.ngan_hang_cau_hoi_posttest_json || '[]',
          trang_thai: c.trang_thai || 'COMPLETED',
          ngay_tao: c.ngay_tao || '2025-01-01',
          tao_boi: c.tao_boi || actorEmail,
        };
        store.append('CmeCourses', newC);
      }
      countCourses++;
    }
  }

  // 2. Import Students với Smart Cascading Match & De-duplication
  if (data.students && Array.isArray(data.students)) {
    for (const s of data.students) {
      if (!s.cccd && !s.ho_ten) continue;
      const exist = findStudentInSnapshot(store.getAll(), {
        cccd: s.cccd,
        email: s.email,
        sdt: s.sdt,
        ho_ten: s.ho_ten,
        ngay_sinh: s.ngay_sinh,
      });

      if (exist) {
        store.update('CmeStudents', exist.student_id, {
          ...s,
          ho_ten: s.ho_ten || exist.ho_ten,
          cccd: s.cccd || exist.cccd,
          ngay_sinh: s.ngay_sinh || exist.ngay_sinh,
          don_vi_cong_tac: s.don_vi_cong_tac || exist.don_vi_cong_tac,
          chuc_danh: s.chuc_danh || exist.chuc_danh,
          email: s.email || exist.email,
          sdt: s.sdt || exist.sdt,
          cap_nhat_luc: nowVnIso(),
        });
      } else {
        const studentId = s.student_id || (s.cccd && s.cccd.trim().length >= 9
          ? `STU-${s.cccd.trim()}`
          : s.sdt
            ? `STU-${normalizePhoneNumber(s.sdt)}`
            : `STU-GEN-${Math.floor(100000 + Math.random() * 900000)}`);
        const newS: CmeStudentRecord = {
          student_id: studentId,
          cccd: s.cccd || '',
          ngay_sinh: s.ngay_sinh || '',
          ho_ten: s.ho_ten || '',
          gioi_tinh: s.gioi_tinh || '',
          don_vi_cong_tac: s.don_vi_cong_tac || '',
          chuc_danh: s.chuc_danh || '',
          email: s.email || '',
          sdt: s.sdt || '',
          dia_chi: s.dia_chi || '',
          so_cchn: s.so_cchn || '',
          anh_bang_cap_url: s.anh_bang_cap_url || '',
          ngay_tao: s.ngay_tao || '2025-01-01',
          cap_nhat_luc: s.cap_nhat_luc || '2025-01-01',
        };
        store.append('CmeStudents', newS);
      }
      countStudents++;
    }
  }

  // 3. Import Registrations
  if (data.registrations && Array.isArray(data.registrations)) {
    for (const r of data.registrations) {
      if (!r.reg_id || !r.course_id || !r.student_id) continue;
      const exist = db.CmeRegistrations.find((x) => x.reg_id === r.reg_id);
      if (exist) {
        store.update('CmeRegistrations', exist.reg_id, r);
      } else {
        const newR: CmeRegistrationRecord = {
          reg_id: r.reg_id,
          course_id: r.course_id,
          student_id: r.student_id,
          ngay_dang_ky: r.ngay_dang_ky || '',
          trang_thai: r.trang_thai || 'HOAN_THANH',
          so_tien: r.so_tien || 0,
          ma_giao_dich: r.ma_giao_dich || '',
          minh_chung_ck_url: r.minh_chung_ck_url || '',
          ngay_chuyen_khoan: r.ngay_chuyen_khoan || '',
          xac_nhan_boi: r.xac_nhan_boi || actorEmail,
          xac_nhan_luc: r.xac_nhan_luc || '',
          ly_do_tu_choi: r.ly_do_tu_choi || '',
          so_chung_chi_cme: r.so_chung_chi_cme || '',
          ngay_cap_chung_chi: r.ngay_cap_chung_chi || '',
        };
        store.append('CmeRegistrations', newR);
      }
      countRegs++;
    }
  }

  // 4. Import Assessments
  if (data.assessments && Array.isArray(data.assessments)) {
    for (const a of data.assessments) {
      if (!a.asm_id || !a.course_id || !a.student_id) continue;
      const exist = db.CmeAssessments.find((x) => x.asm_id === a.asm_id);
      if (exist) {
        store.update('CmeAssessments', exist.asm_id, a);
      } else {
        const newA: CmeAssessmentRecord = {
          asm_id: a.asm_id,
          course_id: a.course_id,
          student_id: a.student_id,
          diem_pretest: a.diem_pretest ?? 0,
          diem_posttest: a.diem_posttest ?? 0,
          diem_thuc_hanh: a.diem_thuc_hanh ?? 0,
          ket_qua: a.ket_qua || 'DAT',
          xep_loai: a.xep_loai || 'DAT',
          nhan_xet: a.nhan_xet || '',
          ngay_danh_gia: a.ngay_danh_gia || '',
          nguoi_danh_gia: a.nguoi_danh_gia || actorEmail,
        };
        store.append('CmeAssessments', newA);
      }
      countAsms++;
    }
  }

  return {
    importedCourses: countCourses,
    importedStudents: countStudents,
    importedRegistrations: countRegs,
    importedAssessments: countAsms,
  };
}
