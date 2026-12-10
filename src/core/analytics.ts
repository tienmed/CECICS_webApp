import {
  type DatabaseSnapshot,
  type EquipmentRecord,
  type SimClassRecord,
  type UserRecord,
  parseSettings,
  ROLES,
  UNITS,
} from './types';
import { parseRoomIds } from './conflict';
import { activeSimSessions, resolveSessionRoom } from './sim-sessions';
import { isCecicsInternalStaff } from './cecics-staff';
import {
  countWorkingDays,
  diffDaysYmd,
  durationHours,
  getPeriodRange,
  type PeriodKind,
  todayVnYmd,
  toVnDateTimeMs,
} from './time';
import {
  detectPendingEscalations,
  isEscalationActive,
  isEscalationCurrent,
  isEscalationExpired,
} from './escalations';

export {
  detectPendingEscalations,
  isEscalationActive,
  isEscalationCurrent,
  isEscalationExpired,
};

export interface RoomUtilizationRow {
  room_id: string;
  ten: string;
  campus_id: string;
  loai: string;
  suc_chua: number;
  sessionCount: number;
  bookedHours: number;
  capacityHours: number;
  utilizationPct: number;
  performanceStatus: 'Thấp' | 'Đạt chuẩn' | 'Cao';
}

export interface EquipmentGroupUsageRow {
  nhom: string;
  totalCount: number;
  activeCount: number;
  brokenCount: number;
  maintenanceCount: number;
  assignedClasses: number;
  requestedClasses: number;
}

function normalizeViText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

const EQUIPMENT_GROUP_KEYWORDS: { groupHint: string; keywords: string[] }[] = [
  {
    groupHint: 'sieu am',
    keywords: ['sieu am', 'doppler', 'voluson', 'dau do', 'x-quang', 'x quang', 'chan doan hinh anh', 'ct ', 'mri'],
  },
  {
    groupHint: 'hoi suc',
    keywords: [
      'hoi suc',
      'cap cuu',
      'cpr',
      'aed',
      'soc dien',
      'noi khi quan',
      'tho may',
      'monitor',
      'tim mach',
      'ecg',
      'dien tam do',
      'resusci',
      'simman',
    ],
  },
  {
    groupHint: 'tiem truyen',
    keywords: [
      'tiem',
      'truyen',
      'ven',
      'catheter',
      'khau',
      'phau thuat',
      'noi soi',
      'can thiep',
      'ong thong',
      'sinh thiet',
      'choc do',
    ],
  },
  {
    groupHint: 'san phu khoa',
    keywords: ['san ', 'phu khoa', 'sinh de', 'nhu nhi', 'so sinh', 'nhi khoa', 'tre em', 'tu cung', 'noelle', 'tory'],
  },
  {
    groupHint: 'tham kham',
    keywords: ['tham kham', 'kham ', 'ong nghe', 'huyet ap', 'soi tai', 'soi day mat', 'chan doan lam sang'],
  },
  {
    groupHint: 'noi that',
    keywords: ['giuong', 'xe day', 'tu thuoc', 'den mo', 'ban kham', 'noi that'],
  },
];

