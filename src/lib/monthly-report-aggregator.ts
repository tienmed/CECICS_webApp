import { parseRoomIds } from '@/core/conflict';
import type { EofficeProposalThread } from '@/core/eoffice-types';
import {
  formatMonthKeyLabel,
  type MonthlyAdminMetrics,
  type MonthlyReportNarrativeSuggestion,
  type MonthlyReportSectionKey,
} from '@/core/monthly-report-types';
import { activeSimSessions, resolveSessionRoom } from '@/core/sim-sessions';
import { parseTimeToMinutes, todayVnYmd } from '@/core/time';
import type {
  CmeCourseRecord,
  DatabaseSnapshot,
  MeetingMinutesRecord,
  MeetingTaskRecord,
  SessionRecord,
} from '@/core/types';
import { readEofficeProposals } from '@/lib/eoffice-storage';
import { getStoredMeetingMinutes, getStoredMeetingTasks } from '@/lib/meeting-storage';
import { getSnapshot } from '@/lib/repository';
import { getResearchProjects, type ResearchProject } from '@/lib/research-projects';

export interface MonthlyReportDataSources {
  snapshot: Partial<DatabaseSnapshot>;
  eofficeProposals: EofficeProposalThread[];
  meetingMinutes: MeetingMinutesRecord[];
  meetingTasks: MeetingTaskRecord[];
  researchProjects: ResearchProject[];
  referenceDateYmd?: string;
}

const APPROVED_SIM_STATUSES = new Set([
  'Đã duyệt',
  'Đã phê duyệt',
  'Đã chốt giữ nguyên',
  'Nhắc xác nhận T-7',
]);

const PENDING_SIM_STATUSES = new Set([
  'Chờ rà soát',
  'Cần xét đặc biệt',
  'Cần rà soát điều chỉnh',
]);

const EXCLUDED_CME_REG_STATUSES = new Set(['Đã hủy', 'Từ chối', 'Hủy']);

type ProgramKey = 'y_chinh_quy' | 'cu_nhan' | 'sau_dai_hoc' | 'lop_bo_mon' | 'cme' | 'khac';

const PROGRAM_META: Array<{ key: ProgramKey; label: string }> = [
  { key: 'y_chinh_quy', label: 'Y chính quy' },
  { key: 'cu_nhan', label: 'Cử nhân' },
  { key: 'sau_dai_hoc', label: 'Sau đại học' },
  { key: 'lop_bo_mon', label: 'Các lớp Bộ môn (Mô phỏng)' },
  { key: 'cme', label: 'Đào tạo liên tục (CME)' },
  { key: 'khac', label: 'Khác' },
];

const EXTERNAL_LOCATION_RE =
  /(ngoài trung tâm|ngoài tt|giảng đường|bệnh viện|bv\s|hội trường ngoài|cơ sở khác|trực tuyến|online)/i;

const NCKH_KEYWORD_RE =
  /(nckh|nghiên cứu|hội nghị|đề tài|sáng kiến|vame|imsh|sesam|aspih|aspe|cvi|cvr|bài báo|công bố|khoa học)/i;

function formatYmdToVn(raw?: string | null): string {
  const ymd = extractYmd(raw);
  if (!ymd) return String(raw || '').trim() || '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function classifySessionLocation(
  s: SessionRecord,
  roomIds: Set<string>
): 'Tại Trung tâm' | 'Nơi khác' {
  const rids = parseRoomIds(s.room_id);
  const note = String(s.ghi_chu || '').trim();
  const hasExternalNote = EXTERNAL_LOCATION_RE.test(note);

  if (rids.some((rid) => roomIds.has(rid))) {
    return 'Tại Trung tâm';
  }
  if (rids.length > 0 && String(s.campus_id || '').trim() && !hasExternalNote) {
    return 'Tại Trung tâm';
  }
  return 'Nơi khác';
}

function classifySessionProgram(s: SessionRecord): { key: ProgramKey; label: string } {
  const he = String(s.he || '').trim().toUpperCase();
  const text = `${s.lop || ''} ${s.hoc_phan || ''}`.trim();

  if (he === 'CME' || /\bcme\b/i.test(text) || /đào tạo liên tục/i.test(text)) {
    return { key: 'cme', label: 'Đào tạo liên tục (CME)' };
  }
  if (
    he === 'SĐH' ||
    /\b(ck1|ck2|cki|ckii|ths|bsnt|ncs)\b/i.test(text) ||
    /(chuyên khoa|thạc sĩ|nội trú|sau đại học)/i.test(text)
  ) {
    return { key: 'sau_dai_hoc', label: 'Sau đại học' };
  }
  if (
    /\b(dd\d+|ktyh|phcn|ytcc)\b/i.test(text) ||
    /(cử nhân|điều dưỡng|xét nghiệm|phục hồi chức năng|hộ sinh|khúc xạ|dinh dưỡng|y tế công cộng|kỹ thuật y học)/i.test(
      text
    )
  ) {
    return { key: 'cu_nhan', label: 'Cử nhân' };
  }
  if (
    he === 'ĐH' ||
    /\b(y\d+|rhm|yhct)\b/i.test(text) ||
    /(y khoa|bác sĩ|răng hàm mặt|dược|y học cổ truyền|y chính quy)/i.test(text)
  ) {
    return { key: 'y_chinh_quy', label: 'Y chính quy' };
  }
  return { key: 'khac', label: 'Khác' };
}

