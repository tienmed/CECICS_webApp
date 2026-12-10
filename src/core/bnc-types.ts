export type BncGender = 'Nam' | 'Nữ';

export type BncStatus = 'Đang hoạt động' | 'Tạm ngưng' | 'Đã hủy hợp đồng';

export interface StandardizedPatient {
  bnc_id: string;
  stt: number;
  ho_ten: string;
  gioi_tinh: BncGender;
  nam_sinh: number;
  so_dien_thoai: string;
  ky_nang_vai_dien: string;
  nam_hop_dong: number;
  trang_thai: BncStatus;
  ly_do_huy: string;
  ghi_chu: string;
  tao_luc: string;
  cap_nhat_luc: string;
  cap_nhat_boi: string;
}

export type BncTargetKind = 'session' | 'sim_class';

export interface BncAssignment {
  assignment_id: string;
  target_kind: BncTargetKind;
  target_id: string; // session_id hoặc sim_id
  ngay: string; // YYYY-MM-DD
  gio_bd: string; // HH:mm
  gio_kt: string; // HH:mm
  tieu_de_buoi: string; // Học phần / Nội dung lớp mô phỏng
  lop: string;
  phong: string;
  bnc_id: string;
  vai_dien: string; // Kịch bản / trạm OSCE (tùy chọn)
  ghi_chu: string;
  trang_thai: 'Đã điều phối' | 'Đã hủy';
  tao_boi: string;
  tao_luc: string;
  cap_nhat_luc: string;
}

export interface BncConflict {
  bnc_id: string;
  bnc_name: string;
  conflicting_assignment: BncAssignment;
}

