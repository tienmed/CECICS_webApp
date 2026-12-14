import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EofficeProposalThread } from '@/core/eoffice-types';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  getDefaultDocxMeta,
  type MonthlyAdminMetrics,
  type MonthlyAdminReportRecord,
} from '@/core/monthly-report-types';
import {
  ROLES,
  UNITS,
  type DatabaseSnapshot,
  type MeetingMinutesRecord,
  type MeetingTaskRecord,
  type UserRecord,
} from '@/core/types';
import {
  aggregateMonthlyAdminMetrics,
  buildRuleBasedNarrative,
  extractYmd,
  isDateInMonth,
} from '@/lib/monthly-report-aggregator';
import { buildMonthlyAdminReportDocx } from '@/lib/monthly-report-docx';
import {
  getMonthlyReport,
  listMonthlyReports,
  MONTHLY_REPORTS_FILE,
  upsertMonthlyReport,
} from '@/lib/monthly-report-storage';
import type { ResearchProject } from '@/lib/research-projects';

const mockGetCurrentUser = vi.fn<() => Promise<UserRecord | null>>();
const mockLoadLiveMonthlyMetrics = vi.fn<(monthKey: string) => Promise<MonthlyAdminMetrics>>();

vi.mock('@/lib/auth', () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

vi.mock('@/lib/monthly-report-aggregator', async () => {
  const actual = await vi.importActual<typeof import('@/lib/monthly-report-aggregator')>(
    '@/lib/monthly-report-aggregator'
  );
  return {
    ...actual,
    loadLiveMonthlyMetrics: (monthKey: string) => mockLoadLiveMonthlyMetrics(monthKey),
  };
});

import {
  GET as getMonthlyReportsRoute,
  POST as postMonthlyReportsRoute,
} from '@/app/api/monthly-reports/route';
import { POST as postSuggestRoute } from '@/app/api/monthly-reports/suggest/route';
import { POST as postExportDocxRoute } from '@/app/api/monthly-reports/export-docx/route';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    user_id: 'U-TEST',
    email: 'test@pnt.edu.vn',
    ho_ten: 'Nhân sự kiểm thử',
    vai_tro: [ROLES.GIANG_VIEN],
    don_vi: UNITS.BO_MON,
    co_so: 'HH',
    bo_mon_id: 'BM-NOI',
    la_nguoi_ngoai: false,
    kich_hoat: true,
    ...overrides,
  };
}

