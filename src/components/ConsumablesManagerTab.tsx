'use client';

import React, { useMemo, useState } from 'react';
import type { ActionName } from '@/core/mutations';
import type { ConsumableRecord, ConsumableTransactionRecord, DatabaseSnapshot } from '@/core/types';
import {
  computeConsumablesForecast,
  sortForecastByUrgency,
  type ConsumableAlertLevel,
  type ConsumableForecastItem,
} from '@/core/consumables-forecast';
import { suggestEquipmentAndConsumablesForLesson } from '@/core/equipment-dispatch';
import { formatVnDate, todayVnYmd } from '@/core/time';
import { Modal } from '@/components/ui';

const inputCls =
  'w-full text-sm border border-slate-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-teal-500 focus:outline-none bg-white';
const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';

type SubTabKey = 'INVENTORY' | 'LEDGER' | 'FORECAST';
type DeductTargetType = 'sim_class' | 'session' | 'cme_course' | 'manual';

interface Props {
  db: DatabaseSnapshot;
  canManage: boolean;
  canDeduct: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  execute: (
    action: ActionName,
    payload: Record<string, unknown>,
    successMsg?: string
  ) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  onOpenAddConsumable: () => void;
}

function formatVnIsoTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('day')}/${get('month')}/${get('year')}, ${hh}:${get('minute')}:${get('second')}`;
}

function alertBadgeClass(level: ConsumableAlertLevel): string {
  switch (level) {
    case 'Hết hàng':
      return 'bg-rose-100 text-rose-800 border border-rose-300';
    case 'Nguy cấp':
      return 'bg-red-100 text-red-800 border border-red-300';
    case 'Sắp hết':
      return 'bg-amber-100 text-amber-800 border border-amber-300';
    default:
      return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
  }
}

function progressBarClass(tyLeConLaiPct: number, level: ConsumableAlertLevel): string {
  if (level === 'Hết hàng' || level === 'Nguy cấp' || tyLeConLaiPct <= 15) return 'bg-rose-500';
  if (level === 'Sắp hết' || tyLeConLaiPct <= 30) return 'bg-amber-500';
  return 'bg-teal-600';
}

export function ConsumablesManagerTab({
  db,
  canManage,
  canDeduct,
  search,
  onSearchChange,
  execute,
  onOpenAddConsumable,
}: Props) {
  const [subTab, setSubTab] = useState<SubTabKey>('INVENTORY');
  const [alertFilter, setAlertFilter] = useState<'ALL' | ConsumableAlertLevel>('ALL');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('ALL');
  const [txConsumableFilter, setTxConsumableFilter] = useState<string>('ALL');
  const [submitting, setSubmitting] = useState(false);

  // Modal Nhập kho
  const [stockInOpen, setStockInOpen] = useState(false);
  const [stockInForm, setStockInForm] = useState({
    consumable_id: '',
    so_luong: 10,
    ngay_giao_dich: todayVnYmd(),
    nha_cung_cap: '',
    so_chung_tu: '',
    ghi_chu: '',
  });

  // Modal Áp vào lớp & Khấu trừ
  const [deductOpen, setDeductOpen] = useState(false);
  const [deductForm, setDeductForm] = useState<{
    target_type: DeductTargetType;
    target_id: string;
    target_label: string;
    ngay_giao_dich: string;
    ghi_chu: string;
    items: { consumable_id: string; so_luong: number; ghi_chu: string }[];
  }>({
    target_type: 'sim_class',
    target_id: '',
    target_label: '',
    ngay_giao_dich: todayVnYmd(),
    ghi_chu: '',
    items: [],
  });

  // Modal Sửa thông số vật tư
  const [editTarget, setEditTarget] = useState<ConsumableRecord | null>(null);
  const [editForm, setEditForm] = useState({
    ten: '',
    nhom: '',
    dvt: '',
    dinh_muc_mac_dinh: 1,
    ton_kho: 0,
    tong_nhap_dau_vao: 0,
    nguong_canh_bao: 0,
    ghi_chu: '',
  });

  // Modal Hoàn trả
  const [refundTarget, setRefundTarget] = useState<ConsumableTransactionRecord | null>(null);
  const [refundForm, setRefundForm] = useState({ so_luong: 1, ghi_chu: '' });

  const transactions = db.ConsumableTransactions || [];
  const simClassConsumables = db.SimClassConsumables || [];

  const forecast = useMemo(
    () =>
      computeConsumablesForecast(
        db.Consumables || [],
        transactions,
        simClassConsumables,
        db.SimClasses || []
      ),
    [db.Consumables, transactions, simClassConsumables, db.SimClasses]
  );

  const consumableMap = useMemo(
    () => new Map((db.Consumables || []).map((c) => [c.consumable_id, c])),
    [db.Consumables]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forecast.items.filter((it) => {
      if (alertFilter !== 'ALL' && it.muc_canh_bao !== alertFilter) return false;
      if (q) {
        const hay = `${it.consumable.consumable_id} ${it.consumable.ten} ${it.consumable.nhom} ${it.consumable.dvt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [forecast.items, search, alertFilter]);

  const urgentForecastItems = useMemo(
    () => sortForecastByUrgency(forecast.items),
    [forecast.items]
  );

  const filteredTransactions = useMemo(() => {
    return [...transactions]
      .reverse()
      .filter((tx) => {
        if (txTypeFilter !== 'ALL' && tx.loai !== txTypeFilter) return false;
        if (txConsumableFilter !== 'ALL' && tx.consumable_id !== txConsumableFilter) return false;
        return true;
      });
  }, [transactions, txTypeFilter, txConsumableFilter]);

  // Tính số lượng đã hoàn trả cho từng phiếu khấu trừ
  const refundedByTxId = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.loai !== 'Hoàn trả') continue;
      const m = /\[Ref:([^\]]+)\]/.exec(tx.ghi_chu || '');
      if (m) {
        const refId = m[1];
        map.set(refId, (map.get(refId) || 0) + Math.abs(Number(tx.so_luong) || 0));
      }
    }
    return map;
  }, [transactions]);

  // Danh sách lớp học khả dụng để áp vật tư
  const activeSimClasses = useMemo(
    () =>
      [...(db.SimClasses || [])]
        .filter((s) => s.trang_thai !== 'Đã hủy' && s.trang_thai !== 'Từ chối')
        .sort((a, b) => b.ngay.localeCompare(a.ngay)),
    [db.SimClasses]
  );

  const activeSessions = useMemo(
    () =>
      [...(db.Sessions || [])]
        .filter((s) => s.trang_thai !== 'Đã hủy')
        .sort((a, b) => b.ngay.localeCompare(a.ngay))
        .slice(0, 80),
    [db.Sessions]
  );

  const activeCmeCourses = useMemo(
    () =>
      [...(db.CmeCourses || [])]
        .filter((c) => c.trang_thai !== 'Đã hủy')
        .sort((a, b) => (b.ngay_khai_giang || '').localeCompare(a.ngay_khai_giang || '')),
    [db.CmeCourses]
  );

  function openStockIn(item?: ConsumableForecastItem, suggestedQty?: number) {
    const firstId = item?.consumable.consumable_id || db.Consumables[0]?.consumable_id || '';
    setStockInForm({
      consumable_id: firstId,
      so_luong: suggestedQty && suggestedQty > 0 ? suggestedQty : 20,
      ngay_giao_dich: todayVnYmd(),
      nha_cung_cap: '',
      so_chung_tu: '',
      ghi_chu: suggestedQty ? 'Nhập bổ sung theo dự báo hệ thống' : '',
    });
    setStockInOpen(true);
  }

  function openDeductModal(preselectedConsumableId?: string) {
    const defaultCon = preselectedConsumableId
      ? consumableMap.get(preselectedConsumableId)
      : db.Consumables[0];
    const defaultSim = activeSimClasses[0];
    setDeductForm({
      target_type: defaultSim ? 'sim_class' : activeSessions[0] ? 'session' : 'manual',
      target_id: defaultSim?.sim_id || activeSessions[0]?.session_id || '',
      target_label: '',
      ngay_giao_dich: defaultSim?.ngay || activeSessions[0]?.ngay || todayVnYmd(),
      ghi_chu: '',
      items: defaultCon
        ? [{ consumable_id: defaultCon.consumable_id, so_luong: Math.max(1, defaultCon.dinh_muc_mac_dinh || 1), ghi_chu: '' }]
        : [],
    });
    setDeductOpen(true);
  }

  function openEditModal(c: ConsumableRecord) {
    setEditTarget(c);
    setEditForm({
      ten: c.ten,
      nhom: c.nhom,
      dvt: c.dvt,
      dinh_muc_mac_dinh: Number(c.dinh_muc_mac_dinh) || 1,
      ton_kho: Number(c.ton_kho) || 0,
      tong_nhap_dau_vao: Number(c.tong_nhap_dau_vao) || Number(c.ton_kho) || 0,
      nguong_canh_bao: Number(c.nguong_canh_bao) || 0,
      ghi_chu: c.ghi_chu || '',
    });
  }

  function openRefundModal(tx: ConsumableTransactionRecord) {
    const origQty = Math.abs(Number(tx.so_luong) || 0);
    const already = refundedByTxId.get(tx.tx_id) || 0;
    const rem = Math.max(0, origQty - already);
    setRefundTarget(tx);
    setRefundForm({ so_luong: rem, ghi_chu: 'Hoàn trả vật tư dùng dư sau lớp học' });
  }

  function handleAutoSuggestForSelectedClass() {
    let noi_dung = '';
    let boi_canh = '';
    let so_hv = 16;
    let so_nhom = 2;

    if (deductForm.target_type === 'sim_class') {
      const sim = db.SimClasses.find((s) => s.sim_id === deductForm.target_id);
      if (sim) {
        noi_dung = sim.noi_dung;
        boi_canh = sim.boi_canh_lam_sang;
        so_hv = sim.so_hoc_vien || 16;
        so_nhom = sim.so_nhom || 2;
      }
    } else if (deductForm.target_type === 'session') {
      const ses = db.Sessions.find((s) => s.session_id === deductForm.target_id);
      if (ses) {
        noi_dung = `${ses.hoc_phan} ${ses.bai_giang}`;
      }
    } else if (deductForm.target_type === 'cme_course') {
      const cme = (db.CmeCourses || []).find((c) => c.course_id === deductForm.target_id);
      if (cme) {
        noi_dung = `${cme.ten_khoa} ${cme.noi_dung_tom_tat}`;
        so_hv = cme.chi_tieu || 20;
      }
    }

    if (!noi_dung) return;
    const suggestion = suggestEquipmentAndConsumablesForLesson(
      { noi_dung, boi_canh_lam_sang: boi_canh, so_hoc_vien: so_hv, so_nhom },
      db
    );
    if (suggestion.suggestedConsumables.length > 0) {
      setDeductForm((prev) => ({
        ...prev,
        items: suggestion.suggestedConsumables.map((s) => ({
          consumable_id: s.consumable.consumable_id,
          so_luong: Math.min(s.so_luong_de_xuat, Math.max(1, s.ton_kho)),
          ghi_chu: `Gợi ý theo bài (${s.matchedKeywords.join(', ')})`,
        })),
      }));
    }
  }

  async function handleSubmitStockIn(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const res = await execute(
      'recordConsumableStockIn',
      stockInForm,
      'Đã ghi nhận nhập kho và cập nhật tổng số lượng đầu vào.'
    );
    setSubmitting(false);
    if (res.ok) setStockInOpen(false);
  }

  async function handleSubmitDeduct(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const payload = {
      target_type: deductForm.target_type,
      target_id: deductForm.target_type === 'manual' ? deductForm.target_label.trim() : deductForm.target_id,
      target_label: deductForm.target_label.trim() || undefined,
      ngay_giao_dich: deductForm.ngay_giao_dich,
      ghi_chu: deductForm.ghi_chu,
      items: deductForm.items.filter((i) => i.consumable_id && i.so_luong > 0),
    };
    const res = await execute(
      'deductConsumablesForClass',
      payload,
      'Đã áp vật tư tiêu hao vào lớp và tự động khấu trừ tồn kho.'
    );
    setSubmitting(false);
    if (res.ok) setDeductOpen(false);
  }

  async function handleSubmitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setSubmitting(true);
    const res = await execute(
      'upsertConsumable',
      { consumable_id: editTarget.consumable_id, ...editForm },
      'Đã cập nhật thông số vật tư tiêu hao.'
    );
    setSubmitting(false);
    if (res.ok) setEditTarget(null);
  }

  async function handleSubmitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    setSubmitting(true);
    const res = await execute(
      'refundConsumableTransaction',
      {
        tx_id: refundTarget.tx_id,
        so_luong: refundForm.so_luong,
        ghi_chu: refundForm.ghi_chu,
      },
      'Đã hoàn trả vật tư về tồn kho.'
    );
    setSubmitting(false);
    if (res.ok) setRefundTarget(null);
  }

  const stockInSelected = consumableMap.get(stockInForm.consumable_id);
  const hasDeductOverstock = deductForm.items.some((item) => {
    const con = consumableMap.get(item.consumable_id);
    return con ? item.so_luong > (Number(con.ton_kho) || 0) : false;
  });

  const { summary } = forecast;

  return (
    <div className="space-y-5">
      {/* 4 Thẻ KPI Tổng quan Khấu trừ & Dự báo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Tổng danh mục vật tư</span>
            <span className="text-lg">🧪</span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{summary.tong_mat_hang}</div>
          <div className="text-xs text-slate-500 mt-1">
            Tổng tồn hiện tại: <strong className="text-teal-700">{summary.tong_ton_kho.toLocaleString('vi-VN')}</strong> đơn vị
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Khấu trừ / Nhập đầu vào</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">
              {summary.ty_le_tieu_hao_chung_pct}% đã dùng
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {summary.tong_khau_tru_rong.toLocaleString('vi-VN')}{' '}
            <span className="text-sm font-normal text-slate-500">/ {summary.tong_nhap_dau_vao.toLocaleString('vi-VN')}</span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-teal-600 rounded-full transition-all"
              style={{ width: `${Math.min(100, summary.ty_le_tieu_hao_chung_pct)}%` }}
            />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Cảnh báo dự báo kho</span>
            <span className="text-lg">⚠️</span>
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-rose-600">
              {summary.so_het_hang + summary.so_nguy_cap}
            </span>
            <span className="text-xs text-rose-700 font-medium">Nguy cấp / Hết</span>
            <span className="text-slate-300">|</span>
            <span className="text-xl font-bold text-amber-600">{summary.so_sap_het}</span>
            <span className="text-xs text-amber-700 font-medium">Sắp hết</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Cần nhập bổ sung: <strong>{summary.so_mat_hang_can_nhap}</strong> mặt hàng
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Lượt khấu trừ vào lớp</span>
            <span className="text-lg">📋</span>
          </div>
          <div className="text-2xl font-bold text-indigo-700 mt-1">{summary.so_phieu_khau_tru}</div>
          <div className="text-xs text-slate-500 mt-1">
            Tổng giao dịch sổ cái: <strong>{transactions.length}</strong> phiếu
          </div>
        </div>
      </div>

      {/* Thanh điều hướng phụ & nút thao tác nhanh */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('INVENTORY')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'INVENTORY'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            📦 Tồn kho &amp; Tỷ lệ khấu trừ
          </button>
          <button
            type="button"
            onClick={() => setSubTab('FORECAST')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              subTab === 'FORECAST'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            📈 Dự báo &amp; Đề xuất nhập kho
            {summary.so_mat_hang_can_nhap > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-500 text-white">
                {summary.so_mat_hang_can_nhap}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('LEDGER')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'LEDGER'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            📜 Sổ cái Khấu trừ / Nhập kho ({transactions.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDeduct && (
            <button
              type="button"
              onClick={() => openDeductModal()}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm"
            >
              📤 Áp vào lớp &amp; Khấu trừ
            </button>
          )}
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => openStockIn()}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
              >
                + Nhập kho bổ sung
              </button>
              <button
                type="button"
                onClick={onOpenAddConsumable}
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                + Thêm vật tư mới
              </button>
            </>
          )}
        </div>
      </div>

      {/* SUB-TAB 1: TỒN KHO & TỶ LỆ KHẤU TRỪ */}
      {subTab === 'INVENTORY' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3 items-center justify-between bg-white px-4 py-3 rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Tìm mã, tên, nhóm vật tư..."
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                className="w-64 text-sm border border-slate-300 rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
              <select
                value={alertFilter}
                onChange={(e) => setAlertFilter(e.target.value as 'ALL' | ConsumableAlertLevel)}
                className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
              >
                <option value="ALL">Tất cả trạng thái kho</option>
                <option value="Hết hàng">Hết hàng</option>
                <option value="Nguy cấp">Nguy cấp</option>
                <option value="Sắp hết">Sắp hết</option>
                <option value="An toàn">An toàn</option>
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Hiển thị <strong>{filteredItems.length}</strong> / {forecast.items.length} vật tư tiêu hao
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Vật Tư Tiêu Hao</th>
                  <th className="px-3 py-3 text-right">SL Nhập Đầu Vào</th>
                  <th className="px-3 py-3 text-right">Đã Khấu Trừ</th>
                  <th className="px-3 py-3 text-right">Tồn Hiện Tại</th>
                  <th className="px-4 py-3 min-w-[170px]">Tiêu hao so với Đầu vào</th>
                  <th className="px-3 py-3">Dự báo tiêu hao</th>
                  <th className="px-3 py-3 text-center">Trạng thái</th>
                  <th className="px-3 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400 text-sm">
                      Không có vật tư tiêu hao nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((it) => {
                    const c = it.consumable;
                    return (
                      <tr key={c.consumable_id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                              {c.consumable_id}
                            </span>
                            <span className="font-semibold text-slate-900">{c.ten}</span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {c.nhom} · Định mức: <strong>{c.dinh_muc_mac_dinh}</strong> {c.dvt}/ca · Ngưỡng cảnh báo:{' '}
                            <strong>{it.nguong_canh_bao}</strong> {c.dvt}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-slate-700">
                          {it.tong_nhap_dau_vao.toLocaleString('vi-VN')}{' '}
                          <span className="text-xs font-normal text-slate-400">{c.dvt}</span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span className="font-bold text-indigo-700">
                            {it.khau_tru_rong.toLocaleString('vi-VN')}
                          </span>{' '}
                          <span className="text-xs text-slate-400">{c.dvt}</span>
                          {it.so_lop_da_ap > 0 && (
                            <div className="text-[11px] text-slate-500">{it.so_lop_da_ap} lớp đã áp</div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded text-xs font-bold ${
                              it.muc_canh_bao === 'An toàn'
                                ? 'bg-emerald-100 text-emerald-800'
                                : it.muc_canh_bao === 'Sắp hết'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {it.ton_kho.toLocaleString('vi-VN')} {c.dvt}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-between text-[11px] font-medium text-slate-600 mb-1">
                            <span>Đã trừ: {it.ty_le_tieu_hao_pct}%</span>
                            <span>Còn: {it.ty_le_con_lai_pct}%</span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${progressBarClass(it.ty_le_con_lai_pct, it.muc_canh_bao)}`}
                              style={{ width: `${Math.max(2, it.ty_le_con_lai_pct)}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-700">
                          <div>
                            Đáp ứng thêm: <strong className="text-slate-900">~{it.so_lop_con_dap_ung} lớp</strong>
                          </div>
                          {it.so_ngay_du_kien_het !== null ? (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Cạn sau <strong>{it.so_ngay_du_kien_het} ngày</strong> ({formatVnDate(it.ngay_du_kien_het)})
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-0.5">Chưa có lịch sử tiêu hao 90 ngày</div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${alertBadgeClass(it.muc_canh_bao)}`}>
                            {it.muc_canh_bao}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {canDeduct && it.ton_kho > 0 && (
                              <button
                                type="button"
                                onClick={() => openDeductModal(c.consumable_id)}
                                className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                                title="Áp vật tư này vào lớp & khấu trừ"
                              >
                                Áp lớp
                              </button>
                            )}
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openStockIn(it, it.de_xuat_nhap_them || undefined)}
                                  className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold"
                                  title="Nhập bổ sung kho"
                                >
                                  + Nhập
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(c)}
                                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium"
                                  title="Chỉnh sửa thông số vật tư"
                                >
                                  Sửa
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DỰ BÁO & KẾ HOẠCH NHẬP BỔ SUNG */}
      {subTab === 'FORECAST' && (
        <div className="space-y-4">
          <div className="bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-200 rounded-xl p-4 text-xs text-teal-900">
            <div className="font-bold text-sm mb-1">📈 Nguyên lý Dự báo Khấu trừ &amp; Bổ sung Kho</div>
            <p className="text-teal-800 leading-relaxed">
              Hệ thống tự động đối chiếu <strong>Tổng đã khấu trừ ròng</strong> với <strong>Tổng SL nhập đầu vào</strong>, tính tốc độ tiêu hao thực tế theo cửa sổ 30–90 ngày gần nhất và mức tiêu hao trung bình/lớp để dự báo <strong>số lớp còn đáp ứng</strong>, <strong>ngày dự kiến cạn kho</strong> và <strong>đề xuất số lượng cần nhập bổ sung</strong> (đủ cho 45 ngày vận hành hoặc khôi phục 100% mức đầu vào).
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Ưu tiên / Vật tư</th>
                  <th className="px-3 py-3 text-right">Tồn / Đầu vào</th>
                  <th className="px-3 py-3 text-right">Tốc độ / Tuần</th>
                  <th className="px-3 py-3 text-right">TB / Lớp</th>
                  <th className="px-3 py-3 text-center">Còn đáp ứng</th>
                  <th className="px-3 py-3 text-center">Dự kiến cạn kho</th>
                  <th className="px-3 py-3 text-right">Đề xuất nhập thêm</th>
                  <th className="px-3 py-3 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {urgentForecastItems.map((it) => {
                  const c = it.consumable;
                  return (
                    <tr key={c.consumable_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${alertBadgeClass(it.muc_canh_bao)}`}>
                            {it.muc_canh_bao}
                          </span>
                          <span className="font-semibold text-slate-900">{c.ten}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span className="font-mono">{c.consumable_id}</span> · Đã khấu trừ {it.khau_tru_rong} / {it.tong_nhap_dau_vao} {c.dvt} ({it.ty_le_tieu_hao_pct}%)
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right text-xs">
                        <strong className="text-slate-900">{it.ton_kho}</strong> / {it.tong_nhap_dau_vao} {c.dvt}
                        <div className="text-[11px] text-slate-500">Còn {it.ty_le_con_lai_pct}%</div>
                      </td>
                      <td className="px-3 py-3 text-right text-xs">
                        {it.toc_do_tieu_hao_tuan > 0 ? (
                          <>
                            <strong className="text-indigo-700">{it.toc_do_tieu_hao_tuan}</strong> {c.dvt}/tuần
                            <div className="text-[11px] text-slate-400">30 ngày: {it.tieu_hao_30_ngay} {c.dvt}</div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right text-xs font-medium text-slate-700">
                        {it.tb_moi_lop} {c.dvt}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className="font-bold text-slate-900">~{it.so_lop_con_dap_ung} lớp</span>
                      </td>
                      <td className="px-3 py-3 text-center text-xs">
                        {it.so_ngay_du_kien_het !== null ? (
                          <div>
                            <span
                              className={`font-bold ${
                                it.so_ngay_du_kien_het <= 7
                                  ? 'text-rose-600'
                                  : it.so_ngay_du_kien_het <= 21
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {it.so_ngay_du_kien_het} ngày
                            </span>
                            <div className="text-[11px] text-slate-500">{formatVnDate(it.ngay_du_kien_het)}</div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Chưa có dữ liệu</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {it.de_xuat_nhap_them > 0 ? (
                          <span className="inline-block px-2.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                            +{it.de_xuat_nhap_them.toLocaleString('vi-VN')} {c.dvt}
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-700 font-medium">Đủ định mức</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openStockIn(it, it.de_xuat_nhap_them || 10)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            {it.de_xuat_nhap_them > 0 ? 'Nhập theo đề xuất' : '+ Nhập thêm'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SỔ CÁI KHẤU TRỪ / NHẬP KHO */}
      {subTab === 'LEDGER' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3 items-center justify-between bg-white px-4 py-3 rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
              >
                <option value="ALL">Tất cả loại phiếu</option>
                <option value="Khấu trừ lớp">Khấu trừ lớp</option>
                <option value="Nhập kho">Nhập kho</option>
                <option value="Hoàn trả">Hoàn trả</option>
                <option value="Điều chỉnh">Điều chỉnh</option>
              </select>
              <select
                value={txConsumableFilter}
                onChange={(e) => setTxConsumableFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded-lg px-3 py-1.5 bg-white max-w-xs"
              >
                <option value="ALL">Tất cả vật tư tiêu hao</option>
                {db.Consumables.map((c) => (
                  <option key={c.consumable_id} value={c.consumable_id}>
                    {c.consumable_id} — {c.ten}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Hiển thị <strong>{filteredTransactions.length}</strong> phiếu giao dịch
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Mã Phiếu / Thời gian</th>
                  <th className="px-3 py-3">Loại</th>
                  <th className="px-3 py-3">Vật Tư</th>
                  <th className="px-3 py-3 text-right">Biến động SL</th>
                  <th className="px-3 py-3 text-center">Tồn trước → Sau</th>
                  <th className="px-3 py-3">Lớp áp dụng / Nguồn</th>
                  <th className="px-3 py-3">Người thực hiện</th>
                  <th className="px-3 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400 text-sm">
                      Chưa có giao dịch khấu trừ hoặc nhập kho nào. Hãy bấm <strong>“Áp vào lớp &amp; Khấu trừ”</strong> hoặc <strong>“Nhập kho bổ sung”</strong> để bắt đầu theo dõi.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => {
                    const con = consumableMap.get(tx.consumable_id);
                    const qty = Number(tx.so_luong) || 0;
                    const alreadyRefunded = refundedByTxId.get(tx.tx_id) || 0;
                    const canRefund =
                      canDeduct && tx.loai === 'Khấu trừ lớp' && Math.abs(qty) > alreadyRefunded;
                    return (
                      <tr key={tx.tx_id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-bold text-slate-800">{tx.tx_id}</div>
                          <div className="text-[11px] text-slate-500">{formatVnIsoTimestamp(tx.tao_luc)}</div>
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              tx.loai === 'Nhập kho'
                                ? 'bg-emerald-100 text-emerald-800'
                                : tx.loai === 'Khấu trừ lớp'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : tx.loai === 'Hoàn trả'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {tx.loai}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900 text-xs">{con?.ten || tx.consumable_id}</div>
                          <div className="text-[11px] font-mono text-slate-500">{tx.consumable_id}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-xs">
                          <span className={qty < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                            {qty > 0 ? `+${qty}` : qty} {con?.dvt || ''}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center text-xs text-slate-600 font-mono">
                          {tx.ton_truoc} → <strong className="text-slate-900">{tx.ton_sau}</strong>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          <div className="font-medium text-slate-800">{tx.target_label || tx.target_id || '—'}</div>
                          {tx.ghi_chu && <div className="text-[11px] text-slate-500">{tx.ghi_chu}</div>}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">
                          <div>{tx.nguoi_thuc_hien}</div>
                          {tx.ngay_giao_dich && (
                            <div className="text-[11px] text-slate-400">Ngày: {formatVnDate(tx.ngay_giao_dich)}</div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {canRefund ? (
                            <button
                              type="button"
                              onClick={() => openRefundModal(tx)}
                              className="px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold"
                            >
                              ↩️ Hoàn trả
                            </button>
                          ) : tx.loai === 'Khấu trừ lớp' && alreadyRefunded > 0 ? (
                            <span className="text-[11px] text-slate-400">Đã hoàn đủ</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL 1: NHẬP KHO BỔ SUNG */}
      <Modal open={stockInOpen} onClose={() => setStockInOpen(false)} title="Nhập kho bổ sung Vật tư Tiêu hao">
        <form onSubmit={handleSubmitStockIn} className="space-y-4">
          <div>
            <label className={labelCls}>Chọn vật tư tiêu hao *</label>
            <select
              required
              value={stockInForm.consumable_id}
              onChange={(e) => setStockInForm({ ...stockInForm, consumable_id: e.target.value })}
              className={inputCls}
            >
              {db.Consumables.map((c) => (
                <option key={c.consumable_id} value={c.consumable_id}>
                  {c.consumable_id} — {c.ten} (Tồn: {c.ton_kho} {c.dvt})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Số lượng nhập thêm *</label>
              <input
                type="number"
                required
                min={1}
                value={stockInForm.so_luong}
                onChange={(e) => setStockInForm({ ...stockInForm, so_luong: Math.max(1, Number(e.target.value)) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Ngày nhập kho</label>
              <input
                type="date"
                value={stockInForm.ngay_giao_dich}
                onChange={(e) => setStockInForm({ ...stockInForm, ngay_giao_dich: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          {stockInSelected && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 flex justify-between">
              <span>
                Tồn kho sau nhập:{' '}
                <strong>
                  {stockInSelected.ton_kho} → {stockInSelected.ton_kho + (stockInForm.so_luong || 0)} {stockInSelected.dvt}
                </strong>
              </span>
              <span>
                Tổng nhập đầu vào:{' '}
                <strong>
                  {(Number(stockInSelected.tong_nhap_dau_vao) || stockInSelected.ton_kho) + (stockInForm.so_luong || 0)}{' '}
                  {stockInSelected.dvt}
                </strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nhà cung cấp / Nguồn nhập</label>
              <input
                value={stockInForm.nha_cung_cap}
                onChange={(e) => setStockInForm({ ...stockInForm, nha_cung_cap: e.target.value })}
                placeholder="VD: Phòng Vật tư TTB Y tế"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Số chứng từ / Phiếu nhập</label>
              <input
                value={stockInForm.so_chung_tu}
                onChange={(e) => setStockInForm({ ...stockInForm, so_chung_tu: e.target.value })}
                placeholder="VD: PN-2026-018"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Ghi chú</label>
            <input
              value={stockInForm.ghi_chu}
              onChange={(e) => setStockInForm({ ...stockInForm, ghi_chu: e.target.value })}
              placeholder="Ghi chú đợt nhập kho..."
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStockInOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {submitting ? 'Đang lưu...' : 'Xác nhận nhập kho'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: ÁP VẬT TƯ VÀO LỚP & KHẤU TRỪ */}
      <Modal
        open={deductOpen}
        onClose={() => setDeductOpen(false)}
        title="Áp Vật tư Tiêu hao vào Lớp & Khấu trừ Tồn kho"
      >
        <form onSubmit={handleSubmitDeduct} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Loại lớp áp dụng *</label>
              <select
                value={deductForm.target_type}
                onChange={(e) => {
                  const nextType = e.target.value as DeductTargetType;
                  let nextId = '';
                  let nextDate = todayVnYmd();
                  if (nextType === 'sim_class' && activeSimClasses[0]) {
                    nextId = activeSimClasses[0].sim_id;
                    nextDate = activeSimClasses[0].ngay;
                  } else if (nextType === 'session' && activeSessions[0]) {
                    nextId = activeSessions[0].session_id;
                    nextDate = activeSessions[0].ngay;
                  } else if (nextType === 'cme_course' && activeCmeCourses[0]) {
                    nextId = activeCmeCourses[0].course_id;
                    nextDate = activeCmeCourses[0].ngay_khai_giang || todayVnYmd();
                  }
                  setDeductForm({ ...deductForm, target_type: nextType, target_id: nextId, ngay_giao_dich: nextDate });
                }}
                className={inputCls}
              >
                <option value="sim_class">Lớp mô phỏng ({activeSimClasses.length})</option>
                <option value="session">Buổi giảng dạy ({activeSessions.length})</option>
                <option value="cme_course">Khóa đào tạo CME ({activeCmeCourses.length})</option>
                <option value="manual">Lớp / Đợt thực hành khác (nhập tay)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Ngày thực hiện</label>
              <input
                type="date"
                value={deductForm.ngay_giao_dich}
                onChange={(e) => setDeductForm({ ...deductForm, ngay_giao_dich: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">Chọn lớp học cụ thể *</label>
              {deductForm.target_type !== 'manual' && deductForm.target_id && (
                <button
                  type="button"
                  onClick={handleAutoSuggestForSelectedClass}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  💡 Gợi ý vật tư theo nội dung lớp
                </button>
              )}
            </div>
            {deductForm.target_type === 'sim_class' && (
              <select
                required
                value={deductForm.target_id}
                onChange={(e) => {
                  const sim = activeSimClasses.find((s) => s.sim_id === e.target.value);
                  setDeductForm({
                    ...deductForm,
                    target_id: e.target.value,
                    ngay_giao_dich: sim?.ngay || deductForm.ngay_giao_dich,
                  });
                }}
                className={inputCls}
              >
                <option value="">-- Chọn lớp mô phỏng --</option>
                {activeSimClasses.map((s) => (
                  <option key={s.sim_id} value={s.sim_id}>
                    {s.sim_id} · {formatVnDate(s.ngay)} · {s.noi_dung}
                  </option>
                ))}
              </select>
            )}
            {deductForm.target_type === 'session' && (
              <select
                required
                value={deductForm.target_id}
                onChange={(e) => {
                  const ses = activeSessions.find((s) => s.session_id === e.target.value);
                  setDeductForm({
                    ...deductForm,
                    target_id: e.target.value,
                    ngay_giao_dich: ses?.ngay || deductForm.ngay_giao_dich,
                  });
                }}
                className={inputCls}
              >
                <option value="">-- Chọn buổi giảng dạy --</option>
                {activeSessions.map((s) => (
                  <option key={s.session_id} value={s.session_id}>
                    {formatVnDate(s.ngay)} · {s.lop} · {s.bai_giang || s.hoc_phan}
                  </option>
                ))}
              </select>
            )}
            {deductForm.target_type === 'cme_course' && (
              <select
                required
                value={deductForm.target_id}
                onChange={(e) => setDeductForm({ ...deductForm, target_id: e.target.value })}
                className={inputCls}
              >
                <option value="">-- Chọn khóa CME --</option>
                {activeCmeCourses.map((c) => (
                  <option key={c.course_id} value={c.course_id}>
                    {c.ma_khoa} · {c.ten_khoa}
                  </option>
                ))}
              </select>
            )}
            {deductForm.target_type === 'manual' && (
              <input
                required
                value={deductForm.target_label}
                onChange={(e) => setDeductForm({ ...deductForm, target_label: e.target.value })}
                placeholder="VD: Thi OSCE Y5 Đợt 2 - Trạm Khâu vết thương"
                className={inputCls}
              />
            )}
          </div>

          {/* Danh sách vật tư khấu trừ */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Danh sách vật tư khấu trừ *</label>
              <button
                type="button"
                onClick={() => {
                  const unused = db.Consumables.find(
                    (c) => !deductForm.items.some((it) => it.consumable_id === c.consumable_id)
                  );
                  const pick = unused || db.Consumables[0];
                  if (!pick) return;
                  setDeductForm({
                    ...deductForm,
                    items: [
                      ...deductForm.items,
                      { consumable_id: pick.consumable_id, so_luong: Math.max(1, pick.dinh_muc_mac_dinh || 1), ghi_chu: '' },
                    ],
                  });
                }}
                className="text-xs font-semibold text-indigo-700 hover:underline"
              >
                + Thêm dòng vật tư
              </button>
            </div>

            {deductForm.items.length === 0 ? (
              <div className="text-xs text-slate-400 border border-dashed border-slate-300 rounded-lg p-3 text-center">
                Chưa chọn vật tư nào. Bấm “+ Thêm dòng vật tư”.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {deductForm.items.map((item, idx) => {
                  const con = consumableMap.get(item.consumable_id);
                  const ton = Number(con?.ton_kho) || 0;
                  const after = ton - (item.so_luong || 0);
                  const over = after < 0;
                  return (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                        over ? 'border-rose-300 bg-rose-50/70' : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex gap-2 items-center">
                        <select
                          value={item.consumable_id}
                          onChange={(e) => {
                            const next = [...deductForm.items];
                            next[idx] = { ...next[idx], consumable_id: e.target.value };
                            setDeductForm({ ...deductForm, items: next });
                          }}
                          className="flex-1 border border-slate-300 rounded px-2 py-1.5 bg-white text-xs"
                        >
                          {db.Consumables.map((c) => (
                            <option key={c.consumable_id} value={c.consumable_id}>
                              {c.consumable_id} — {c.ten} (Tồn: {c.ton_kho} {c.dvt})
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={item.so_luong}
                          onChange={(e) => {
                            const next = [...deductForm.items];
                            next[idx] = { ...next[idx], so_luong: Math.max(1, Number(e.target.value)) };
                            setDeductForm({ ...deductForm, items: next });
                          }}
                          className="w-20 border border-slate-300 rounded px-2 py-1.5 bg-white text-xs text-right font-bold"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDeductForm({
                              ...deductForm,
                              items: deductForm.items.filter((_, i) => i !== idx),
                            })
                          }
                          className="px-2 py-1 text-rose-600 hover:bg-rose-100 rounded"
                          title="Xóa dòng"
                        >
                          ✕
                        </button>
                      </div>
                      {con && (
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-500">ĐVT: {con.dvt}</span>
                          <span className={over ? 'text-rose-700 font-bold' : 'text-slate-600'}>
                            {over
                              ? `⚠️ Vượt tồn kho hiện có (${ton} ${con.dvt})`
                              : `Tồn kho sau khấu trừ: ${ton} → ${after} ${con.dvt}`}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className={labelCls}>Ghi chú phiếu khấu trừ</label>
            <input
              value={deductForm.ghi_chu}
              onChange={(e) => setDeductForm({ ...deductForm, ghi_chu: e.target.value })}
              placeholder="VD: Cấp phát vật tư thực hành cho 3 trạm kỹ năng..."
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeductOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || deductForm.items.length === 0 || hasDeductOverstock}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {submitting ? 'Đang khấu trừ...' : 'Xác nhận áp lớp & Khấu trừ'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 3: SỬA THÔNG SỐ VẬT TƯ */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Chỉnh sửa vật tư — ${editTarget?.consumable_id || ''}`}
      >
        <form onSubmit={handleSubmitEdit} className="space-y-4">
          <div>
            <label className={labelCls}>Tên vật tư *</label>
            <input
              required
              value={editForm.ten}
              onChange={(e) => setEditForm({ ...editForm, ten: e.target.value })}
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nhóm phân loại</label>
              <input
                value={editForm.nhom}
                onChange={(e) => setEditForm({ ...editForm, nhom: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Đơn vị tính</label>
              <input
                value={editForm.dvt}
                onChange={(e) => setEditForm({ ...editForm, dvt: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>Định mức / Ca</label>
              <input
                type="number"
                min={1}
                value={editForm.dinh_muc_mac_dinh}
                onChange={(e) => setEditForm({ ...editForm, dinh_muc_mac_dinh: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>SL Nhập đầu vào</label>
              <input
                type="number"
                min={0}
                value={editForm.tong_nhap_dau_vao}
                onChange={(e) => setEditForm({ ...editForm, tong_nhap_dau_vao: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Tồn hiện tại</label>
              <input
                type="number"
                min={0}
                value={editForm.ton_kho}
                onChange={(e) => setEditForm({ ...editForm, ton_kho: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Ngưỡng cảnh báo</label>
              <input
                type="number"
                min={0}
                value={editForm.nguong_canh_bao}
                onChange={(e) => setEditForm({ ...editForm, nguong_canh_bao: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Ghi chú</label>
            <input
              value={editForm.ghi_chu}
              onChange={(e) => setEditForm({ ...editForm, ghi_chu: e.target.value })}
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              Lưu thay đổi
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 4: HOÀN TRẢ VẬT TƯ */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Hoàn trả vật tư — ${refundTarget?.tx_id || ''}`}
      >
        {refundTarget && (
          <form onSubmit={handleSubmitRefund} className="space-y-4">
            <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-900 space-y-1">
              <div>
                Vật tư: <strong>{consumableMap.get(refundTarget.consumable_id)?.ten || refundTarget.consumable_id}</strong>
              </div>
              <div>
                Lớp đã áp: <strong>{refundTarget.target_label}</strong>
              </div>
              <div>
                Đã khấu trừ: <strong>{Math.abs(refundTarget.so_luong)}</strong> · Có thể hoàn tối đa:{' '}
                <strong>
                  {Math.max(0, Math.abs(refundTarget.so_luong) - (refundedByTxId.get(refundTarget.tx_id) || 0))}
                </strong>
              </div>
            </div>
            <div>
              <label className={labelCls}>Số lượng hoàn trả về kho *</label>
              <input
                type="number"
                required
                min={1}
                max={Math.max(1, Math.abs(refundTarget.so_luong) - (refundedByTxId.get(refundTarget.tx_id) || 0))}
                value={refundForm.so_luong}
                onChange={(e) => setRefundForm({ ...refundForm, so_luong: Math.max(1, Number(e.target.value)) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Lý do hoàn trả</label>
              <input
                value={refundForm.ghi_chu}
                onChange={(e) => setRefundForm({ ...refundForm, ghi_chu: e.target.value })}
                className={inputCls}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                Xác nhận hoàn trả
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
