export type MonthlyReportSectionKey = 'hanh_chinh' | 'dao_tao' | 'ky_thuat' | 'nghien_cuu';

export interface MonthlyReportSectionMeta {
  key: MonthlyReportSectionKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const MONTHLY_REPORT_SECTIONS: MonthlyReportSectionMeta[] = [
  {
    key: 'hanh_chinh',
    label: 'Khối Hành chính & Văn thư',
    shortLabel: 'Hành chính',
    description: 'Phiếu E-Office, biên bản họp giao ban, đầu việc phân công và phân bổ 3% CME.',
  },
  {
    key: 'dao_tao',
    label: 'Khối Đào tạo & Mô phỏng',
    shortLabel: 'Đào tạo',
    description: 'Lịch giảng dạy, coi thi, tổng giờ giảng, lớp mô phỏng và khóa đào tạo CME.',
  },
  {
    key: 'ky_thuat',
    label: 'Khối Kỹ thuật & Vật tư',
    shortLabel: 'Kỹ thuật',
    description: 'Khai thác phòng thực hành, tình trạng thiết bị mô phỏng, bảo trì và sự cố.',
  },
  {
    key: 'nghien_cuu',
    label: 'Khối Nghiên cứu Khoa học',
    shortLabel: 'NCKH',
    description: 'Tiến độ đề tài nghiên cứu, sáng kiến cải tiến và công bố khoa học tại CECICS.',
  },
];

export const ALL_MONTHLY_REPORT_SECTION_KEYS: MonthlyReportSectionKey[] = MONTHLY_REPORT_SECTIONS.map(
  (s) => s.key
);

export type MonthlyReportTemplateMode = 'truong_bgh' | 'giao_ban_noi_bo';

export type MonthlyReportStatus = 'draft' | 'finalized';

export interface MonthlyReportDocxMeta {
  so_hieu: string;
  ngay_bao_cao: string; // dd/mm/yyyy
  dia_danh: string;
  noi_nhan: string[];
  chuc_danh_ky: string;
  nguoi_ky: string;
}

export interface MonthlyAdminMetrics {
  month_key: string; // YYYY-MM
  month_label: string; // mm/yyyy
  generated_at: string; // ISO
  hanh_chinh: {
    eoffice_total: number;
    eoffice_completed: number;
    eoffice_tracking: number;
    eoffice_by_tag: Array<{ tag: string; count: number }>;
    eoffice_highlights: Array<{
      doc_number: string;
      subject: string;
      status: string;
      initiator_name: string;
    }>;
    meetings_count: number;
    tasks_total: number;
    tasks_done: number;
    tasks_in_progress: number;
    tasks_pending: number;
    tasks_overdue: number;
    cme_total_revenue_vnd: number;
    cme_indirect_3pct_vnd: number;
  };
  dao_tao: {
    sessions_total: number;
    sessions_teaching: number;
    sessions_exam: number;
    sessions_meeting: number;
    teaching_hours_total: number;
    sim_classes_total: number;
    sim_classes_approved: number;
    sim_classes_pending: number;
    sim_students_total: number;
    cme_courses_active: number;
    cme_registrations_count: number;
    top_departments: Array<{ department: string; sessions: number; hours: number }>;
    location_breakdown?: {
      at_center: { sessions: number; hours: number; classes_count: number };
      external: { sessions: number; hours: number; classes_count: number };
    };
    program_breakdown?: Array<{
      key: 'y_chinh_quy' | 'cu_nhan' | 'sau_dai_hoc' | 'lop_bo_mon' | 'cme' | 'khac';
      label: string;
      classes_count: number;
      sessions: number;
      hours: number;
      at_center_sessions: number;
      external_sessions: number;
      students: number;
    }>;
    classes_in_month?: Array<{
      name: string;
      program_label: string;
      location: 'Tại Trung tâm' | 'Nơi khác';
      department: string;
      sessions: number;
      hours: number;
      students?: number;
    }>;
  };
  ky_thuat: {
    rooms_total_active: number;
    rooms_used_count: number;
    room_assignments_count: number;
    equipment_total: number;
    equipment_operational: number;
    equipment_maintenance: number;
    equipment_broken: number;
    maintenance_logs_in_month: number;
    incidents_in_month: number;
    maintenance_by_type?: Array<{ loai: string; count: number }>;
    maintenance_details?: Array<{
      ngay_thuc_hien: string;
      equipment_name: string;
      loai: string;
      nguoi_thuc_hien: string;
      noi_dung: string;
      tinh_trang_sau: string;
    }>;
    incident_details?: Array<{
      ngay_bao: string;
      equipment_name: string;
      mo_ta: string;
      danh_gia: string;
      trang_thai: string;
    }>;
  };
  nghien_cuu: {
    projects_total: number;
    projects_idea: number;
    projects_in_progress: number;
    projects_accepted: number;
    projects_published: number;
    projects_list: Array<{
      id: string;
      ten_de_tai: string;
      chu_nhiem: string;
      trang_thai: string;
      linh_vuc: string;
      bo_mon_phoi_hop?: string;
      thoi_gian_bat_dau?: string;
      thoi_gian_du_kien_hoan_thanh?: string;
    }>;
    eoffice_nckh_count?: number;
    active_milestones_in_month?: number;
    activities_in_month?: Array<{
      ngay: string;
      loai: string;
      tieu_de: string;
      nguoi_phu_trach: string;
      trang_thai: string;
    }>;
  };
}

export interface MonthlyAdminReportRecord {
  report_id: string;
  month_key: string; // YYYY-MM
  status: MonthlyReportStatus;
  included_sections: MonthlyReportSectionKey[];
  template_mode: MonthlyReportTemplateMode;
  docx_meta: MonthlyReportDocxMeta;
  nhan_dinh_noi_bat: string;
  kho_khan_vuong_mac: string;
  kien_nghi_ke_hoach: string;
  metrics_snapshot: MonthlyAdminMetrics;
  updated_by: string;
  updated_at: string;
  finalized_by?: string;
  finalized_at?: string;
}

export interface MonthlyReportHistoryItem {
  report_id: string;
  month_key: string;
  month_label: string;
  status: MonthlyReportStatus;
  template_mode: MonthlyReportTemplateMode;
  included_sections: MonthlyReportSectionKey[];
  updated_by: string;
  updated_at: string;
  finalized_by?: string;
  finalized_at?: string;
}

export interface MonthlyReportNarrativeSuggestion {
  nhan_dinh_noi_bat: string;
  kho_khan_vuong_mac: string;
  kien_nghi_ke_hoach: string;
}

export function isValidMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '').trim());
}

