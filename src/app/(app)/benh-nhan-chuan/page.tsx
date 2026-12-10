'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/components/AppProvider';
import { BncAnalyticsTab } from '@/components/BncAnalyticsTab';
import {
  type BncAssignment,
  type BncGender,
  type BncStatus,
  type BncTargetKind,
  type StandardizedPatient,
  computeBncAnalytics,
  findBncScheduleConflicts,
  parseBulkBncText,
} from '@/core/bnc-types';
import { formatVnDate, todayVnYmd } from '@/core/time';

interface SchedulableEvent {
  key: string;
  target_kind: BncTargetKind;
  target_id: string;
  ngay: string;
  gio_bd: string;
  gio_kt: string;
  tieu_de: string;
  lop: string;
  giang_vien: string;
  phong: string;
  nhu_cau_sp: string;
  trang_thai: string;
}

const CANCEL_REASON_PRESETS = [
  'Hết hạn hợp đồng năm',
  'Xin nghỉ vì lý do cá nhân / gia đình',
  'Lý do sức khỏe không tiếp tục tham gia',
  'Chuyển nơi sinh sống / không còn liên hệ được',
];

function getWeekdayShortVn(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const dow = d.getUTCDay();
  return dow === 0 ? 'CN' : `T${dow + 1}`;
}