function buildRichSampleSources(): {
  snapshot: Partial<DatabaseSnapshot>;
  eofficeProposals: EofficeProposalThread[];
  meetingMinutes: MeetingMinutesRecord[];
  meetingTasks: MeetingTaskRecord[];
  researchProjects: ResearchProject[];
} {
  const snapshot = {
    Users: [
      makeUser({ user_id: 'GV-1', ho_ten: 'BS. Nguyễn Văn A', bo_mon_id: 'BM-NOI' }),
      makeUser({ user_id: 'GV-2', ho_ten: 'BS. Trần Thị B', bo_mon_id: 'BM-NGOAI' }),
    ],
    Departments: [
      { bo_mon_id: 'BM-NOI', ten: 'Bộ môn Nội tổng quát', ma: 'NOI', kich_hoat: true },
      { bo_mon_id: 'BM-NGOAI', ten: 'Bộ môn Ngoại tổng quát', ma: 'NGOAI', kich_hoat: true },
    ],
    Rooms: [
      { room_id: 'R-701', ten: 'Phòng 701', kich_hoat: true },
      { room_id: 'R-702', ten: 'Phòng 702', kich_hoat: true },
      { room_id: 'R-801', ten: 'Phòng 801', kich_hoat: true },
      { room_id: 'R-OLD', ten: 'Phòng cũ', kich_hoat: false },
    ],
    Sessions: [
      // Tháng 12/2026 - Giảng dạy hợp lệ (2.5 giờ)
      {
        session_id: 'S-1',
        ngay: '2026-12-05',
        gio_bd: '08:00',
        gio_kt: '10:30',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-1',
        hoc_phan: 'Kỹ năng khám tim mạch',
        room_id: 'R-701',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 12/2026 - Giảng dạy hợp lệ (1.5 giờ, cùng GV-1 -> BM Nội tổng 4.0 giờ)
      {
        session_id: 'S-2',
        ngay: '2026-12-10',
        gio_bd: '13:30',
        gio_kt: '15:00',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-1',
        hoc_phan: 'Kỹ năng khám hô hấp',
        room_id: 'R-702',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 12/2026 - Giảng dạy BM Ngoại (2.0 giờ)
      {
        session_id: 'S-3',
        ngay: '2026-12-12',
        gio_bd: '08:00',
        gio_kt: '10:00',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-2',
        hoc_phan: 'Khâu vết thương',
        room_id: 'R-701',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 12/2026 - Coi thi
      {
        session_id: 'S-4',
        ngay: '2026-12-15',
        gio_bd: '07:30',
        gio_kt: '11:30',
        loai: 'Coi thi',
        giang_vien_id: 'GV-2',
        room_id: 'R-702',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 12/2026 - Họp
      {
        session_id: 'S-5',
        ngay: '2026-12-18',
        gio_bd: '14:00',
        gio_kt: '15:30',
        loai: 'Họp',
        giang_vien_id: 'GV-1',
        room_id: '',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 12/2026 - Đã hủy -> PHẢI BỎ QUA
      {
        session_id: 'S-CANCEL',
        ngay: '2026-12-20',
        gio_bd: '08:00',
        gio_kt: '12:00',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-1',
        room_id: 'R-801',
        trang_thai: 'Đã hủy',
      },
      // Tháng 11/2026 -> PHẢI BỎ QUA
      {
        session_id: 'S-PREV',
        ngay: '2026-11-30',
        gio_bd: '08:00',
        gio_kt: '11:00',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-1',
        room_id: 'R-801',
        trang_thai: 'Đã xác nhận',
      },
      // Tháng 01/2027 -> PHẢI BỎ QUA
      {
        session_id: 'S-NEXT',
        ngay: '2027-01-02',
        gio_bd: '08:00',
        gio_kt: '11:00',
        loai: 'Giảng dạy',
        giang_vien_id: 'GV-2',
        room_id: 'R-801',
        trang_thai: 'Đã xác nhận',
      },
    ],
    SimClasses: [
      {
        class_id: 'SC-1',
        ngay: '2026-12-08',
        so_hoc_vien: 30,
        room_id: 'R-701',
        trang_thai: 'Đã duyệt',
      },
      {
        class_id: 'SC-2',
        ngay: '2026-12-14',
        so_hoc_vien: 25,
        room_id: 'R-801',
        trang_thai: 'Chờ rà soát',
      },
      {
        class_id: 'SC-CANCEL',
        ngay: '2026-12-16',
        so_hoc_vien: 40,
        room_id: 'R-702',
        trang_thai: 'Đã hủy',
      },
      {
        class_id: 'SC-PREV',
        ngay: '2026-11-28',
        so_hoc_vien: 50,
        room_id: 'R-701',
        trang_thai: 'Đã duyệt',
      },
    ],
    CmeCourses: [
      {
        course_id: 'CME-1',
        ngay_khai_giang: '2026-11-25',
        ngay_be_giang: '2026-12-10',
        trang_thai: 'Đang mở',
      },
      {
        course_id: 'CME-2',
        ngay_khai_giang: '2026-12-20',
        ngay_be_giang: '2027-01-05',
        trang_thai: 'Đang mở',
      },
      {
        course_id: 'CME-CANCEL',
        ngay_khai_giang: '2026-12-05',
        ngay_be_giang: '2026-12-15',
        trang_thai: 'Đã hủy',
      },
      {
        course_id: 'CME-OLD',
        ngay_khai_giang: '2026-10-01',
        ngay_be_giang: '2026-10-15',
        trang_thai: 'Đã kết thúc',
      },
    ],
    CmeSettlements: [
      {
        settlement_id: 'SET-1',
        course_id: 'CME-1',
        ngay_lap: '2026-12-12',
        tong_thu_hoc_phi: 100_000_000,
      },
      {
        settlement_id: 'SET-OLD',
        course_id: 'CME-OLD',
        ngay_lap: '2026-10-20',
        tong_thu_hoc_phi: 50_000_000,
      },
    ],
    CmeRegistrations: [
      {
        reg_id: 'REG-1',
        ngay_dang_ky: '2026-12-03',
        trang_thai: 'Đã xác nhận',
        so_tien: 3_000_000,
      },
      {
        reg_id: 'REG-2',
        ngay_dang_ky: '2026-12-04',
        trang_thai: 'Chờ duyệt',
        so_tien: 3_000_000,
      },
      {
        reg_id: 'REG-CANCEL',
        ngay_dang_ky: '2026-12-06',
        trang_thai: 'Đã hủy',
        so_tien: 3_000_000,
      },
      {
        reg_id: 'REG-NEXT',
        ngay_dang_ky: '2027-01-02',
        trang_thai: 'Đã xác nhận',
        so_tien: 3_000_000,
      },
    ],
    Equipment: [
      { equipment_id: 'EQ-1', trang_thai: 'Hoạt động' },
      { equipment_id: 'EQ-2', trang_thai: 'Hoạt động' },
      { equipment_id: 'EQ-3', trang_thai: 'Bảo trì' },
      { equipment_id: 'EQ-4', trang_thai: 'Hỏng' },
      { equipment_id: 'EQ-5', trang_thai: 'Thanh lý' },
    ],
    EquipmentMaintenance: [
      { log_id: 'ML-1', ngay_thuc_hien: '2026-12-09' },
      { log_id: 'ML-2', ngay_thuc_hien: '2026-11-29' },
    ],
    Incidents: [
      { incident_id: 'INC-1', bao_luc: '2026-12-11T09:00:00+07:00' },
      { incident_id: 'INC-2', bao_luc: '2026-12-22T15:00:00+07:00' },
      { incident_id: 'INC-OLD', bao_luc: '2026-11-15T10:00:00+07:00' },
    ],
  } as unknown as Partial<DatabaseSnapshot>;

  const eofficeProposals: EofficeProposalThread[] = [
    {
      proposal_id: 'EO-1',
      thread_key: 'doc:01/TTR-CECICS',
      subject: 'Tờ trình mua vật tư mô phỏng tháng 12',
      doc_number: '01/TTR-CECICS',
      initiator_name: 'Nguyễn Như Quỳnh',
      initiator_email: 'quynhnn@pnt.edu.vn',
      tags: ['Đề xuất & Mua sắm'],
      status: 'Đã hoàn tất',
      detail_url: 'https://e-office.pnt.edu.vn/1',
      created_at: '2026-12-02T08:00:00+07:00',
      last_event_at: '2026-12-05T14:00:00+07:00',
      events: [],
      updated_at: '2026-12-05T14:00:00+07:00',
    },
    {
      proposal_id: 'EO-2',
      thread_key: 'doc:02/TTR-CECICS',
      subject: 'Đề xuất mở khóa CME cấp cứu',
      doc_number: '02/TTR-CECICS',
      initiator_name: 'Trịnh Trung Tiến',
      initiator_email: 'bstien@pnt.edu.vn',
      tags: ['Đào tạo & CME'],
      status: 'Đang theo dõi',
      detail_url: 'https://e-office.pnt.edu.vn/2',
      created_at: '2026-12-10T09:00:00+07:00',
      last_event_at: '2026-12-11T10:00:00+07:00',
      events: [],
      updated_at: '2026-12-11T10:00:00+07:00',
    },
    {
      proposal_id: 'EO-PREV',
      thread_key: 'doc:99/TTR-CECICS',
      subject: 'Tờ trình tháng 11',
      doc_number: '99/TTR-CECICS',
      initiator_name: 'Nguyễn Như Quỳnh',
      initiator_email: 'quynhnn@pnt.edu.vn',
      tags: ['Hành chính khác'],
      status: 'Đã hoàn tất',
      detail_url: 'https://e-office.pnt.edu.vn/99',
      created_at: '2026-11-10T09:00:00+07:00',
      last_event_at: '2026-11-20T10:00:00+07:00',
      events: [],
      updated_at: '2026-11-20T10:00:00+07:00',
    },
  ];

  const meetingMinutes = [
    {
      meeting_id: 'MTG-12-1',
      tieu_de: 'Giao ban tuần 1 tháng 12',
      ngay_hop: '2026-12-07',
      tao_luc: '2026-12-07T08:00:00+07:00',
    },
    {
      meeting_id: 'MTG-11-1',
      tieu_de: 'Giao ban tháng 11',
      ngay_hop: '2026-11-23',
      tao_luc: '2026-11-23T08:00:00+07:00',
    },
  ] as unknown as MeetingMinutesRecord[];

  const meetingTasks = [
    {
      task_id: 'TK-1',
      meeting_id: 'MTG-12-1',
      noi_dung: 'Hoàn tất đối soát 3% CME',
      deadline: '2026-12-10',
      trang_thai: 'Hoàn thành',
      tao_luc: '2026-12-07T08:30:00+07:00',
    },
    {
      task_id: 'TK-2',
      meeting_id: 'MTG-12-1',
      noi_dung: 'Kiểm kê mô hình lầu 8',
      deadline: '2026-12-12', // quá hạn so với refTodayYmd = 2026-12-15
      trang_thai: 'Đang làm',
      tao_luc: '2026-12-07T08:30:00+07:00',
    },
    {
      task_id: 'TK-3',
      meeting_id: 'MTG-12-1',
      noi_dung: 'Chuẩn bị kịch bản OSCE',
      deadline: '2026-12-20', // chưa quá hạn
      trang_thai: 'Chưa bắt đầu',
      tao_luc: '2026-12-07T08:30:00+07:00',
    },
    {
      task_id: 'TK-PREV',
      meeting_id: 'MTG-11-1',
      noi_dung: 'Đầu việc tháng 11',
      deadline: '2026-11-25',
      trang_thai: 'Hoàn thành',
      tao_luc: '2026-11-23T08:30:00+07:00',
    },
  ] as unknown as MeetingTaskRecord[];

  const researchProjects: ResearchProject[] = [
    {
      id: 'NC-1',
      ten_de_tai: 'Thẩm định CVI-CVR trạm OSCE',
      chu_nhiem: 'Trịnh Trung Tiến',
      email_chu_nhiem: 'bstien@pnt.edu.vn',
      bo_mon_phoi_hop: 'CECICS',
      trang_thai: 'Đang thực hiện',
      thoi_gian_bat_dau: '2026-01-01',
      thoi_gian_du_kien_hoan_thanh: '2026-12-31',
      tom_tat_muc_tieu: 'Đánh giá độ giá trị nội dung',
      linh_vuc: 'Mô phỏng y khoa',
    },
    {
      id: 'NC-2',
      ten_de_tai: 'Ứng dụng Người bệnh chuẩn',
      chu_nhiem: 'Nguyễn Minh Luân',
      email_chu_nhiem: 'bsminhluan@pnt.edu.vn',
      bo_mon_phoi_hop: 'CECICS',
      trang_thai: 'Ý tưởng',
      thoi_gian_bat_dau: '2026-06-01',
      thoi_gian_du_kien_hoan_thanh: '2027-06-01',
      tom_tat_muc_tieu: 'Chuẩn hóa kịch bản SP',
      linh_vuc: 'Giáo dục y học',
    },
    {
      id: 'NC-3',
      ten_de_tai: 'Sáng kiến số hóa lịch mô phỏng',
      chu_nhiem: 'Nguyễn Ngọc Phương Thư',
      email_chu_nhiem: 'nguyenngocphuongthu@pnt.edu.vn',
      bo_mon_phoi_hop: 'CECICS',
      trang_thai: 'Đã nghiệm thu',
      thoi_gian_bat_dau: '2025-01-01',
      thoi_gian_du_kien_hoan_thanh: '2025-12-01',
      tom_tat_muc_tieu: 'Tự động hóa lịch phòng',
      linh_vuc: 'Quản trị y tế',
    },
    {
      id: 'NC-4',
      ten_de_tai: 'Bài báo VAME 2026',
      chu_nhiem: 'Bùi Phan Quỳnh Phương',
      email_chu_nhiem: 'bsquynhphuong@pnt.edu.vn',
      bo_mon_phoi_hop: 'CECICS',
      trang_thai: 'Đã công bố (Bài báo/Hội nghị)',
      thoi_gian_bat_dau: '2025-05-01',
      thoi_gian_du_kien_hoan_thanh: '2026-05-01',
      tom_tat_muc_tieu: 'Công bố quốc gia',
      linh_vuc: 'Mô phỏng lâm sàng',
    },
  ];

  return { snapshot, eofficeProposals, meetingMinutes, meetingTasks, researchProjects };
}

function makeSampleRecord(
  metrics: MonthlyAdminMetrics,
  overrides: Partial<MonthlyAdminReportRecord> = {}
): MonthlyAdminReportRecord {
  const mode = overrides.template_mode || 'truong_bgh';
  return {
    report_id: `MR-${metrics.month_key}`,
    month_key: metrics.month_key,
    status: 'draft',
    included_sections: [...ALL_MONTHLY_REPORT_SECTION_KEYS],
    template_mode: mode,
    docx_meta: getDefaultDocxMeta(metrics.month_key, mode),
    nhan_dinh_noi_bat: '- Các khối hoàn thành đúng tiến độ tháng 12/2026.',
    kho_khan_vuong_mac: '- Còn 1 đầu việc quá hạn và 1 thiết bị hỏng cần khắc phục.',
    kien_nghi_ke_hoach: '- Tiếp tục đẩy nhanh đối soát 3% CME và bảo trì mô hình.',
    metrics_snapshot: metrics,
    updated_by: 'Nguyễn Như Quỳnh',
    updated_at: '2026-12-15T09:00:00.000Z',
    ...overrides,
  };
}

describe('extractYmd & isDateInMonth', () => {
  it('chuẩn hóa chính xác YYYY-MM-DD, dd/mm/yyyy và ISO timestamp theo GMT+7', () => {
    expect(extractYmd('2026-12-05')).toBe('2026-12-05');
    expect(extractYmd('05/12/2026')).toBe('2026-12-05');
    // 2026-11-30T17:30:00.000Z => 2026-12-01 00:30 GMT+7
    expect(extractYmd('2026-11-30T17:30:00.000Z')).toBe('2026-12-01');
    expect(isDateInMonth('2026-11-30T17:30:00.000Z', '2026-12')).toBe(true);
    expect(isDateInMonth('2026-11-30T16:59:00.000Z', '2026-12')).toBe(false);
  });
});

describe('aggregateMonthlyAdminMetrics', () => {
  it('lọc đúng tháng YYYY-MM, bỏ buổi Đã hủy, tính giờ giảng, 3% CME VNĐ và đếm đủ 4 khối', () => {
    const sources = buildRichSampleSources();
    const metrics = aggregateMonthlyAdminMetrics('2026-12', {
      ...sources,
      referenceDateYmd: '2026-12-15',
    });

    expect(metrics.month_key).toBe('2026-12');
    expect(metrics.month_label).toBe('12/2026');

    // 1. Khối Hành chính
    expect(metrics.hanh_chinh.eoffice_total).toBe(2);
    expect(metrics.hanh_chinh.eoffice_completed).toBe(1);
    expect(metrics.hanh_chinh.eoffice_tracking).toBe(1);
    expect(metrics.hanh_chinh.meetings_count).toBe(1);
    expect(metrics.hanh_chinh.tasks_total).toBe(3);
    expect(metrics.hanh_chinh.tasks_done).toBe(1);
    expect(metrics.hanh_chinh.tasks_in_progress).toBe(1);
    expect(metrics.hanh_chinh.tasks_pending).toBe(1);
    expect(metrics.hanh_chinh.tasks_overdue).toBe(1);
    expect(metrics.hanh_chinh.cme_total_revenue_vnd).toBe(100_000_000);
    expect(metrics.hanh_chinh.cme_indirect_3pct_vnd).toBe(3_000_000);

    // 2. Khối Đào tạo (bỏ S-CANCEL, S-PREV, S-NEXT)
    expect(metrics.dao_tao.sessions_total).toBe(5);
    expect(metrics.dao_tao.sessions_teaching).toBe(3);
    expect(metrics.dao_tao.sessions_exam).toBe(1);
    expect(metrics.dao_tao.sessions_meeting).toBe(1);
    expect(metrics.dao_tao.teaching_hours_total).toBe(6); // 2.5 + 1.5 + 2.0
    expect(metrics.dao_tao.top_departments).toEqual([
      { department: 'Bộ môn Nội tổng quát', sessions: 2, hours: 4 },
      { department: 'Bộ môn Ngoại tổng quát', sessions: 1, hours: 2 },
    ]);
    expect(metrics.dao_tao.sim_classes_total).toBe(2); // bỏ SC-CANCEL & SC-PREV
    expect(metrics.dao_tao.sim_classes_approved).toBe(1);
    expect(metrics.dao_tao.sim_classes_pending).toBe(1);
    expect(metrics.dao_tao.sim_students_total).toBe(55); // 30 + 25
    expect(metrics.dao_tao.cme_courses_active).toBe(2); // CME-1 & CME-2
    expect(metrics.dao_tao.cme_registrations_count).toBe(2); // REG-1 & REG-2 (bỏ REG-CANCEL & REG-NEXT)

    // 3. Khối Kỹ thuật
    expect(metrics.ky_thuat.rooms_total_active).toBe(3); // bỏ R-OLD
    expect(metrics.ky_thuat.rooms_used_count).toBe(3); // R-701, R-702, R-801 (từ SC-2)
    expect(metrics.ky_thuat.room_assignments_count).toBe(6); // 4 sessions có room_id + 2 sim classes
    expect(metrics.ky_thuat.equipment_total).toBe(4); // bỏ Thanh lý
    expect(metrics.ky_thuat.equipment_operational).toBe(2);
    expect(metrics.ky_thuat.equipment_maintenance).toBe(1);
    expect(metrics.ky_thuat.equipment_broken).toBe(1);
    expect(metrics.ky_thuat.maintenance_logs_in_month).toBe(1);
    expect(metrics.ky_thuat.incidents_in_month).toBe(2);

    // 4. Khối Nghiên cứu
    expect(metrics.nghien_cuu.projects_total).toBe(4);
    expect(metrics.nghien_cuu.projects_idea).toBe(1);
    expect(metrics.nghien_cuu.projects_in_progress).toBe(1);
    expect(metrics.nghien_cuu.projects_accepted).toBe(1);
    expect(metrics.nghien_cuu.projects_published).toBe(1);
  });

  it('tự động tính doanh thu CME và 3% gián tiếp từ CmeRegistrations đã xác nhận khi chưa có CmeSettlements', () => {
    const sources = buildRichSampleSources();
    sources.snapshot.CmeSettlements = [];

    const metrics = aggregateMonthlyAdminMetrics('2026-12', {
      ...sources,
      referenceDateYmd: '2026-12-15',
    });

    // Chỉ REG-1 đã xác nhận trong tháng 12 (3.000.000 đ) -> 3% = 90.000 đ
    expect(metrics.hanh_chinh.cme_total_revenue_vnd).toBe(3_000_000);
    expect(metrics.hanh_chinh.cme_indirect_3pct_vnd).toBe(90_000);
  });
});

describe('buildRuleBasedNarrative', () => {
  it('chỉ đề cập đúng các khối có trong included_sections và phản ánh số liệu thật', () => {
    const sources = buildRichSampleSources();
    const metrics = aggregateMonthlyAdminMetrics('2026-12', {
      ...sources,
      referenceDateYmd: '2026-12-15',
    });

    const onlyAdmin = buildRuleBasedNarrative('2026-12', metrics, ['hanh_chinh']);
    expect(onlyAdmin.nhan_dinh_noi_bat).toContain('Hành chính & E-Office');
    expect(onlyAdmin.nhan_dinh_noi_bat).toContain('2 phiếu trình/văn bản');
    expect(onlyAdmin.nhan_dinh_noi_bat).toContain('100.000.000 đ');
    expect(onlyAdmin.nhan_dinh_noi_bat).toContain('3.000.000 đ');
    expect(onlyAdmin.nhan_dinh_noi_bat).not.toContain('Đào tạo & Mô phỏng');
    expect(onlyAdmin.nhan_dinh_noi_bat).not.toContain('Kỹ thuật & Vật tư');
    expect(onlyAdmin.nhan_dinh_noi_bat).not.toContain('Nghiên cứu Khoa học');
    expect(onlyAdmin.kho_khan_vuong_mac).toContain('1 đầu việc sau họp quá hạn');
    expect(onlyAdmin.kien_nghi_ke_hoach).toContain('3% CME');

    const allFour = buildRuleBasedNarrative('2026-12', metrics, ALL_MONTHLY_REPORT_SECTION_KEYS);
    expect(allFour.nhan_dinh_noi_bat).toContain('Hành chính & E-Office');
    expect(allFour.nhan_dinh_noi_bat).toContain('Đào tạo & Mô phỏng');
    expect(allFour.nhan_dinh_noi_bat).toContain('Bộ môn Nội tổng quát');
    expect(allFour.nhan_dinh_noi_bat).toContain('Kỹ thuật & Vật tư');
    expect(allFour.nhan_dinh_noi_bat).toContain('Nghiên cứu Khoa học');
  });
});

describe('monthly-report-storage (local JSON an toàn, không làm bẩn repo)', () => {
  let existedBefore = false;
  let originalContent: string | null = null;
  let originalDataMode: string | undefined;

  beforeEach(() => {
    originalDataMode = process.env.DATA_MODE;
    process.env.DATA_MODE = 'local';
    existedBefore = fs.existsSync(MONTHLY_REPORTS_FILE);
    originalContent = existedBefore ? fs.readFileSync(MONTHLY_REPORTS_FILE, 'utf-8') : null;
  });

  afterEach(() => {
    if (originalDataMode === undefined) {
      delete process.env.DATA_MODE;
    } else {
      process.env.DATA_MODE = originalDataMode;
    }

    if (existedBefore && originalContent !== null) {
      fs.writeFileSync(MONTHLY_REPORTS_FILE, originalContent, 'utf-8');
    } else if (!existedBefore && fs.existsSync(MONTHLY_REPORTS_FILE)) {
      fs.unlinkSync(MONTHLY_REPORTS_FILE);
    }
  });

  it('lưu nháp (draft) -> đọc lại -> chốt sổ (finalized) -> giữ nguyên metrics_snapshot', async () => {
    const metrics = aggregateMonthlyAdminMetrics('2099-05', {
      ...buildRichSampleSources(),
      referenceDateYmd: '2099-05-20',
    });

    const draft = makeSampleRecord(metrics, {
      report_id: 'MR-2099-05',
      month_key: '2099-05',
      status: 'draft',
    });

    const savedDraft = await upsertMonthlyReport(draft);
    expect(savedDraft.storageMode).toBe('local');
    expect(savedDraft.report.status).toBe('draft');

    const loadedDraft = await getMonthlyReport('2099-05');
    expect(loadedDraft.report).not.toBeNull();
    expect(loadedDraft.report?.status).toBe('draft');
    expect(loadedDraft.report?.metrics_snapshot).toEqual(metrics);

    const finalizedRecord: MonthlyAdminReportRecord = {
      ...loadedDraft.report!,
      status: 'finalized',
      finalized_by: 'BS. Nguyễn Minh Luân',
      finalized_at: '2099-05-31T16:30:00.000Z',
    };

    await upsertMonthlyReport(finalizedRecord);
    const loadedFinal = await getMonthlyReport('2099-05');
    expect(loadedFinal.report?.status).toBe('finalized');
    expect(loadedFinal.report?.finalized_by).toBe('BS. Nguyễn Minh Luân');
    expect(loadedFinal.report?.metrics_snapshot).toEqual(metrics);

    const listed = await listMonthlyReports();
    expect(listed.reports.some((r) => r.month_key === '2099-05' && r.status === 'finalized')).toBe(
      true
    );
  });
});

describe('buildMonthlyAdminReportDocx', () => {
  it('trả về Buffer hợp lệ có PK zip header cho cả 2 mẫu với 1 khối và cả 4 khối', async () => {
    const metrics = aggregateMonthlyAdminMetrics('2026-12', {
      ...buildRichSampleSources(),
      referenceDateYmd: '2026-12-15',
    });

    const cases: Array<{
      mode: 'truong_bgh' | 'giao_ban_noi_bo';
      sections: MonthlyAdminReportRecord['included_sections'];
    }> = [
      { mode: 'truong_bgh', sections: ['hanh_chinh'] },
      { mode: 'truong_bgh', sections: [...ALL_MONTHLY_REPORT_SECTION_KEYS] },
      { mode: 'giao_ban_noi_bo', sections: ['dao_tao'] },
      { mode: 'giao_ban_noi_bo', sections: [...ALL_MONTHLY_REPORT_SECTION_KEYS] },
    ];

    for (const c of cases) {
      const record = makeSampleRecord(metrics, {
        template_mode: c.mode,
        included_sections: c.sections,
      });
      const buf = await buildMonthlyAdminReportDocx(record);
      expect(Buffer.isBuffer(buf)).toBe(true);
      expect(buf.length).toBeGreaterThan(2000);
      expect(buf[0]).toBe(0x50); // 'P'
      expect(buf[1]).toBe(0x4b); // 'K'
    }
  });
});

describe('RBAC & API routes (/api/monthly-reports, /suggest, /export-docx)', () => {
  let existedBefore = false;
  let originalContent: string | null = null;
  let originalDataMode: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    originalDataMode = process.env.DATA_MODE;
    process.env.DATA_MODE = 'local';
    existedBefore = fs.existsSync(MONTHLY_REPORTS_FILE);
    originalContent = existedBefore ? fs.readFileSync(MONTHLY_REPORTS_FILE, 'utf-8') : null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDataMode === undefined) {
      delete process.env.DATA_MODE;
    } else {
      process.env.DATA_MODE = originalDataMode;
    }
    if (existedBefore && originalContent !== null) {
      fs.writeFileSync(MONTHLY_REPORTS_FILE, originalContent, 'utf-8');
    } else if (!existedBefore && fs.existsSync(MONTHLY_REPORTS_FILE)) {
      fs.unlinkSync(MONTHLY_REPORTS_FILE);
    }
  });

  it('trả 401 khi chưa đăng nhập trên các endpoint monthly-reports', async () => {
    mockGetCurrentUser.mockResolvedValue(null);

    const r1 = await getMonthlyReportsRoute(
      new Request('http://localhost:3000/api/monthly-reports?month=2026-12')
    );
    expect(r1.status).toBe(401);

    const r2 = await postMonthlyReportsRoute(
      new Request('http://localhost:3000/api/monthly-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_draft', month_key: '2026-12' }),
      })
    );
    expect(r2.status).toBe(401);

    const r3 = await postSuggestRoute(
      new Request('http://localhost:3000/api/monthly-reports/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month_key: '2026-12' }),
      })
    );
    expect(r3.status).toBe(401);

    const r4 = await postExportDocxRoute(
      new Request('http://localhost:3000/api/monthly-reports/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month_key: '2026-12' }),
      })
    );
    expect(r4.status).toBe(401);
  });

  it('trả 403 khi tài khoản là GIANG_VIEN ngoài Hành chính / Ban Lãnh đạo / Admin', async () => {
    mockGetCurrentUser.mockResolvedValue(
      makeUser({
        vai_tro: [ROLES.GIANG_VIEN],
        don_vi: UNITS.BO_MON,
      })
    );

    const r1 = await getMonthlyReportsRoute(
      new Request('http://localhost:3000/api/monthly-reports?month=2026-12')
    );
    expect(r1.status).toBe(403);

    const r2 = await postSuggestRoute(
      new Request('http://localhost:3000/api/monthly-reports/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month_key: '2026-12' }),
      })
    );
    expect(r2.status).toBe(403);

    const r3 = await postExportDocxRoute(
      new Request('http://localhost:3000/api/monthly-reports/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month_key: '2026-12' }),
      })
    );
    expect(r3.status).toBe(403);
  });

  it('endpoint /api/monthly-reports/suggest tự động fallback sang rule_based_fallback khi AI Local Tầng 1 lỗi/timeout', async () => {
    mockGetCurrentUser.mockResolvedValue(
      makeUser({
        vai_tro: [ROLES.HANH_CHINH],
        don_vi: UNITS.HANH_CHINH,
        ho_ten: 'Nguyễn Như Quỳnh',
      })
    );

    const metrics = aggregateMonthlyAdminMetrics('2026-12', {
      ...buildRichSampleSources(),
      referenceDateYmd: '2026-12-15',
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ETIMEDOUT: Gemma4 local timeout'));

    const res = await postSuggestRoute(
      new Request('http://localhost:3000/api/monthly-reports/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_key: '2026-12',
          included_sections: ['hanh_chinh', 'dao_tao'],
          metrics,
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      source: string;
      suggestion: {
        nhan_dinh_noi_bat: string;
        kho_khan_vuong_mac: string;
        kien_nghi_ke_hoach: string;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.source).toBe('rule_based_fallback');
    expect(json.suggestion.nhan_dinh_noi_bat).toContain('Hành chính & E-Office');
    expect(json.suggestion.nhan_dinh_noi_bat).toContain('Đào tạo & Mô phỏng');
    expect(json.suggestion.nhan_dinh_noi_bat).not.toContain('Nghiên cứu Khoa học');
  });

  it('chặn save_draft bằng 409 khi báo cáo đã chốt sổ (finalized) và cho xuất docx hợp lệ', async () => {
    mockGetCurrentUser.mockResolvedValue(
      makeUser({
        vai_tro: [ROLES.ADMIN],
        don_vi: UNITS.BAN_LANH_DAO,
        ho_ten: 'Trịnh Trung Tiến',
      })
    );

    const metrics = aggregateMonthlyAdminMetrics('2099-06', {
      ...buildRichSampleSources(),
      referenceDateYmd: '2099-06-15',
    });
    mockLoadLiveMonthlyMetrics.mockResolvedValue(metrics);

    // Chốt sổ
    const finRes = await postMonthlyReportsRoute(
      new Request('http://localhost:3000/api/monthly-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'finalize',
          month_key: '2099-06',
          included_sections: ['hanh_chinh', 'dao_tao'],
          template_mode: 'truong_bgh',
          nhan_dinh_noi_bat: '- Kết quả tốt.',
        }),
      })
    );
    expect(finRes.status).toBe(200);

    // Thử save_draft khi đã chốt sổ -> 409
    const conflictRes = await postMonthlyReportsRoute(
      new Request('http://localhost:3000/api/monthly-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_draft',
          month_key: '2099-06',
        }),
      })
    );
    expect(conflictRes.status).toBe(409);

    // Xuất DOCX từ báo cáo đã lưu
    const exportRes = await postExportDocxRoute(
      new Request('http://localhost:3000/api/monthly-reports/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month_key: '2099-06' }),
      })
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('Content-Type')).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const bytes = new Uint8Array(await exportRes.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});