function inferRequestedEquipmentGroups(
  sc: SimClassRecord,
  db: DatabaseSnapshot,
  validGroups: Set<string>
): Set<string> {
  const matched = new Set<string>();
  const rawNames: string[] = [];

  if (sc.danh_muc_mo_hinh_json) {
    try {
      const parsed = JSON.parse(sc.danh_muc_mo_hinh_json);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const loai = normalizeViText(String((item as Record<string, unknown>).loai || ''));
          if (loai === 'vat_tu' || loai === 'vattu') continue;
          const ten = String((item as Record<string, unknown>).ten || '').trim();
          const nhom = String((item as Record<string, unknown>).nhom || '').trim();
          if (nhom && validGroups.has(nhom)) matched.add(nhom);
          if (ten) rawNames.push(ten);
        }
      }
    } catch {
      /* ignore invalid JSON and fall back to thiet_bi_yeu_cau */
    }
  }

  if (rawNames.length === 0 && sc.thiet_bi_yeu_cau) {
    for (const part of sc.thiet_bi_yeu_cau.split(/[+,;\n]/)) {
      const trimmed = part.trim();
      if (trimmed) rawNames.push(trimmed);
    }
  }

  if (rawNames.length === 0) return matched;

  const catalogEntries = db.EquipmentCatalogs.map((c) => ({
    nhom: c.nhom,
    normTen: normalizeViText(c.ten),
  })).filter((c) => c.nhom && validGroups.has(c.nhom) && c.normTen.length >= 4);

  const equipmentEntries = db.Equipment.map((e) => ({
    nhom: e.nhom,
    normTen: normalizeViText(e.ten),
  })).filter((e) => e.nhom && validGroups.has(e.nhom) && e.normTen.length >= 4);

  const validGroupList = Array.from(validGroups).map((nhom) => ({
    nhom,
    norm: normalizeViText(nhom),
  }));

  for (const name of rawNames) {
    const norm = normalizeViText(name);
    if (!norm) continue;
    let itemMatched = false;

    // 1. Direct match against EquipmentCatalogs / Equipment names
    for (const c of catalogEntries) {
      if (norm.includes(c.normTen) || c.normTen.includes(norm)) {
        matched.add(c.nhom);
        itemMatched = true;
      }
    }
    if (!itemMatched) {
      for (const e of equipmentEntries) {
        if (norm.includes(e.normTen) || e.normTen.includes(norm)) {
          matched.add(e.nhom);
          itemMatched = true;
        }
      }
    }

    // 2. Domain keyword fallback mapped to existing AMS group names
    if (!itemMatched) {
      for (const rule of EQUIPMENT_GROUP_KEYWORDS) {
        if (rule.keywords.some((kw) => norm.includes(kw))) {
          const target = validGroupList.find((g) => g.norm.includes(rule.groupHint));
          if (target) {
            matched.add(target.nhom);
            itemMatched = true;
          }
        }
      }
    }

    // 3. Last-resort fallback to general skills models group if item mentions "mo hinh"
    if (!itemMatched && norm.includes('mo hinh')) {
      const generalGroup = validGroupList.find((g) => g.norm.includes('ky nang chung'));
      if (generalGroup) matched.add(generalGroup.nhom);
    }
  }

  return matched;
}

export interface LecturerSessionDetail {
  session_id: string;
  ngay: string;
  gio_bd: string;
  gio_kt: string;
  loai: string;
  he: string;
  hoc_phan: string;
  bai_giang: string;
  room_id: string;
  room_names: string;
  campus_id: string;
  duration: number;
  isMakeUp: boolean;
  isCrossDept: boolean;
  notes: string;
}

export interface RoomSessionDetail {
  id: string;
  type: 'Session' | 'SimClass';
  ngay: string;
  gio_bd: string;
  gio_kt: string;
  title: string;
  instructorOrOrganizer: string;
  campus_id: string;
  duration: number;
}

export interface LecturerWorkloadRow {
  user_id: string;
  ho_ten: string;
  email: string;
  don_vi: string;
  bo_mon_id: string;
  bo_mon_ten: string;
  isCoreStaff: boolean;
  sessionCount: number;
  teachingHours: number;
  examHours: number;
  totalHours: number;
  hoursDH: number;
  hoursSDH: number;
  hoursCME: number;
  isCrossDept: boolean;
  isOverloaded: boolean;
  deviationPct: number;
  sessions: LecturerSessionDetail[];
}

export interface TechBalanceRow {
  user_id: string;
  ho_ten: string;
  simClassCount: number;
}