function parseCmeScheduleInMonth(
  course: CmeCourseRecord,
  monthKey: string
): { sessions: number; hoursRaw: number } {
  const raw = String(course.thoi_khoa_bieu_json || '').trim();
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        let sessions = 0;
        let hoursRaw = 0;
        for (const item of arr as Array<Record<string, unknown>>) {
          if (!isDateInMonth(String(item.ngay || ''), monthKey)) continue;
          sessions += 1;
          const gioBd = String(item.gio_bd || '').trim();
          const gioKt = String(item.gio_kt || '').trim();
          if (gioBd && gioKt) {
            hoursRaw += sessionDurationHoursRaw(gioBd, gioKt);
          } else {
            const ca = String(item.ca || '').trim();
            const m = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(ca);
            if (m) {
              hoursRaw += sessionDurationHoursRaw(m[1], m[2]);
            }
          }
        }
        if (sessions > 0) {
          return { sessions, hoursRaw };
        }
      }
    } catch {
      // Fallback bên dưới
    }
  }
  const fallbackHours = Number(course.so_tiet_cme) || 0;
  return { sessions: 1, hoursRaw: fallbackHours > 0 ? fallbackHours * 0.75 : 0 };
}

/**
 * Chuẩn hóa chuỗi ngày (YYYY-MM-DD, ISO timestamp UTC/offset, dd/mm/yyyy) sang YYYY-MM-DD theo GMT+7.
 */