export function normalizeBncName(name: string): string {
  return String(name || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

export function bncDedupKey(ho_ten: string, nam_sinh: number): string {
  return `${normalizeBncName(ho_ten).toLowerCase()}|${Number(nam_sinh) || 0}`;
}

export function timeToMinutes(hhmm: string): number {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Kiểm tra xung đột lịch điều phối của 1 BNC trên cùng ngày:
 * Giao thoa khoảng thời gian chuẩn (startA < endB && endA > startB).
 */
export function findBncScheduleConflicts(
  assignments: BncAssignment[],
  bncIds: string[],
  ngay: string,
  gio_bd: string,
  gio_kt: string,
  excludeTarget?: { target_kind: BncTargetKind; target_id: string },
  patientMap?: Map<string, StandardizedPatient>
): BncConflict[] {
  const startA = timeToMinutes(gio_bd);
  const endA = timeToMinutes(gio_kt);
  if (!ngay || startA < 0 || endA < 0 || startA >= endA) return [];

  const targetSet = new Set(bncIds);
  const conflicts: BncConflict[] = [];

  for (const a of assignments) {
    if (a.trang_thai === 'Đã hủy') continue;
    if (!targetSet.has(a.bnc_id)) continue;
    if (a.ngay !== ngay) continue;
    if (
      excludeTarget &&
      a.target_kind === excludeTarget.target_kind &&
      a.target_id === excludeTarget.target_id
    ) {
      continue;
    }
    const startB = timeToMinutes(a.gio_bd);
    const endB = timeToMinutes(a.gio_kt);
    if (startB < 0 || endB < 0) continue;
    if (startA < endB && endA > startB) {
      conflicts.push({
        bnc_id: a.bnc_id,
        bnc_name: patientMap?.get(a.bnc_id)?.ho_ten || a.bnc_id,
        conflicting_assignment: a,
      });
    }
  }
  return conflicts;
}

export interface ParsedBulkBncRow {
  stt?: number;
  ho_ten: string;
  gioi_tinh: BncGender;
  nam_sinh: number;
  so_dien_thoai?: string;
  ky_nang_vai_dien?: string;
  ghi_chu?: string;
}

export interface BncAgeGroupMetric {
  key: 'UNDER_30' | '30_45' | '46_60' | '61_70' | 'OVER_70';
  label: string;
  male: number;
  female: number;
  total: number;
  pct: number;
  assignments: number;
}

export interface BncPatientActivityRow {
  patient: StandardizedPatient;
  age: number;
  ageGroupLabel: string;
  totalAssignments: number;
  completedAssignments: number;
  upcomingAssignments: number;
  totalHours: number;
  lastDate: string; // YYYY-MM-DD hoặc ''
  nextDate: string; // YYYY-MM-DD hoặc ''
  assignments: BncAssignment[];
}

export interface BncMonthlyActivityMetric {
  monthKey: string; // YYYY-MM
  label: string; // mm/yyyy
  sessions: number;
  uniqueBnc: number;
  hours: number;
}

export interface BncAnalyticsSummary {
  refYear: number;
  today: string;
  totalPatients: number;
  activePatients: number;
  pausedPatients: number;
  cancelledPatients: number;
  gender: {
    male: number;
    female: number;
    malePct: number;
    femalePct: number;
    maleAssignments: number;
    femaleAssignments: number;
  };
  ageStats: {
    avg: number;
    median: number;
    min: number;
    max: number;
    groups: BncAgeGroupMetric[];
  };
  activity: {
    totalAssignments: number;
    completedAssignments: number;
    upcomingAssignments: number;
    thisMonthAssignments: number;
    totalHours: number;
    activeBncWithAssignments: number;
    unassignedActiveBnc: number;
    utilizationRatePct: number;
    monthly: BncMonthlyActivityMetric[];
    perPatient: BncPatientActivityRow[];
  };
}

const AGE_GROUP_DEFS: Array<{
  key: BncAgeGroupMetric['key'];
  label: string;
  match: (age: number) => boolean;
}> = [
  { key: 'UNDER_30', label: '< 30 tuổi', match: (a) => a < 30 },
  { key: '30_45', label: '30–45 tuổi', match: (a) => a >= 30 && a <= 45 },
  { key: '46_60', label: '46–60 tuổi', match: (a) => a >= 46 && a <= 60 },
  { key: '61_70', label: '61–70 tuổi', match: (a) => a >= 61 && a <= 70 },
  { key: 'OVER_70', label: '> 70 tuổi', match: (a) => a > 70 },
];

export function classifyBncAgeGroup(age: number): { key: BncAgeGroupMetric['key']; label: string } {
  for (const def of AGE_GROUP_DEFS) {
    if (def.match(age)) return { key: def.key, label: def.label };
  }
  return { key: 'OVER_70', label: '> 70 tuổi' };
}

export function computeAssignmentDurationHours(gio_bd: string, gio_kt: string): number {
  const s = timeToMinutes(gio_bd);
  const e = timeToMinutes(gio_kt);
  if (s < 0 || e < 0 || e <= s) return 0;
  return Math.round(((e - s) / 60) * 100) / 100;
}

/**
 * Tính toàn bộ chỉ số nhân khẩu học (giới tính, nhóm tuổi) và theo dõi hoạt động điều phối BNC.
 * @param patients Danh sách hồ sơ BNC
 * @param assignments Danh sách phân công BNC
 * @param todayYmd Ngày tham chiếu định dạng YYYY-MM-DD (theo GMT+7)
 */
export function computeBncAnalytics(
  patients: StandardizedPatient[],
  assignments: BncAssignment[],
  todayYmd: string
): BncAnalyticsSummary {
  const refYear = Number(todayYmd.slice(0, 4)) || new Date().getFullYear();
  const curMonthKey = todayYmd.slice(0, 7);

  const active = patients.filter((p) => p.trang_thai === 'Đang hoạt động');
  const paused = patients.filter((p) => p.trang_thai === 'Tạm ngưng');
  const cancelled = patients.filter((p) => p.trang_thai === 'Đã hủy hợp đồng');

  const activeAssignments = assignments.filter((a) => a.trang_thai !== 'Đã hủy');
  const patientMap = new Map(patients.map((p) => [p.bnc_id, p]));

  // Nhóm phân công theo bnc_id
  const assignsByBnc = new Map<string, BncAssignment[]>();
  for (const a of activeAssignments) {
    const list = assignsByBnc.get(a.bnc_id) || [];
    list.push(a);
    assignsByBnc.set(a.bnc_id, list);
  }

  // Giới tính trên nhóm Đang hoạt động
  const male = active.filter((p) => p.gioi_tinh === 'Nam').length;
  const female = active.filter((p) => p.gioi_tinh === 'Nữ').length;
  const activeCount = active.length;
  const malePct = activeCount > 0 ? Math.round((male / activeCount) * 1000) / 10 : 0;
  const femalePct = activeCount > 0 ? Math.round((female / activeCount) * 1000) / 10 : 0;

  let maleAssignments = 0;
  let femaleAssignments = 0;
  for (const a of activeAssignments) {
    const p = patientMap.get(a.bnc_id);
    if (p?.gioi_tinh === 'Nam') maleAssignments++;
    else if (p?.gioi_tinh === 'Nữ') femaleAssignments++;
  }

  // Chỉ số tuổi trên nhóm Đang hoạt động
  const ages = active
    .map((p) => (p.nam_sinh > 1900 ? Math.max(0, refYear - p.nam_sinh) : -1))
    .filter((a) => a >= 0)
    .sort((a, b) => a - b);

  const avg = ages.length > 0 ? Math.round((ages.reduce((s, x) => s + x, 0) / ages.length) * 10) / 10 : 0;
  const median =
    ages.length === 0
      ? 0
      : ages.length % 2 === 1
        ? ages[Math.floor(ages.length / 2)]
        : Math.round(((ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2) * 10) / 10;
  const min = ages.length > 0 ? ages[0] : 0;
  const max = ages.length > 0 ? ages[ages.length - 1] : 0;

  // Nhóm tuổi (Nam / Nữ / Tổng / Lượt điều phối)
  const groups: BncAgeGroupMetric[] = AGE_GROUP_DEFS.map((def) => {
    const members = active.filter((p) => {
      const age = p.nam_sinh > 1900 ? Math.max(0, refYear - p.nam_sinh) : 0;
      return def.match(age);
    });
    const mCount = members.filter((p) => p.gioi_tinh === 'Nam').length;
    const fCount = members.filter((p) => p.gioi_tinh === 'Nữ').length;
    const total = members.length;
    const memberIds = new Set(members.map((p) => p.bnc_id));
    const groupAssigns = activeAssignments.filter((a) => memberIds.has(a.bnc_id)).length;
    return {
      key: def.key,
      label: def.label,
      male: mCount,
      female: fCount,
      total,
      pct: activeCount > 0 ? Math.round((total / activeCount) * 1000) / 10 : 0,
      assignments: groupAssigns,
    };
  });

  // Hoạt động tổng hợp
  let completedAssignments = 0;
  let upcomingAssignments = 0;
  let thisMonthAssignments = 0;
  let totalHours = 0;

  const monthlyMap = new Map<string, { sessions: number; bncSet: Set<string>; hours: number }>();

  for (const a of activeAssignments) {
    const hrs = computeAssignmentDurationHours(a.gio_bd, a.gio_kt);
    totalHours += hrs;
    if (a.ngay < todayYmd) completedAssignments++;
    else upcomingAssignments++;
    if (a.ngay.startsWith(curMonthKey)) thisMonthAssignments++;

    const mk = a.ngay.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      const cur = monthlyMap.get(mk) || { sessions: 0, bncSet: new Set<string>(), hours: 0 };
      cur.sessions += 1;
      cur.bncSet.add(a.bnc_id);
      cur.hours += hrs;
      monthlyMap.set(mk, cur);
    }
  }

  totalHours = Math.round(totalHours * 10) / 10;

  const monthly: BncMonthlyActivityMetric[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([monthKey, val]) => ({
      monthKey,
      label: `${monthKey.slice(5, 7)}/${monthKey.slice(0, 4)}`,
      sessions: val.sessions,
      uniqueBnc: val.bncSet.size,
      hours: Math.round(val.hours * 10) / 10,
    }));

  // Bảng hoạt động từng BNC
  const perPatient: BncPatientActivityRow[] = patients.map((p) => {
    const age = p.nam_sinh > 1900 ? Math.max(0, refYear - p.nam_sinh) : 0;
    const list = [...(assignsByBnc.get(p.bnc_id) || [])].sort(
      (a, b) => b.ngay.localeCompare(a.ngay) || b.gio_bd.localeCompare(a.gio_bd)
    );
    const completed = list.filter((a) => a.ngay < todayYmd);
    const upcoming = list.filter((a) => a.ngay >= todayYmd).sort((a, b) => a.ngay.localeCompare(b.ngay));
    const hrs = Math.round(list.reduce((s, a) => s + computeAssignmentDurationHours(a.gio_bd, a.gio_kt), 0) * 10) / 10;
    return {
      patient: p,
      age,
      ageGroupLabel: classifyBncAgeGroup(age).label,
      totalAssignments: list.length,
      completedAssignments: completed.length,
      upcomingAssignments: upcoming.length,
      totalHours: hrs,
      lastDate: completed[0]?.ngay || '',
      nextDate: upcoming[0]?.ngay || '',
      assignments: list,
    };
  });

  const activeBncWithAssignments = active.filter((p) => (assignsByBnc.get(p.bnc_id)?.length || 0) > 0).length;
  const unassignedActiveBnc = Math.max(0, activeCount - activeBncWithAssignments);
  const utilizationRatePct = activeCount > 0 ? Math.round((activeBncWithAssignments / activeCount) * 1000) / 10 : 0;

  return {
    refYear,
    today: todayYmd,
    totalPatients: patients.length,
    activePatients: activeCount,
    pausedPatients: paused.length,
    cancelledPatients: cancelled.length,
    gender: {
      male,
      female,
      malePct,
      femalePct,
      maleAssignments,
      femaleAssignments,
    },
    ageStats: {
      avg,
      median,
      min,
      max,
      groups,
    },
    activity: {
      totalAssignments: activeAssignments.length,
      completedAssignments,
      upcomingAssignments,
      thisMonthAssignments,
      totalHours,
      activeBncWithAssignments,
      unassignedActiveBnc,
      utilizationRatePct,
      monthly,
      perPatient,
    },
  };
}

/**
 * Phân tích văn bản dán từ Excel / Google Sheets:
 * Hỗ trợ cả 2 định dạng phổ biến:
 *  - Mẫu HĐ 2026: STT | HỌ VÀ TÊN | NAM (x) | NỮ (x) | NĂM SINH [| SĐT | Ghi chú]
 *  - Mẫu gọn:     [STT |] HỌ VÀ TÊN | Nam/Nữ | NĂM SINH [| SĐT | Ghi chú]
 */
export function parseBulkBncText(rawText: string): {
  rows: ParsedBulkBncRow[];
  skipped: string[];
} {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const rows: ParsedBulkBncRow[] = [];
  const skipped: string[] = [];

  for (const line of lines) {
    const cols = line.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : line.split(/[;|,]/).map((c) => c.trim());

    const joinedLower = cols.join(' ').toLowerCase();
    // Bỏ qua dòng tiêu đề
    if (
      joinedLower.includes('họ và tên') ||
      joinedLower.includes('ho va ten') ||
      joinedLower.includes('giới tính') ||
      joinedLower.includes('năm sinh') ||
      (cols.every((c) => !c || /^(nam|nữ|nu|stt)$/i.test(c)))
    ) {
      continue;
    }

    let stt: number | undefined;
    let ho_ten = '';
    let gioi_tinh: BncGender | '' = '';
    let nam_sinh = 0;
    let so_dien_thoai = '';
    let ghi_chu = '';

    // Kiểm tra cột đầu có phải STT không
    let offset = 0;
    if (/^\d+$/.test(cols[0]) && cols.length >= 3) {
      stt = Number(cols[0]);
      offset = 1;
    }

    ho_ten = normalizeBncName(cols[offset] || '');
    if (!ho_ten || /^\d+$/.test(ho_ten)) {
      skipped.push(line);
      continue;
    }

    const c1 = (cols[offset + 1] || '').toLowerCase();
    const c2 = (cols[offset + 2] || '').toLowerCase();
    const c3 = (cols[offset + 3] || '').toLowerCase();

    // Dạng 2 cột giới tính (NAM | NỮ | NĂM SINH): một trong hai cột là 'x'/'1'/'✓' và cột thứ 3 là năm sinh 4 chữ số
    const isMark = (v: string) => /^(x|✓|✔|1|có|co|nam|nữ|nu)$/i.test(v);
    if (/^(19|20)\d{2}$/.test(c3)) {
      if (isMark(c1) && !c2) gioi_tinh = 'Nam';
      else if (!c1 && isMark(c2)) gioi_tinh = 'Nữ';
      else if (c1 === 'x') gioi_tinh = 'Nam';
      else if (c2 === 'x') gioi_tinh = 'Nữ';
      nam_sinh = Number(c3);
      so_dien_thoai = cols[offset + 4] || '';
      ghi_chu = cols[offset + 5] || '';
    } else if (/^(19|20)\d{2}$/.test(c2)) {
      // Dạng 1 cột giới tính (Nam/Nữ | Năm sinh)
      if (/^nam$|^m$/i.test(c1)) gioi_tinh = 'Nam';
      else if (/^nữ$|^nu$|^f$/i.test(c1)) gioi_tinh = 'Nữ';
      nam_sinh = Number(c2);
      so_dien_thoai = cols[offset + 3] || '';
      ghi_chu = cols[offset + 4] || '';
    } else {
      // Thử tìm năm sinh 4 chữ số ở bất kỳ cột nào phía sau
      const yearIdx = cols.findIndex((c, i) => i > offset && /^(19|20)\d{2}$/.test(c));
      if (yearIdx !== -1) {
        nam_sinh = Number(cols[yearIdx]);
        const between = cols.slice(offset + 1, yearIdx);
        if (between.some((v) => /^nam$/i.test(v))) gioi_tinh = 'Nam';
        else if (between.some((v) => /^nữ$|^nu$/i.test(v))) gioi_tinh = 'Nữ';
        else if (between.length >= 2) {
          if (between[0]) gioi_tinh = 'Nam';
          else if (between[1]) gioi_tinh = 'Nữ';
        }
        so_dien_thoai = cols[yearIdx + 1] || '';
        ghi_chu = cols[yearIdx + 2] || '';
      }
    }

    if (!gioi_tinh || !nam_sinh) {
      skipped.push(line);
      continue;
    }

    rows.push({
      stt,
      ho_ten,
      gioi_tinh,
      nam_sinh,
      so_dien_thoai: so_dien_thoai.trim(),
      ghi_chu: ghi_chu.trim(),
    });
  }

  return { rows, skipped };
}