export interface DashboardMetrics {
  period: { start: string; end: string; label: string };
  summary: {
    totalSessions: number;
    totalTeachingHours: number;
    totalExamHours: number;
    totalSimClasses: number;
    unassignedRoomsInWindow: number;
    urgentUnassignedRooms: number;
    pendingSimReviews: number;
    lateSimPending: number;
    brokenEquipmentCount: number;
    longBrokenEquipment: EquipmentRecord[];
    openEscalations: number;
    pendingSwaps: number;
  };
  roomUtilization: RoomUtilizationRow[];
  equipmentGroups: EquipmentGroupUsageRow[];
  lecturerWorkload: LecturerWorkloadRow[];
  avgLecturerHours: number;
  techBalance: TechBalanceRow[];
  targetsComparison: {
    chi_tieu: string;
    label: string;
    target: number;
    actual: number;
    pct: number;
  }[];
}

export function computeDashboardMetrics(
  db: DatabaseSnapshot,
  opts: {
    periodKind: PeriodKind;
    year: number;
    periodIndex: number;
    campusId?: string; // '' or 'ALL' means all campuses
    now?: Date;
  }
): DashboardMetrics {
  const settings = parseSettings(db.Settings);
  const period = getPeriodRange(opts.periodKind, opts.year, opts.periodIndex);
  const now = opts.now ?? new Date();
  const today = todayVnYmd(now);
  const campusFilter = opts.campusId && opts.campusId !== 'ALL' ? opts.campusId : '';

  const inRange = (ymd: string) => ymd >= period.start && ymd <= period.end;
  const matchCampus = (cid: string) => !campusFilter || cid === campusFilter;

  const activeSessions = db.Sessions.filter(
    (s) => s.trang_thai !== 'Đã hủy' && inRange(s.ngay) && matchCampus(s.campus_id)
  );
  const activeSimSessionsMap = new Map<string, ReturnType<typeof activeSimSessions>>();
  const activeSims = db.SimClasses.filter((sc) => {
    if (sc.trang_thai === 'Đã hủy' || sc.trang_thai === 'Từ chối' || !matchCampus(sc.campus_id)) {
      return false;
    }
    const sessions = activeSimSessions(sc);
    const sessionsInPeriod = sessions.filter((ss) => inRange(ss.ngay));
    if (sessionsInPeriod.length > 0) {
      activeSimSessionsMap.set(sc.sim_id, sessionsInPeriod);
      return true;
    }
    if (sessions.length === 0) {
      const rangeHit =
        inRange(sc.ngay) || (Boolean(sc.ngay_kt) && sc.ngay <= period.end && sc.ngay_kt >= period.start);
      if (rangeHit) {
        activeSimSessionsMap.set(sc.sim_id, []);
        return true;
      }
    }
    return false;
  });

  // 1. Room utilization
  const bookedByRoom = new Map<string, number>();
  const roomSessionCountMap = new Map<string, number>();
  for (const s of activeSessions) {
    if (!s.room_id) continue;
    const dur = durationHours(s.gio_bd, s.gio_kt);
    for (const rId of parseRoomIds(s.room_id)) {
      bookedByRoom.set(rId, (bookedByRoom.get(rId) || 0) + dur);
      roomSessionCountMap.set(rId, (roomSessionCountMap.get(rId) || 0) + 1);
    }
  }
  for (const sc of activeSims) {
    const sessionsInPeriod = activeSimSessionsMap.get(sc.sim_id) || [];
    if (sessionsInPeriod.length > 0) {
      for (const ss of sessionsInPeriod) {
        const roomStr = resolveSessionRoom(sc, ss);
        if (!roomStr) continue;
        const dur = durationHours(ss.gio_bd || sc.gio_bd, ss.gio_kt || sc.gio_kt);
        for (const rId of parseRoomIds(roomStr)) {
          bookedByRoom.set(rId, (bookedByRoom.get(rId) || 0) + dur);
          roomSessionCountMap.set(rId, (roomSessionCountMap.get(rId) || 0) + 1);
        }
      }
    } else if (sc.room_id) {
      const dur = durationHours(sc.gio_bd, sc.gio_kt);
      for (const rId of parseRoomIds(sc.room_id)) {
        bookedByRoom.set(rId, (bookedByRoom.get(rId) || 0) + dur);
        roomSessionCountMap.set(rId, (roomSessionCountMap.get(rId) || 0) + 1);
      }
    }
  }

  // Chuẩn công suất: 8 giờ/ngày làm việc (Thứ 2 - Thứ 6)
  const workDays = countWorkingDays(period.start, period.end, '1,2,3,4,5');
  const capacityHours = Math.max(1, workDays * 8);

  const rooms = db.Rooms.filter((r) => r.kich_hoat && matchCampus(r.campus_id));
  const roomUtilization: RoomUtilizationRow[] = rooms.map((r) => {
    const bookedHours = Math.round((bookedByRoom.get(r.room_id) || 0) * 10) / 10;
    const utilizationPct = Math.round((bookedHours / capacityHours) * 1000) / 10;
    const sessionCount = roomSessionCountMap.get(r.room_id) || 0;
    const performanceStatus: 'Thấp' | 'Đạt chuẩn' | 'Cao' =
      utilizationPct < 35 ? 'Thấp' : utilizationPct <= 75 ? 'Đạt chuẩn' : 'Cao';
    return {
      room_id: r.room_id,
      ten: r.ten,
      campus_id: r.campus_id,
      loai: r.loai,
      suc_chua: r.suc_chua || 0,
      sessionCount,
      bookedHours,
      capacityHours,
      utilizationPct,
      performanceStatus,
    };
  });

  // 2. Equipment groups usage (đã gán chính thức + đang yêu cầu chờ Kỹ thuật gán)
  const simIdsInPeriod = new Set(activeSims.map((s) => s.sim_id));
  const eqUsageCount = new Map<string, number>();
  const eqGroupById = new Map<string, string>();
  for (const e of db.Equipment) {
    eqGroupById.set(e.equipment_id, e.nhom);
  }
  const assignedGroupsBySim = new Map<string, Set<string>>();
  for (const link of db.SimClassEquipment) {
    if (!simIdsInPeriod.has(link.sim_id)) continue;
    eqUsageCount.set(link.equipment_id, (eqUsageCount.get(link.equipment_id) || 0) + 1);
    const eqGroup = eqGroupById.get(link.equipment_id);
    if (eqGroup) {
      const set = assignedGroupsBySim.get(link.sim_id) || new Set<string>();
      set.add(eqGroup);
      assignedGroupsBySim.set(link.sim_id, set);
    }
  }
  const eqFiltered = db.Equipment.filter((e) => e.trang_thai !== 'Thanh lý' && matchCampus(e.campus_id));
  const groupMap = new Map<string, EquipmentGroupUsageRow>();
  for (const e of eqFiltered) {
    const g = groupMap.get(e.nhom) || {
      nhom: e.nhom,
      totalCount: 0,
      activeCount: 0,
      brokenCount: 0,
      maintenanceCount: 0,
      assignedClasses: 0,
      requestedClasses: 0,
    };
    g.totalCount++;
    if (e.trang_thai === 'Hoạt động') g.activeCount++;
    else if (e.trang_thai === 'Hỏng') g.brokenCount++;
    else if (e.trang_thai === 'Bảo trì') g.maintenanceCount++;
    g.assignedClasses += eqUsageCount.get(e.equipment_id) || 0;
    groupMap.set(e.nhom, g);
  }

  const validGroups = new Set(groupMap.keys());
  for (const sc of activeSims) {
    const assignedGroups = assignedGroupsBySim.get(sc.sim_id);
    const requestedGroups = inferRequestedEquipmentGroups(sc, db, validGroups);
    for (const nhom of requestedGroups) {
      if (assignedGroups?.has(nhom)) continue;
      const g = groupMap.get(nhom);
      if (g) g.requestedClasses += 1;
    }
  }

  const equipmentGroups = Array.from(groupMap.values()).sort(
    (a, b) =>
      b.assignedClasses + b.requestedClasses - (a.assignedClasses + a.requestedClasses) ||
      b.totalCount - a.totalCount
  );

  // 3. Lecturer workload & overload warning (chỉ tính Giảng viên cơ hữu CECICS: 18 CBNV chính thức + 2 GV kiêm nhiệm FTE 50%)
  const deptNameMap = new Map(db.Departments.map((d) => [d.bo_mon_id, d.ten]));
  const roomNameMap = new Map(db.Rooms.map((r) => [r.room_id, r.ten]));
  const userMap = new Map(db.Users.map((u) => [u.user_id, u]));
  const isCoreCecicsLecturer = (u?: UserRecord): boolean =>
    Boolean(u && isCecicsInternalStaff(u.email));

  const formatRoomNames = (rIdStr: string) =>
    parseRoomIds(rIdStr)
      .map((id) => roomNameMap.get(id) || id)
      .join(', ');

  const lecturers = db.Users.filter(
    (u) => u.kich_hoat && u.vai_tro.includes(ROLES.GIANG_VIEN) && isCoreCecicsLecturer(u)
  );
  const lecMap = new Map<
    string,
    {
      teaching: number;
      exam: number;
      count: number;
      hoursDH: number;
      hoursSDH: number;
      hoursCME: number;
      isCrossDept: boolean;
      sessions: LecturerSessionDetail[];
    }
  >();

  for (const l of lecturers) {
    lecMap.set(l.user_id, {
      teaching: 0,
      exam: 0,
      count: 0,
      hoursDH: 0,
      hoursSDH: 0,
      hoursCME: 0,
      isCrossDept: false,
      sessions: [],
    });
  }

  for (const s of activeSessions) {
    if (!s.giang_vien_id) continue;
    const lecturerUser = userMap.get(s.giang_vien_id);
    if (!isCoreCecicsLecturer(lecturerUser)) continue;

    const rec = lecMap.get(s.giang_vien_id) || {
      teaching: 0,
      exam: 0,
      count: 0,
      hoursDH: 0,
      hoursSDH: 0,
      hoursCME: 0,
      isCrossDept: false,
      sessions: [],
    };
    const dur = Math.round(durationHours(s.gio_bd, s.gio_kt) * 10) / 10;
    if (s.loai === 'Coi thi') rec.exam += dur;
    else rec.teaching += dur;
    rec.count += 1;

    // Phân rã theo hệ đào tạo
    if (s.he === 'SĐH') rec.hoursSDH += dur;
    else if (s.he === 'CME') rec.hoursCME += dur;
    else rec.hoursDH += dur;

    // Kiểm tra ca dạy bù
    const isMakeUp =
      (s.ghi_chu && (s.ghi_chu.toLowerCase().includes('bù') || s.ghi_chu.toLowerCase().includes('dạy bù'))) ||
      false;

    // Kiểm tra liên bộ môn
    const isCross =
      (lecturerUser?.bo_mon_id && s.hoc_phan && !s.hoc_phan.includes(lecturerUser.bo_mon_id)) ||
      (s.ghi_chu && s.ghi_chu.toLowerCase().includes('liên bộ môn')) ||
      false;
    if (isCross) rec.isCrossDept = true;

    rec.sessions.push({
      session_id: s.session_id,
      ngay: s.ngay,
      gio_bd: s.gio_bd,
      gio_kt: s.gio_kt,
      loai: s.loai,
      he: s.he || 'ĐH',
      hoc_phan: s.hoc_phan,
      bai_giang: s.bai_giang,
      room_id: s.room_id,
      room_names: formatRoomNames(s.room_id),
      campus_id: s.campus_id,
      duration: dur,
      isMakeUp: Boolean(isMakeUp),
      isCrossDept: Boolean(isCross),
      notes: s.ghi_chu || '',
    });

    lecMap.set(s.giang_vien_id, rec);
  }

  const rawWorkload = Array.from(lecMap.entries()).map(([user_id, v]) => {
    const u = userMap.get(user_id);
    const isCoreStaff = isCoreCecicsLecturer(u);
    const bo_mon_id = u?.bo_mon_id || '';
    const bo_mon_ten = deptNameMap.get(bo_mon_id) || 'Trung tâm CECICS';
    const teachingHours = Math.round(v.teaching * 10) / 10;
    const examHours = Math.round(v.exam * 10) / 10;
    const totalHours = Math.round((teachingHours + examHours) * 10) / 10;

    return {
      user_id,
      ho_ten: u?.ho_ten || user_id,
      email: u?.email || '',
      don_vi: u?.don_vi || '',
      bo_mon_id,
      bo_mon_ten,
      isCoreStaff,
      sessionCount: v.count,
      teachingHours,
      examHours,
      totalHours,
      hoursDH: Math.round(v.hoursDH * 10) / 10,
      hoursSDH: Math.round(v.hoursSDH * 10) / 10,
      hoursCME: Math.round(v.hoursCME * 10) / 10,
      isCrossDept: v.isCrossDept,
      sessions: v.sessions.sort((a, b) => a.ngay.localeCompare(b.ngay)),
    };
  });

  const activeLecTotals = rawWorkload.filter((w) => w.totalHours > 0).map((w) => w.totalHours);
  const avgLecturerHours =
    activeLecTotals.length > 0
      ? Math.round((activeLecTotals.reduce((a, b) => a + b, 0) / activeLecTotals.length) * 10) / 10
      : 0;

  const overloadMultiplier = 1 + settings.LECH_TAI_PHAN_TRAM / 100;
  const lecturerWorkload: LecturerWorkloadRow[] = rawWorkload
    .map((w) => {
      const deviationPct =
        avgLecturerHours > 0 ? Math.round(((w.totalHours - avgLecturerHours) / avgLecturerHours) * 100) : 0;
      const isOverloaded = avgLecturerHours > 0 && w.totalHours > avgLecturerHours * overloadMultiplier;
      return { ...w, deviationPct, isOverloaded };
    })
    .sort((a, b) => b.totalHours - a.totalHours);

  // 4. Technician balance
  const techs = db.Users.filter(
    (u) => u.kich_hoat && (u.vai_tro.includes(ROLES.KY_THUAT) || u.don_vi === UNITS.KY_THUAT)
  );
  const techCounts = new Map<string, number>();
  for (const t of techs) techCounts.set(t.user_id, 0);
  for (const sc of activeSims) {
    if (!sc.ktv_phu_trach) continue;
    techCounts.set(sc.ktv_phu_trach, (techCounts.get(sc.ktv_phu_trach) || 0) + 1);
  }
  const techBalance: TechBalanceRow[] = Array.from(techCounts.entries())
    .map(([user_id, simClassCount]) => ({
      user_id,
      ho_ten: userMap.get(user_id)?.ho_ten || user_id,
      simClassCount,
    }))
    .sort((a, b) => b.simClassCount - a.simClassCount);

  // 5. Operational queues (live status relative to today; loại bỏ buổi đã qua giờ bắt đầu)
  const nowMs = now.getTime();
  const upcomingNoRoom = db.Sessions.filter((s) => {
    if (s.trang_thai === 'Đã hủy' || s.room_id || !matchCampus(s.campus_id)) return false;
    const startMs = toVnDateTimeMs(s.ngay, s.gio_bd);
    if (!Number.isNaN(startMs) && startMs <= nowMs) return false;
    const days = diffDaysYmd(today, s.ngay);
    return days >= 0 && days <= settings.GAN_PHONG_TRUOC_NGAY;
  });
  const urgentNoRoom = upcomingNoRoom.filter(
    (s) => diffDaysYmd(today, s.ngay) <= settings.CANH_BAO_CHUA_GAN_PHONG_NGAY
  );

  const longBrokenEquipment = eqFiltered.filter(
    (e) =>
      e.trang_thai === 'Hỏng' &&
      e.tu_ngay &&
      diffDaysYmd(e.tu_ngay, today) >= settings.THIET_BI_HONG_LEO_THANG_NGAY
  );

  const pendingSimReviews = db.SimClasses.filter(
    (sc) => sc.trang_thai === 'Chờ rà soát' && matchCampus(sc.campus_id)
  ).length;
  const lateSimPending = db.SimClasses.filter(
    (sc) => sc.trang_thai === 'Cần xét đặc biệt' && matchCampus(sc.campus_id)
  ).length;

  const totalTeachingHours = Math.round(
    activeSessions
      .filter((s) => s.loai !== 'Coi thi')
      .reduce((acc, s) => acc + durationHours(s.gio_bd, s.gio_kt), 0) * 100
  ) / 100;
  const totalExamHours = Math.round(
    activeSessions
      .filter((s) => s.loai === 'Coi thi')
      .reduce((acc, s) => acc + durationHours(s.gio_bd, s.gio_kt), 0) * 100
  ) / 100;

  // 6. Targets comparison (pro-rated for month/quarter)
  const scaleFactor = opts.periodKind === 'month' ? 1 / 12 : opts.periodKind === 'quarter' ? 1 / 4 : 1;
  const yearTargets = db.Targets.filter((t) => t.nam === opts.year);
  const getTarget = (key: string, fallback: number) => {
    const found = yearTargets.find((t) => t.chi_tieu === key);
    return Math.round((found ? found.gia_tri : fallback) * scaleFactor * 10) / 10;
  };
  const targetGioGiang = getTarget('GIO_GIANG', 1200);
  const targetLopMoPhong = getTarget('SO_LOP_MO_PHONG', 180);
  const targetGioCoiThi = getTarget('GIO_COI_THI', 240);

  const targetsComparison = [
    {
      chi_tieu: 'GIO_GIANG',
      label: 'Giờ giảng dạy',
      target: targetGioGiang,
      actual: totalTeachingHours,
      pct: targetGioGiang > 0 ? Math.round((totalTeachingHours / targetGioGiang) * 100) : 0,
    },
    {
      chi_tieu: 'SO_LOP_MO_PHONG',
      label: 'Số lớp mô phỏng',
      target: targetLopMoPhong,
      actual: activeSims.length,
      pct: targetLopMoPhong > 0 ? Math.round((activeSims.length / targetLopMoPhong) * 100) : 0,
    },
    {
      chi_tieu: 'GIO_COI_THI',
      label: 'Giờ coi thi',
      target: targetGioCoiThi,
      actual: totalExamHours,
      pct: targetGioCoiThi > 0 ? Math.round((totalExamHours / targetGioCoiThi) * 100) : 0,
    },
  ];

  return {
    period,
    summary: {
      totalSessions: activeSessions.length,
      totalTeachingHours,
      totalExamHours,
      totalSimClasses: activeSims.length,
      unassignedRoomsInWindow: upcomingNoRoom.length,
      urgentUnassignedRooms: urgentNoRoom.length,
      pendingSimReviews,
      lateSimPending,
      brokenEquipmentCount: eqFiltered.filter((e) => e.trang_thai === 'Hỏng').length,
      longBrokenEquipment,
      openEscalations: db.Escalations.filter((e) => isEscalationActive(e, db, now)).length,
      pendingSwaps: db.SwapRequests.filter((sw) => sw.trang_thai === 'Chờ').length,
    },
    roomUtilization,
    equipmentGroups,
    lecturerWorkload,
    avgLecturerHours,
    techBalance,
    targetsComparison,
  };
}