function getSessionPeriodBadge(gioBd: string): { icon: string; label: string; cls: string } {
  const h = Number((gioBd || '').split(':')[0] || 0);
  if (h < 12) return { icon: '☀️', label: 'Sáng', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  if (h < 18) return { icon: '🌤️', label: 'Chiều', cls: 'bg-sky-50 text-sky-800 border-sky-200' };
  return { icon: '🌙', label: 'Tối', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
}

function ageOf(namSinh: number): number {
  const curYear = new Date().getFullYear();
  return namSinh > 1900 ? Math.max(0, curYear - namSinh) : 0;
}

function matchAgeBucket(namSinh: number, bucket: string): boolean {
  if (bucket === 'ALL') return true;
  const age = ageOf(namSinh);
  if (bucket === 'UNDER_35') return age < 35;
  if (bucket === '35_55') return age >= 35 && age <= 55;
  if (bucket === '56_65') return age >= 56 && age <= 65;
  if (bucket === 'OVER_65') return age > 65;
  return true;
}

export default function StandardizedPatientsPage() {
  const { db } = useApp();
  const [patients, setPatients] = useState<StandardizedPatient[]>([]);
  const [assignments, setAssignments] = useState<BncAssignment[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'list' | 'dispatch' | 'analytics'>('list');

  // Bộ lọc Danh sách BNC
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'ALL' | BncGender>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BncStatus>('Đang hoạt động');
  const [ageFilter, setAgeFilter] = useState<string>('ALL');

  // Bộ lọc Điều phối buổi học
  const [eventSearch, setEventSearch] = useState('');
  const [eventSource, setEventSource] = useState<'ALL' | 'sim_class' | 'session'>('ALL');
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [onlyNeedSp, setOnlyNeedSp] = useState(false);

  // Modal Thêm / Sửa 1 BNC
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<StandardizedPatient | null>(null);
  const [formData, setFormData] = useState({
    ho_ten: '',
    gioi_tinh: 'Nữ' as BncGender,
    nam_sinh: '1970',
    so_dien_thoai: '',
    ky_nang_vai_dien: '',
    nam_hop_dong: '2026',
    ghi_chu: 'Ký hợp đồng BNC 2026',
  });

  // Modal Nạp hàng loạt từ Excel
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkYear, setBulkYear] = useState('2026');
  const [bulkReactivate, setBulkReactivate] = useState(true);

  // Modal Hủy hợp đồng BNC
  const [cancelTarget, setCancelTarget] = useState<StandardizedPatient | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Modal Điều phối BNC vào 1 buổi học
  const [dispatchEvent, setDispatchEvent] = useState<SchedulableEvent | null>(null);
  const [selectedBncIds, setSelectedBncIds] = useState<string[]>([]);
  const [rolesByBnc, setRolesByBnc] = useState<Record<string, string>>({});
  const [dispatchNote, setDispatchNote] = useState('');
  const [modalSearch, setModalSearch] = useState('');
  const [modalGender, setModalGender] = useState<'ALL' | BncGender>('ALL');
  const [modalAge, setModalAge] = useState<string>('ALL');

  const today = useMemo(() => todayVnYmd(), []);

  const showToastMsg = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4500);
  }, []);

  const fetchBncData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bnc', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPatients(data.patients || []);
      setAssignments(data.assignments || []);
      setCanManage(Boolean(data.canManage));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBncData();
  }, [fetchBncData]);

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.bnc_id, p])),
    [patients]
  );

  // Chỉ số nhân khẩu học (giới, nhóm tuổi) & theo dõi hoạt động BNC
  const analytics = useMemo(
    () => computeBncAnalytics(patients, assignments, today),
    [patients, assignments, today]
  );

  // Thống kê KPI
  const stats = useMemo(() => {
    const active = patients.filter((p) => p.trang_thai === 'Đang hoạt động');
    const activeMale = active.filter((p) => p.gioi_tinh === 'Nam').length;
    const activeFemale = active.filter((p) => p.gioi_tinh === 'Nữ').length;
    const inactive = patients.length - active.length;
    const upcomingAssigns = assignments.filter((a) => a.trang_thai !== 'Đã hủy' && a.ngay >= today).length;
    return {
      total: patients.length,
      active: active.length,
      activeMale,
      activeFemale,
      inactive,
      upcomingAssigns,
    };
  }, [patients, assignments, today]);

  // Đếm số buổi sắp tới theo từng BNC
  const upcomingCountByBnc = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assignments) {
      if (a.trang_thai === 'Đã hủy' || a.ngay < today) continue;
      map.set(a.bnc_id, (map.get(a.bnc_id) || 0) + 1);
    }
    return map;
  }, [assignments, today]);

  // Danh sách BNC sau bộ lọc
  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (statusFilter !== 'ALL' && p.trang_thai !== statusFilter) return false;
      if (genderFilter !== 'ALL' && p.gioi_tinh !== genderFilter) return false;
      if (!matchAgeBucket(p.nam_sinh, ageFilter)) return false;
      if (q) {
        const hay = `${p.bnc_id} ${p.ho_ten} ${p.nam_sinh} ${p.so_dien_thoai} ${p.ky_nang_vai_dien} ${p.ghi_chu}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [patients, search, statusFilter, genderFilter, ageFilter]);

  // Danh sách buổi học từ db.Sessions và db.SimClasses để điều phối BNC
  const schedulableEvents = useMemo<SchedulableEvent[]>(() => {
    const roomMap = new Map(db.Rooms.map((r) => [r.room_id, r.ten]));
    const userMap = new Map(db.Users.map((u) => [u.user_id, u.ho_ten]));
    const deptMap = new Map(db.Departments.map((d) => [d.bo_mon_id, d.ten]));
    const out: SchedulableEvent[] = [];

    for (const sim of db.SimClasses) {
      if (sim.trang_thai === 'Đã hủy' || sim.trang_thai === 'Từ chối') continue;
      if (!sim.ngay) continue;
      out.push({
        key: `sim_class:${sim.sim_id}`,
        target_kind: 'sim_class',
        target_id: sim.sim_id,
        ngay: sim.ngay,
        gio_bd: sim.gio_bd || '07:30',
        gio_kt: sim.gio_kt || '11:30',
        tieu_de: sim.noi_dung || `Lớp mô phỏng ${sim.sim_id}`,
        lop: sim.doi_tuong_hoc_vien || deptMap.get(sim.bo_mon_id) || '',
        giang_vien: sim.giang_vien_phu_trach || '',
        phong: roomMap.get(sim.room_id) || sim.room_id || 'Chưa gán phòng',
        nhu_cau_sp: sim.nhu_cau_sp || '',
        trang_thai: sim.trang_thai,
      });
    }

    for (const s of db.Sessions) {
      if (s.trang_thai === 'Đã hủy' || s.loai === 'Họp') continue;
      if (!s.ngay) continue;
      out.push({
        key: `session:${s.session_id}`,
        target_kind: 'session',
        target_id: s.session_id,
        ngay: s.ngay,
        gio_bd: s.gio_bd || '07:30',
        gio_kt: s.gio_kt || '11:30',
        tieu_de: s.bai_giang ? `${s.hoc_phan} — ${s.bai_giang}` : s.hoc_phan || s.session_id,
        lop: s.lop || '',
        giang_vien: userMap.get(s.giang_vien_id) || s.giang_vien_id || '',
        phong: roomMap.get(s.room_id) || s.room_id || 'Chưa gán phòng',
        nhu_cau_sp: '',
        trang_thai: s.loai,
      });
    }

    return out.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.gio_bd.localeCompare(b.gio_bd));
  }, [db.Rooms, db.Users, db.Departments, db.SimClasses, db.Sessions]);

  const assignmentsByEventKey = useMemo(() => {
    const map = new Map<string, BncAssignment[]>();
    for (const a of assignments) {
      if (a.trang_thai === 'Đã hủy') continue;
      const k = `${a.target_kind}:${a.target_id}`;
      const list = map.get(k) || [];
      list.push(a);
      map.set(k, list);
    }
    return map;
  }, [assignments]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return schedulableEvents.filter((ev) => {
      if (!showPastEvents && ev.ngay < today) return false;
      if (eventSource !== 'ALL' && ev.target_kind !== eventSource) return false;
      if (onlyNeedSp) {
        const hasSpNeed = Boolean(ev.nhu_cau_sp && !/^(không|khong|0|chưa|-)$/i.test(ev.nhu_cau_sp.trim()));
        const hasAssigned = (assignmentsByEventKey.get(ev.key) || []).length > 0;
        if (!hasSpNeed && !hasAssigned) return false;
      }
      if (q) {
        const hay = `${ev.tieu_de} ${ev.lop} ${ev.giang_vien} ${ev.phong} ${ev.nhu_cau_sp} ${formatVnDate(ev.ngay)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [schedulableEvents, showPastEvents, today, eventSource, onlyNeedSp, eventSearch, assignmentsByEventKey]);

  // Preview Bulk Import
  const bulkPreview = useMemo(() => parseBulkBncText(bulkText), [bulkText]);

  // Mở modal thêm mới
  function openCreateModal() {
    setEditingPatient(null);
    setFormData({
      ho_ten: '',
      gioi_tinh: 'Nữ',
      nam_sinh: '1970',
      so_dien_thoai: '',
      ky_nang_vai_dien: '',
      nam_hop_dong: String(new Date().getFullYear()),
      ghi_chu: `Ký hợp đồng BNC ${new Date().getFullYear()}`,
    });
    setFormModalOpen(true);
  }

  function openEditModal(p: StandardizedPatient) {
    setEditingPatient(p);
    setFormData({
      ho_ten: p.ho_ten,
      gioi_tinh: p.gioi_tinh,
      nam_sinh: String(p.nam_sinh),
      so_dien_thoai: p.so_dien_thoai || '',
      ky_nang_vai_dien: p.ky_nang_vai_dien || '',
      nam_hop_dong: String(p.nam_hop_dong || 2026),
      ghi_chu: p.ghi_chu || '',
    });
    setFormModalOpen(true);
  }

  async function handleSavePatient(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = editingPatient
        ? { action: 'update', bnc_id: editingPatient.bnc_id, ...formData, nam_sinh: Number(formData.nam_sinh), nam_hop_dong: Number(formData.nam_hop_dong) }
        : { action: 'create', ...formData, nam_sinh: Number(formData.nam_sinh), nam_hop_dong: Number(formData.nam_hop_dong) };

      const res = await fetch('/api/bnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPatients(data.patients || []);
      setFormModalOpen(false);
      showToastMsg(editingPatient ? `Đã cập nhật BNC ${formData.ho_ten}.` : `Đã thêm mới BNC ${formData.ho_ten}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleBulkImport() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/bnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_import',
          rawText: bulkText,
          nam_hop_dong: Number(bulkYear) || 2026,
          reactivateExisting: bulkReactivate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPatients(data.patients || []);
      setBulkModalOpen(false);
      setBulkText('');
      const s = data.summary || {};
      showToastMsg(
        `Đã nạp danh sách BNC: +${s.addedCount || 0} mới, ${s.reactivatedCount || 0} kích hoạt lại, ${s.duplicateCount || 0} trùng bỏ qua.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(p: StandardizedPatient, trang_thai: BncStatus, ly_do_huy = '') {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/bnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_status',
          bnc_id: p.bnc_id,
          trang_thai,
          ly_do_huy,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPatients(data.patients || []);
      setCancelTarget(null);
      setCancelReason('');
      showToastMsg(`Đã chuyển "${p.ho_ten}" sang trạng thái "${trang_thai}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  function openDispatchModal(ev: SchedulableEvent) {
    const existing = assignmentsByEventKey.get(ev.key) || [];
    setDispatchEvent(ev);
    setSelectedBncIds(existing.map((a) => a.bnc_id));
    const roleMap: Record<string, string> = {};
    existing.forEach((a) => {
      if (a.vai_dien) roleMap[a.bnc_id] = a.vai_dien;
    });
    setRolesByBnc(roleMap);
    setDispatchNote(existing[0]?.ghi_chu || '');
    setModalSearch('');
    setModalGender('ALL');
    setModalAge('ALL');
  }

  const activePatientsForModal = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    return patients.filter((p) => {
      if (p.trang_thai !== 'Đang hoạt động') return false;
      if (modalGender !== 'ALL' && p.gioi_tinh !== modalGender) return false;
      if (!matchAgeBucket(p.nam_sinh, modalAge)) return false;
      if (q) {
        const hay = `${p.ho_ten} ${p.nam_sinh} ${p.ky_nang_vai_dien} ${p.bnc_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [patients, modalSearch, modalGender, modalAge]);

  const modalConflictMap = useMemo(() => {
    const map = new Map<string, BncAssignment>();
    if (!dispatchEvent) return map;
    const allActiveIds = patients.filter((p) => p.trang_thai === 'Đang hoạt động').map((p) => p.bnc_id);
    const conflicts = findBncScheduleConflicts(
      assignments,
      allActiveIds,
      dispatchEvent.ngay,
      dispatchEvent.gio_bd,
      dispatchEvent.gio_kt,
      { target_kind: dispatchEvent.target_kind, target_id: dispatchEvent.target_id },
      patientMap
    );
    for (const c of conflicts) {
      map.set(c.bnc_id, c.conflicting_assignment);
    }
    return map;
  }, [dispatchEvent, patients, assignments, patientMap]);

  async function handleSaveDispatch() {
    if (!dispatchEvent) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/bnc/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_kind: dispatchEvent.target_kind,
          target_id: dispatchEvent.target_id,
          ngay: dispatchEvent.ngay,
          gio_bd: dispatchEvent.gio_bd,
          gio_kt: dispatchEvent.gio_kt,
          tieu_de_buoi: dispatchEvent.tieu_de,
          lop: dispatchEvent.lop,
          phong: dispatchEvent.phong,
          bnc_ids: selectedBncIds,
          roles_by_bnc: rolesByBnc,
          ghi_chu: dispatchNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAssignments(data.assignments || []);
      setDispatchEvent(null);
      showToastMsg(`Đã cập nhật điều phối ${selectedBncIds.length} BNC cho buổi "${dispatchEvent.tieu_de}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAssignment(assignmentId: string) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/bnc/assignments?assignment_id=${encodeURIComponent(assignmentId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAssignments(data.assignments || []);
      showToastMsg('Đã gỡ BNC khỏi buổi học.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Quản lý & Điều phối Người bệnh chuẩn (BNC)
          </h1>
          <p className="text-sm text-slate-600">
            Danh sách BNC ký hợp đồng đang hoạt động tại CECICS — hỗ trợ nạp mới, tạm ngưng/hủy hợp đồng và điều phối vào các buổi học chống trùng lịch.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="rounded-lg border border-teal-600 bg-white px-3.5 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50"
            >
              📥 Nạp hàng loạt từ Excel
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
            >
              + Thêm 1 BNC
            </button>
          </div>
        )}
      </div>

      {/* Toast & Error */}
      {toast && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          ✅ {toast}
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          <span>⚠️ {error}</span>
          <button type="button" onClick={() => setError(null)} className="ml-3 text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">BNC đang hoạt động</div>
          <div className="mt-1 text-2xl font-bold text-teal-700">{stats.active}</div>
          <div className="mt-1 text-xs text-slate-500">
            Nam: <span className="font-semibold text-slate-700">{stats.activeMale}</span> · Nữ:{' '}
            <span className="font-semibold text-slate-700">{stats.activeFemale}</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng hồ sơ BNC</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{stats.total}</div>
          <div className="mt-1 text-xs text-slate-500">
            Tuổi TB: <span className="font-semibold text-slate-700">{analytics.ageStats.avg}t</span> ({analytics.ageStats.min}–{analytics.ageStats.max}t)
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tỷ lệ huy động BNC</div>
          <div className="mt-1 text-2xl font-bold text-amber-700">{analytics.activity.utilizationRatePct}%</div>
          <div className="mt-1 text-xs text-slate-500">
            {analytics.activity.activeBncWithAssignments}/{analytics.activePatients} có lịch · {stats.inactive} tạm ngưng/hủy
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Hoạt động điều phối</div>
          <div className="mt-1 text-2xl font-bold text-indigo-700">{analytics.activity.totalAssignments}</div>
          <div className="mt-1 text-xs text-slate-500">
            Sắp tới: <span className="font-semibold text-teal-700">{stats.upcomingAssigns}</span> · {analytics.activity.totalHours}h đóng vai
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('list')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === 'list'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          📋 Danh sách BNC ({stats.active}/{stats.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dispatch')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === 'dispatch'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          📅 Điều phối vào các buổi học ({filteredEvents.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === 'analytics'
              ? 'border-teal-600 text-teal-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          📊 Theo dõi hoạt động & Chỉ số
        </button>
      </div>

      {/* Loading */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Đang tải danh sách Bệnh nhân chuẩn...
        </div>
      ) : activeTab === 'analytics' ? (
        <BncAnalyticsTab
          analytics={analytics}
          onJumpToDispatch={() => setActiveTab('dispatch')}
        />
      ) : activeTab === 'list' ? (
        /* TAB 1: QUẢN LÝ DANH SÁCH BNC */
        <div className="space-y-4">
          {/* Bộ lọc */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm họ tên, mã BNC, năm sinh, SĐT..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BncStatus)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="Đang hoạt động">Đang hoạt động</option>
              <option value="Tạm ngưng">Tạm ngưng</option>
              <option value="Đã hủy hợp đồng">Đã hủy hợp đồng</option>
              <option value="ALL">Tất cả trạng thái</option>
            </select>
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'ALL' | BncGender)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="ALL">Tất cả giới tính</option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
            </select>
            <select
              value={ageFilter}
              onChange={(e) => setAgeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="ALL">Tất cả độ tuổi</option>
              <option value="UNDER_35">Dưới 35 tuổi</option>
              <option value="35_55">35 – 55 tuổi</option>
              <option value="56_65">56 – 65 tuổi</option>
              <option value="OVER_65">Trên 65 tuổi</option>
            </select>
          </div>

          {/* Bảng danh sách */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-3 text-center">STT</th>
                  <th className="px-3 py-3 text-left">Họ và tên</th>
                  <th className="px-3 py-3 text-center">Giới tính</th>
                  <th className="px-3 py-3 text-center">Năm sinh (Tuổi)</th>
                  <th className="px-3 py-3 text-left">Liên hệ & Kỹ năng</th>
                  <th className="px-3 py-3 text-center">Trạng thái</th>
                  <th className="px-3 py-3 text-center">Lịch sắp tới</th>
                  {canManage && <th className="px-3 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPatients.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                      Không có Bệnh nhân chuẩn nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  filteredPatients.map((p, idx) => {
                    const upcoming = upcomingCountByBnc.get(p.bnc_id) || 0;
                    return (
                      <tr key={p.bnc_id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 text-center text-slate-500">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{p.ho_ten}</div>
                          <div className="text-xs text-slate-500">
                            {p.bnc_id} · HĐ {p.nam_hop_dong}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              p.gioi_tinh === 'Nam'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-pink-50 text-pink-700'
                            }`}
                          >
                            {p.gioi_tinh}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-medium text-slate-800">
                          {p.nam_sinh}{' '}
                          <span className="text-xs font-normal text-slate-500">({ageOf(p.nam_sinh)}t)</span>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {p.so_dien_thoai && <div>📞 {p.so_dien_thoai}</div>}
                          {p.ky_nang_vai_dien && <div>🎭 {p.ky_nang_vai_dien}</div>}
                          {p.ghi_chu && <div className="text-slate-400">{p.ghi_chu}</div>}
                          {p.ly_do_huy && (
                            <div className="mt-0.5 text-rose-600">Lý do: {p.ly_do_huy}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              p.trang_thai === 'Đang hoạt động'
                                ? 'bg-emerald-50 text-emerald-700'
                                : p.trang_thai === 'Tạm ngưng'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {p.trang_thai}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {upcoming > 0 ? (
                            <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                              {upcoming} buổi
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        {canManage && (
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Sửa
                              </button>
                              {p.trang_thai === 'Đang hoạt động' ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleStatusChange(p, 'Tạm ngưng', 'Tạm ngưng điều phối')}
                                    className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                  >
                                    Tạm ngưng
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => {
                                      setCancelTarget(p);
                                      setCancelReason('');
                                    }}
                                    className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                  >
                                    Hủy HĐ
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleStatusChange(p, 'Đang hoạt động')}
                                  className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  Kích hoạt lại
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* TAB 2: ĐIỀU PHỐI BNC VÀO CÁC BUỔI HỌC */
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              type="text"
              value={eventSearch}
              onChange={(e) => setEventSearch(e.target.value)}
              placeholder="Tìm học phần, lớp, giảng viên, phòng, ngày (dd/mm/yyyy)..."
              className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            />
            <select
              value={eventSource}
              onChange={(e) => setEventSource(e.target.value as 'ALL' | 'sim_class' | 'session')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="ALL">Tất cả nguồn buổi học</option>
              <option value="sim_class">Lớp mô phỏng (SimClasses)</option>
              <option value="session">Lịch giảng & Coi thi (Sessions)</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyNeedSp}
                onChange={(e) => setOnlyNeedSp(e.target.checked)}
                className="rounded border-slate-300 text-teal-600"
              />
              Chỉ buổi có yêu cầu / đã gán BNC
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showPastEvents}
                onChange={(e) => setShowPastEvents(e.target.checked)}
                className="rounded border-slate-300 text-teal-600"
              />
              Hiện cả buổi đã qua
            </label>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Không tìm thấy buổi học nào phù hợp bộ lọc. Bật &ldquo;Hiện cả buổi đã qua&rdquo; nếu cần xem lịch sử.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEvents.slice(0, 80).map((ev) => {
                const assigned = assignmentsByEventKey.get(ev.key) || [];
                const period = getSessionPeriodBadge(ev.gio_bd);
                return (
                  <div
                    key={ev.key}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-teal-300"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-800">
                            {getWeekdayShortVn(ev.ngay)}, {formatVnDate(ev.ngay)}
                          </span>
                          <span className={`rounded border px-2 py-0.5 font-semibold ${period.cls}`}>
                            {period.icon} {period.label} {ev.gio_bd}–{ev.gio_kt}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-semibold ${
                              ev.target_kind === 'sim_class'
                                ? 'bg-teal-50 text-teal-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {ev.target_kind === 'sim_class' ? 'Lớp mô phỏng' : ev.trang_thai}
                          </span>
                          <span className="text-slate-500">🚪 {ev.phong}</span>
                        </div>
                        <div className="text-sm font-bold text-slate-900">{ev.tieu_de}</div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                          {ev.lop && <span>👥 Lớp/Đối tượng: {ev.lop}</span>}
                          {ev.giang_vien && <span>👨‍⚕️ GV: {ev.giang_vien}</span>}
                        </div>
                        {ev.nhu_cau_sp && (
                          <div className="mt-1 inline-block rounded-md bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                            🩺 Nhu cầu BNC đăng ký: {ev.nhu_cau_sp}
                          </div>
                        )}
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openDispatchModal(ev)}
                          className="shrink-0 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                        >
                          {assigned.length > 0 ? `Điều chỉnh BNC (${assigned.length})` : '+ Điều phối BNC'}
                        </button>
                      )}
                    </div>

                    {/* BNC đã điều phối */}
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      {assigned.length === 0 ? (
                        <span className="text-xs italic text-slate-400">Chưa điều phối BNC cho buổi này.</span>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {assigned.map((a) => {
                            const p = patientMap.get(a.bnc_id);
                            return (
                              <span
                                key={a.assignment_id}
                                className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-900"
                              >
                                <span>
                                  {p ? `${p.ho_ten} (${p.gioi_tinh}, ${p.nam_sinh})` : a.bnc_id}
                                </span>
                                {a.vai_dien && (
                                  <span className="rounded bg-white px-1.5 py-0.5 text-[11px] text-teal-700">
                                    {a.vai_dien}
                                  </span>
                                )}
                                {canManage && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleRemoveAssignment(a.assignment_id)}
                                    title="Gỡ BNC khỏi buổi này"
                                    className="ml-0.5 rounded-full px-1 text-rose-600 hover:bg-rose-100"
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL THÊM / SỬA 1 BNC */}
      {formModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">
              {editingPatient ? `Chỉnh sửa BNC (${editingPatient.bnc_id})` : 'Thêm mới Bệnh nhân chuẩn'}
            </h2>
            <form onSubmit={handleSavePatient} className="mt-4 space-y-3 text-sm">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Họ và tên *</label>
                <input
                  required
                  type="text"
                  value={formData.ho_ten}
                  onChange={(e) => setFormData({ ...formData, ho_ten: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Giới tính *</label>
                  <select
                    value={formData.gioi_tinh}
                    onChange={(e) => setFormData({ ...formData, gioi_tinh: e.target.value as BncGender })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Năm sinh *</label>
                  <input
                    required
                    type="number"
                    min={1920}
                    max={2015}
                    value={formData.nam_sinh}
                    onChange={(e) => setFormData({ ...formData, nam_sinh: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Năm HĐ</label>
                  <input
                    type="number"
                    min={2020}
                    max={2035}
                    value={formData.nam_hop_dong}
                    onChange={(e) => setFormData({ ...formData, nam_hop_dong: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Số điện thoại</label>
                <input
                  type="text"
                  value={formData.so_dien_thoai}
                  onChange={(e) => setFormData({ ...formData, so_dien_thoai: e.target.value })}
                  placeholder="VD: 0901..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Kỹ năng / Vai diễn sở trường</label>
                <input
                  type="text"
                  value={formData.ky_nang_vai_dien}
                  onChange={(e) => setFormData({ ...formData, ky_nang_vai_dien: e.target.value })}
                  placeholder="VD: Khai thác bệnh sử Nội khoa, Đau ngực, OSCE Ngoại..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Ghi chú</label>
                <input
                  type="text"
                  value={formData.ghi_chu}
                  onChange={(e) => setFormData({ ...formData, ghi_chu: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {saving ? 'Đang lưu...' : 'Lưu thông tin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL NẠP HÀNG LOẠT TỪ EXCEL */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">📥 Nạp danh sách BNC hàng loạt từ Excel / Google Sheets</h2>
            <p className="mt-1 text-xs text-slate-600">
              Copy & dán trực tiếp các dòng từ file Excel (hỗ trợ mẫu <code>STT | HỌ VÀ TÊN | NAM (x) | NỮ (x) | NĂM SINH</code> hoặc <code>Họ tên | Nam/Nữ | Năm sinh | SĐT</code>). Hệ thống tự lọc trùng theo Họ tên + Năm sinh.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                Năm hợp đồng:
                <input
                  type="number"
                  value={bulkYear}
                  onChange={(e) => setBulkYear(e.target.value)}
                  className="w-20 rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={bulkReactivate}
                  onChange={(e) => setBulkReactivate(e.target.checked)}
                />
                Tự động kích hoạt lại nếu BNC đã hủy/tạm ngưng trước đó
              </label>
            </div>
            <textarea
              rows={7}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'1\tNguyễn Văn A\tx\t\t1965\n2\tTrần Thị B\t\tx\t1972'}
              className="mt-3 w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs focus:border-teal-500 focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
              <span>
                Nhận diện hợp lệ: <strong className="text-teal-700">{bulkPreview.rows.length}</strong> BNC
                {bulkPreview.skipped.length > 0 && (
                  <span className="ml-2 text-amber-700">({bulkPreview.skipped.length} dòng bỏ qua)</span>
                )}
              </span>
            </div>
            {bulkPreview.rows.length > 0 && (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 text-xs">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Họ tên</th>
                      <th className="px-2 py-1.5 text-center">Giới tính</th>
                      <th className="px-2 py-1.5 text-center">Năm sinh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkPreview.rows.slice(0, 50).map((r, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1">{r.ho_ten}</td>
                        <td className="px-2 py-1 text-center">{r.gioi_tinh}</td>
                        <td className="px-2 py-1 text-center">{r.nam_sinh}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={saving || bulkPreview.rows.length === 0}
                onClick={handleBulkImport}
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving ? 'Đang nạp...' : `Nạp ${bulkPreview.rows.length} BNC`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL HỦY HỢP ĐỒNG BNC */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold text-rose-700">Hủy hợp đồng BNC</h2>
            <p className="mt-1 text-sm text-slate-600">
              Xác nhận chuyển <strong>{cancelTarget.ho_ten}</strong> ({cancelTarget.bnc_id}) sang trạng thái <strong>Đã hủy hợp đồng</strong>. BNC sẽ không còn hiện trong danh sách điều phối mới (vẫn có thể kích hoạt lại sau).
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {CANCEL_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCancelReason(preset)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Nhập lý do hủy hợp đồng (bắt buộc)..."
              className="mt-3 w-full rounded-lg border border-slate-300 p-2.5 text-sm focus:border-rose-500 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={saving || !cancelReason.trim()}
                onClick={() => handleStatusChange(cancelTarget, 'Đã hủy hợp đồng', cancelReason.trim())}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {saving ? 'Đang xử lý...' : 'Xác nhận hủy HĐ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ĐIỀU PHỐI BNC VÀO BUỔI HỌC */}
      {dispatchEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-5 shadow-xl">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Điều phối BNC vào buổi học</h2>
              <div className="mt-1 text-xs text-slate-600">
                <strong>{dispatchEvent.tieu_de}</strong> · {getWeekdayShortVn(dispatchEvent.ngay)},{' '}
                {formatVnDate(dispatchEvent.ngay)} ({dispatchEvent.gio_bd}–{dispatchEvent.gio_kt}) · {dispatchEvent.phong}
              </div>
              {dispatchEvent.nhu_cau_sp && (
                <div className="mt-1 text-xs font-medium text-amber-800">
                  🩺 Nhu cầu đăng ký: {dispatchEvent.nhu_cau_sp}
                </div>
              )}
            </div>

            {/* Lọc BNC trong modal */}
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                placeholder="Tìm tên BNC, kỹ năng..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={modalGender}
                onChange={(e) => setModalGender(e.target.value as 'ALL' | BncGender)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              >
                <option value="ALL">Tất cả giới tính</option>
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
              </select>
              <select
                value={modalAge}
                onChange={(e) => setModalAge(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              >
                <option value="ALL">Tất cả độ tuổi</option>
                <option value="UNDER_35">Dưới 35 tuổi</option>
                <option value="35_55">35 – 55 tuổi</option>
                <option value="56_65">56 – 65 tuổi</option>
                <option value="OVER_65">Trên 65 tuổi</option>
              </select>
            </div>

            {/* Danh sách chọn BNC */}
            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {activePatientsForModal.map((p) => {
                const conflict = modalConflictMap.get(p.bnc_id);
                const checked = selectedBncIds.includes(p.bnc_id);
                return (
                  <div
                    key={p.bnc_id}
                    className={`flex flex-col gap-2 rounded-lg border p-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                      conflict
                        ? 'border-rose-200 bg-rose-50/60 opacity-75'
                        : checked
                          ? 'border-teal-400 bg-teal-50/70'
                          : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={Boolean(conflict)}
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedBncIds((prev) => [...prev, p.bnc_id]);
                          } else {
                            setSelectedBncIds((prev) => prev.filter((id) => id !== p.bnc_id));
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-teal-600"
                      />
                      <div>
                        <span className="font-semibold text-slate-900">{p.ho_ten}</span>{' '}
                        <span className="text-slate-500">
                          ({p.gioi_tinh}, {p.nam_sinh} — {ageOf(p.nam_sinh)}t)
                        </span>
                        {p.ky_nang_vai_dien && (
                          <div className="text-[11px] text-slate-500">🎭 {p.ky_nang_vai_dien}</div>
                        )}
                        {conflict && (
                          <div className="font-semibold text-rose-700">
                            ⚠️ Trùng lịch: {conflict.tieu_de_buoi} ({conflict.gio_bd}–{conflict.gio_kt})
                          </div>
                        )}
                      </div>
                    </label>
                    {checked && (
                      <input
                        type="text"
                        value={rolesByBnc[p.bnc_id] || ''}
                        onChange={(e) =>
                          setRolesByBnc((prev) => ({ ...prev, [p.bnc_id]: e.target.value }))
                        }
                        placeholder="Vai diễn / Trạm (tùy chọn)..."
                        className="w-full rounded border border-teal-300 bg-white px-2.5 py-1 text-xs sm:w-52"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs font-semibold text-teal-700">
                Đã chọn: {selectedBncIds.length} BNC
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDispatchEvent(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveDispatch}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {saving ? 'Đang lưu...' : 'Lưu điều phối BNC'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
