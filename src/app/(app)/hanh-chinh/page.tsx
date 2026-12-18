'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useApp } from '@/components/AppProvider';
import MonthlyAdminReportPanel from '@/components/MonthlyAdminReportPanel';
import EofficeOutboxPanel from '@/components/EofficeOutboxPanel';
import { Badge, KpiCard, PageHeader } from '@/components/ui';
import { canAccessAdminEoffice } from '@/core/permissions';
import {
  EOFFICE_STANDARD_TAGS,
  type EofficeListResponse,
  type EofficePdfSummary,
  type EofficeProposalStatus,
  type EofficeProposalThread,
} from '@/core/eoffice-types';

type StatusFilter = 'ALL' | EofficeProposalStatus;

interface ToastState {
  id: number;
  type: 'success' | 'error';
  message: string;
}

const VN_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function formatVnDateTime(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  const parts = VN_DATETIME_FORMATTER.formatToParts(parsed);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  const day = getPart('day');
  const month = getPart('month');
  const year = getPart('year');
  const rawHour = getPart('hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = getPart('minute');
  const second = getPart('second');
  return `${day}/${month}/${year}, ${hour}:${minute}:${second}`;
}

const TAG_STYLE_MAP: Record<string, string> = {
  'Đề xuất & Mua sắm': 'bg-blue-50 text-blue-800 border-blue-200',
  'CSVC & Thiết bị': 'bg-amber-50 text-amber-800 border-amber-200',
  'Đào tạo & CME': 'bg-teal-50 text-teal-800 border-teal-200',
  'Nhân sự & Nghỉ phép': 'bg-purple-50 text-purple-800 border-purple-200',
  'NCKH & Hội nghị': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Hành chính khác': 'bg-slate-100 text-slate-700 border-slate-200',
};

function getTagClassName(tag: string): string {
  return TAG_STYLE_MAP[tag] ?? 'bg-indigo-50 text-indigo-800 border-indigo-200';
}

function PdfSummaryBox({
  pdf,
  defaultExpanded = false,
}: {
  pdf: EofficePdfSummary;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/80 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition-colors"
      >
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-sm shrink-0" aria-hidden="true">
            📄
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 truncate">{pdf.filename}</div>
            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {pdf.section && <span>{pdf.section}</span>}
              {typeof pdf.page_count === 'number' && pdf.page_count > 0 && (
                <span>· {pdf.page_count} trang</span>
              )}
              {pdf.uploaded_by && <span>· Tải lên: {pdf.uploaded_by}</span>}
            </div>
          </div>
        </div>
        <span className="text-xs font-medium text-teal-700 shrink-0">
          {expanded ? 'Thu gọn ▲' : 'Xem tóm tắt ▼'}
        </span>
      </button>

      {expanded && (
        <div className="px-3 py-2.5 border-t border-slate-200 bg-white text-xs text-slate-700 space-y-1.5">
          <div className="whitespace-pre-line leading-relaxed">
            {pdf.summary || 'Chưa có nội dung tóm tắt cho tệp PDF này.'}
          </div>
          {pdf.summary_source && (
            <div className="text-[11px] text-slate-400">
              Nguồn tóm tắt nội bộ: {pdf.summary_source}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function HanhChinhEofficePage() {
  const { user } = useApp();
  const hasAccess = canAccessAdminEoffice(user);

  const [activeTab, setActiveTab] = useState<'eoffice' | 'outbox' | 'monthly_report'>('eoffice');
  const [openCreateOutbox, setOpenCreateOutbox] = useState<boolean>(false);
  const [outboxPendingCount, setOutboxPendingCount] = useState<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'bao-cao-thang') {
      setActiveTab('monthly_report');
    } else if (tabParam === 'van-ban-di') {
      setActiveTab('outbox');
    }
  }, []);

  const handleSwitchTab = useCallback((nextTab: 'eoffice' | 'outbox' | 'monthly_report') => {
    setActiveTab(nextTab);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextTab === 'monthly_report') {
      url.searchParams.set('tab', 'bao-cao-thang');
    } else if (nextTab === 'outbox') {
      url.searchParams.set('tab', 'van-ban-di');
    } else {
      url.searchParams.delete('tab');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, []);

  const [proposals, setProposals] = useState<EofficeProposalThread[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([...EOFFICE_STANDARD_TAGS]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Bộ lọc
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Đang theo dõi');
  const [tagFilter, setTagFilter] = useState<string>('ALL');
  const [initiatorFilter, setInitiatorFilter] = useState<string>('ALL');

  // Master-Detail state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(false);

  // Cập nhật tag & trạng thái
  const [customTagInput, setCustomTagInput] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchProposals = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await fetch('/api/eoffice', { cache: 'no-store' });
      const data = (await res.json()) as Partial<EofficeListResponse> & { error?: string };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Không thể tải danh sách phiếu E-Office (HTTP ${res.status}).`);
      }

      const list = Array.isArray(data.proposals) ? data.proposals : [];
      setProposals(list);
      setLastSyncedAt(data.lastSyncedAt ?? null);

      const tagSet = new Set<string>(EOFFICE_STANDARD_TAGS);
      if (Array.isArray(data.availableTags)) {
        for (const t of data.availableTags) {
          if (t && t.trim()) tagSet.add(t.trim());
        }
      }
      for (const p of list) {
        for (const t of p.tags || []) {
          if (t && t.trim()) tagSet.add(t.trim());
        }
      }
      setAvailableTags(Array.from(tagSet));
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Đã xảy ra lỗi khi kết nối hệ thống Hành chính & E-Office.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!hasAccess) {
      setLoading(false);
      return;
    }
    void fetchProposals(false);
  }, [hasAccess, fetchProposals]);

  // Thống kê tổng quan
  const stats = useMemo(() => {
    let tracking = 0;
    let completed = 0;
    for (const p of proposals) {
      if (p.status === 'Đã hoàn tất') {
        completed += 1;
      } else {
        tracking += 1;
      }
    }
    return {
      tracking,
      completed,
      total: proposals.length,
    };
  }, [proposals]);

  // Danh sách nhân sự khởi tạo có trong dữ liệu
  const initiatorOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of proposals) {
      if (p.initiator_name?.trim()) {
        names.add(p.initiator_name.trim());
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [proposals]);

  // Danh sách phiếu sau khi lọc & sắp xếp mới nhất lên đầu
  const filteredProposals = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();

    return proposals
      .filter((p) => {
        if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
        if (tagFilter !== 'ALL' && !(p.tags || []).includes(tagFilter)) return false;
        if (initiatorFilter !== 'ALL' && p.initiator_name !== initiatorFilter) return false;

        if (keyword) {
          const inSubject = (p.subject || '').toLowerCase().includes(keyword);
          const inDocNumber = (p.doc_number || '').toLowerCase().includes(keyword);
          const inInitiator = (p.initiator_name || '').toLowerCase().includes(keyword);
          const inTags = (p.tags || []).some((t) => t.toLowerCase().includes(keyword));
          const inEvents = (p.events || []).some(
            (ev) =>
              (ev.content || '').toLowerCase().includes(keyword) ||
              (ev.actor_name || '').toLowerCase().includes(keyword) ||
              (ev.recipients || '').toLowerCase().includes(keyword)
          );
          if (!inSubject && !inDocNumber && !inInitiator && !inTags && !inEvents) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => (b.last_event_at || b.updated_at || '').localeCompare(a.last_event_at || a.updated_at || ''));
  }, [proposals, statusFilter, tagFilter, initiatorFilter, searchQuery]);

  // Tự động chọn phiếu đầu tiên nếu chưa chọn hoặc phiếu hiện tại bị lọc ra khỏi danh sách
  const selectedProposal = useMemo(() => {
    if (filteredProposals.length === 0) return null;
    if (selectedId) {
      const found = filteredProposals.find((p) => p.proposal_id === selectedId);
      if (found) return found;
    }
    return filteredProposals[0];
  }, [filteredProposals, selectedId]);

  const sortedEvents = useMemo(() => {
    if (!selectedProposal) return [];
    return [...(selectedProposal.events || [])].sort((a, b) =>
      (a.timestamp_iso || '').localeCompare(b.timestamp_iso || '')
    );
  }, [selectedProposal]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'Đang theo dõi' ||
    tagFilter !== 'ALL' ||
    initiatorFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setTagFilter('ALL');
    setInitiatorFilter('ALL');
  };

  const patchProposal = useCallback(
    async (
      proposalId: string,
      payload: { tags?: string[]; status?: EofficeProposalStatus },
      successMsg: string
    ) => {
      setSavingId(proposalId);
      try {
        const res = await fetch(`/api/eoffice/${encodeURIComponent(proposalId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          proposal?: EofficeProposalThread;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          throw new Error(data.error || `Cập nhật thất bại (HTTP ${res.status}).`);
        }

        const updated = data.proposal;
        setProposals((prev) =>
          prev.map((item) => {
            if (item.proposal_id !== proposalId) return item;
            if (updated) return updated;
            return {
              ...item,
              tags: payload.tags ?? item.tags,
              status: payload.status ?? item.status,
            };
          })
        );

        if (payload.tags) {
          setAvailableTags((prev) => {
            const merged = new Set(prev);
            for (const t of payload.tags || []) {
              if (t.trim()) merged.add(t.trim());
            }
            return Array.from(merged);
          });
        }

        showToast('success', successMsg);
      } catch (err: unknown) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Không thể lưu thay đổi lên hệ thống.'
        );
      } finally {
        setSavingId(null);
      }
    },
    [showToast]
  );

  const handleToggleStatus = async (proposal: EofficeProposalThread) => {
    const nextStatus: EofficeProposalStatus =
      proposal.status === 'Đã hoàn tất' ? 'Đang theo dõi' : 'Đã hoàn tất';
    await patchProposal(
      proposal.proposal_id,
      { status: nextStatus },
      nextStatus === 'Đã hoàn tất'
        ? 'Đã đánh dấu phiếu là Đã hoàn tất.'
        : 'Đã mở lại phiếu sang trạng thái Đang theo dõi.'
    );
  };

  const handleRemoveTag = async (proposal: EofficeProposalThread, tagToRemove: string) => {
    const nextTags = (proposal.tags || []).filter((t) => t !== tagToRemove);
    await patchProposal(
      proposal.proposal_id,
      { tags: nextTags },
      `Đã gỡ tag "${tagToRemove}".`
    );
  };

  const handleAddTag = async (proposal: EofficeProposalThread, rawTag: string) => {
    const cleaned = rawTag.trim();
    if (!cleaned) return;
    const existing = proposal.tags || [];
    if (existing.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setCustomTagInput('');
      return;
    }
    const nextTags = [...existing, cleaned];
    setCustomTagInput('');
    await patchProposal(
      proposal.proposal_id,
      { tags: nextTags },
      `Đã gắn tag "${cleaned}".`
    );
  };

  // Chặn quyền sớm
  if (!hasAccess) {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <div className="bg-white rounded-2xl border border-amber-200 shadow-xs p-6 sm:p-8 text-center space-y-4">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 border border-amber-200 text-2xl">
            🔒
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Không có quyền truy cập phân hệ này
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Phân hệ <strong>Hành chính &amp; E-Office</strong> chỉ dành cho{' '}
              <strong>Ban Lãnh đạo</strong>, <strong>Quản trị hệ thống</strong> và{' '}
              <strong>Khối Hành chính</strong>.
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/tong-quan"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors"
            >
              ← Quay về Tổng quan
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toast phản hồi */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 max-w-sm rounded-xl border px-4 py-3 shadow-lg flex items-center gap-3 text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span aria-hidden="true">{toast.type === 'success' ? '✅' : '⚠️'}</span>
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 text-xs px-1"
            aria-label="Đóng thông báo"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header trang */}
      <PageHeader
        title="Hành chính & Theo dõi Phiếu E-Office"
        subtitle={
          activeTab === 'eoffice'
            ? 'Tự động đồng bộ lúc 07:00 hàng ngày cho các phiếu xuất phát từ 18 nhân sự cơ hữu CECICS'
            : activeTab === 'outbox'
              ? 'Tạo phiếu văn bản đi vào hàng đợi đẩy Nháp (Draft) lên E-Office PNT (outgoing-composed-document)'
              : 'Tổng hợp số liệu 4 khối nghiệp vụ, biên tập nhận định và xuất Báo cáo tháng chuẩn NĐ 30/2020/NĐ-CP'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOpenCreateOutbox(true);
                handleSwitchTab('outbox');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-xs"
            >
              <span aria-hidden="true">📤</span>
              <span>Tạo phiếu VB đi (EO)</span>
            </button>
            {activeTab === 'eoffice' && (
              <>
                <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-600">
                  Đồng bộ gần nhất:{' '}
                  <span className="font-semibold text-slate-800">
                    {formatVnDateTime(lastSyncedAt)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchProposals(true)}
                  disabled={loading || refreshing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs sm:text-sm font-medium hover:bg-teal-700 disabled:opacity-50 transition-colors"
                >
                  <span>{refreshing ? '⏳' : '↻'}</span>
                  <span>{refreshing ? 'Đang tải...' : 'Làm mới'}</span>
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Thanh chuyển Tab phân hệ Hành chính */}
      <div
        role="tablist"
        aria-label="Chức năng phân hệ Hành chính"
        className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'eoffice'}
          onClick={() => handleSwitchTab('eoffice')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
            activeTab === 'eoffice'
              ? 'bg-white text-teal-800 shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span aria-hidden="true">📋</span>
          <span>Theo dõi phiếu E-Office</span>
          {!loading && stats.tracking > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                activeTab === 'eoffice'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {stats.tracking}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'outbox'}
          onClick={() => handleSwitchTab('outbox')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
            activeTab === 'outbox'
              ? 'bg-white text-indigo-800 shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span aria-hidden="true">📤</span>
          <span>Văn bản đi (E-Office)</span>
          {outboxPendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[11px] bg-indigo-100 text-indigo-800">
              {outboxPendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'monthly_report'}
          onClick={() => handleSwitchTab('monthly_report')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
            activeTab === 'monthly_report'
              ? 'bg-white text-teal-800 shadow-xs border border-slate-200/80'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span aria-hidden="true">📊</span>
          <span>Báo cáo tháng tổng hợp</span>
        </button>
      </div>

      {activeTab === 'monthly_report' ? (
        <MonthlyAdminReportPanel />
      ) : activeTab === 'outbox' ? (
        <EofficeOutboxPanel
          defaultOpenForm={openCreateOutbox}
          onPendingCountChange={setOutboxPendingCount}
        />
      ) : (
        <>
          {/* Thanh thống kê gọn */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 bg-white p-4 animate-pulse space-y-2.5"
            >
              <div className="h-3 w-28 bg-slate-200 rounded" />
              <div className="h-7 w-16 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setStatusFilter('Đang theo dõi')}
            className="text-left focus:outline-none focus:ring-2 focus:ring-teal-500 rounded-xl"
          >
            <KpiCard
              label="Đang theo dõi"
              value={stats.tracking}
              hint="Phiếu đề xuất đang chờ phản hồi / xử lý"
              tone="amber"
            />
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('Đã hoàn tất')}
            className="text-left focus:outline-none focus:ring-2 focus:ring-teal-500 rounded-xl"
          >
            <KpiCard
              label="Đã hoàn tất"
              value={stats.completed}
              hint="Phiếu đã kết thúc quy trình xử lý"
              tone="emerald"
            />
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className="text-left focus:outline-none focus:ring-2 focus:ring-teal-500 rounded-xl"
          >
            <KpiCard
              label="Tổng số phiếu"
              value={stats.total}
              hint="Toàn bộ phiếu khởi tạo từ 18 nhân sự CECICS"
              tone="teal"
            />
          </button>
        </div>
      )}

      {/* Thanh bộ lọc */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Ô tìm kiếm */}
          <div className="relative flex-1">
            <span
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"
              aria-hidden="true"
            >
              🔍
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo trích yếu, số văn bản, người phản hồi hoặc nội dung..."
              className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs px-1"
                aria-label="Xóa từ khóa tìm kiếm"
              >
                ✕
              </button>
            )}
          </div>

          {/* Nút lọc nhanh trạng thái */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 shrink-0 self-start">
            {(
              [
                { value: 'Đang theo dõi', label: 'Đang theo dõi', count: stats.tracking },
                { value: 'Đã hoàn tất', label: 'Đã hoàn tất', count: stats.completed },
                { value: 'ALL', label: 'Tất cả', count: stats.total },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                    active
                      ? 'bg-white text-teal-800 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[11px] ${
                      active ? 'bg-teal-100 text-teal-800' : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Lọc theo nhân sự khởi tạo */}
          <div className="sm:w-60 shrink-0">
            <select
              aria-label="Lọc theo nhân sự khởi tạo"
              value={initiatorFilter}
              onChange={(e) => setInitiatorFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
            >
              <option value="ALL">Tất cả nhân sự khởi tạo</option>
              {initiatorOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Hàng lọc theo Tag */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
          <span className="text-xs font-medium text-slate-500 mr-1">Tag:</span>
          <button
            type="button"
            onClick={() => setTagFilter('ALL')}
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              tagFilter === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Tất cả
          </button>
          {availableTags.map((tag) => {
            const active = tagFilter === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(active ? 'ALL' : tag)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                  active
                    ? 'ring-2 ring-teal-500/40 border-teal-600 bg-teal-600 text-white'
                    : `${getTagClassName(tag)} hover:opacity-85`
                }`}
              >
                {tag}
              </button>
            );
          })}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto text-xs font-medium text-teal-700 hover:underline px-2 py-1"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Trạng thái lỗi */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="text-xl" aria-hidden="true">
              ⚠️
            </span>
            <div>
              <h2 className="text-sm font-semibold text-red-900">
                Không thể tải dữ liệu Hành chính &amp; E-Office
              </h2>
              <p className="text-xs text-red-700 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchProposals(false)}
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors self-start sm:self-center shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Trạng thái Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 xl:col-span-4 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="bg-white rounded-xl border border-slate-200 p-4 animate-pulse space-y-2.5"
              >
                <div className="flex justify-between">
                  <div className="h-4 w-24 bg-slate-200 rounded-full" />
                  <div className="h-4 w-12 bg-slate-100 rounded" />
                </div>
                <div className="h-4 w-full bg-slate-200 rounded" />
                <div className="h-4 w-3/4 bg-slate-200 rounded" />
                <div className="h-3 w-1/2 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-xl border border-slate-200 p-6 animate-pulse space-y-4">
            <div className="h-6 w-2/3 bg-slate-200 rounded" />
            <div className="h-4 w-1/2 bg-slate-100 rounded" />
            <div className="h-24 w-full bg-slate-100 rounded-lg" />
            <div className="h-24 w-full bg-slate-100 rounded-lg" />
          </div>
        </div>
      )}

      {/* Trạng thái Empty */}
      {!loading && !error && filteredProposals.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center space-y-3">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-2xl">
            🗂️
          </div>
          {proposals.length === 0 ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Chưa có phiếu E-Office nào được đồng bộ
              </h2>
              <p className="text-sm text-slate-500 max-w-lg mx-auto leading-relaxed">
                Hệ thống sẽ tự động thu thập lúc <strong>07:00 sáng hàng ngày</strong> các phiếu đề
                xuất xuất phát từ 18 nhân sự cơ hữu CECICS cùng toàn bộ phản hồi từ các đơn vị liên
                quan.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => void fetchProposals(true)}
                  className="px-4 py-2 rounded-lg bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors"
                >
                  ↻ Kiểm tra đồng bộ ngay
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                Không tìm thấy phiếu nào phù hợp với bộ lọc
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Hiện có <strong>{proposals.length}</strong> phiếu trong hệ thống. Hãy thử đổi trạng
                thái sang &ldquo;Tất cả&rdquo; hoặc xóa bớt điều kiện lọc.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
                >
                  Hiển thị tất cả phiếu
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Bố cục Master-Detail */}
      {!loading && !error && filteredProposals.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Cột trái: Danh sách phiếu */}
          <section
            aria-label="Danh sách phiếu E-Office"
            className={`lg:col-span-5 xl:col-span-4 space-y-2.5 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto lg:pr-1 ${
              mobileShowDetail ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="text-xs font-medium text-slate-500 px-1">
              Hiển thị <span className="font-semibold text-slate-800">{filteredProposals.length}</span>{' '}
              phiếu
            </div>

            {filteredProposals.map((proposal) => {
              const isSelected = selectedProposal?.proposal_id === proposal.proposal_id;
              const eventCount = proposal.events?.length ?? 0;
              const isCompleted = proposal.status === 'Đã hoàn tất';

              return (
                <button
                  key={proposal.proposal_id}
                  type="button"
                  onClick={() => {
                    setSelectedId(proposal.proposal_id);
                    setMobileShowDetail(true);
                  }}
                  className={`w-full text-left rounded-xl border p-4 transition-all space-y-2.5 ${
                    isSelected
                      ? 'bg-teal-50/40 border-teal-500 ring-1 ring-teal-500/30 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  {/* Dòng trạng thái + mã văn bản + số mốc */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge tone={isCompleted ? 'emerald' : 'amber'}>
                        {proposal.status}
                      </Badge>
                      {proposal.doc_number && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono border border-slate-200">
                          {proposal.doc_number}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 shrink-0">
                      {eventCount} mốc
                    </span>
                  </div>

                  {/* Trích yếu */}
                  <h3 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                    {proposal.subject}
                  </h3>

                  {/* Nhân sự khởi tạo & thời gian phản hồi gần nhất */}
                  <div className="flex flex-col gap-1 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5 truncate">
                      <span aria-hidden="true">👤</span>
                      <span className="font-medium text-slate-800 truncate">
                        {proposal.initiator_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span aria-hidden="true">🕒</span>
                      <span>Gần nhất: {formatVnDateTime(proposal.last_event_at || proposal.updated_at)}</span>
                    </div>
                  </div>

                  {/* Chips Tag */}
                  {proposal.tags && proposal.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {proposal.tags.map((tag) => (
                        <span
                          key={tag}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${getTagClassName(
                            tag
                          )}`}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </section>

          {/* Cột phải: Chi tiết phiếu & Timeline dọc */}
          <section
            aria-label="Chi tiết phiếu và dòng thời gian phản hồi"
            className={`lg:col-span-7 xl:col-span-8 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden ${
              mobileShowDetail ? 'block' : 'hidden lg:block'
            }`}
          >
            {selectedProposal && (
              <div>
                {/* Nút quay lại trên mobile */}
                <div className="lg:hidden px-4 py-2.5 border-b border-slate-100 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setMobileShowDetail(false)}
                    className="text-xs font-semibold text-teal-700 hover:text-teal-900 flex items-center gap-1"
                  >
                    ← Quay lại danh sách phiếu
                  </button>
                </div>

                {/* Header chi tiết phiếu */}
                <div className="p-5 border-b border-slate-200 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            selectedProposal.status === 'Đã hoàn tất' ? 'emerald' : 'amber'
                          }
                        >
                          {selectedProposal.status}
                        </Badge>
                        {selectedProposal.doc_number && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-mono border border-slate-200">
                            Số VB: {selectedProposal.doc_number}
                          </span>
                        )}
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                        {selectedProposal.subject}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={savingId === selectedProposal.proposal_id}
                        onClick={() => void handleToggleStatus(selectedProposal)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                          selectedProposal.status === 'Đã hoàn tất'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {savingId === selectedProposal.proposal_id
                          ? 'Đang lưu...'
                          : selectedProposal.status === 'Đã hoàn tất'
                            ? '↺ Mở lại Đang theo dõi'
                            : '✓ Đánh dấu Đã hoàn tất'}
                      </button>

                      {selectedProposal.detail_url && (
                        <a
                          href={selectedProposal.detail_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-teal-700 hover:bg-teal-50 hover:border-teal-200 transition-colors"
                        >
                          <span>Mở trên E-Office</span>
                          <span aria-hidden="true">↗</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Thông tin người khởi tạo & mốc thời gian */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <div>
                      <span className="text-slate-500">Nhân sự khởi tạo (CECICS): </span>
                      <span className="font-semibold text-slate-900">
                        {selectedProposal.initiator_name}
                      </span>
                      {selectedProposal.initiator_email && (
                        <div className="text-slate-500 mt-0.5">{selectedProposal.initiator_email}</div>
                      )}
                    </div>
                    <div className="space-y-0.5 sm:text-right">
                      <div>
                        <span className="text-slate-500">Khởi tạo: </span>
                        <span className="font-medium text-slate-800">
                          {formatVnDateTime(selectedProposal.created_at)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Phản hồi gần nhất: </span>
                        <span className="font-medium text-slate-800">
                          {formatVnDateTime(selectedProposal.last_event_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quản lý Tag inline */}
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-600 mr-1">
                        Phân loại Tag:
                      </span>
                      {(selectedProposal.tags || []).length === 0 ? (
                        <span className="text-xs text-slate-400 italic">Chưa gắn tag</span>
                      ) : (
                        selectedProposal.tags.map((tag) => (
                          <span
                            key={tag}
                            className={`inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full text-xs font-medium border ${getTagClassName(
                              tag
                            )}`}
                          >
                            <span>{tag}</span>
                            <button
                              type="button"
                              disabled={savingId === selectedProposal.proposal_id}
                              onClick={() => void handleRemoveTag(selectedProposal, tag)}
                              className="hover:bg-black/10 rounded-full w-4 h-4 inline-flex items-center justify-center text-[11px] disabled:opacity-40"
                              aria-label={`Gỡ tag ${tag}`}
                            >
                              ×
                            </button>
                          </span>
                        ))
                      )}
                    </div>

                    {/* Chọn nhanh từ 6 tag chuẩn chưa gắn + nhập tag tự do */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="flex flex-wrap items-center gap-1 flex-1">
                        {EOFFICE_STANDARD_TAGS.filter(
                          (stdTag) => !(selectedProposal.tags || []).includes(stdTag)
                        ).map((stdTag) => (
                          <button
                            key={stdTag}
                            type="button"
                            disabled={savingId === selectedProposal.proposal_id}
                            onClick={() => void handleAddTag(selectedProposal, stdTag)}
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-dashed border-slate-300 text-slate-600 hover:border-teal-500 hover:text-teal-700 hover:bg-teal-50/50 transition-colors disabled:opacity-40"
                          >
                            + {stdTag}
                          </button>
                        ))}
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleAddTag(selectedProposal, customTagInput);
                        }}
                        className="flex items-center gap-1.5 shrink-0"
                      >
                        <input
                          type="text"
                          value={customTagInput}
                          onChange={(e) => setCustomTagInput(e.target.value)}
                          placeholder="Thêm tag tự do..."
                          disabled={savingId === selectedProposal.proposal_id}
                          className="w-40 px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                        />
                        <button
                          type="submit"
                          disabled={
                            savingId === selectedProposal.proposal_id ||
                            !customTagInput.trim()
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-white text-xs font-medium hover:bg-slate-900 disabled:opacity-40 transition-colors"
                        >
                          Thêm
                        </button>
                      </form>
                    </div>
                  </div>
                </div>

                {/* Timeline dọc theo trình tự thời gian */}
                <div className="p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-slate-900">
                      Tiến trình xử lý &amp; Phản hồi ({sortedEvents.length} mốc)
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Thứ tự từ khởi tạo → mới nhất
                    </span>
                  </div>

                  {sortedEvents.length === 0 ? (
                    <div className="text-sm text-slate-500 italic py-6 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
                      Chưa ghi nhận mốc tương tác chi tiết cho phiếu này.
                    </div>
                  ) : (
                    <ol className="relative border-l-2 border-slate-200 ml-2.5 space-y-5">
                      {sortedEvents.map((ev, index) => {
                        const isCecics = Boolean(ev.actor_is_cecics);
                        const formattedTime = ev.timestamp_iso
                          ? formatVnDateTime(ev.timestamp_iso)
                          : ev.timestamp_vn || '—';

                        return (
                          <li key={ev.event_id || `${index}-${ev.timestamp_iso}`} className="pl-5 relative">
                            {/* Chấm mốc timeline */}
                            <span
                              aria-hidden="true"
                              className={`absolute -left-[9px] top-1.5 h-4 w-4 rounded-full border-2 border-white shadow-xs ${
                                isCecics ? 'bg-teal-600' : 'bg-amber-500'
                              }`}
                            />

                            <div
                              className={`rounded-xl border p-4 space-y-2.5 ${
                                isCecics
                                  ? 'border-teal-100 bg-teal-50/25'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              {/* Đầu mốc: Người gửi + Badge CECICS/Ngoài + Action + Thời gian */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-slate-900">
                                    {ev.actor_name || 'Không rõ người gửi'}
                                  </span>
                                  <Badge tone={isCecics ? 'teal' : 'amber'}>
                                    {isCecics ? 'CECICS' : 'Đơn vị ngoài'}
                                  </Badge>
                                  {ev.action_label && (
                                    <Badge tone="slate">{ev.action_label}</Badge>
                                  )}
                                </div>
                                <time
                                  dateTime={ev.timestamp_iso}
                                  className="text-xs font-medium text-slate-500 shrink-0"
                                >
                                  {formattedTime}
                                </time>
                              </div>

                              {/* Người / đơn vị nhận */}
                              {ev.recipients && (
                                <div className="text-xs text-slate-500">
                                  <span className="font-medium text-slate-600">Gửi đến: </span>
                                  <span>{ev.recipients}</span>
                                </div>
                              )}

                              {/* Nội dung thông điệp / bút phê */}
                              <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                                {ev.content || 'Không có nội dung bút phê kèm theo.'}
                              </div>

                              {/* Hộp tóm tắt PDF đính kèm */}
                              {ev.pdfs && ev.pdfs.length > 0 && (
                                <div className="space-y-2 pt-1">
                                  {ev.pdfs.map((pdf, pdfIdx) => (
                                    <PdfSummaryBox
                                      key={`${pdf.filename}-${pdfIdx}`}
                                      pdf={pdf}
                                      defaultExpanded={ev.pdfs!.length === 1 && index === sortedEvents.length - 1}
                                    />
                                  ))}
                                </div>
                              )}

                              {/* Link mở chi tiết trên E-Office */}
                              {ev.detail_url && (
                                <div className="pt-1">
                                  <a
                                    href={ev.detail_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 hover:underline"
                                  >
                                    <span>Mở chi tiết trên E-Office →</span>
                                  </a>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
        </>
      )}
    </div>
  );
}
