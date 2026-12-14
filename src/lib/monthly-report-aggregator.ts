import type { EofficeProposalThread } from '@/core/eoffice-types';
import {
  formatMonthKeyLabel,
  type MonthlyAdminMetrics,
  type MonthlyReportNarrativeSuggestion,
  type MonthlyReportSectionKey,
} from '@/core/monthly-report-types';
import { parseTimeToMinutes, todayVnYmd } from '@/core/time';
import type {
  DatabaseSnapshot,
  MeetingMinutesRecord,
  MeetingTaskRecord,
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

  const sessionsInMonth = (snapshot.Sessions || []).filter(
    (s) => isDateInMonth(s.ngay, monthKey) && s.trang_thai !== 'Đã hủy'
  );

  let sessionsTeaching = 0;
  let sessionsExam = 0;
  let sessionsMeeting = 0;
  let teachingHoursRaw = 0;

  const deptStats = new Map<string, { sessions: number; hoursRaw: number }>();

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

  const simClassesInMonth = (snapshot.SimClasses || []).filter(
    (c) => isDateInMonth(c.ngay, monthKey) && c.trang_thai !== 'Đã hủy'
  );

  let simClassesApproved = 0;
  let simClassesPending = 0;
  let simStudentsTotal = 0;

  for (const c of simClassesInMonth) {
    if (APPROVED_SIM_STATUSES.has(c.trang_thai)) {
      simClassesApproved++;
    } else if (PENDING_SIM_STATUSES.has(c.trang_thai)) {
      simClassesPending++;
    }
    simStudentsTotal += Number(c.so_hoc_vien) || 0;
  }

  const cmeCoursesActive = (snapshot.CmeCourses || []).filter((c) => {
    const st = String(c.trang_thai || '').toLowerCase();
    if (st.includes('hủy')) return false;
    const startYmd = extractYmd(c.ngay_khai_giang);
    const endYmd = extractYmd(c.ngay_be_giang) || startYmd;
    if (startYmd && endYmd) {
      return startYmd <= monthBounds.end && endYmd >= monthBounds.start;
    }
    if (isDateInMonth(c.ngay_tao, monthKey)) return true;
    return false;
  }).length;

  const cmeRegistrationsCount = (snapshot.CmeRegistrations || []).filter(
    (r) =>
      isDateInMonth(r.ngay_dang_ky, monthKey) &&
      !EXCLUDED_CME_REG_STATUSES.has(String(r.trang_thai || '').trim())
  ).length;

  // ======================== 3. KHỐI KỸ THUẬT ========================
  const roomsTotalActive = (snapshot.Rooms || []).filter((r) => r.kich_hoat !== false).length;

  const usedRoomIds = new Set<string>();
  let roomAssignmentsCount = 0;

  for (const s of sessionsInMonth) {
    const rid = String(s.room_id || '').trim();
    if (rid) {
      usedRoomIds.add(rid);
      roomAssignmentsCount++;
    }
  }
  for (const c of simClassesInMonth) {
    const rid = String(c.room_id || '').trim();
    if (rid) {
      usedRoomIds.add(rid);
      roomAssignmentsCount++;
    }
  }

  const activeEquipment = (snapshot.Equipment || []).filter((e) => e.trang_thai !== 'Thanh lý');
  let equipmentOperational = 0;
  let equipmentMaintenance = 0;
  let equipmentBroken = 0;

  for (const e of activeEquipment) {
    if (e.trang_thai === 'Hoạt động') equipmentOperational++;
    else if (e.trang_thai === 'Bảo trì') equipmentMaintenance++;
    else if (e.trang_thai === 'Hỏng') equipmentBroken++;
  }

  const maintenanceLogsInMonth = (snapshot.EquipmentMaintenance || []).filter((m) =>
    isDateInMonth(m.ngay_thuc_hien || m.tao_luc, monthKey)
  ).length;

  const incidentsInMonth = (snapshot.Incidents || []).filter((i) =>
    isDateInMonth(i.bao_luc, monthKey)
  ).length;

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
      sim_classes_total: simClassesInMonth.length,
      sim_classes_approved: simClassesApproved,
      sim_classes_pending: simClassesPending,
      sim_students_total: simStudentsTotal,
      cme_courses_active: cmeCoursesActive,
      cme_registrations_count: cmeRegistrationsCount,
      top_departments: topDepartments,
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
    },
    nghien_cuu: {
      projects_total: projects.length,
      projects_idea: projectsIdea,
      projects_in_progress: projectsInProgress,
      projects_accepted: projectsAccepted,
      projects_published: projectsPublished,
      projects_list: projectsList,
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

    highlights.push(
      `- Công tác Đào tạo & Mô phỏng: Triển khai tổng cộng ${dt.sessions_total} buổi hoạt động (${dt.sessions_teaching} buổi giảng dạy, ${dt.sessions_exam} buổi coi thi, ${dt.sessions_meeting} buổi họp) với tổng thời lượng ${dt.teaching_hours_total} giờ giảng; tiếp nhận ${dt.sim_classes_total} lớp thực hành mô phỏng (đã duyệt ${dt.sim_classes_approved} lớp, phục vụ ${dt.sim_students_total} lượt học viên); duy trì ${dt.cme_courses_active} khóa CME hoạt động với ${dt.cme_registrations_count} lượt đăng ký mới.${topDeptText}`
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
    highlights.push(
      `- Công tác Kỹ thuật & Vật tư: Khai thác ${kt.rooms_used_count}/${kt.rooms_total_active} phòng thực hành đang hoạt động với ${kt.room_assignments_count} lượt phân bổ phòng; tỷ lệ thiết bị mô phỏng sẵn sàng hoạt động đạt ${opRate}% (${kt.equipment_operational}/${kt.equipment_total} thiết bị); thực hiện ${kt.maintenance_logs_in_month} lượt bảo trì định kỳ.`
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
    highlights.push(
      `- Công tác Nghiên cứu Khoa học: Danh mục nghiên cứu của Trung tâm hiện quản lý ${nc.projects_total} đề tài/sáng kiến (gồm ${nc.projects_in_progress} đề tài đang thực hiện, ${nc.projects_accepted} đã nghiệm thu, ${nc.projects_published} đã công bố và ${nc.projects_idea} ý tưởng đề xuất).`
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
