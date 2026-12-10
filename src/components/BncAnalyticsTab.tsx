'use client';

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type BncAnalyticsSummary,
  type BncGender,
  type BncPatientActivityRow,
} from '@/core/bnc-types';
import { formatVnDate } from '@/core/time';

interface Props {
  analytics: BncAnalyticsSummary;
  onJumpToDispatch: () => void;
}

const GENDER_COLORS = {
  Nam: '#2563eb',
  'Nữ': '#ec4899',
};

function getWeekdayShortVn(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const dow = d.getUTCDay();
  return dow === 0 ? 'CN' : `T${dow + 1}`;
}

export function BncAnalyticsTab({ analytics, onJumpToDispatch }: Props) {
  const [activitySearch, setActivitySearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<'ALL' | 'ASSIGNED' | 'UNASSIGNED'>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | BncGender>('ALL');
  const [sortBy, setSortBy] = useState<'MOST_SESSIONS' | 'LEAST_SESSIONS' | 'MOST_HOURS' | 'NAME'>('MOST_SESSIONS');
  const [detailRow, setDetailRow] = useState<BncPatientActivityRow | null>(null);

  const genderChartData = useMemo(
    () => [
      { name: 'Nam', value: analytics.gender.male, pct: analytics.gender.malePct },
      { name: 'Nữ', value: analytics.gender.female, pct: analytics.gender.femalePct },
    ],
    [analytics.gender]
  );

  const ageChartData = useMemo(
    () =>
      analytics.ageStats.groups.map((g) => ({
        label: g.label,
        Nam: g.male,
        'Nữ': g.female,
        total: g.total,
        pct: g.pct,
        assignments: g.assignments,
      })),
    [analytics.ageStats.groups]
  );

  const filteredActivityRows = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    const rows = analytics.activity.perPatient.filter((r) => {
      if (r.patient.trang_thai !== 'Đang hoạt động' && r.totalAssignments === 0) return false;
      if (activityFilter === 'ASSIGNED' && r.totalAssignments === 0) return false;
      if (activityFilter === 'UNASSIGNED' && r.totalAssignments > 0) return false;
      if (genderFilter !== 'ALL' && r.patient.gioi_tinh !== genderFilter) return false;
      if (q) {
        const hay = `${r.patient.ho_ten} ${r.patient.bnc_id} ${r.patient.nam_sinh} ${r.ageGroupLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      if (sortBy === 'MOST_SESSIONS') {
        return b.totalAssignments - a.totalAssignments || b.totalHours - a.totalHours || a.patient.stt - b.patient.stt;
      }
      if (sortBy === 'LEAST_SESSIONS') {
        return a.totalAssignments - b.totalAssignments || a.patient.stt - b.patient.stt;
      }
      if (sortBy === 'MOST_HOURS') {
        return b.totalHours - a.totalHours || b.totalAssignments - a.totalAssignments;
      }
      return a.patient.ho_ten.localeCompare(b.patient.ho_ten, 'vi');
    });
  }, [analytics.activity.perPatient, activitySearch, activityFilter, genderFilter, sortBy]);

  function handleExportCsv() {
    const headers = [
      'STT',
      'Mã BNC',
      'Họ và tên',
      'Giới tính',
      'Năm sinh',
      'Tuổi',
      'Nhóm tuổi',
      'Trạng thái',
      'Tổng lượt tham gia',
      'Đã hoàn thành',
      'Sắp tới',
      'Tổng giờ đóng vai',
      'Buổi gần nhất',
      'Buổi sắp tới',
    ];
    const escapeCsv = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.map(escapeCsv).join(','),
      ...filteredActivityRows.map((r, i) =>
        [
          i + 1,
          r.patient.bnc_id,
          r.patient.ho_ten,
          r.patient.gioi_tinh,
          r.patient.nam_sinh,
          r.age,
          r.ageGroupLabel,
          r.patient.trang_thai,
          r.totalAssignments,
          r.completedAssignments,
          r.upcomingAssignments,
          r.totalHours,
          r.lastDate ? formatVnDate(r.lastDate) : '',
          r.nextDate ? formatVnDate(r.nextDate) : '',
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-hoat-dong-bnc-${analytics.today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {/* Hàng 1: Chỉ số Metric nhân khẩu học & hoạt động */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Metric Giới tính */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Cơ cấu Giới tính (Đang HĐ)
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-sm font-bold text-blue-700">
              Nam: {analytics.gender.male} ({analytics.gender.malePct}%)
            </span>
            <span className="text-sm font-bold text-pink-600">
              Nữ: {analytics.gender.female} ({analytics.gender.femalePct}%)
            </span>
          </div>
          <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="bg-blue-600 transition-all"
              style={{ width: `${analytics.gender.malePct}%` }}
            />
            <div
              className="bg-pink-500 transition-all"
              style={{ width: `${analytics.gender.femalePct}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Lượt điều phối: Nam {analytics.gender.maleAssignments} · Nữ {analytics.gender.femaleAssignments}
          </div>
        </div>

        {/* Metric Độ tuổi */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Chỉ số Độ tuổi BNC ({analytics.refYear})
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{analytics.ageStats.avg}</span>
            <span className="text-xs text-slate-500">tuổi trung bình</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-slate-600">
            <span>
              Trung vị: <strong>{analytics.ageStats.median}t</strong>
            </span>
            <span>
              Khoảng: <strong>{analytics.ageStats.min}–{analytics.ageStats.max}t</strong>
            </span>
          </div>
        </div>

        {/* Metric Tỷ lệ huy động */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tỷ lệ huy động BNC
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-teal-700">
              {analytics.activity.utilizationRatePct}%
            </span>
            <span className="text-xs text-slate-500">
              ({analytics.activity.activeBncWithAssignments}/{analytics.activePatients} BNC)
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-600">
            Chưa nhận ca nào:{' '}
            <strong className="text-amber-700">{analytics.activity.unassignedActiveBnc} BNC</strong>
          </div>
        </div>

        {/* Metric Tổng lượt & Giờ đóng vai */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tổng hoạt động điều phối
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-indigo-700">
              {analytics.activity.totalAssignments}
            </span>
            <span className="text-xs text-slate-500">
              lượt · <strong>{analytics.activity.totalHours}h</strong> đóng vai
            </span>
          </div>
          <div className="mt-1.5 flex gap-3 text-xs text-slate-600">
            <span>Đã tham gia: <strong>{analytics.activity.completedAssignments}</strong></span>
            <span>Sắp tới: <strong className="text-teal-700">{analytics.activity.upcomingAssignments}</strong></span>
          </div>
        </div>
      </div>

      {/* Hàng 2: Biểu đồ Recharts Cơ cấu Giới tính & Nhóm tuổi */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Donut Giới tính */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Phân bố Giới tính BNC đang hoạt động</h3>
            <span className="text-xs text-slate-500">Tổng: {analytics.activePatients}</span>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={genderChartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={3}
                  label={(entry) => `${entry.name}: ${entry.value}`}
                >
                  {genderChartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={GENDER_COLORS[entry.name as keyof typeof GENDER_COLORS]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [`${value} BNC`, String(name)]}
                />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Stacked Bar Nhóm tuổi × Giới tính */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Cơ cấu Nhóm tuổi phân theo Giới tính (Nam / Nữ)
            </h3>
            <span className="text-xs text-slate-500">Tính đến năm {analytics.refYear}</span>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ageChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Nam" stackId="a" fill="#2563eb" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Nữ" stackId="a" fill="#ec4899" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Hàng 3: Bảng chi tiết Nhóm tuổi & Xu hướng hoạt động theo tháng */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6">
          <h3 className="mb-3 text-sm font-bold text-slate-900">
            Bảng chỉ số chi tiết theo Nhóm tuổi & Giới tính
          </h3>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-2.5 py-2 text-left">Nhóm tuổi</th>
                  <th className="px-2.5 py-2 text-center text-blue-700">Nam</th>
                  <th className="px-2.5 py-2 text-center text-pink-600">Nữ</th>
                  <th className="px-2.5 py-2 text-center">Tổng</th>
                  <th className="px-2.5 py-2 text-center">Tỷ trọng</th>
                  <th className="px-2.5 py-2 text-center">Lượt ĐP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.ageStats.groups.map((g) => (
                  <tr key={g.key} className="hover:bg-slate-50">
                    <td className="px-2.5 py-2 font-semibold text-slate-800">{g.label}</td>
                    <td className="px-2.5 py-2 text-center text-blue-700">{g.male}</td>
                    <td className="px-2.5 py-2 text-center text-pink-600">{g.female}</td>
                    <td className="px-2.5 py-2 text-center font-bold text-slate-900">{g.total}</td>
                    <td className="px-2.5 py-2 text-center text-slate-600">{g.pct}%</td>
                    <td className="px-2.5 py-2 text-center font-semibold text-teal-700">{g.assignments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Hoạt động theo tháng */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Xu hướng lượt tham gia BNC theo tháng (mm/yyyy)
            </h3>
            {analytics.activity.monthly.length > 0 && (
              <span className="text-xs text-slate-500">
                Tháng này: {analytics.activity.thisMonthAssignments} lượt
              </span>
            )}
          </div>
          {analytics.activity.monthly.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center">
              <p className="text-sm font-medium text-slate-600">
                Chưa có lượt điều phối BNC nào được ghi nhận.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Khi điều phối BNC vào các buổi học, biểu đồ tần suất tham gia và tổng giờ đóng vai theo tháng sẽ tự động cập nhật tại đây.
              </p>
              <button
                type="button"
                onClick={onJumpToDispatch}
                className="mt-3 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                → Đi tới Điều phối buổi học
              </button>
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.activity.monthly} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="sessions" name="Lượt điều phối" fill="#0d9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="uniqueBnc" name="Số BNC tham gia" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Hàng 4: Bảng theo dõi hoạt động chi tiết từng BNC */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Theo dõi hoạt động chi tiết từng Bệnh nhân chuẩn
            </h3>
            <p className="text-xs text-slate-500">
              Theo dõi số buổi đã tham gia, lịch sắp tới và tổng giờ đóng vai để phân bổ ca công bằng & đối chiếu thù lao.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ⬇️ Xuất CSV báo cáo hoạt động
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            value={activitySearch}
            onChange={(e) => setActivitySearch(e.target.value)}
            placeholder="Tìm họ tên, mã BNC, nhóm tuổi..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
          />
          <select
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value as 'ALL' | 'ASSIGNED' | 'UNASSIGNED')}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="ALL">Tất cả BNC hoạt động</option>
            <option value="ASSIGNED">Đã có lịch điều phối</option>
            <option value="UNASSIGNED">Chưa nhận ca nào (cần phân bổ)</option>
          </select>
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value as 'ALL' | BncGender)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="ALL">Tất cả giới tính</option>
            <option value="Nam">Nam</option>
            <option value="Nữ">Nữ</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="MOST_SESSIONS">Sắp xếp: Nhiều lượt nhất</option>
            <option value="LEAST_SESSIONS">Sắp xếp: Ít lượt nhất (ưu tiên chia ca)</option>
            <option value="MOST_HOURS">Sắp xếp: Nhiều giờ nhất</option>
            <option value="NAME">Sắp xếp: Tên A → Z</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-2.5 py-2.5 text-center">STT</th>
                <th className="px-2.5 py-2.5 text-left">Họ và tên</th>
                <th className="px-2.5 py-2.5 text-center">Giới · Nhóm tuổi</th>
                <th className="px-2.5 py-2.5 text-center">Tổng lượt</th>
                <th className="px-2.5 py-2.5 text-center">Đã tham gia</th>
                <th className="px-2.5 py-2.5 text-center">Sắp tới</th>
                <th className="px-2.5 py-2.5 text-center">Tổng giờ</th>
                <th className="px-2.5 py-2.5 text-center">Gần nhất / Tiếp theo</th>
                <th className="px-2.5 py-2.5 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredActivityRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                    Không có BNC nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredActivityRows.map((row, idx) => (
                  <tr key={row.patient.bnc_id} className="hover:bg-slate-50/70">
                    <td className="px-2.5 py-2 text-center text-slate-500">{idx + 1}</td>
                    <td className="px-2.5 py-2">
                      <div className="font-semibold text-slate-900">{row.patient.ho_ten}</div>
                      <div className="text-[11px] text-slate-500">{row.patient.bnc_id}</div>
                    </td>
                    <td className="px-2.5 py-2 text-center">
                      <span
                        className={`mr-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          row.patient.gioi_tinh === 'Nam'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-pink-50 text-pink-700'
                        }`}
                      >
                        {row.patient.gioi_tinh}
                      </span>
                      <span className="text-slate-600">
                        {row.age}t ({row.ageGroupLabel})
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-center font-bold text-slate-900">
                      {row.totalAssignments}
                    </td>
                    <td className="px-2.5 py-2 text-center text-slate-700">{row.completedAssignments}</td>
                    <td className="px-2.5 py-2 text-center">
                      {row.upcomingAssignments > 0 ? (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-700">
                          {row.upcomingAssignments}
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-center font-medium text-indigo-700">
                      {row.totalHours}h
                    </td>
                    <td className="px-2.5 py-2 text-center text-slate-600">
                      {row.nextDate
                        ? `Sắp tới: ${formatVnDate(row.nextDate)}`
                        : row.lastDate
                          ? `Gần nhất: ${formatVnDate(row.lastDate)}`
                          : 'Chưa nhận ca'}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Xem lịch sử
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Lịch sử hoạt động của 1 BNC */}
      {detailRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Nhật ký hoạt động: {detailRow.patient.ho_ten}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  {detailRow.patient.bnc_id} · {detailRow.patient.gioi_tinh} · Sinh năm {detailRow.patient.nam_sinh} ({detailRow.age} tuổi — {detailRow.ageGroupLabel}) · Tổng {detailRow.totalAssignments} lượt ({detailRow.totalHours}h)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Đóng
              </button>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto">
              {detailRow.assignments.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  BNC này chưa được điều phối vào buổi học nào.
                </div>
              ) : (
                <div className="space-y-2">
                  {detailRow.assignments.map((a) => {
                    const isPast = a.ngay < analytics.today;
                    return (
                      <div
                        key={a.assignment_id}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">
                            {getWeekdayShortVn(a.ngay)}, {formatVnDate(a.ngay)} · {a.gio_bd}–{a.gio_kt}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              isPast
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            {isPast ? 'Đã tham gia' : 'Sắp diễn ra'}
                          </span>
                        </div>
                        <div className="mt-1 font-semibold text-slate-900">{a.tieu_de_buoi}</div>
                        <div className="mt-0.5 flex flex-wrap gap-3 text-slate-600">
                          {a.lop && <span>👥 {a.lop}</span>}
                          {a.phong && <span>🚪 {a.phong}</span>}
                          {a.vai_dien && <span>🎭 Vai: {a.vai_dien}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
