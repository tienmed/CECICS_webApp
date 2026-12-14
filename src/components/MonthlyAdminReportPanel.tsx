'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  MONTHLY_REPORT_SECTIONS,
  formatMonthKeyLabel,
  getCurrentVnMonthKey,
  getDefaultDocxMeta,
  getTodayVnDateFormatted,
  type MonthlyAdminMetrics,
  type MonthlyAdminReportRecord,
  type MonthlyReportDocxMeta,
  type MonthlyReportHistoryItem,
  type MonthlyReportSectionKey,
  type MonthlyReportTemplateMode,
} from '@/core/monthly-report-types';

interface ToastState {
  id: number;
  type: 'success' | 'error';
  message: string;
}

interface MonthlyReportApiGetResponse {
  ok: boolean;
  monthKey?: string;
  report?: MonthlyAdminReportRecord | null;
  liveMetrics?: MonthlyAdminMetrics;
  history?: MonthlyReportHistoryItem[];
  storageMode?: string;
  error?: string;
}

interface MonthlyReportApiPostResponse {
  ok: boolean;
  report?: MonthlyAdminReportRecord;
  storageMode?: string;
  error?: string;
}

interface MonthlyReportSuggestResponse {
  ok: boolean;
  source?: 'pnt_gemma4_local' | 'rule_based_fallback';
  suggestion?: {
    nhan_dinh_noi_bat: string;
    kho_khan_vuong_mac: string;
    kien_nghi_ke_hoach: string;
  };
  error?: string;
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

const VN_NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

function formatVnDateTime(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const parts = VN_DATETIME_FORMATTER.formatToParts(parsed);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  const rawHour = get('hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  return `${get('day')}/${get('month')}/${get('year')}, ${hour}:${get('minute')}:${get('second')}`;
}

function formatVnDate(value?: string | null): string {
  if (!value) return '—';
  const trimmed = String(value).trim();
  if (!trimmed) return '—';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoDateMatch) {
    return `${isoDateMatch[3]}/${isoDateMatch[2]}/${isoDateMatch[1]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  const parts = VN_DATETIME_FORMATTER.formatToParts(parsed);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')}`;
}

function formatVnd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${VN_NUMBER_FORMATTER.format(safe)} đ`;
}

function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return VN_NUMBER_FORMATTER.format(safe);
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1 + delta;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function isValidVnDate(value: string): boolean {
  return /^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/\d{4}$/.test(value.trim());
}

function hasMetricsDrift(
  snapshot?: MonthlyAdminMetrics | null,
  live?: MonthlyAdminMetrics | null
): boolean {
  if (!snapshot || !live) return false;
  return (
    snapshot.hanh_chinh.eoffice_total !== live.hanh_chinh.eoffice_total ||
    snapshot.hanh_chinh.tasks_total !== live.hanh_chinh.tasks_total ||
    snapshot.hanh_chinh.tasks_done !== live.hanh_chinh.tasks_done ||
    snapshot.hanh_chinh.cme_indirect_3pct_vnd !== live.hanh_chinh.cme_indirect_3pct_vnd ||
    snapshot.dao_tao.sessions_total !== live.dao_tao.sessions_total ||
    snapshot.dao_tao.teaching_hours_total !== live.dao_tao.teaching_hours_total ||
    snapshot.dao_tao.sim_classes_total !== live.dao_tao.sim_classes_total ||
    snapshot.dao_tao.cme_registrations_count !== live.dao_tao.cme_registrations_count ||
    snapshot.ky_thuat.rooms_used_count !== live.ky_thuat.rooms_used_count ||
    snapshot.ky_thuat.equipment_total !== live.ky_thuat.equipment_total ||
    snapshot.ky_thuat.equipment_broken !== live.ky_thuat.equipment_broken ||
    snapshot.nghien_cuu.projects_total !== live.nghien_cuu.projects_total
  );
}

const SECTION_ICONS: Record<MonthlyReportSectionKey, string> = {
  hanh_chinh: '📋',
  dao_tao: '🎓',
  ky_thuat: '🛠️',
  nghien_cuu: '🔬',
};

export default function MonthlyAdminReportPanel() {
  const [monthKey, setMonthKey] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [report, setReport] = useState<MonthlyAdminReportRecord | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<MonthlyAdminMetrics | null>(null);
  const [history, setHistory] = useState<MonthlyReportHistoryItem[]>([]);
  const [storageMode, setStorageMode] = useState<string>('');

  // Editable form state
  const [includedSections, setIncludedSections] = useState<MonthlyReportSectionKey[]>([
    ...ALL_MONTHLY_REPORT_SECTION_KEYS,
  ]);
  const [templateMode, setTemplateMode] = useState<MonthlyReportTemplateMode>('truong_bgh');
  const [docxMeta, setDocxMeta] = useState<MonthlyReportDocxMeta>({
    so_hieu: '',
    ngay_bao_cao: '',
    dia_danh: 'TP. Hồ Chí Minh',
    noi_nhan: [],
    chuc_danh_ky: 'GIÁM ĐỐC',
    nguoi_ky: '',
  });
  const [noiNhanText, setNoiNhanText] = useState<string>('');
  const [nhanDinh, setNhanDinh] = useState<string>('');
  const [khoKhan, setKhoKhan] = useState<string>('');
  const [kienNghi, setKienNghi] = useState<string>('');

  // UI states
  const [expandedDetail, setExpandedDetail] = useState<boolean>(false);
  const [savingAction, setSavingAction] = useState<
    null | 'save_draft' | 'finalize' | 'reopen' | 'refresh_metrics'
  >(null);
  const [suggesting, setSuggesting] = useState<boolean>(false);
  const [suggestionSource, setSuggestionSource] = useState<
    null | 'pnt_gemma4_local' | 'rule_based_fallback'
  >(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((curr) => (curr?.id === toast.id ? null : curr));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Khởi tạo tháng hiện tại ở phía client để tránh Hydration Mismatch
  useEffect(() => {
    setMonthKey(getCurrentVnMonthKey());
  }, []);

  const hydrateFormFromData = useCallback(
    (targetMonth: string, loadedReport: MonthlyAdminReportRecord | null) => {
      if (loadedReport) {
        setIncludedSections(
          loadedReport.included_sections?.length
            ? loadedReport.included_sections
            : [...ALL_MONTHLY_REPORT_SECTION_KEYS]
        );
        setTemplateMode(loadedReport.template_mode || 'truong_bgh');
        const fallbackMeta = getDefaultDocxMeta(
          targetMonth,
          loadedReport.template_mode || 'truong_bgh'
        );
        const mergedMeta: MonthlyReportDocxMeta = {
          ...fallbackMeta,
          ...(loadedReport.docx_meta || {}),
          noi_nhan: loadedReport.docx_meta?.noi_nhan?.length
            ? loadedReport.docx_meta.noi_nhan
            : fallbackMeta.noi_nhan,
        };
        setDocxMeta(mergedMeta);
        setNoiNhanText(mergedMeta.noi_nhan.join('\n'));
        setNhanDinh(loadedReport.nhan_dinh_noi_bat || '');
        setKhoKhan(loadedReport.kho_khan_vuong_mac || '');
        setKienNghi(loadedReport.kien_nghi_ke_hoach || '');
      } else {
        const defaultMeta = getDefaultDocxMeta(targetMonth, 'truong_bgh');
        setIncludedSections([...ALL_MONTHLY_REPORT_SECTION_KEYS]);
        setTemplateMode('truong_bgh');
        setDocxMeta(defaultMeta);
        setNoiNhanText(defaultMeta.noi_nhan.join('\n'));
        setNhanDinh('');
        setKhoKhan('');
        setKienNghi('');
      }
      setSuggestionSource(null);
      setConfirmFinalizeOpen(false);
    },
    []
  );

  const loadMonthData = useCallback(
    async (targetMonth: string) => {
      if (!targetMonth) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/monthly-reports?month=${encodeURIComponent(targetMonth)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as MonthlyReportApiGetResponse;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Không thể tải dữ liệu báo cáo tháng.');
        }
        const loadedReport = data.report ?? null;
        setReport(loadedReport);
        setLiveMetrics(data.liveMetrics ?? null);
        setHistory(Array.isArray(data.history) ? data.history : []);
        setStorageMode(data.storageMode || '');
        hydrateFormFromData(targetMonth, loadedReport);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Lỗi kết nối khi tải dữ liệu báo cáo tháng.';
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [hydrateFormFromData]
  );

  useEffect(() => {
    if (!monthKey) return;
    void loadMonthData(monthKey);
  }, [monthKey, loadMonthData]);

  const isFinalized = report?.status === 'finalized';
  const displayMetrics: MonthlyAdminMetrics | null = report?.metrics_snapshot || liveMetrics;
  const metricsDrifted = useMemo(
    () => isFinalized && hasMetricsDrift(report?.metrics_snapshot, liveMetrics),
    [isFinalized, report?.metrics_snapshot, liveMetrics]
  );

  const monthLabel = monthKey ? formatMonthKeyLabel(monthKey) : '—';
  const noSectionSelected = includedSections.length === 0;
  const isBusy = Boolean(savingAction) || suggesting || exporting;

  const parseNoiNhan = useCallback((raw: string): string[] => {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }, []);

  const buildCurrentDocxMeta = useCallback((): MonthlyReportDocxMeta => {
    return {
      ...docxMeta,
      so_hieu: docxMeta.so_hieu.trim() || getDefaultDocxMeta(monthKey, templateMode).so_hieu,
      ngay_bao_cao: docxMeta.ngay_bao_cao.trim() || getTodayVnDateFormatted(),
      dia_danh: docxMeta.dia_danh.trim() || 'TP. Hồ Chí Minh',
      chuc_danh_ky: docxMeta.chuc_danh_ky.trim(),
      nguoi_ky: docxMeta.nguoi_ky.trim(),
      noi_nhan: parseNoiNhan(noiNhanText),
    };
  }, [docxMeta, monthKey, templateMode, noiNhanText, parseNoiNhan]);

  const handleToggleSection = (key: MonthlyReportSectionKey) => {
    if (isFinalized) return;
    setIncludedSections((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSelectAllSections = () => {
    if (isFinalized) return;
    setIncludedSections([...ALL_MONTHLY_REPORT_SECTION_KEYS]);
  };

  const handleSwitchTemplateMode = (nextMode: MonthlyReportTemplateMode) => {
    if (isFinalized || nextMode === templateMode) return;
    setTemplateMode(nextMode);
    const defaults = getDefaultDocxMeta(monthKey, nextMode);
    setDocxMeta((prev) => ({
      ...prev,
      so_hieu: prev.so_hieu || defaults.so_hieu,
      ngay_bao_cao: prev.ngay_bao_cao || defaults.ngay_bao_cao,
      dia_danh: prev.dia_danh || defaults.dia_danh,
      noi_nhan: defaults.noi_nhan,
      chuc_danh_ky: defaults.chuc_danh_ky,
    }));
    setNoiNhanText(defaults.noi_nhan.join('\n'));
  };

  const refreshHistoryOnly = useCallback(async (targetMonth: string) => {
    try {
      const res = await fetch(`/api/monthly-reports?month=${encodeURIComponent(targetMonth)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as MonthlyReportApiGetResponse;
      if (res.ok && data.ok) {
        if (Array.isArray(data.history)) setHistory(data.history);
        if (data.liveMetrics) setLiveMetrics(data.liveMetrics);
      }
    } catch {
      // Bỏ qua lỗi phụ khi đồng bộ history
    }
  }, []);

  const handleSaveAction = async (
    action: 'save_draft' | 'finalize' | 'reopen' | 'refresh_metrics'
  ) => {
    if (!monthKey) return;
    if (action !== 'reopen' && noSectionSelected) {
      showToast('error', 'Vui lòng chọn ít nhất 1 khối dữ liệu trước khi thực hiện.');
      return;
    }

    if (action === 'refresh_metrics' && !report) {
      await loadMonthData(monthKey);
      showToast('success', `Đã làm mới số liệu thật cho tháng ${monthLabel}.`);
      return;
    }

    const meta = buildCurrentDocxMeta();
    if (action !== 'reopen' && meta.ngay_bao_cao && !isValidVnDate(meta.ngay_bao_cao)) {
      showToast('error', 'Ngày báo cáo phải đúng định dạng dd/mm/yyyy (ví dụ: 31/12/2026).');
      return;
    }

    setSavingAction(action);
    try {
      const res = await fetch('/api/monthly-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          month_key: monthKey,
          included_sections:
            includedSections.length > 0 ? includedSections : [...ALL_MONTHLY_REPORT_SECTION_KEYS],
          template_mode: templateMode,
          docx_meta: meta,
          nhan_dinh_noi_bat: nhanDinh,
          kho_khan_vuong_mac: khoKhan,
          kien_nghi_ke_hoach: kienNghi,
        }),
      });
      const data = (await res.json()) as MonthlyReportApiPostResponse;
      if (!res.ok || !data.ok || !data.report) {
        throw new Error(data.error || 'Không thể lưu báo cáo tháng.');
      }

      setReport(data.report);
      if (data.storageMode) setStorageMode(data.storageMode);
      setConfirmFinalizeOpen(false);
      await refreshHistoryOnly(monthKey);

      const successMsgMap: Record<typeof action, string> = {
        save_draft: `Đã lưu bản nháp báo cáo tháng ${monthLabel}.`,
        finalize: `Đã chốt sổ báo cáo tháng ${monthLabel} thành công.`,
        reopen: `Đã mở khóa chỉnh sửa báo cáo tháng ${monthLabel}.`,
        refresh_metrics: `Đã cập nhật số liệu thật mới nhất cho tháng ${monthLabel}.`,
      };
      showToast('success', successMsgMap[action]);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Có lỗi xảy ra khi cập nhật báo cáo tháng.'
      );
    } finally {
      setSavingAction(null);
    }
  };

  const handleSuggestNarrative = async () => {
    if (!monthKey || isFinalized || noSectionSelected) return;
    setSuggesting(true);
    try {
      const res = await fetch('/api/monthly-reports/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month_key: monthKey,
          included_sections: includedSections,
          metrics: displayMetrics,
        }),
      });
      const data = (await res.json()) as MonthlyReportSuggestResponse;
      if (!res.ok || !data.ok || !data.suggestion) {
        throw new Error(data.error || 'Không thể sinh gợi ý nhận định.');
      }

      setNhanDinh(data.suggestion.nhan_dinh_noi_bat || '');
      setKhoKhan(data.suggestion.kho_khan_vuong_mac || '');
      setKienNghi(data.suggestion.kien_nghi_ke_hoach || '');
      setSuggestionSource(data.source || 'rule_based_fallback');

      showToast(
        'success',
        data.source === 'pnt_gemma4_local'
          ? 'Đã sinh gợi ý nhận định bằng AI Tầng 1 Local (Gemma 4 - 0đ).'
          : 'Đã tổng hợp gợi ý nhận định từ số liệu thật của tháng.'
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Không thể sinh gợi ý nhận định lúc này.'
      );
    } finally {
      setSuggesting(false);
    }
  };

  const handleExportDocx = async () => {
    if (!monthKey || noSectionSelected) {
      showToast('error', 'Vui lòng chọn ít nhất 1 khối dữ liệu trước khi xuất file Word.');
      return;
    }

    const meta = buildCurrentDocxMeta();
    if (meta.ngay_bao_cao && !isValidVnDate(meta.ngay_bao_cao)) {
      showToast('error', 'Ngày báo cáo phải đúng định dạng dd/mm/yyyy trước khi xuất Word.');
      return;
    }

    setExporting(true);
    try {
      const res = await fetch('/api/monthly-reports/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          report_id: report?.report_id || `MR-${monthKey}`,
          month_key: monthKey,
          status: report?.status || 'draft',
          included_sections: includedSections,
          template_mode: templateMode,
          docx_meta: meta,
          nhan_dinh_noi_bat: nhanDinh,
          kho_khan_vuong_mac: khoKhan,
          kien_nghi_ke_hoach: kienNghi,
          metrics_snapshot: displayMetrics,
          updated_by: report?.updated_by,
          updated_at: report?.updated_at,
          finalized_by: report?.finalized_by,
          finalized_at: report?.finalized_at,
        }),
      });

      if (!res.ok) {
        let errMsg = 'Không thể xuất tệp Word (.docx).';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) errMsg = errJson.error;
        } catch {
          // ignore parse error
        }
        throw new Error(errMsg);
      }

      const blob = await res.blob();
      const [y, m] = monthKey.split('-');
      const fallbackName = `Bao_cao_thang_${m}_${y}_CECICS.docx`;
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      showToast('success', `Đã xuất tệp ${fallbackName} chuẩn Nghị định 30/2020/NĐ-CP.`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Có lỗi xảy ra khi xuất file Word (.docx).'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toast thông báo */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 max-w-md rounded-xl border px-4 py-3 shadow-lg flex items-center gap-3 text-sm font-medium ${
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

      {/* Thanh chọn kỳ báo cáo (mm/yyyy) + Lịch sử các kỳ */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => monthKey && setMonthKey(shiftMonthKey(monthKey, -1))}
              disabled={!monthKey || loading || isBusy}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50 text-sm font-medium transition-colors"
              aria-label="Tháng trước"
            >
              ← Tháng trước
            </button>

            <div className="px-4 py-2 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 font-bold text-sm sm:text-base min-w-[148px] text-center">
              Tháng {monthLabel}
            </div>

            <button
              type="button"
              onClick={() => monthKey && setMonthKey(shiftMonthKey(monthKey, 1))}
              disabled={!monthKey || loading || isBusy}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50 text-sm font-medium transition-colors"
              aria-label="Tháng sau"
            >
              Tháng sau →
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {report ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${
                  isFinalized
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <span>{isFinalized ? '🔒' : '📝'}</span>
                <span>{isFinalized ? 'Đã chốt sổ' : 'Bản nháp'}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium bg-slate-100 text-slate-600 border border-slate-200">
                <span>✨</span>
                <span>Chưa lưu (số liệu live)</span>
              </span>
            )}
            {displayMetrics?.generated_at && (
              <span>
                Số liệu tổng hợp lúc:{' '}
                <strong className="text-slate-700">
                  {formatVnDateTime(displayMetrics.generated_at)}
                </strong>
              </span>
            )}
            {storageMode && (
              <span className="hidden sm:inline text-slate-400">· Lưu trữ: {storageMode}</span>
            )}
          </div>
        </div>

        {/* Pills chọn nhanh từ history */}
        {history.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 mr-1">Kỳ đã lưu:</span>
            {history.map((item) => {
              const active = item.month_key === monthKey;
              return (
                <button
                  key={item.report_id}
                  type="button"
                  onClick={() => setMonthKey(item.month_key)}
                  disabled={loading || isBusy}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{item.month_label || formatMonthKeyLabel(item.month_key)}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                      active
                        ? 'bg-white/20 text-white'
                        : item.status === 'finalized'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.status === 'finalized' ? 'Đã chốt sổ' : 'Bản nháp'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Trạng thái Loading */}
      {loading && (
        <div className="space-y-4">
          <div className="h-16 rounded-xl border border-slate-200 bg-white p-4 animate-pulse flex items-center justify-between">
            <div className="h-4 w-72 bg-slate-200 rounded" />
            <div className="h-8 w-36 bg-slate-200 rounded-lg" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-44 rounded-xl border border-slate-200 bg-white p-4 animate-pulse space-y-3"
              >
                <div className="h-4 w-36 bg-slate-200 rounded" />
                <div className="h-3 w-full bg-slate-100 rounded" />
                <div className="h-8 w-24 bg-slate-200 rounded" />
                <div className="h-3 w-3/4 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trạng thái Lỗi */}
      {!loading && error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-red-900">
              Không thể tải dữ liệu Báo cáo tháng {monthLabel}
            </div>
            <div className="text-xs text-red-700">{error}</div>
          </div>
          <button
            type="button"
            onClick={() => void loadMonthData(monthKey)}
            className="px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition-colors self-start sm:self-auto"
          >
            ↻ Thử lại
          </button>
        </div>
      )}

      {/* Nội dung chính */}
      {!loading && !error && displayMetrics && (
        <>
          {/* Banner trạng thái chốt sổ / làm mới số liệu thật */}
          {isFinalized ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="text-lg shrink-0" aria-hidden="true">
                    🔒
                  </span>
                  <div className="text-sm text-emerald-950">
                    <div className="font-semibold">
                      Báo cáo tháng {monthLabel} đã chốt sổ lúc{' '}
                      {formatVnDateTime(report?.finalized_at || report?.updated_at)} bởi{' '}
                      {report?.finalized_by || report?.updated_by || 'Quản trị viên'}
                    </div>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Số liệu và nội dung nhận định đã được khóa để đảm bảo tính nhất quán khi báo
                      cáo Ban Giám hiệu. Bạn vẫn có thể xuất tệp Word (.docx) bất cứ lúc nào.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveAction('reopen')}
                  disabled={isBusy}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 bg-white text-emerald-900 text-xs sm:text-sm font-semibold hover:bg-emerald-100 disabled:opacity-50 transition-colors shrink-0"
                >
                  <span>🔓</span>
                  <span>
                    {savingAction === 'reopen' ? 'Đang mở khóa...' : 'Mở khóa chỉnh sửa'}
                  </span>
                </button>
              </div>

              {metricsDrifted && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
                  <span aria-hidden="true">ℹ️</span>
                  <span>
                    <strong>Lưu ý:</strong> Số liệu live trên hệ thống hiện có thay đổi so với bản
                    chốt sổ tháng {monthLabel}. Báo cáo đang giữ nguyên snapshot đã khóa; nếu cần
                    cập nhật số liệu mới nhất, hãy bấm <strong>Mở khóa chỉnh sửa</strong> rồi chọn{' '}
                    <strong>Làm mới số liệu thật</strong>.
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs sm:text-sm text-slate-700">
                {report ? (
                  <>
                    Đang mở <strong>bản nháp</strong> tháng {monthLabel} · Cập nhật lần cuối lúc{' '}
                    <strong>{formatVnDateTime(report.updated_at)}</strong> bởi{' '}
                    <strong>{report.updated_by}</strong>.
                  </>
                ) : (
                  <>
                    Chưa có bản lưu cho <strong>tháng {monthLabel}</strong>. Hệ thống đang tổng hợp
                    trực tiếp từ nguồn dữ liệu thật (E-Office, Lịch giảng, Phòng/Thiết bị, NCKH).
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleSaveAction('refresh_metrics')}
                disabled={isBusy}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-800 text-xs font-semibold hover:bg-teal-50 disabled:opacity-50 transition-colors shrink-0 self-start sm:self-auto"
              >
                <span>{savingAction === 'refresh_metrics' ? '⏳' : '↻'}</span>
                <span>
                  {savingAction === 'refresh_metrics'
                    ? 'Đang cập nhật...'
                    : 'Làm mới số liệu thật'}
                </span>
              </button>
            </div>
          )}

          {/* KHỐI 1: CHỌN MẢNG DỮ LIỆU TỔNG HỢP (4 CHECKBOX CARDS) */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  1. Chọn mảng dữ liệu tổng hợp ({includedSections.length}/4 khối)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tick chọn các khối nghiệp vụ cần đưa vào Báo cáo tháng {monthLabel} và tệp Word
                  xuất ra.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!isFinalized && includedSections.length < 4 && (
                  <button
                    type="button"
                    onClick={handleSelectAllSections}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Chọn tất cả 4 khối
                  </button>
                )}
                {includedSections.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedDetail((prev) => !prev)}
                    className="px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 transition-colors"
                  >
                    {expandedDetail ? 'Thu gọn bảng chi tiết ▲' : 'Xem bảng chi tiết số liệu ▼'}
                  </button>
                )}
              </div>
            </div>

            {noSectionSelected && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900 flex items-center gap-2"
              >
                <span aria-hidden="true">⚠️</span>
                <span>
                  Bạn đang bỏ chọn toàn bộ 4 khối dữ liệu. Vui lòng chọn{' '}
                  <strong>ít nhất 1 khối</strong> để lưu nháp, sinh gợi ý, chốt sổ hoặc xuất tệp
                  Word (.docx).
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {MONTHLY_REPORT_SECTIONS.map((sec) => {
                const checked = includedSections.includes(sec.key);
                const hc = displayMetrics.hanh_chinh;
                const dt = displayMetrics.dao_tao;
                const kt = displayMetrics.ky_thuat;
                const nc = displayMetrics.nghien_cuu;

                return (
                  <label
                    key={sec.key}
                    className={`relative flex flex-col justify-between rounded-xl border p-4 transition-all ${
                      isFinalized ? 'cursor-default' : 'cursor-pointer'
                    } ${
                      checked
                        ? 'border-teal-500 bg-teal-50/40 ring-1 ring-teal-500/30 shadow-xs'
                        : 'border-slate-200 bg-slate-50/50 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-lg shrink-0" aria-hidden="true">
                            {SECTION_ICONS[sec.key]}
                          </span>
                          <span className="text-sm font-bold text-slate-900 leading-snug">
                            {sec.label}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isFinalized}
                          onChange={() => handleToggleSection(sec.key)}
                          className="h-4 w-4 mt-0.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 shrink-0"
                          aria-label={`Chọn ${sec.label}`}
                        />
                      </div>

                      <p className="text-[11px] text-slate-500 leading-relaxed mb-3">
                        {sec.description}
                      </p>
                    </div>

                    {/* KPI cốt lõi từng khối */}
                    <div className="pt-2.5 border-t border-slate-200/80 space-y-1.5 text-xs">
                      {sec.key === 'hanh_chinh' && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Phiếu E-Office:</span>
                            <span className="font-semibold text-slate-900">
                              {formatNumber(hc.eoffice_total)}{' '}
                              <span className="font-normal text-slate-500">
                                ({hc.eoffice_completed} xong / {hc.eoffice_tracking} theo dõi)
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Đầu việc họp:</span>
                            <span className="font-semibold text-slate-900">
                              {hc.tasks_done}/{hc.tasks_total} xong
                              {hc.tasks_overdue > 0 && (
                                <span className="ml-1 text-red-600">
                                  ({hc.tasks_overdue} quá hạn)
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Phân bổ 3% CME:</span>
                            <span className="font-semibold text-teal-800">
                              {formatVnd(hc.cme_indirect_3pct_vnd)}
                            </span>
                          </div>
                        </>
                      )}

                      {sec.key === 'dao_tao' && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Buổi / Giờ giảng:</span>
                            <span className="font-semibold text-slate-900">
                              {formatNumber(dt.sessions_total)} buổi ·{' '}
                              {formatNumber(dt.teaching_hours_total)} giờ
                            </span>
                          </div>
                          {dt.location_breakdown && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600">Địa điểm giảng:</span>
                              <span className="font-semibold text-slate-900">
                                <span className="text-teal-700">
                                  {formatNumber(dt.location_breakdown.at_center.sessions)} tại TT
                                </span>{' '}
                                ·{' '}
                                <span className="text-amber-700">
                                  {formatNumber(dt.location_breakdown.external.sessions)} nơi khác
                                </span>
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Lớp mô phỏng:</span>
                            <span className="font-semibold text-slate-900">
                              {formatNumber(dt.sim_classes_total)} lớp{' '}
                              <span className="font-normal text-slate-500">
                                ({formatNumber(dt.sim_students_total)} SV)
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Khóa CME:</span>
                            <span className="font-semibold text-slate-900">
                              {formatNumber(dt.cme_courses_active)} khóa ·{' '}
                              {formatNumber(dt.cme_registrations_count)} ĐK
                            </span>
                          </div>
                        </>
                      )}

                      {sec.key === 'ky_thuat' && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Phòng sử dụng:</span>
                            <span className="font-semibold text-slate-900">
                              {kt.rooms_used_count}/{kt.rooms_total_active} phòng{' '}
                              <span className="font-normal text-slate-500">
                                ({formatNumber(kt.room_assignments_count)} lượt)
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Thiết bị sẵn sàng:</span>
                            <span className="font-semibold text-emerald-700">
                              {kt.equipment_operational}/{kt.equipment_total}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Bảo trì / Hỏng:</span>
                            <span className="font-semibold text-slate-900">
                              <span className="text-amber-700">{kt.equipment_maintenance} BT</span>{' '}
                              ·{' '}
                              <span className={kt.equipment_broken > 0 ? 'text-red-600' : ''}>
                                {kt.equipment_broken} hỏng
                              </span>
                            </span>
                          </div>
                        </>
                      )}

                      {sec.key === 'nghien_cuu' && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Tổng đề tài NCKH:</span>
                            <span className="font-semibold text-slate-900">
                              {formatNumber(nc.projects_total)} đề tài
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Đang thực hiện:</span>
                            <span className="font-semibold text-blue-700">
                              {formatNumber(nc.projects_in_progress)} đề tài
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Nghiệm thu / Công bố:</span>
                            <span className="font-semibold text-emerald-700">
                              {formatNumber(nc.projects_accepted)} /{' '}
                              {formatNumber(nc.projects_published)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Bảng chi tiết mở rộng cho các khối đã chọn */}
            {expandedDetail && includedSections.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-4">
                {includedSections.includes('hanh_chinh') && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        📋 Chi tiết Khối Hành chính &amp; Văn thư
                      </h3>
                      <div className="text-xs text-slate-600">
                        Họp giao ban: <strong>{displayMetrics.hanh_chinh.meetings_count}</strong> ·
                        Tổng thu CME:{' '}
                        <strong>
                          {formatVnd(displayMetrics.hanh_chinh.cme_total_revenue_vnd)}
                        </strong>{' '}
                        (3% gián tiếp:{' '}
                        <strong className="text-teal-800">
                          {formatVnd(displayMetrics.hanh_chinh.cme_indirect_3pct_vnd)}
                        </strong>
                        )
                      </div>
                    </div>

                    {displayMetrics.hanh_chinh.eoffice_by_tag.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-500">Phân loại Tag E-Office:</span>
                        {displayMetrics.hanh_chinh.eoffice_by_tag.map((t) => (
                          <span
                            key={t.tag}
                            className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs text-slate-700"
                          >
                            {t.tag}: <strong>{t.count}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {displayMetrics.hanh_chinh.eoffice_highlights.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="min-w-full text-xs">
                          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2 text-left font-semibold">Số VB</th>
                              <th className="px-3 py-2 text-left font-semibold">Trích yếu</th>
                              <th className="px-3 py-2 text-left font-semibold">Người khởi tạo</th>
                              <th className="px-3 py-2 text-left font-semibold">Trạng thái</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {displayMetrics.hanh_chinh.eoffice_highlights.map((item, i) => (
                              <tr key={`${item.doc_number}-${i}`} className="hover:bg-slate-50/70">
                                <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                                  {item.doc_number || '—'}
                                </td>
                                <td className="px-3 py-2 text-slate-900">{item.subject}</td>
                                <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                  {item.initiator_name}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                      item.status === 'Đã hoàn tất'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-amber-50 text-amber-800'
                                    }`}
                                  >
                                    {item.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic">
                        Chưa có phiếu E-Office nổi bật ghi nhận trong tháng {monthLabel}.
                      </p>
                    )}
                  </div>
                )}

                {includedSections.includes('dao_tao') && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        🎓 Chi tiết Khối Đào tạo &amp; Mô phỏng
                      </h3>
                      <div className="text-xs text-slate-600">
                        Giảng dạy: <strong>{displayMetrics.dao_tao.sessions_teaching}</strong> · Coi
                        thi: <strong>{displayMetrics.dao_tao.sessions_exam}</strong> · Họp:{' '}
                        <strong>{displayMetrics.dao_tao.sessions_meeting}</strong> · Lớp MP duyệt:{' '}
                        <strong>
                          {displayMetrics.dao_tao.sim_classes_approved}/
                          {displayMetrics.dao_tao.sim_classes_total}
                        </strong>
                      </div>
                    </div>

                    {/* 2 thẻ so sánh Tại Trung tâm CECICS vs Tại Nơi khác */}
                    {displayMetrics.dao_tao.location_breakdown && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="font-semibold text-teal-900">
                              🏥 Tại Trung tâm CECICS
                            </div>
                            <div className="text-[11px] text-teal-700 mt-0.5">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.at_center.classes_count
                              )}{' '}
                              lớp/khóa diễn ra tại Trung tâm
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-bold text-teal-900">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.at_center.sessions
                              )}{' '}
                              buổi
                            </div>
                            <div className="text-[11px] font-medium text-teal-700">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.at_center.hours
                              )}{' '}
                              giờ
                            </div>
                          </div>
                        </div>

                        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="font-semibold text-amber-900">📍 Tại Nơi khác</div>
                            <div className="text-[11px] text-amber-800 mt-0.5">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.external.classes_count
                              )}{' '}
                              lớp/khóa ngoài cơ sở CECICS
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-bold text-amber-900">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.external.sessions
                              )}{' '}
                              buổi
                            </div>
                            <div className="text-[11px] font-medium text-amber-800">
                              {formatNumber(
                                displayMetrics.dao_tao.location_breakdown.external.hours
                              )}{' '}
                              giờ
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Bảng phân bổ các lớp theo đối tượng */}
                    {(displayMetrics.dao_tao.program_breakdown?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-slate-700">
                          Phân bổ các lớp diễn ra trong tháng theo đối tượng
                        </h4>
                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Nhóm đối tượng</th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Số lớp
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Buổi tại TT
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Buổi nơi khác
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Tổng giờ
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Học viên
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.dao_tao.program_breakdown?.map((prog) => (
                                <tr key={prog.key} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 text-slate-900 font-medium whitespace-nowrap">
                                    {prog.label}
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    {formatNumber(prog.classes_count)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-medium text-teal-700">
                                    {formatNumber(prog.at_center_sessions)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-medium text-amber-700">
                                    {formatNumber(prog.external_sessions)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                                    {formatNumber(prog.hours)} giờ
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    {formatNumber(prog.students)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Bảng danh sách các lớp / khóa tiêu biểu diễn ra trong tháng */}
                    {(displayMetrics.dao_tao.classes_in_month?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-slate-700">
                          Danh sách các lớp / khóa tiêu biểu diễn ra trong tháng (
                          {displayMetrics.dao_tao.classes_in_month?.length})
                        </h4>
                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Tên lớp / khóa</th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Nhóm đối tượng
                                </th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Địa điểm
                                </th>
                                <th className="px-3 py-2 text-left font-semibold">
                                  Bộ môn / Đơn vị
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Số buổi
                                </th>
                                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                                  Giờ
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.dao_tao.classes_in_month?.map((cls, i) => (
                                <tr
                                  key={`${cls.name}-${cls.location}-${i}`}
                                  className="hover:bg-slate-50/70"
                                >
                                  <td className="px-3 py-2 text-slate-900 font-medium">
                                    {cls.name}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                    {cls.program_label}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                        cls.location === 'Tại Trung tâm'
                                          ? 'bg-teal-50 text-teal-800 border-teal-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                      }`}
                                    >
                                      {cls.location}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {cls.department || '—'}
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    {formatNumber(cls.sessions)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-teal-800 whitespace-nowrap">
                                    {formatNumber(cls.hours)} giờ
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Bảng phân bổ giờ giảng theo Bộ môn / Đơn vị phối hợp */}
                    {displayMetrics.dao_tao.top_departments.length > 0 ? (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-slate-700">
                          Phân bổ giờ giảng theo Bộ môn / Đơn vị phối hợp
                        </h4>
                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">
                                  Bộ môn / Đơn vị phối hợp
                                </th>
                                <th className="px-3 py-2 text-right font-semibold">Số buổi</th>
                                <th className="px-3 py-2 text-right font-semibold">
                                  Tổng giờ giảng
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.dao_tao.top_departments.map((dep, i) => (
                                <tr key={`${dep.department}-${i}`} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 text-slate-900 font-medium">
                                    {dep.department}
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    {formatNumber(dep.sessions)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-teal-800">
                                    {formatNumber(dep.hours)} giờ
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic">
                        Chưa có dữ liệu phân bổ giờ giảng theo bộ môn trong tháng {monthLabel}.
                      </p>
                    )}
                  </div>
                )}

                {includedSections.includes('ky_thuat') && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3.5">
                    <h3 className="text-sm font-bold text-slate-900">
                      🛠️ Chi tiết Khối Kỹ thuật &amp; Vật tư
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="text-slate-500">Khai thác phòng</div>
                        <div className="text-base font-bold text-slate-900 mt-0.5">
                          {displayMetrics.ky_thuat.rooms_used_count}/
                          {displayMetrics.ky_thuat.rooms_total_active}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatNumber(displayMetrics.ky_thuat.room_assignments_count)} lượt phân
                          phòng
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="text-slate-500">Thiết bị sẵn sàng</div>
                        <div className="text-base font-bold text-emerald-700 mt-0.5">
                          {displayMetrics.ky_thuat.equipment_operational}/
                          {displayMetrics.ky_thuat.equipment_total}
                        </div>
                        <div className="text-[11px] text-slate-500">Hoạt động ổn định</div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="text-slate-500">Đang bảo trì / Nhật ký</div>
                        <div className="text-base font-bold text-amber-700 mt-0.5">
                          {displayMetrics.ky_thuat.equipment_maintenance} TB
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {displayMetrics.ky_thuat.maintenance_logs_in_month} lượt bảo trì tháng này
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="text-slate-500">Thiết bị hỏng / Sự cố</div>
                        <div className="text-base font-bold text-red-700 mt-0.5">
                          {displayMetrics.ky_thuat.equipment_broken} TB
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {displayMetrics.ky_thuat.incidents_in_month} sự cố ghi nhận
                        </div>
                      </div>
                    </div>

                    {/* Badge phân loại bảo trì trong tháng */}
                    {(displayMetrics.ky_thuat.maintenance_by_type?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-500">
                          Phân loại bảo trì trong tháng:
                        </span>
                        {displayMetrics.ky_thuat.maintenance_by_type?.map((item) => (
                          <span
                            key={item.loai}
                            className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-xs text-amber-900"
                          >
                            {item.loai}: <strong>{formatNumber(item.count)}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Bảng công tác bảo trì mô hình – thiết bị trong tháng */}
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-slate-700">
                        Công tác bảo trì mô hình – thiết bị trong tháng {monthLabel}
                      </h4>
                      {(displayMetrics.ky_thuat.maintenance_details?.length ?? 0) > 0 ? (
                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Ngày
                                </th>
                                <th className="px-3 py-2 text-left font-semibold">
                                  Mô hình / Thiết bị
                                </th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Loại
                                </th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Người thực hiện
                                </th>
                                <th className="px-3 py-2 text-left font-semibold">Nội dung</th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Tình trạng sau
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.ky_thuat.maintenance_details?.map((log, i) => (
                                <tr
                                  key={`${log.ngay_thuc_hien}-${log.equipment_name}-${i}`}
                                  className="hover:bg-slate-50/70"
                                >
                                  <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                    {formatVnDate(log.ngay_thuc_hien)}
                                  </td>
                                  <td className="px-3 py-2 text-slate-900 font-medium">
                                    {log.equipment_name}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium">
                                      {log.loai}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                    {log.nguoi_thuc_hien || '—'}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">{log.noi_dung || '—'}</td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
                                      {log.tinh_trang_sau || '—'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          Không có lượt bảo trì mô hình – thiết bị nào phát sinh trong tháng{' '}
                          {monthLabel}.
                        </p>
                      )}
                    </div>

                    {/* Bảng sự cố thiết bị phát sinh trong tháng (chỉ hiện khi có dữ liệu) */}
                    {(displayMetrics.ky_thuat.incident_details?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-red-800">
                          Sự cố thiết bị phát sinh trong tháng (
                          {displayMetrics.ky_thuat.incident_details?.length})
                        </h4>
                        <div className="overflow-x-auto rounded-lg border border-red-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-red-50/70 text-red-900 border-b border-red-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Ngày báo
                                </th>
                                <th className="px-3 py-2 text-left font-semibold">
                                  Mô hình / Thiết bị
                                </th>
                                <th className="px-3 py-2 text-left font-semibold">Mô tả sự cố</th>
                                <th className="px-3 py-2 text-left font-semibold">Đánh giá</th>
                                <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                  Trạng thái
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.ky_thuat.incident_details?.map((inc, i) => (
                                <tr
                                  key={`${inc.ngay_bao}-${inc.equipment_name}-${i}`}
                                  className="hover:bg-red-50/30"
                                >
                                  <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                    {formatVnDate(inc.ngay_bao)}
                                  </td>
                                  <td className="px-3 py-2 text-slate-900 font-medium">
                                    {inc.equipment_name}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">{inc.mo_ta || '—'}</td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {inc.danh_gia || '—'}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[11px] font-medium">
                                      {inc.trang_thai || '—'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {includedSections.includes('nghien_cuu') && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        🔬 Chi tiết Khối Nghiên cứu Khoa học
                      </h3>
                      <div className="text-xs text-slate-600">
                        Ý tưởng: <strong>{displayMetrics.nghien_cuu.projects_idea}</strong> · Đang
                        thực hiện: <strong>{displayMetrics.nghien_cuu.projects_in_progress}</strong>{' '}
                        · Nghiệm thu: <strong>{displayMetrics.nghien_cuu.projects_accepted}</strong>{' '}
                        · Công bố: <strong>{displayMetrics.nghien_cuu.projects_published}</strong>
                        {typeof displayMetrics.nghien_cuu.eoffice_nckh_count === 'number' && (
                          <>
                            {' '}
                            · E-Office NCKH:{' '}
                            <strong>{displayMetrics.nghien_cuu.eoffice_nckh_count}</strong>
                          </>
                        )}
                        {typeof displayMetrics.nghien_cuu.active_milestones_in_month === 'number' && (
                          <>
                            {' '}
                            · Mốc trong tháng:{' '}
                            <strong>{displayMetrics.nghien_cuu.active_milestones_in_month}</strong>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Bảng các hoạt động NCKH phát sinh trong tháng */}
                    {displayMetrics.nghien_cuu.activities_in_month && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-slate-700">
                          Các hoạt động NCKH phát sinh trong tháng {monthLabel} (
                          {displayMetrics.nghien_cuu.activities_in_month.length})
                        </h4>
                        {displayMetrics.nghien_cuu.activities_in_month.length > 0 ? (
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="min-w-full text-xs">
                              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                <tr>
                                  <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                    Ngày
                                  </th>
                                  <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                    Loại hoạt động
                                  </th>
                                  <th className="px-3 py-2 text-left font-semibold">
                                    Nội dung / Tiêu đề
                                  </th>
                                  <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                    Phụ trách
                                  </th>
                                  <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                                    Trạng thái
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {displayMetrics.nghien_cuu.activities_in_month.map((act, i) => (
                                  <tr
                                    key={`${act.ngay}-${act.tieu_de}-${i}`}
                                    className="hover:bg-slate-50/70"
                                  >
                                    <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                      {formatVnDate(act.ngay)}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-medium">
                                        {act.loai}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2 text-slate-900 font-medium">
                                      {act.tieu_de}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                      {act.nguoi_phu_trach || '—'}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
                                        {act.trang_thai || '—'}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 italic">
                            Chưa ghi nhận hoạt động NCKH phát sinh mới trong tháng {monthLabel}.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Bảng danh mục đề tài NCKH */}
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-slate-700">
                        Danh mục đề tài NCKH tại CECICS (
                        {displayMetrics.nghien_cuu.projects_list.length})
                      </h4>
                      {displayMetrics.nghien_cuu.projects_list.length > 0 ? (
                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full text-xs">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Mã</th>
                                <th className="px-3 py-2 text-left font-semibold">Tên đề tài</th>
                                <th className="px-3 py-2 text-left font-semibold">Chủ nhiệm</th>
                                <th className="px-3 py-2 text-left font-semibold">Lĩnh vực</th>
                                <th className="px-3 py-2 text-left font-semibold">Trạng thái</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {displayMetrics.nghien_cuu.projects_list.map((p) => (
                                <tr key={p.id} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                                    {p.id}
                                  </td>
                                  <td className="px-3 py-2 text-slate-900 font-medium">
                                    {p.ten_de_tai}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                    {p.chu_nhiem}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">{p.linh_vuc || '—'}</td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium text-[11px]">
                                      {p.trang_thai}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          Chưa có danh sách đề tài nghiên cứu nào được ghi nhận.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* KHỐI 2: BIÊN TẬP NHẬN ĐỊNH, KHÓ KHĂN & KẾ HOẠCH THÁNG TỚI */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  2. Biên tập Nhận định, Khó khăn &amp; Kế hoạch tháng tới
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Có thể dùng AI Local nội bộ (0đ, chỉ dựa trên số liệu thật của các khối đã chọn)
                  để soạn dự thảo nhanh rồi hiệu đính lại.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {suggestionSource && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      suggestionSource === 'pnt_gemma4_local'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-blue-50 text-blue-800 border-blue-200'
                    }`}
                  >
                    <span>{suggestionSource === 'pnt_gemma4_local' ? '🤖' : '📊'}</span>
                    <span>
                      {suggestionSource === 'pnt_gemma4_local'
                        ? 'AI Tầng 1 Local (Gemma 4 - 0đ)'
                        : 'Mẫu tổng hợp số liệu thật'}
                    </span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => void handleSuggestNarrative()}
                  disabled={isFinalized || isBusy || noSectionSelected}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                >
                  {suggesting ? (
                    <>
                      <span
                        className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                        aria-hidden="true"
                      />
                      <span>Đang tổng hợp gợi ý...</span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">✨</span>
                      <span>Gợi ý nhận định (AI Local 0đ)</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {isFinalized && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                🔒 Các mục biên tập đang ở chế độ chỉ đọc vì báo cáo tháng {monthLabel} đã chốt sổ.
              </div>
            )}

            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="mr-nhan-dinh"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Nhận định nổi bật &amp; Đánh giá chung
                </label>
                <textarea
                  id="mr-nhan-dinh"
                  rows={4}
                  value={nhanDinh}
                  onChange={(e) => setNhanDinh(e.target.value)}
                  disabled={isFinalized}
                  placeholder="- Kết quả nổi bật trong tháng của các khối nghiệp vụ..."
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 leading-relaxed placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="mr-kho-khan"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Khó khăn, vướng mắc
                </label>
                <textarea
                  id="mr-kho-khan"
                  rows={3}
                  value={khoKhan}
                  onChange={(e) => setKhoKhan(e.target.value)}
                  disabled={isFinalized}
                  placeholder="- Các tồn đọng, đầu việc quá hạn, thiết bị cần bảo trì hoặc vướng mắc phối hợp..."
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 leading-relaxed placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="mr-kien-nghi"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Kiến nghị &amp; Kế hoạch tháng tới
                </label>
                <textarea
                  id="mr-kien-nghi"
                  rows={4}
                  value={kienNghi}
                  onChange={(e) => setKienNghi(e.target.value)}
                  disabled={isFinalized}
                  placeholder="- Trọng tâm công tác, kiến nghị Ban Giám hiệu và kế hoạch triển khai tháng tiếp theo..."
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 leading-relaxed placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>
            </div>
          </section>

          {/* KHỐI 3: CẤU HÌNH THỂ THỨC NĐ 30/2020/NĐ-CP & HÀNH ĐỘNG */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                3. Cấu hình Thể thức Nghị định 30/2020/NĐ-CP &amp; Xuất văn bản
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tệp Word xuất ra tuân thủ khổ A4, phông Times New Roman, Quốc hiệu - Tiêu ngữ và
                bảng biểu chuẩn hành chính.
              </p>
            </div>

            {/* 2 nút chọn nhanh mẫu */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isFinalized}
                onClick={() => handleSwitchTemplateMode('truong_bgh')}
                className={`text-left rounded-xl border p-3.5 transition-all ${
                  templateMode === 'truong_bgh'
                    ? 'border-teal-500 bg-teal-50/60 ring-1 ring-teal-500/30'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                } disabled:opacity-75 disabled:cursor-default`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    🏛️ Báo cáo gửi Trường / Ban Giám hiệu
                  </span>
                  {templateMode === 'truong_bgh' && (
                    <span className="text-xs font-semibold text-teal-700">Đang chọn</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Kính gửi Ban Giám hiệu, Phòng TC-HC · Chức danh ký mặc định: GIÁM ĐỐC.
                </p>
              </button>

              <button
                type="button"
                disabled={isFinalized}
                onClick={() => handleSwitchTemplateMode('giao_ban_noi_bo')}
                className={`text-left rounded-xl border p-3.5 transition-all ${
                  templateMode === 'giao_ban_noi_bo'
                    ? 'border-teal-500 bg-teal-50/60 ring-1 ring-teal-500/30'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                } disabled:opacity-75 disabled:cursor-default`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    📋 Báo cáo giao ban nội bộ Trung tâm
                  </span>
                  {templateMode === 'giao_ban_noi_bo' && (
                    <span className="text-xs font-semibold text-teal-700">Đang chọn</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Gửi Ban Lãnh đạo và các Khối chuyên môn CECICS · Chức danh ký: PHỤ TRÁCH TRUNG
                  TÂM.
                </p>
              </button>
            </div>

            {/* Grid 2 cột chỉnh tay metadata NĐ 30 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label htmlFor="mr-so-hieu" className="block text-xs font-semibold text-slate-700">
                  Số hiệu văn bản
                </label>
                <input
                  id="mr-so-hieu"
                  type="text"
                  value={docxMeta.so_hieu}
                  onChange={(e) => setDocxMeta((p) => ({ ...p, so_hieu: e.target.value }))}
                  disabled={isFinalized}
                  placeholder=".../BC-CECICS"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="mr-ngay-bc"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Ngày báo cáo (dd/mm/yyyy)
                  </label>
                  {!isFinalized && (
                    <button
                      type="button"
                      onClick={() =>
                        setDocxMeta((p) => ({ ...p, ngay_bao_cao: getTodayVnDateFormatted() }))
                      }
                      className="text-[11px] font-medium text-teal-700 hover:underline"
                    >
                      Điền hôm nay
                    </button>
                  )}
                </div>
                <input
                  id="mr-ngay-bc"
                  type="text"
                  inputMode="numeric"
                  value={docxMeta.ngay_bao_cao}
                  onChange={(e) => setDocxMeta((p) => ({ ...p, ngay_bao_cao: e.target.value }))}
                  disabled={isFinalized}
                  placeholder="dd/mm/yyyy"
                  className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50 disabled:text-slate-600 ${
                    docxMeta.ngay_bao_cao && !isValidVnDate(docxMeta.ngay_bao_cao)
                      ? 'border-red-300 bg-red-50/40'
                      : 'border-slate-200'
                  }`}
                />
                {docxMeta.ngay_bao_cao && !isValidVnDate(docxMeta.ngay_bao_cao) && (
                  <p className="text-[11px] text-red-600">
                    Vui lòng nhập đúng định dạng dd/mm/yyyy (ví dụ: 14/12/2026).
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mr-chuc-danh"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Chức danh người ký
                </label>
                <input
                  id="mr-chuc-danh"
                  type="text"
                  value={docxMeta.chuc_danh_ky}
                  onChange={(e) => setDocxMeta((p) => ({ ...p, chuc_danh_ky: e.target.value }))}
                  disabled={isFinalized}
                  placeholder="GIÁM ĐỐC"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="mr-nguoi-ky" className="block text-xs font-semibold text-slate-700">
                  Họ tên người ký
                </label>
                <input
                  id="mr-nguoi-ky"
                  type="text"
                  value={docxMeta.nguoi_ky}
                  onChange={(e) => setDocxMeta((p) => ({ ...p, nguoi_ky: e.target.value }))}
                  disabled={isFinalized}
                  placeholder="Ví dụ: TS. BS. ..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label htmlFor="mr-noi-nhan" className="block text-xs font-semibold text-slate-700">
                  Nơi nhận (mỗi dòng 1 nơi nhận)
                </label>
                <textarea
                  id="mr-noi-nhan"
                  rows={3}
                  value={noiNhanText}
                  onChange={(e) => setNoiNhanText(e.target.value)}
                  disabled={isFinalized}
                  placeholder={'Ban Giám hiệu (để b/c);\nPhòng Tổ chức - Hành chính;\nLưu: VT, CECICS.'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>
            </div>

            {/* Xác nhận chốt sổ inline */}
            {confirmFinalizeOpen && !isFinalized && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs sm:text-sm text-amber-950">
                  <strong>Xác nhận chốt sổ Báo cáo tháng {monthLabel}?</strong>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Sau khi chốt sổ, số liệu snapshot và nội dung báo cáo sẽ được khóa lại (có thể
                    mở khóa chỉnh sửa lại bất cứ lúc nào nếu cần).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmFinalizeOpen(false)}
                    disabled={isBusy}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-900 text-xs font-medium hover:bg-amber-100"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAction('finalize')}
                    disabled={isBusy}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {savingAction === 'finalize' ? 'Đang chốt sổ...' : '✓ Đồng ý chốt sổ'}
                  </button>
                </div>
              </div>
            )}

            {/* Thanh hành động nổi bật */}
            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Đang chọn <strong>{includedSections.length}/4</strong> khối · Mẫu:{' '}
                <strong>
                  {templateMode === 'truong_bgh'
                    ? 'Gửi Trường / BGH'
                    : 'Giao ban nội bộ Trung tâm'}
                </strong>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {!isFinalized && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSaveAction('save_draft')}
                      disabled={isBusy || noSectionSelected}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors"
                    >
                      <span>💾</span>
                      <span>
                        {savingAction === 'save_draft' ? 'Đang lưu nháp...' : 'Lưu nháp'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmFinalizeOpen(true)}
                      disabled={isBusy || noSectionSelected}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                    >
                      <span>🔒</span>
                      <span>Chốt sổ tháng</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleExportDocx()}
                  disabled={isBusy || noSectionSelected}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 shadow-xs transition-colors"
                >
                  {exporting ? (
                    <>
                      <span
                        className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                        aria-hidden="true"
                      />
                      <span>Đang xuất Word...</span>
                    </>
                  ) : (
                    <>
                      <span>📄</span>
                      <span>Xuất Word (.docx) NĐ 30</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