export function formatMonthKeyLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!m) return monthKey;
  return `${m[2]}/${m[1]}`;
}

function getVnDateParts(now: Date = new Date()): { dd: string; mm: string; yyyy: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return {
    dd: get('day').padStart(2, '0'),
    mm: get('month').padStart(2, '0'),
    yyyy: get('year'),
  };
}

export function getCurrentVnMonthKey(now: Date = new Date()): string {
  const { mm, yyyy } = getVnDateParts(now);
  return `${yyyy}-${mm}`;
}

export function getTodayVnDateFormatted(now: Date = new Date()): string {
  const { dd, mm, yyyy } = getVnDateParts(now);
  return `${dd}/${mm}/${yyyy}`;
}

export function getDefaultDocxMeta(
  monthKey: string,
  mode: MonthlyReportTemplateMode,
  now: Date = new Date()
): MonthlyReportDocxMeta {
  const safeMonth = isValidMonthKey(monthKey) ? monthKey : getCurrentVnMonthKey(now);
  const [year, month] = safeMonth.split('-');
  const defaultSoHieu = `     /BC-CECICS-${month}${year.slice(-2)}`;

  if (mode === 'giao_ban_noi_bo') {
    return {
      so_hieu: defaultSoHieu,
      ngay_bao_cao: getTodayVnDateFormatted(now),
      dia_danh: 'TP. Hồ Chí Minh',
      noi_nhan: [
        'Ban Lãnh đạo Trung tâm;',
        'Các Khối Hành chính, Đào tạo, Kỹ thuật, NCKH;',
        'Lưu: VT.',
      ],
      chuc_danh_ky: 'PHỤ TRÁCH TRUNG TÂM',
      nguoi_ky: '',
    };
  }

  return {
    so_hieu: defaultSoHieu,
    ngay_bao_cao: getTodayVnDateFormatted(now),
    dia_danh: 'TP. Hồ Chí Minh',
    noi_nhan: [
      'Ban Giám hiệu (để b/c);',
      'Phòng Tổ chức - Hành chính;',
      'Lưu: VT, CECICS.',
    ],
    chuc_danh_ky: 'GIÁM ĐỐC',
    nguoi_ky: '',
  };
}