export function extractYmd(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // ISO timestamp có phần giờ (VD: 2026-12-02T17:00:00.000Z hoặc +07:00)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const vn = new Date(d.getTime() + 7 * 3600_000);
      const y = vn.getUTCFullYear();
      const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
      const day = String(vn.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
  }

  // YYYY-MM-DD (có thể kèm giờ phía sau bằng dấu cách)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(s);
  if (iso) {
    const y = iso[1];
    const m = iso[2].padStart(2, '0');
    const d = iso[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // dd/mm/yyyy (có thể kèm giờ phía sau)
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(s);
  if (vn) {
    const d = vn[1].padStart(2, '0');
    const m = vn[2].padStart(2, '0');
    const y = vn[3];
    return `${y}-${m}-${d}`;
  }

  return null;
}

export function isDateInMonth(raw: string | undefined | null, monthKey: string): boolean {
  const ymd = extractYmd(raw);
  if (!ymd) return false;
  return ymd.startsWith(`${monthKey}-`);
}

function getMonthBounds(monthKey: string): { start: string; end: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return { start: `${monthKey}-01`, end: `${monthKey}-31` };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${m[1]}-${m[2]}-01`,
    end: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

function sessionDurationHoursRaw(gioBd?: string, gioKt?: string): number {
  const a = parseTimeToMinutes(gioBd || '');
  const b = parseTimeToMinutes(gioKt || '');
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0;
  return (b - a) / 60;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isConfirmedCmeRegistration(trangThai?: string, xacNhanLuc?: string): boolean {
  if (xacNhanLuc && String(xacNhanLuc).trim()) return true;
  const st = String(trangThai || '').trim().toLowerCase();
  if (!st) return false;
  if (st.includes('hủy') || st.includes('từ chối') || st.includes('chờ')) return false;
  return (
    st.includes('xác nhận') ||
    st.includes('duyệt') ||
    st.includes('đóng') ||
    st.includes('thanh toán') ||
    st.includes('hoàn thành') ||
    st.includes('cấp')
  );
}

/**
 * Hàm thuần tổng hợp toàn bộ số liệu 4 khối của Trung tâm CECICS trong tháng `monthKey` (YYYY-MM).
 */
export function aggregateMonthlyAdminMetrics(
  monthKey: string,
  sources: MonthlyReportDataSources
): MonthlyAdminMetrics {
  const snapshot = sources.snapshot || {};
  const refTodayYmd = sources.referenceDateYmd || todayVnYmd();
  const monthBounds = getMonthBounds(monthKey);

  // ======================== 1. KHỐI HÀNH CHÍNH ========================
  const eofficeInMonth = (sources.eofficeProposals || []).filter((p) => {
    if (isDateInMonth(p.created_at, monthKey)) return true;
    if (isDateInMonth(p.last_event_at, monthKey)) return true;
    return (p.events || []).some((ev) => isDateInMonth(ev.timestamp_iso, monthKey));
  });

  let eofficeCompleted = 0;
  let eofficeTracking = 0;
  const tagCounts = new Map<string, number>();

  for (const p of eofficeInMonth) {
    if (p.status === 'Đã hoàn tất') {
      eofficeCompleted++;
    } else {
      eofficeTracking++;
    }
    const tags = p.tags && p.tags.length > 0 ? p.tags : ['Hành chính khác'];
    for (const rawTag of tags) {
      const clean = String(rawTag || '').trim() || 'Hành chính khác';
      tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    }
  }

  const eofficeByTag = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi'));

  const eofficeHighlights = eofficeInMonth.slice(0, 8).map((p) => ({
    doc_number: p.doc_number || '',
    subject: p.subject || '',
    status: p.status || 'Đang theo dõi',
    initiator_name: p.initiator_name || '',
  }));

  const meetingsInMonth = (sources.meetingMinutes || []).filter((m) =>
    isDateInMonth(m.ngay_hop || m.tao_luc, monthKey)
  );
  const meetingIdsInMonth = new Set(meetingsInMonth.map((m) => m.meeting_id));

  const tasksInMonth = (sources.meetingTasks || []).filter((t) => {
    if (t.meeting_id && meetingIdsInMonth.has(t.meeting_id)) return true;
    if (isDateInMonth(t.deadline, monthKey)) return true;
    if (isDateInMonth(t.tao_luc, monthKey)) return true;
    return false;
  });

  let tasksDone = 0;
  let tasksInProgress = 0;
  let tasksPending = 0;
  let tasksOverdue = 0;

  for (const t of tasksInMonth) {
    const st = String(t.trang_thai || '').trim();
    if (st === 'Hoàn thành') {
      tasksDone++;
    } else if (st === 'Đang làm') {
      tasksInProgress++;
    } else {
      tasksPending++;
    }

    if (st !== 'Hoàn thành') {
      const dlYmd = extractYmd(t.deadline);
      if (dlYmd && dlYmd < refTodayYmd) {
        tasksOverdue++;
      }
    }
  }

  // Doanh thu CME & 3% chi phí quản lý gián tiếp
  const coursesById = new Map((snapshot.CmeCourses || []).map((c) => [c.course_id, c]));
  const settlementsInMonth = (snapshot.CmeSettlements || []).filter((s) => {
    if (isDateInMonth(s.ngay_duyet, monthKey) || isDateInMonth(s.ngay_lap, monthKey)) {
      return true;
    }
    const course = coursesById.get(s.course_id);
    if (course && (isDateInMonth(course.ngay_khai_giang, monthKey) || isDateInMonth(course.ngay_be_giang, monthKey))) {
      return true;
    }
    return false;
  });

  let cmeTotalRevenueVnd = settlementsInMonth.reduce(
    (sum, s) => sum + (Number(s.tong_thu_hoc_phi) || 0),
    0
  );

  if (cmeTotalRevenueVnd <= 0) {
    const confirmedRegsInMonth = (snapshot.CmeRegistrations || []).filter((r) => {
      const dt = r.ngay_chuyen_khoan || r.xac_nhan_luc || r.ngay_dang_ky;
      if (!isDateInMonth(dt, monthKey)) return false;
      const amount = Number(r.so_tien) || 0;
      if (amount <= 0) return false;
      return isConfirmedCmeRegistration(r.trang_thai, r.xac_nhan_luc);
    });
    cmeTotalRevenueVnd = confirmedRegsInMonth.reduce(
      (sum, r) => sum + (Number(r.so_tien) || 0),
      0
    );
  }

  cmeTotalRevenueVnd = Math.round(cmeTotalRevenueVnd);
  const cmeIndirect3pctVnd = Math.round(cmeTotalRevenueVnd * 0.03);

  // ======================== 2. KHỐI ĐÀO TẠO ========================
  const usersById = new Map((snapshot.Users || []).map((u) => [u.user_id, u]));
  const deptsById = new Map((snapshot.Departments || []).map((d) => [d.bo_mon_id, d.ten]));
  const roomIds = new Set(
    (snapshot.Rooms || []).map((r) => String(r.room_id || '').trim()).filter(Boolean)
  );

  const sessionsInMonth = (snapshot.Sessions || []).filter(
    (s) => isDateInMonth(s.ngay, monthKey) && s.trang_thai !== 'Đã hủy'
  );

  let sessionsTeaching = 0;
  let sessionsExam = 0;
  let sessionsMeeting = 0;
  let teachingHoursRaw = 0;

  const deptStats = new Map<string, { sessions: number; hoursRaw: number }>();

  const locStats = {
    at_center: { sessions: 0, hoursRaw: 0, classes: new Set<string>() },
    external: { sessions: 0, hoursRaw: 0, classes: new Set<string>() },
  };

  const progMap = new Map<
    ProgramKey,
    {
      key: ProgramKey;
      label: string;
      classes: Set<string>;
      sessions: number;
      hoursRaw: number;
      at_center_sessions: number;
      external_sessions: number;
      students: number;
    }
  >();
  for (const pm of PROGRAM_META) {
    progMap.set(pm.key, {
      key: pm.key,
      label: pm.label,
      classes: new Set<string>(),
      sessions: 0,
      hoursRaw: 0,
      at_center_sessions: 0,
      external_sessions: 0,
      students: 0,
    });
  }

  const classMap = new Map<
    string,
    {
      name: string;
      program_label: string;
      location: 'Tại Trung tâm' | 'Nơi khác';
      department: string;
      sessions: number;
      hoursRaw: number;
      students?: number;
    }
  >();

  const recordClassBreakdown = (params: {
    className: string;
    programKey: ProgramKey;
    programLabel: string;
    location: 'Tại Trung tâm' | 'Nơi khác';
    department: string;
    sessions: number;
    hoursRaw: number;
    students?: number;
  }) => {
    const cleanName = String(params.className || '').trim() || 'Chưa rõ tên lớp';
    const classKey = `${cleanName}||${params.programLabel}||${params.location}`;

    const locBucket = params.location === 'Tại Trung tâm' ? locStats.at_center : locStats.external;
    locBucket.sessions += params.sessions;
    locBucket.hoursRaw += params.hoursRaw;
    locBucket.classes.add(classKey);

    const progBucket = progMap.get(params.programKey)!;
    progBucket.classes.add(classKey);
    progBucket.sessions += params.sessions;
    progBucket.hoursRaw += params.hoursRaw;
    if (params.location === 'Tại Trung tâm') {
      progBucket.at_center_sessions += params.sessions;
    } else {
      progBucket.external_sessions += params.sessions;
    }
    if (params.students && params.students > 0) {
      progBucket.students += params.students;
    }

    const existing = classMap.get(classKey);
    if (existing) {
      existing.sessions += params.sessions;
      existing.hoursRaw += params.hoursRaw;
      if (params.students && params.students > 0) {
        existing.students = (existing.students || 0) + params.students;
      }
    } else {
      classMap.set(classKey, {
        name: cleanName,
        program_label: params.programLabel,
        location: params.location,
        department: params.department,
        sessions: params.sessions,
        hoursRaw: params.hoursRaw,
        ...(params.students && params.students > 0 ? { students: params.students } : {}),
      });
    }
  };

  for (const s of sessionsInMonth) {
    const hrs = sessionDurationHoursRaw(s.gio_bd, s.gio_kt);
    if (s.loai === 'Giảng dạy') {
      sessionsTeaching++;
      teachingHoursRaw += hrs;

      const user = usersById.get(s.giang_vien_id);
      const deptName =
        (user?.bo_mon_id && deptsById.get(user.bo_mon_id)) ||
        (s.hoc_phan && s.hoc_phan.trim()) ||
        'Chưa phân bộ môn';

      const cur = deptStats.get(deptName) || { sessions: 0, hoursRaw: 0 };
      cur.sessions += 1;
      cur.hoursRaw += hrs;
      deptStats.set(deptName, cur);

      const location = classifySessionLocation(s, roomIds);
      const prog = classifySessionProgram(s);
      const className =
        (s.lop && s.lop.trim()) ||
        (s.hoc_phan && s.hoc_phan.trim()) ||
        (s.bai_giang && s.bai_giang.trim()) ||
        'Lớp giảng dạy';

      recordClassBreakdown({
        className,
        programKey: prog.key,
        programLabel: prog.label,
        location,
        department: deptName,
        sessions: 1,
        hoursRaw: hrs,
      });
    } else if (s.loai === 'Coi thi') {
      sessionsExam++;
    } else if (s.loai === 'Họp') {
      sessionsMeeting++;
    }
  }

  const topDepartments = Array.from(deptStats.entries())
    .map(([department, st]) => ({
      department,
      sessions: st.sessions,
      hours: round1(st.hoursRaw),
    }))
    .sort((a, b) => b.hours - a.hours || b.sessions - a.sessions || a.department.localeCompare(b.department, 'vi'))
    .slice(0, 8);

  const simEntriesInMonth: Array<{
    sim: NonNullable<DatabaseSnapshot['SimClasses']>[number];
    sessions: ReturnType<typeof activeSimSessions>;
  }> = [];

  for (const c of snapshot.SimClasses || []) {
    if (c.trang_thai === 'Đã hủy') continue;
    const inMonthSessions = activeSimSessions(c).filter((item) => isDateInMonth(item.ngay, monthKey));
    if (inMonthSessions.length > 0) {
      simEntriesInMonth.push({ sim: c, sessions: inMonthSessions });
    }
  }

  let simClassesApproved = 0;
  let simClassesPending = 0;
  let simStudentsTotal = 0;

  for (const { sim: c, sessions: simSessions } of simEntriesInMonth) {
    if (APPROVED_SIM_STATUSES.has(c.trang_thai)) {
      simClassesApproved++;
    } else if (PENDING_SIM_STATUSES.has(c.trang_thai)) {
      simClassesPending++;
    }
    const students = Number(c.so_hoc_vien) || 0;
    simStudentsTotal += students;

    const simHoursRaw = simSessions.reduce(
      (sum, item) => sum + sessionDurationHoursRaw(item.gio_bd, item.gio_kt),
      0
    );
    const deptName = deptsById.get(c.bo_mon_id) || c.bo_mon_id || 'Chưa phân bộ môn';
    const className =
      String(c.noi_dung || '').trim() ||
      String(c.doi_tuong_hoc_vien || '').trim() ||
      c.sim_id;

    recordClassBreakdown({
      className,
      programKey: 'lop_bo_mon',
      programLabel: 'Các lớp Bộ môn (Mô phỏng)',
      location: 'Tại Trung tâm',
      department: deptName,
      sessions: simSessions.length,
      hoursRaw: simHoursRaw,
      students,
    });
  }

  const cmeCoursesActiveList = (snapshot.CmeCourses || []).filter((c) => {
    const st = String(c.trang_thai || '').toLowerCase();
    if (st.includes('hủy')) return false;
    const startYmd = extractYmd(c.ngay_khai_giang);
    const endYmd = extractYmd(c.ngay_be_giang) || startYmd;
    if (startYmd && endYmd) {
      return startYmd <= monthBounds.end && endYmd >= monthBounds.start;
    }
    if (isDateInMonth(c.ngay_tao, monthKey)) return true;
    return false;
  });

  const cmeRegCountByCourse = new Map<string, number>();
  for (const r of snapshot.CmeRegistrations || []) {
    if (EXCLUDED_CME_REG_STATUSES.has(String(r.trang_thai || '').trim())) continue;
    cmeRegCountByCourse.set(r.course_id, (cmeRegCountByCourse.get(r.course_id) || 0) + 1);
  }

  for (const course of cmeCoursesActiveList) {
    const sched = parseCmeScheduleInMonth(course, monthKey);
    const courseStudents = cmeRegCountByCourse.get(course.course_id) || 0;
    const courseName =
      course.ma_khoa && course.ten_khoa
        ? `[${course.ma_khoa}] ${course.ten_khoa}`
        : course.ten_khoa || course.ma_khoa || course.course_id;

    recordClassBreakdown({
      className: courseName,
      programKey: 'cme',
      programLabel: 'Đào tạo liên tục (CME)',
      location: 'Tại Trung tâm',
      department: 'Đào tạo liên tục (CME)',
      sessions: sched.sessions,
      hoursRaw: sched.hoursRaw,
      students: courseStudents,
    });
  }

  const cmeCoursesActive = cmeCoursesActiveList.length;

  const cmeRegistrationsCount = (snapshot.CmeRegistrations || []).filter(
    (r) =>
      isDateInMonth(r.ngay_dang_ky, monthKey) &&
      !EXCLUDED_CME_REG_STATUSES.has(String(r.trang_thai || '').trim())
  ).length;

  const locationBreakdown: NonNullable<MonthlyAdminMetrics['dao_tao']['location_breakdown']> = {
    at_center: {
      sessions: locStats.at_center.sessions,
      hours: round1(locStats.at_center.hoursRaw),
      classes_count: locStats.at_center.classes.size,
    },
    external: {
      sessions: locStats.external.sessions,
      hours: round1(locStats.external.hoursRaw),
      classes_count: locStats.external.classes.size,
    },
  };

  const programBreakdown: NonNullable<MonthlyAdminMetrics['dao_tao']['program_breakdown']> =
    PROGRAM_META.map((pm) => {
      const bucket = progMap.get(pm.key)!;
      return {
        key: bucket.key,
        label: bucket.label,
        classes_count: bucket.classes.size,
        sessions: bucket.sessions,
        hours: round1(bucket.hoursRaw),
        at_center_sessions: bucket.at_center_sessions,
        external_sessions: bucket.external_sessions,
        students: bucket.students,
      };
    });

  const classesInMonth: NonNullable<MonthlyAdminMetrics['dao_tao']['classes_in_month']> = Array.from(
    classMap.values()
  )
    .map((item) => ({
      name: item.name,
      program_label: item.program_label,
      location: item.location,
      department: item.department,
      sessions: item.sessions,
      hours: round1(item.hoursRaw),
      ...(item.students && item.students > 0 ? { students: item.students } : {}),
    }))
    .sort(
      (a, b) =>
        b.sessions - a.sessions ||
        b.hours - a.hours ||
        a.name.localeCompare(b.name, 'vi')
    )
    .slice(0, 30);

  // ======================== 3. KHỐI KỸ THUẬT ========================
  const roomsTotalActive = (snapshot.Rooms || []).filter((r) => r.kich_hoat !== false).length;

  const usedRoomIds = new Set<string>();
  let roomAssignmentsCount = 0;

  for (const s of sessionsInMonth) {
    const rids = parseRoomIds(s.room_id);
    for (const rid of rids) {
      usedRoomIds.add(rid);
      roomAssignmentsCount++;
    }
  }
  for (const { sim, sessions: simSessions } of simEntriesInMonth) {
    for (const item of simSessions) {
      const rids = parseRoomIds(resolveSessionRoom(sim, item));
      for (const rid of rids) {
        usedRoomIds.add(rid);
        roomAssignmentsCount++;
      }
    }
  }

  const equipmentNameById = new Map(
    (snapshot.Equipment || []).map((e) => [e.equipment_id, e.ten || e.equipment_id])
  );

  const activeEquipment = (snapshot.Equipment || []).filter((e) => e.trang_thai !== 'Thanh lý');
  let equipmentOperational = 0;
  let equipmentMaintenance = 0;
  let equipmentBroken = 0;

  for (const e of activeEquipment) {
    if (e.trang_thai === 'Hoạt động') equipmentOperational++;
    else if (e.trang_thai === 'Bảo trì') equipmentMaintenance++;
    else if (e.trang_thai === 'Hỏng') equipmentBroken++;
  }

  const maintenanceRecordsInMonth = (snapshot.EquipmentMaintenance || []).filter((m) =>
    isDateInMonth(m.ngay_thuc_hien || m.tao_luc, monthKey)
  );
  const maintenanceLogsInMonth = maintenanceRecordsInMonth.length;

  const maintenanceTypeCounts = new Map<string, number>();
  for (const m of maintenanceRecordsInMonth) {
    const loai = String(m.loai || '').trim() || 'Bảo trì định kỳ';
    maintenanceTypeCounts.set(loai, (maintenanceTypeCounts.get(loai) || 0) + 1);
  }
  const maintenanceByType = Array.from(maintenanceTypeCounts.entries())
    .map(([loai, count]) => ({ loai, count }))
    .sort((a, b) => b.count - a.count || a.loai.localeCompare(b.loai, 'vi'));

  const maintenanceDetails = [...maintenanceRecordsInMonth]
    .sort((a, b) => {
      const da = extractYmd(a.ngay_thuc_hien || a.tao_luc) || '';
      const db = extractYmd(b.ngay_thuc_hien || b.tao_luc) || '';
      return db.localeCompare(da);
    })
    .slice(0, 25)
    .map((m) => ({
      ngay_thuc_hien: formatYmdToVn(m.ngay_thuc_hien || m.tao_luc),
      equipment_name: equipmentNameById.get(m.equipment_id) || m.equipment_id || 'Chưa rõ thiết bị',
      loai: String(m.loai || '').trim() || 'Bảo trì định kỳ',
      nguoi_thuc_hien:
        usersById.get(m.nguoi_thuc_hien)?.ho_ten || String(m.nguoi_thuc_hien || '').trim() || '—',
      noi_dung: String(m.noi_dung || m.ghi_chu || '').trim() || '—',
      tinh_trang_sau: String(m.tinh_trang_sau || '').trim() || '—',
    }));

  const incidentRecordsInMonth = (snapshot.Incidents || []).filter((i) =>
    isDateInMonth(i.bao_luc, monthKey)
  );
  const incidentsInMonth = incidentRecordsInMonth.length;

  const incidentDetails = [...incidentRecordsInMonth]
    .sort((a, b) => {
      const da = extractYmd(a.bao_luc) || '';
      const db = extractYmd(b.bao_luc) || '';
      return db.localeCompare(da);
    })
    .slice(0, 20)
    .map((i) => ({
      ngay_bao: formatYmdToVn(i.bao_luc),
      equipment_name: equipmentNameById.get(i.equipment_id) || i.equipment_id || 'Chưa rõ thiết bị',
      mo_ta: String(i.mo_ta || '').trim() || '—',
      danh_gia: String(i.danh_gia || '').trim() || 'Chưa đánh giá',
      trang_thai: String(i.trang_thai || '').trim() || '—',
    }));

  // ======================== 4. KHỐI NGHIÊN CỨU ========================
  const projects = sources.researchProjects || [];
  let projectsIdea = 0;
  let projectsInProgress = 0;
  let projectsAccepted = 0;
  let projectsPublished = 0;

  for (const p of projects) {
    const st = String(p.trang_thai || '').trim();
    if (st === 'Ý tưởng') projectsIdea++;
    else if (st === 'Đang thực hiện') projectsInProgress++;
    else if (st === 'Đã nghiệm thu') projectsAccepted++;
    else if (st.startsWith('Đã công bố')) projectsPublished++;
  }

  const projectsList = projects.map((p) => ({
    id: p.id,
    ten_de_tai: p.ten_de_tai,
    chu_nhiem: p.chu_nhiem,
    trang_thai: p.trang_thai,
    linh_vuc: p.linh_vuc,
    bo_mon_phoi_hop: p.bo_mon_phoi_hop || undefined,
    thoi_gian_bat_dau: p.thoi_gian_bat_dau || undefined,
    thoi_gian_du_kien_hoan_thanh: p.thoi_gian_du_kien_hoan_thanh || undefined,
  }));

  const activitiesRaw: Array<{
    ymd: string;
    ngay: string;
    loai: string;
    tieu_de: string;
    nguoi_phu_trach: string;
    trang_thai: string;
  }> = [];

  let eofficeNckhCount = 0;
  for (const p of eofficeInMonth) {
    const hasNckhTag = (p.tags || []).some((t) => /nckh|hội nghị|nghiên cứu/i.test(String(t || '')));
    const hasNckhSubject = NCKH_KEYWORD_RE.test(String(p.subject || ''));
    if (hasNckhTag || hasNckhSubject) {
      eofficeNckhCount++;
      const dtRaw = p.last_event_at || p.created_at;
      activitiesRaw.push({
        ymd: extractYmd(dtRaw) || '',
        ngay: formatYmdToVn(dtRaw),
        loai: 'Văn bản E-Office NCKH',
        tieu_de: p.doc_number ? `[${p.doc_number}] ${p.subject || ''}`.trim() : p.subject || 'Văn bản NCKH',
        nguoi_phu_trach: p.initiator_name || '—',
        trang_thai: p.status || 'Đang theo dõi',
      });
    }
  }

  for (const m of meetingsInMonth) {
    const text = `${m.tieu_de || ''} ${m.noi_dung_md || ''}`;
    if (NCKH_KEYWORD_RE.test(text)) {
      const dtRaw = m.ngay_hop || m.tao_luc;
      activitiesRaw.push({
        ymd: extractYmd(dtRaw) || '',
        ngay: formatYmdToVn(dtRaw),
        loai: 'Họp / Sinh hoạt NCKH',
        tieu_de: m.tieu_de || 'Cuộc họp chuyên môn NCKH',
        nguoi_phu_trach: m.chu_tri || m.thu_ky || '—',
        trang_thai: 'Đã họp',
      });
    }
  }

  for (const s of sessionsInMonth) {
    if (s.loai !== 'Họp') continue;
    const text = `${s.hoc_phan || ''} ${s.bai_giang || ''} ${s.ghi_chu || ''}`;
    if (NCKH_KEYWORD_RE.test(text)) {
      activitiesRaw.push({
        ymd: extractYmd(s.ngay) || '',
        ngay: formatYmdToVn(s.ngay),
        loai: 'Họp / Sinh hoạt NCKH',
        tieu_de: s.bai_giang || s.hoc_phan || 'Sinh hoạt NCKH',
        nguoi_phu_trach: usersById.get(s.giang_vien_id)?.ho_ten || 'CECICS',
        trang_thai: s.trang_thai || 'Đã lên lịch',
      });
    }
  }

  let activeMilestonesInMonth = 0;
  for (const p of projects) {
    const startsInMonth = isDateInMonth(p.thoi_gian_bat_dau, monthKey);
    const endsInMonth = isDateInMonth(p.thoi_gian_du_kien_hoan_thanh, monthKey);
    if (startsInMonth) {
      activeMilestonesInMonth++;
      activitiesRaw.push({
        ymd: extractYmd(p.thoi_gian_bat_dau) || '',
        ngay: formatYmdToVn(p.thoi_gian_bat_dau),
        loai: 'Mốc tiến độ đề tài',
        tieu_de: `Khởi động: ${p.ten_de_tai}`,
        nguoi_phu_trach: p.chu_nhiem || '—',
        trang_thai: p.trang_thai || '—',
      });
    }
    if (endsInMonth) {
      activeMilestonesInMonth++;
      activitiesRaw.push({
        ymd: extractYmd(p.thoi_gian_du_kien_hoan_thanh) || '',
        ngay: formatYmdToVn(p.thoi_gian_du_kien_hoan_thanh),
        loai: 'Mốc tiến độ đề tài',
        tieu_de: `Dự kiến hoàn thành: ${p.ten_de_tai}`,
        nguoi_phu_trach: p.chu_nhiem || '—',
        trang_thai: p.trang_thai || '—',
      });
    }
  }

  const activitiesInMonth = activitiesRaw
    .sort((a, b) => b.ymd.localeCompare(a.ymd) || a.tieu_de.localeCompare(b.tieu_de, 'vi'))
    .map(({ ngay, loai, tieu_de, nguoi_phu_trach, trang_thai }) => ({
      ngay,
      loai,
      tieu_de,
      nguoi_phu_trach,
      trang_thai,
    }));

  return {
    month_key: monthKey,
    month_label: formatMonthKeyLabel(monthKey),
    generated_at: new Date().toISOString(),
    hanh_chinh: {
      eoffice_total: eofficeInMonth.length,
      eoffice_completed: eofficeCompleted,
      eoffice_tracking: eofficeTracking,
      eoffice_by_tag: eofficeByTag,
      eoffice_highlights: eofficeHighlights,
      meetings_count: meetingsInMonth.length,
      tasks_total: tasksInMonth.length,
      tasks_done: tasksDone,
      tasks_in_progress: tasksInProgress,
      tasks_pending: tasksPending,
      tasks_overdue: tasksOverdue,
      cme_total_revenue_vnd: cmeTotalRevenueVnd,
      cme_indirect_3pct_vnd: cmeIndirect3pctVnd,
    },
    dao_tao: {
      sessions_total: sessionsInMonth.length,
      sessions_teaching: sessionsTeaching,
      sessions_exam: sessionsExam,
      sessions_meeting: sessionsMeeting,
      teaching_hours_total: round1(teachingHoursRaw),
      sim_classes_total: simEntriesInMonth.length,
      sim_classes_approved: simClassesApproved,
      sim_classes_pending: simClassesPending,
      sim_students_total: simStudentsTotal,
      cme_courses_active: cmeCoursesActive,
      cme_registrations_count: cmeRegistrationsCount,
      top_departments: topDepartments,
      location_breakdown: locationBreakdown,
      program_breakdown: programBreakdown,
      classes_in_month: classesInMonth,
    },
    ky_thuat: {
      rooms_total_active: roomsTotalActive,
      rooms_used_count: usedRoomIds.size,
      room_assignments_count: roomAssignmentsCount,
      equipment_total: activeEquipment.length,
      equipment_operational: equipmentOperational,
      equipment_maintenance: equipmentMaintenance,
      equipment_broken: equipmentBroken,
      maintenance_logs_in_month: maintenanceLogsInMonth,
      incidents_in_month: incidentsInMonth,
      maintenance_by_type: maintenanceByType,
      maintenance_details: maintenanceDetails,
      incident_details: incidentDetails,
    },
    nghien_cuu: {
      projects_total: projects.length,
      projects_idea: projectsIdea,
      projects_in_progress: projectsInProgress,
      projects_accepted: projectsAccepted,
      projects_published: projectsPublished,
      projects_list: projectsList,
      eoffice_nckh_count: eofficeNckhCount,
      active_milestones_in_month: activeMilestonesInMonth,
      activities_in_month: activitiesInMonth,
    },
  };
}

/**
 * Tải dữ liệu thật 100% từ các nguồn sống (Snapshot Sheets/Local, E-Office, Biên bản họp, Đề tài NCKH)
 * và tổng hợp số liệu tháng `monthKey`.
 */
export async function loadLiveMonthlyMetrics(monthKey: string): Promise<MonthlyAdminMetrics> {
  const [snapshot, eofficeRes] = await Promise.all([
    getSnapshot(),
    readEofficeProposals(),
  ]);

  const meetingMinutes = getStoredMeetingMinutes();
  const meetingTasks = getStoredMeetingTasks();
  const researchProjects = getResearchProjects();

  return aggregateMonthlyAdminMetrics(monthKey, {
    snapshot,
    eofficeProposals: eofficeRes.proposals,
    meetingMinutes,
    meetingTasks,
    researchProjects,
  });
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0))} đ`;
}

/**
 * Sinh nhận định, khó khăn & kiến nghị hành chính y khoa chuẩn mực dựa 100% trên số liệu thật (Rule-based).
 * Dùng làm phương án dự phòng tức thì khi AI Local Tầng 1 tạm gián đoạn.
 */
export function buildRuleBasedNarrative(
  monthKey: string,
  metrics: MonthlyAdminMetrics,
  includedSections: MonthlyReportSectionKey[]
): MonthlyReportNarrativeSuggestion {
  const sections = new Set(includedSections);
  const monthLabel = metrics.month_label || formatMonthKeyLabel(monthKey);

  const highlights: string[] = [];
  const difficulties: string[] = [];
  const plans: string[] = [];

  if (sections.has('hanh_chinh')) {
    const hc = metrics.hanh_chinh;
    highlights.push(
      `- Công tác Hành chính & E-Office: Trong tháng ${monthLabel}, Trung tâm tiếp nhận và theo dõi ${hc.eoffice_total} phiếu trình/văn bản trên E-Office (đã hoàn tất ${hc.eoffice_completed} phiếu, đang theo dõi ${hc.eoffice_tracking} phiếu); tổ chức ${hc.meetings_count} cuộc họp giao ban/chuyên môn với ${hc.tasks_done}/${hc.tasks_total} đầu việc hoàn thành.${
        hc.cme_total_revenue_vnd > 0
          ? ` Tổng thu đào tạo liên tục (CME) ghi nhận ${formatVnd(hc.cme_total_revenue_vnd)}, tương ứng khoản chi phí quản lý gián tiếp 3% là ${formatVnd(hc.cme_indirect_3pct_vnd)}.`
          : ''
      }`
    );

    if (hc.tasks_overdue > 0 || hc.eoffice_tracking > 0) {
      const parts: string[] = [];
      if (hc.tasks_overdue > 0) {
        parts.push(`còn ${hc.tasks_overdue} đầu việc sau họp quá hạn cần đôn đốc hoàn tất`);
      }
      if (hc.eoffice_tracking > 0) {
        parts.push(`${hc.eoffice_tracking} phiếu E-Office đang chờ xử lý qua các phòng ban chức năng`);
      }
      difficulties.push(`- Khối Hành chính: Hiện ${parts.join('; ')}.`);
    }

    plans.push(
      `- Tiếp tục bám sát tiến độ ${hc.eoffice_tracking} phiếu E-Office đang theo dõi, rà soát hoàn thành các đầu việc tồn đọng và thực hiện đối soát phân bổ chi phí quản lý gián tiếp 3% CME với Phòng Tài chính - Kế toán.`
    );
  }

  if (sections.has('dao_tao')) {
    const dt = metrics.dao_tao;
    const topDeptText =
      dt.top_departments.length > 0
        ? ` Bộ môn có khối lượng giảng dạy cao nhất là ${dt.top_departments[0].department} (${dt.top_departments[0].sessions} buổi, ${dt.top_departments[0].hours} giờ).`
        : '';

    const loc = dt.location_breakdown;
    const locText =
      loc && (loc.at_center.sessions > 0 || loc.external.sessions > 0)
        ? ` Phân bổ theo địa điểm gồm ${loc.at_center.sessions} buổi (${loc.at_center.hours} giờ, ${loc.at_center.classes_count} lớp) tại Trung tâm và ${loc.external.sessions} buổi (${loc.external.hours} giờ, ${loc.external.classes_count} lớp) tại nơi khác.`
        : '';

    const activeProgs = (dt.program_breakdown || []).filter((p) => p.sessions > 0 || p.classes_count > 0);
    const progText =
      activeProgs.length > 0
        ? ` Các nhóm đối tượng chính: ${activeProgs
            .slice(0, 4)
            .map((p) => `${p.label} (${p.classes_count} lớp, ${p.sessions} buổi)`)
            .join(', ')}.`
        : '';

    highlights.push(
      `- Công tác Đào tạo & Mô phỏng: Triển khai tổng cộng ${dt.sessions_total} buổi hoạt động (${dt.sessions_teaching} buổi giảng dạy, ${dt.sessions_exam} buổi coi thi, ${dt.sessions_meeting} buổi họp) với tổng thời lượng ${dt.teaching_hours_total} giờ giảng; tiếp nhận ${dt.sim_classes_total} lớp thực hành mô phỏng (đã duyệt ${dt.sim_classes_approved} lớp, phục vụ ${dt.sim_students_total} lượt học viên); duy trì ${dt.cme_courses_active} khóa CME hoạt động với ${dt.cme_registrations_count} lượt đăng ký mới.${locText}${progText}${topDeptText}`
    );

    if (dt.sim_classes_pending > 0) {
      difficulties.push(
        `- Khối Đào tạo: Còn ${dt.sim_classes_pending} lớp mô phỏng ở trạng thái chờ rà soát/điều chỉnh cần sớm chốt phòng và nhân sự hỗ trợ.`
      );
    }

    plans.push(
      `- Hoàn tất rà soát và phê duyệt lịch các lớp mô phỏng tháng kế tiếp sớm trước tối thiểu 7 ngày, đảm bảo đồng bộ lịch giảng dạy/CME tự động qua Google Calendar Trung tâm.`
    );
  }

  if (sections.has('ky_thuat')) {
    const kt = metrics.ky_thuat;
    const opRate =
      kt.equipment_total > 0 ? Math.round((kt.equipment_operational / kt.equipment_total) * 100) : 0;
    const maintTypes = kt.maintenance_by_type || [];
    const maintTypeText =
      maintTypes.length > 0
        ? ` (gồm ${maintTypes.map((t) => `${t.loai}: ${t.count} lượt`).join(', ')})`
        : '';

    highlights.push(
      `- Công tác Kỹ thuật & Vật tư: Khai thác ${kt.rooms_used_count}/${kt.rooms_total_active} phòng thực hành đang hoạt động với ${kt.room_assignments_count} lượt phân bổ phòng; tỷ lệ thiết bị mô phỏng sẵn sàng hoạt động đạt ${opRate}% (${kt.equipment_operational}/${kt.equipment_total} thiết bị); thực hiện ${kt.maintenance_logs_in_month} lượt bảo trì, kiểm định mô hình – thiết bị${maintTypeText}.`
    );

    if (kt.equipment_broken > 0 || kt.equipment_maintenance > 0 || kt.incidents_in_month > 0) {
      difficulties.push(
        `- Khối Kỹ thuật: Ghi nhận ${kt.incidents_in_month} sự cố thiết bị trong tháng; hiện có ${kt.equipment_broken} thiết bị hỏng và ${kt.equipment_maintenance} thiết bị đang bảo trì cần theo dõi khắc phục kịp thời để không ảnh hưởng lịch thực hành.`
      );
    }

    plans.push(
      `- Tập trung xử lý khắc phục ${kt.equipment_broken} thiết bị hỏng, duy trì lịch bảo dưỡng phòng ngừa mô hình và chuẩn bị đầy đủ vật tư tiêu hao trước ca học 30 phút.`
    );
  }

  if (sections.has('nghien_cuu')) {
    const nc = metrics.nghien_cuu;
    const actCount = nc.activities_in_month?.length || 0;
    const nckhActText =
      actCount > 0
        ? ` Trong tháng ghi nhận ${actCount} hoạt động NCKH phát sinh (${nc.eoffice_nckh_count || 0} văn bản E-Office NCKH, ${nc.active_milestones_in_month || 0} mốc tiến độ đề tài).`
        : '';

    highlights.push(
      `- Công tác Nghiên cứu Khoa học: Danh mục nghiên cứu của Trung tâm hiện quản lý ${nc.projects_total} đề tài/sáng kiến (gồm ${nc.projects_in_progress} đề tài đang thực hiện, ${nc.projects_accepted} đã nghiệm thu, ${nc.projects_published} đã công bố và ${nc.projects_idea} ý tưởng đề xuất).${nckhActText}`
    );

    if (nc.projects_idea > 0) {
      difficulties.push(
        `- Khối Nghiên cứu Khoa học: Còn ${nc.projects_idea} ý tưởng đề tài cần hoàn thiện đề cương chi tiết và thẩm định độ giá trị nội dung (CVI-CVR) trước khi trình Hội đồng.`
      );
    }

    plans.push(
      `- Thúc đẩy tiến độ ${nc.projects_in_progress} đề tài đang triển khai và hỗ trợ nhóm nghiên cứu chuẩn bị báo cáo tham dự các hội nghị mô phỏng y khoa trong nước và quốc tế.`
    );
  }

  if (highlights.length === 0) {
    highlights.push(
      `- Trong tháng ${monthLabel}, các khối chuyên môn thuộc Trung tâm CECICS duy trì ổn định tiến độ công việc theo kế hoạch được giao.`
    );
  }

  if (difficulties.length === 0) {
    difficulties.push(
      `- Trong tháng ${monthLabel}, hoạt động các khối được chọn vận hành ổn định, chưa ghi nhận vướng mắc phát sinh nghiêm trọng vượt thẩm quyền xử lý của Trung tâm.`
    );
  }

  if (plans.length === 0) {
    plans.push(
      `- Tiếp tục duy trì nề nếp giao ban định kỳ, nâng cao chất lượng điều phối nguồn lực phòng học, thiết bị mô phỏng và công tác hành chính số hóa trong tháng tiếp theo.`
    );
  }

  return {
    nhan_dinh_noi_bat: highlights.join('\n'),
    kho_khan_vuong_mac: difficulties.join('\n'),
    kien_nghi_ke_hoach: plans.join('\n'),
  };
}
