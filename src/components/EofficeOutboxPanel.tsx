'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { EofficeOutboxItem } from '@/core/eoffice-types';

const EO_OUTGOING_URL = 'https://e-office.pnt.edu.vn/app/outgoing-composed-document';

const EO_BOOKS = [
  'SỔ GIẤY ĐỀ NGHỊ NĂM 2026',
  'SỔ THÔNG BÁO NĂM 2026',
  'SỔ GIẤY ỦY QUYỀN NĂM 2026',
  'SỔ DANH MỤC 2026',
  'SỔ PHIẾU/BẢNG GÓP Ý NĂM 2026',
  'GIẤY RA VÀO CỔNG',
  'Test Demo - CV đi 2026',
] as const;

const EO_DOC_TYPES = [
  'Văn bản hành chính',
  'Thông báo',
  'Giấy mời họp',
  'Quy định',
  'Văn bản nhân sự',
  'Phiếu chứng nhận',
  'Giấy phép',
  'Thư công',
  'Bình thường',
] as const;

function getTodayVnDate(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date());
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  return `${d}/${m}/${y}`;
}

function formatVnDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')}, ${get('hour')}:${get('minute')}:${get('second')}`;
}

function getStatusBadge(status: EofficeOutboxItem['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'draft_saved_on_eo':
      return {
        label: '✅ Đã lưu Nháp trên EO',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'pushing':
      return {
        label: '⏳ Đang đẩy lên EO',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'failed':
      return {
        label: '⚠️ Lỗi đồng bộ EO',
        className: 'bg-red-50 text-red-700 border-red-200',
      };
    default:
      return {
        label: '🕒 Chờ đẩy lên EO (Nháp)',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
  }
}

interface EofficeOutboxPanelProps {
  defaultOpenForm?: boolean;
  onPendingCountChange?: (count: number) => void;
}

export default function EofficeOutboxPanel({
  defaultOpenForm = false,
  onPendingCountChange,
}: EofficeOutboxPanelProps) {
  const [items, setItems] = useState<EofficeOutboxItem[]>([]);
  const [storageMode, setStorageMode] = useState<'local' | 'sheets' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(defaultOpenForm);

  // Form state
  const [title, setTitle] = useState('');
  const [bookName, setBookName] = useState<string>('Test Demo - CV đi 2026');
  const [docType, setDocType] = useState<string>('Văn bản hành chính');
  const [docNumber, setDocNumber] = useState('');
  const [signDate, setSignDate] = useState('');
  const [recipientsNote, setRecipientsNote] = useState('');
  const [notes, setNotes] = useState('');
  const [attachmentPath, setAttachmentPath] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    setSignDate(getTodayVnDate());
  }, []);

  useEffect(() => {
    if (defaultOpenForm) setShowForm(true);
  }, [defaultOpenForm]);

  const fetchOutbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/eoffice/outbox', { cache: 'no-store' });
      const data = (await res.json()) as {
        ok?: boolean;
        items?: EofficeOutboxItem[];
        storageMode?: 'local' | 'sheets';
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Không thể tải hàng đợi (HTTP ${res.status})`);
      }
      const list = data.items || [];
      setItems(list);
      setStorageMode(data.storageMode ?? null);
      onPendingCountChange?.(list.filter((i) => i.status === 'draft_pending').length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải danh sách văn bản đi.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void fetchOutbox();
  }, [fetchOutbox]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (title.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập Trích yếu tối thiểu 3 ký tự.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, string> = {
        title: title.trim(),
        book_name: bookName.trim(),
        doc_type: docType.trim(),
      };
      if (docNumber.trim()) payload.doc_number = docNumber.trim();
      if (signDate.trim()) payload.sign_date = signDate.trim();
      if (recipientsNote.trim()) payload.recipients_note = recipientsNote.trim();
      if (notes.trim()) payload.notes = notes.trim();
      if (attachmentPath.trim()) payload.attachment_path = attachmentPath.trim();

      const res = await fetch('/api/eoffice/outbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        item?: EofficeOutboxItem;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.item) {
        throw new Error(data.error || `Tạo phiếu thất bại (HTTP ${res.status})`);
      }

      setTitle('');
      setDocNumber('');
      setRecipientsNote('');
      setNotes('');
      setAttachmentPath('');
      setFeedback({
        type: 'success',
        text: `Đã tạo phiếu ${data.item.outbox_id} vào hàng đợi lưu Nháp E-Office.`,
      });
      await fetchOutbox();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể tạo phiếu văn bản đi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const bridgeCommand =
    'python scripts/eoffice_push_outgoing.py --api-url https://cecicswebapp.vercel.app';

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(bridgeCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const pendingCount = items.filter((i) => i.status === 'draft_pending').length;
  const savedCount = items.filter((i) => i.status === 'draft_saved_on_eo').length;

  return (
    <div className="space-y-4">
      {/* Thanh hành động & hướng dẫn luồng đồng bộ */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Luồng tạo Văn bản đi → E-Office (Chế độ Lưu Nháp an toàn)
            </h2>
            {storageMode && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                {storageMode === 'sheets' ? 'Google Sheets Production' : 'Local JSON'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            Tạo phiếu tại đây để đưa vào hàng đợi đồng bộ sang{' '}
            <a
              href={EO_OUTGOING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-teal-700 font-medium underline hover:text-teal-900"
            >
              outgoing-composed-document
            </a>
            . Local Bridge chỉ bấm <strong>Lưu (Nháp)</strong>, tuyệt đối không tự{' '}
            <strong>Phát hành</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 transition-colors"
          >
            <span>{showForm ? '✕' : '＋'}</span>
            <span>{showForm ? 'Thu gọn biểu mẫu' : 'Tạo phiếu văn bản đi mới'}</span>
          </button>
          <a
            href={EO_OUTGOING_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 transition-colors"
          >
            <span>🔗</span>
            <span>Mở E-Office VB đi</span>
          </a>
          <button
            type="button"
            onClick={() => void fetchOutbox()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 disabled:opacity-50"
          >
            <span>↻</span>
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Form tạo phiếu mới */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-indigo-200 shadow-xs p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                📝 Tạo phiếu Văn bản đi mới (vào hàng đợi đẩy Nháp E-Office)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Khuyên dùng sổ <strong>Test Demo - CV đi 2026</strong> khi kiểm thử để tránh nhảy số sổ công vụ thật.
              </p>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-medium ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.type === 'success' ? '✅ ' : '⚠️ '}
              {feedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Trích yếu nội dung văn bản <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={2}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: V/v đề xuất tổ chức khóa đào tạo mô phỏng lâm sàng..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Sổ văn bản trên E-Office <span className="text-red-500">*</span>
              </label>
              <select
                value={bookName}
                onChange={(e) => setBookName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              >
                {EO_BOOKS.map((book) => (
                  <option key={book} value={book}>
                    {book}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Loại văn bản <span className="text-red-500">*</span>
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              >
                {EO_DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Số / ký hiệu (tùy chọn — để trống cho E-Office tự cấp)
              </label>
              <input
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Để trống để EO tự sinh theo sổ"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ngày ký (dd/mm/yyyy)
              </label>
              <input
                type="text"
                value={signDate}
                onChange={(e) => setSignDate(e.target.value)}
                placeholder="dd/mm/yyyy"
                pattern="\d{2}/\d{2}/\d{4}"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nơi nhận bản lưu
              </label>
              <input
                type="text"
                value={recipientsNote}
                onChange={(e) => setRecipientsNote(e.target.value)}
                placeholder="VD: Lưu VT, Trung tâm CECICS"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Đường dẫn tệp PDF/DOCX trên máy local (tùy chọn)
              </label>
              <input
                type="text"
                value={attachmentPath}
                onChange={(e) => setAttachmentPath(e.target.value)}
                placeholder="VD: C:\Users\...\du-thao.pdf"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi chú nội bộ (không bắt buộc)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              <span>{submitting ? '⏳' : '📤'}</span>
              <span>{submitting ? 'Đang lưu vào hàng đợi...' : 'Tạo phiếu vào hàng đợi EO'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Lệnh đồng bộ Local Bridge */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="text-xs text-slate-600 space-y-1 min-w-0">
          <div className="font-semibold text-slate-800">
            Đẩy {pendingCount} phiếu chờ sang E-Office (chạy trên máy đã đăng nhập E-Office):
          </div>
          <code className="block truncate rounded bg-white border border-slate-200 px-2.5 py-1 text-[11px] text-slate-800">
            {bridgeCommand}
          </code>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyCommand()}
          className="shrink-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          {copiedCmd ? '✅ Đã chép lệnh' : '📋 Chép lệnh'}
        </button>
      </div>

      {/* Danh sách hàng đợi */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">
            Danh sách hàng đợi Văn bản đi ({items.length} phiếu · {pendingCount} chờ đẩy · {savedCount} đã lưu Nháp EO)
          </h3>
        </div>

        {loading ? (
          <div className="p-6 text-center text-sm text-slate-500">Đang tải hàng đợi văn bản đi...</div>
        ) : error ? (
          <div className="p-6 text-center text-sm text-red-600">⚠️ {error}</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="text-2xl" aria-hidden="true">
              📤
            </div>
            <p className="text-sm font-medium text-slate-700">Chưa có phiếu văn bản đi nào trong hàng đợi.</p>
            <p className="text-xs text-slate-500">
              Bấm nút <strong>Tạo phiếu văn bản đi mới</strong> ở trên để khởi tạo phiếu đầu tiên.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => {
              const badge = getStatusBadge(item.status);
              return (
                <div key={item.outbox_id} className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">
                        {item.outbox_id}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {item.eo_doc_number && (
                        <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-semibold">
                          Số EO: {item.eo_doc_number}
                        </span>
                      )}
                    </div>

                    <div className="text-sm font-semibold text-slate-900">{item.title}</div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>📘 Sổ: {item.book_name}</span>
                      <span>📑 Loại: {item.doc_type}</span>
                      {item.sign_date && <span>📅 Ngày ký: {item.sign_date}</span>}
                      <span>👤 {item.created_by_name}</span>
                      <span>🕒 Tạo lúc: {formatVnDateTime(item.created_at)}</span>
                    </div>

                    {item.eo_message && (
                      <div className="text-xs text-emerald-700">{item.eo_message}</div>
                    )}
                    {item.last_error && (
                      <div className="text-xs text-red-600">Lỗi gần nhất: {item.last_error}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.eo_detail_url && (
                      <a
                        href={item.eo_detail_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        <span>🔗</span>
                        <span>Mở Nháp trên EO</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
