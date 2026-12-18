'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import type { EofficeOutboxItem } from '@/core/eoffice-types';
import {
  eoBrowserFetchCatalogs,
  eoBrowserFetchRecipients,
  eoBrowserInsertDraft,
  eoBrowserLoginWithGoogle,
  eoBrowserPublishDocument,
  eoBrowserVerifySession,
  readStoredEoToken,
  saveStoredEoToken,
  type EoCatalogs,
  type EoRecipientOption,
  type EoSessionUser,
} from '@/lib/eoffice-browser-client';

const EO_OUTGOING_URL = 'https://e-office.pnt.edu.vn/app/outgoing-composed-document';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB vì đẩy thẳng từ trình duyệt lên E-Office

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

function getCurrentVnYear(): number {
  const y = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
  }).format(new Date());
  return Number(y) || new Date().getFullYear();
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

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface EofficeOutboxPanelProps {
  defaultOpenForm?: boolean;
  onPendingCountChange?: (count: number) => void;
}

export default function EofficeOutboxPanel({
  defaultOpenForm = false,
  onPendingCountChange,
}: EofficeOutboxPanelProps) {
  // Phiên E-Office chạy trực tiếp trên trình duyệt người dùng
  const [eoChecking, setEoChecking] = useState(true);
  const [eoConnected, setEoConnected] = useState(false);
  const [eoToken, setEoToken] = useState('');
  const [eoUser, setEoUser] = useState<EoSessionUser | null>(null);
  const [catalogs, setCatalogs] = useState<EoCatalogs | null>(null);
  const [eoGoogleLoading, setEoGoogleLoading] = useState(false);
  const [eoAuthError, setEoAuthError] = useState<string | null>(null);

  // Danh sách các phiếu đã tồn tại trên E-Office
  const [items, setItems] = useState<EofficeOutboxItem[]>([]);
  const [storageMode, setStorageMode] = useState<'local' | 'sheets' | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(defaultOpenForm || true);

  // Biểu mẫu đẩy thẳng lên E-Office
  const [title, setTitle] = useState('');
  const [bookId, setBookId] = useState('');
  const [docTypeId, setDocTypeId] = useState('');
  const [docNumber, setDocNumber] = useState('');
  const [signDate, setSignDate] = useState('');
  const [recipientsNote, setRecipientsNote] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    detailUrl?: string;
  } | null>(null);

  // Modal Lưu hành (Phát hành) trực tiếp tại App
  const [publishTarget, setPublishTarget] = useState<EofficeOutboxItem | null>(null);
  const [eoRecipients, setEoRecipients] = useState<EoRecipientOption[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [selectedRecipientKeys, setSelectedRecipientKeys] = useState<string[]>([]);
  const [publishRole, setPublishRole] = useState<1 | 2 | 3>(1);
  const [publishMessage, setPublishMessage] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  useEffect(() => {
    setSignDate(getTodayVnDate());
  }, []);

  useEffect(() => {
    if (defaultOpenForm) setShowForm(true);
  }, [defaultOpenForm]);

  const applyCatalogDefaults = useCallback((cat: EoCatalogs | null) => {
    setCatalogs(cat);
    if (!cat) return;
    setBookId((prev) => {
      if (prev && cat.books.some((b) => b.id === prev)) return prev;
      const demo = cat.books.find((b) => b.name.toLowerCase().includes('test demo'));
      return demo?.id || cat.books[0]?.id || '';
    });
    setDocTypeId((prev) => {
      if (prev && cat.docTypes.some((t) => t.id === prev)) return prev;
      const hc = cat.docTypes.find((t) => t.name.toLowerCase().includes('văn bản hành chính'));
      return hc?.id || cat.docTypes[0]?.id || '';
    });
  }, []);

  const activateWithToken = useCallback(
    async (tok: string, userObj: EoSessionUser) => {
      const cat = await eoBrowserFetchCatalogs(tok, getCurrentVnYear());
      setEoToken(tok);
      setEoUser(userObj);
      setEoConnected(true);
      applyCatalogDefaults(cat);
    },
    [applyCatalogDefaults]
  );

  const checkEoSession = useCallback(async () => {
    setEoChecking(true);
    setEoAuthError(null);
    try {
      // 1. Kiểm tra token EO đã lưu sẵn trên trình duyệt này
      const saved = readStoredEoToken();
      if (saved) {
        const verified = await eoBrowserVerifySession(saved);
        if (verified.ok) {
          await activateWithToken(saved, verified.user);
          return;
        }
        saveStoredEoToken('');
      }

      // 2. Tự động lấy Google access_token từ phiên đăng nhập Google hiện tại trên trình duyệt
      const tokRes = await fetch('/api/eoffice/session', { cache: 'no-store' });
      const tokData = (await tokRes.json().catch(() => ({}))) as {
        ok?: boolean;
        googleAccessToken?: string | null;
      };
      if (tokRes.ok && tokData.googleAccessToken) {
        const loginRes = await eoBrowserLoginWithGoogle(tokData.googleAccessToken);
        if (loginRes.ok) {
          await activateWithToken(loginRes.token, loginRes.user);
          return;
        }
        setEoAuthError(loginRes.error);
      }

      setEoConnected(false);
      setEoToken('');
      setEoUser(null);
      setCatalogs(null);
    } catch {
      setEoConnected(false);
      setEoAuthError(
        'Trình duyệt không kết nối được tới eofficeapi.pnt.edu.vn. Vui lòng kiểm tra kết nối mạng tới E-Office PNT.'
      );
    } finally {
      setEoChecking(false);
    }
  }, [activateWithToken]);

  const fetchSyncedDocs = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/eoffice/outbox', { cache: 'no-store' });
      const data = (await res.json()) as {
        ok?: boolean;
        items?: EofficeOutboxItem[];
        storageMode?: 'local' | 'sheets';
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Không thể tải danh sách văn bản (HTTP ${res.status})`);
      }
      const synced = (data.items || []).filter(
        (i) => i.status === 'draft_saved_on_eo' || i.status === 'published_on_eo'
      );
      setItems(synced);
      setStorageMode(data.storageMode ?? null);
      onPendingCountChange?.(0);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Lỗi tải danh sách văn bản đi.');
    } finally {
      setLoadingList(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void checkEoSession();
    void fetchSyncedDocs();
  }, [checkEoSession, fetchSyncedDocs]);

  const handleEoGoogleLogin = async () => {
    setEoAuthError(null);
    setEoGoogleLoading(true);
    try {
      const tokRes = await fetch('/api/eoffice/session', { cache: 'no-store' });
      const tokData = (await tokRes.json().catch(() => ({}))) as {
        ok?: boolean;
        googleAccessToken?: string | null;
      };

      if (tokRes.ok && tokData.googleAccessToken) {
        const loginRes = await eoBrowserLoginWithGoogle(tokData.googleAccessToken);
        if (loginRes.ok) {
          await activateWithToken(loginRes.token, loginRes.user);
          setFeedback({
            type: 'success',
            text: `Đã kích hoạt & lưu phiên E-Office bằng Google cho ${loginRes.user.fullName} trên trình duyệt này.`,
          });
          return;
        }
      }

      // Nếu chưa có Google access_token mới hoặc cần chọn đúng tài khoản cecics@pnt.edu.vn -> chuyển OAuth Google
      await signIn(
        'google',
        { callbackUrl: '/hanh-chinh?tab=van-ban-di' },
        { login_hint: 'cecics@pnt.edu.vn' }
      );
    } catch (err) {
      setEoAuthError(
        err instanceof Error
          ? err.message
          : 'Không thể kết nối trực tiếp tới eofficeapi.pnt.edu.vn từ trình duyệt này.'
      );
    } finally {
      setEoGoogleLoading(false);
    }
  };

  const handleEoLogout = () => {
    saveStoredEoToken('');
    setEoConnected(false);
    setEoToken('');
    setEoUser(null);
    setCatalogs(null);
    setEoRecipients([]);
  };

  const handlePushDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!eoConnected || !eoToken) {
      setFeedback({
        type: 'error',
        text: 'Vui lòng bấm nút Google ở khung trên để kích hoạt phiên E-Office trước khi đẩy phiếu.',
      });
      return;
    }
    if (title.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập Trích yếu tối thiểu 3 ký tự.' });
      return;
    }
    if (!bookId || !docTypeId) {
      setFeedback({ type: 'error', text: 'Vui lòng chọn Sổ văn bản và Loại văn bản.' });
      return;
    }
    if (selectedFile && selectedFile.size > MAX_FILE_BYTES) {
      setFeedback({ type: 'error', text: 'Tệp đính kèm vượt quá giới hạn tối đa 10 MB.' });
      return;
    }

    const chosenBook = catalogs?.books.find((b) => b.id === bookId);
    const chosenType = catalogs?.docTypes.find((t) => t.id === docTypeId);

    setSubmitting(true);
    try {
      // 1. Gọi thẳng từ trình duyệt lên https://eofficeapi.pnt.edu.vn/api/v1/VanBanDis/Insert
      const eoRes = await eoBrowserInsertDraft(eoToken, {
        year: getCurrentVnYear(),
        bookId,
        bookName: chosenBook?.name || bookId,
        docTypeId,
        docTypeName: chosenType?.name || docTypeId,
        docNumber: docNumber.trim() || undefined,
        title: title.trim(),
        signDateVn: signDate.trim() || undefined,
        donViId: chosenBook?.donViId || eoUser?.donViId,
        donViSoan: chosenBook?.tenDonVi || eoUser?.tenDonVi,
        recipientsNote: recipientsNote.trim() || undefined,
        notes: notes.trim() || undefined,
        secretCode: catalogs?.defaultSecretCode,
        urgencyCode: catalogs?.defaultUrgencyCode,
        file: selectedFile,
      });

      if (!eoRes.ok) {
        if (eoRes.expired) {
          handleEoLogout();
          setEoAuthError(eoRes.error);
        }
        setFeedback({ type: 'error', text: eoRes.error });
        return;
      }

      // 2. CHỈ KHI E-Office đã trả về vbId thật -> ghi nhận bản ghi đã có trên EO vào Google Sheets của App
      const recRes = await fetch('/api/eoffice/outbox/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          book_name: chosenBook?.name || bookId,
          doc_type: chosenType?.name || docTypeId,
          sign_date: signDate.trim() || undefined,
          recipients_note: recipientsNote.trim() || undefined,
          notes: notes.trim() || undefined,
          attachment_filename: selectedFile?.name,
          attachment_mime: selectedFile?.type || undefined,
          attachment_size: selectedFile?.size,
          eo_doc_number: eoRes.data.soKyHieu,
          eo_response_id: eoRes.data.vbId,
          eo_detail_url: eoRes.data.detailUrl,
          eo_message: eoRes.data.rawMessage,
        }),
      });
      const recData = (await recRes.json().catch(() => ({}))) as { ok?: boolean; error?: string };

      setTitle('');
      setDocNumber('');
      setRecipientsNote('');
      setNotes('');
      setSelectedFile(null);
      setFileInputKey((k) => k + 1);
      setFeedback({
        type: 'success',
        text: recData.ok
          ? `Đã lưu Nháp thành công trực tiếp trên E-Office${eoRes.data.soKyHieu ? ` (Số: ${eoRes.data.soKyHieu})` : ''}!`
          : `Đã lưu Nháp trên E-Office (vbId=${eoRes.data.vbId}), nhưng ghi lịch sử về App bị lỗi: ${recData.error || 'Không xác định'}`,
        detailUrl: eoRes.data.detailUrl,
      });
      await fetchSyncedDocs();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đẩy phiếu lên E-Office.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openPublishModal = async (item: EofficeOutboxItem) => {
    setPublishTarget(item);
    setPublishError(null);
    setRecipientQuery('');
    setSelectedRecipientKeys([]);
    setPublishRole(1);
    setPublishMessage('');

    if (!eoConnected || !eoToken) {
      setPublishError('Vui lòng bấm nút Google ở khung trên để kích hoạt phiên E-Office trước khi lưu hành.');
      return;
    }
    if (eoRecipients.length > 0) return;

    setLoadingRecipients(true);
    try {
      const res = await eoBrowserFetchRecipients(eoToken);
      if (!res.ok) {
        if (res.expired) handleEoLogout();
        setPublishError(res.error);
        return;
      }
      setEoRecipients(res.recipients);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Lỗi tải danh sách người nhận.');
    } finally {
      setLoadingRecipients(false);
    }
  };

  const handleConfirmPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishTarget || !publishTarget.eo_response_id || !eoToken) return;
    setPublishError(null);

    if (selectedRecipientKeys.length === 0) {
      setPublishError('Vui lòng chọn ít nhất 1 đơn vị hoặc cá nhân nhận lưu hành.');
      return;
    }

    const chosenRecipients = eoRecipients
      .filter((r) => selectedRecipientKeys.includes(r.key))
      .map((r) => ({
        nguoiDungId: r.nguoiDungId,
        tenNguoiDung: r.tenNguoiDung,
        donViId: r.donViId,
        tenDonVi: r.tenDonVi,
        loaiXuLy: publishRole,
      }));

    setPublishing(true);
    try {
      const pubRes = await eoBrowserPublishDocument(eoToken, {
        vbId: publishTarget.eo_response_id,
        donViNguoiTaoViecId: eoUser?.donViId,
        donViNguoiTaoViec: eoUser?.tenDonVi,
        noiDung: publishMessage.trim() || undefined,
        recipients: chosenRecipients,
      });

      if (!pubRes.ok) {
        if (pubRes.expired) handleEoLogout();
        setPublishError(pubRes.error);
        return;
      }

      // Cập nhật trạng thái Đã lưu hành vào Google Sheets của App
      await fetch('/api/eoffice/outbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outbox_id: publishTarget.outbox_id,
          status: 'published_on_eo',
          eo_message: pubRes.message,
          pushed_at: new Date().toISOString(),
        }),
      });

      setPublishTarget(null);
      setFeedback({
        type: 'success',
        text: pubRes.message,
        detailUrl: publishTarget.eo_detail_url,
      });
      await fetchSyncedDocs();
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Không thể lưu hành văn bản.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Khung trạng thái & kích hoạt phiên E-Office trực tiếp từ trình duyệt bằng Google */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Đẩy thẳng Văn bản đi lên E-Office (Lưu Nháp · Trực tiếp từ trình duyệt)
              </h2>
              {eoChecking ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                  ⏳ Đang kiểm tra phiên EO...
                </span>
              ) : eoConnected && eoUser ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  🟢 Đã kết nối EO: {eoUser.fullName}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  🔒 Chưa có phiên E-Office trên trình duyệt này
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              Trình duyệt đẩy trực tiếp sang{' '}
              <a
                href={EO_OUTGOING_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-700 font-medium underline hover:text-teal-900"
              >
                outgoing-composed-document
              </a>{' '}
              (Lưu Nháp hoặc chủ động bấm <strong>Lưu hành</strong>). App <strong>chỉ ghi nhận</strong> các phiếu đã có thật trên E-Office.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {eoConnected && (
              <button
                type="button"
                onClick={handleEoLogout}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
              >
                Đăng xuất phiên EO
              </button>
            )}
            <a
              href={EO_OUTGOING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
            >
              <span>🔗</span>
              <span>Mở E-Office VB đi</span>
            </a>
            <button
              type="button"
              onClick={() => {
                void checkEoSession();
                void fetchSyncedDocs();
              }}
              disabled={loadingList || eoChecking}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-medium hover:bg-slate-100 disabled:opacity-50"
            >
              <span>↻</span>
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Kích hoạt phiên E-Office bằng tài khoản Google duy nhất */}
        {!eoChecking && !eoConnected && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
            <div className="text-xs sm:text-sm font-semibold text-amber-950">
              🔐 Kích hoạt phiên đăng nhập E-Office PNT trên trình duyệt này (lưu phiên cho các đợt đẩy sau)
            </div>
            <p className="text-xs text-amber-900/80">
              Đăng nhập bằng tài khoản <strong>Google (<code>cecics@pnt.edu.vn</code> hoặc <code>@pnt.edu.vn</code>)</strong> — nếu trình duyệt đã đăng nhập sẵn email này, Google sẽ tự nhận diện phiên ngay mà không cần nhập mật khẩu.
            </p>
            {eoAuthError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
                ⚠️ {eoAuthError}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleEoGoogleLogin()}
                disabled={eoGoogleLoading}
                className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white border border-slate-300 shadow-xs text-slate-800 text-sm font-semibold hover:bg-slate-50 hover:border-indigo-400 disabled:opacity-50 transition-all"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>
                  {eoGoogleLoading
                    ? 'Đang kết nối E-Office qua Google...'
                    : 'Đăng nhập E-Office bằng Google (cecics@pnt.edu.vn)'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Form tạo & đẩy thẳng lên E-Office */}
      {showForm && (
        <form
          onSubmit={handlePushDirect}
          className="bg-white rounded-xl border border-indigo-200 shadow-xs p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                📝 Soạn & Đẩy thẳng Văn bản đi lên E-Office (Lưu Nháp)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {eoConnected
                  ? `Đang dùng danh mục Sổ & Loại văn bản thật từ tài khoản ${eoUser?.fullName} (${eoUser?.tenDonVi}).`
                  : 'Hãy bấm nút Google ở khung phía trên để nạp danh sách Sổ văn bản và đẩy thẳng lên EO.'}
              </p>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              <span>
                {feedback.type === 'success' ? '✅ ' : '⚠️ '}
                {feedback.text}
              </span>
              {feedback.detailUrl && (
                <a
                  href={feedback.detailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                >
                  <span>🔗</span>
                  <span>Mở Nháp trên E-Office</span>
                </a>
              )}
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
                value={bookId}
                disabled={!eoConnected || !catalogs?.books.length}
                onChange={(e) => setBookId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-100 focus:border-indigo-500 outline-none"
              >
                {!catalogs?.books.length ? (
                  <option value="">-- Đăng nhập EO để tải danh sách Sổ --</option>
                ) : (
                  catalogs.books.map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Loại văn bản <span className="text-red-500">*</span>
              </label>
              <select
                value={docTypeId}
                disabled={!eoConnected || !catalogs?.docTypes.length}
                onChange={(e) => setDocTypeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-100 focus:border-indigo-500 outline-none"
              >
                {!catalogs?.docTypes.length ? (
                  <option value="">-- Đăng nhập EO để tải Loại văn bản --</option>
                ) : (
                  catalogs.docTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))
                )}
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 outline-none"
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 outline-none"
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Đính kèm tệp văn bản đi (PDF / Word / Excel / Ảnh, tối đa 10 MB)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  key={fileInputKey}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    if (f && f.size > MAX_FILE_BYTES) {
                      setFeedback({
                        type: 'error',
                        text: `Tệp "${f.name}" (${formatBytes(f.size)}) vượt quá giới hạn 10 MB.`,
                      });
                      setSelectedFile(null);
                      setFileInputKey((k) => k + 1);
                      return;
                    }
                    setFeedback(null);
                    setSelectedFile(f);
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer border border-slate-300 rounded-lg p-1"
                />
                {selectedFile && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                    <span>
                      📎 {selectedFile.name} ({formatBytes(selectedFile.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setFileInputKey((k) => k + 1);
                      }}
                      className="text-slate-500 hover:text-red-600 font-bold"
                      aria-label="Bỏ chọn tệp"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ghi chú nội bộ (không bắt buộc)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={submitting || !eoConnected}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              <span>{submitting ? '⏳' : '🚀'}</span>
              <span>
                {submitting
                  ? 'Đang đẩy thẳng lên E-Office...'
                  : 'Đẩy thẳng lên E-Office (Lưu Nháp)'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Danh sách CHỈ các phiếu đã tồn tại thực tế trên E-Office */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-800">
            Văn bản đi đã tạo trên E-Office ({items.length} phiếu)
          </h3>
          {storageMode && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
              {storageMode === 'sheets' ? 'Google Sheets Production' : 'Local JSON'}
            </span>
          )}
        </div>

        {loadingList ? (
          <div className="p-6 text-center text-sm text-slate-500">
            Đang tải danh sách văn bản đã đẩy lên E-Office...
          </div>
        ) : listError ? (
          <div className="p-6 text-center text-sm text-red-600">⚠️ {listError}</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="text-2xl" aria-hidden="true">
              📤
            </div>
            <p className="text-sm font-medium text-slate-700">
              Chưa có văn bản đi nào được đẩy lên E-Office.
            </p>
            <p className="text-xs text-slate-500">
              Kích hoạt phiên Google ở khung trên và bấm <strong>Đẩy thẳng lên E-Office (Lưu Nháp)</strong> — chỉ những phiếu đã lưu thành công trên EO mới xuất hiện tại đây.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div
                key={item.outbox_id}
                className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status === 'published_on_eo' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 text-indigo-800 border-indigo-200">
                        📢 Đã lưu hành (Phát hành) trên EO
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-emerald-50 text-emerald-800 border-emerald-200">
                        ✅ Đã có trên E-Office (Nháp)
                      </span>
                    )}
                    {item.eo_doc_number && (
                      <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-semibold">
                        Số EO: {item.eo_doc_number}
                      </span>
                    )}
                    <span className="font-mono text-xs text-slate-400">{item.outbox_id}</span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900">{item.title}</div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>📘 Sổ: {item.book_name}</span>
                    <span>📑 Loại: {item.doc_type}</span>
                    {item.sign_date && <span>📅 Ngày ký: {item.sign_date}</span>}
                    {item.attachment_filename && (
                      <span>
                        📎 {item.attachment_filename}
                        {item.attachment_size ? ` (${formatBytes(item.attachment_size)})` : ''}
                      </span>
                    )}
                    <span>👤 {item.created_by_name}</span>
                    <span>🕒 Đẩy lúc: {formatVnDateTime(item.pushed_at || item.created_at)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.status === 'draft_saved_on_eo' && item.eo_response_id && (
                    <button
                      type="button"
                      onClick={() => void openPublishModal(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      <span>📢</span>
                      <span>Lưu hành</span>
                    </button>
                  )}
                  {item.eo_detail_url && (
                    <a
                      href={item.eo_detail_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      <span>🔗</span>
                      <span>{item.status === 'published_on_eo' ? 'Xem trên EO' : 'Mở Nháp trên EO'}</span>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Lưu hành (Phát hành) văn bản đi ngay tại App */}
      {publishTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmPublish}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  📢 Kích hoạt Lưu hành (Phát hành) trên E-Office
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                  {publishTarget.eo_doc_number ? `Số ${publishTarget.eo_doc_number} · ` : ''}
                  {publishTarget.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPublishTarget(null)}
                className="text-slate-400 hover:text-slate-700 px-1.5 py-0.5 text-sm font-bold"
                aria-label="Đóng"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {publishError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
                  ⚠️ {publishError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vai trò nhận trên E-Office
                  </label>
                  <select
                    value={publishRole}
                    onChange={(e) => setPublishRole(Number(e.target.value) as 1 | 2 | 3)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white outline-none focus:border-indigo-500"
                  >
                    <option value={1}>Thông báo / Lưu hành (để biết)</option>
                    <option value={2}>Chủ trì xử lý</option>
                    <option value={3}>Phối hợp xử lý</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tìm kiếm đơn vị / cá nhân nhận
                  </label>
                  <input
                    type="text"
                    value={recipientQuery}
                    onChange={(e) => setRecipientQuery(e.target.value)}
                    placeholder="Gõ tên phòng ban hoặc cán bộ..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Chọn người / đơn vị nhận lưu hành ({selectedRecipientKeys.length} đã chọn)
                  </span>
                  {selectedRecipientKeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedRecipientKeys([])}
                      className="text-xs text-slate-500 hover:text-red-600"
                    >
                      Bỏ chọn tất cả
                    </button>
                  )}
                </div>

                {loadingRecipients ? (
                  <div className="rounded-lg border border-slate-200 p-4 text-center text-xs text-slate-500">
                    ⏳ Đang tải danh sách đơn vị & cán bộ từ E-Office...
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 max-h-52 overflow-y-auto divide-y divide-slate-100">
                    {eoRecipients
                      .filter((r) =>
                        !recipientQuery.trim()
                          ? true
                          : r.label.toLowerCase().includes(recipientQuery.trim().toLowerCase())
                      )
                      .slice(0, 80)
                      .map((r) => {
                        const checked = selectedRecipientKeys.includes(r.key);
                        return (
                          <label
                            key={r.key}
                            className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-800 hover:bg-slate-50 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedRecipientKeys((prev) =>
                                  prev.includes(r.key)
                                    ? prev.filter((k) => k !== r.key)
                                    : [...prev, r.key]
                                );
                              }}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="truncate">{r.label}</span>
                          </label>
                        );
                      })}
                    {!loadingRecipients && eoRecipients.length === 0 && (
                      <div className="p-4 text-center text-xs text-slate-500">
                        Chưa có danh sách người nhận (hãy kiểm tra kết nối phiên E-Office).
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Thông điệp lưu hành / phát hành (tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={publishMessage}
                  onChange={(e) => setPublishMessage(e.target.value)}
                  placeholder="VD: Kính gửi các đơn vị/cán bộ thực hiện theo nội dung văn bản..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPublishTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={publishing || selectedRecipientKeys.length === 0 || !eoConnected}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
              >
                <span>{publishing ? '⏳' : '📢'}</span>
                <span>
                  {publishing
                    ? 'Đang kích hoạt lưu hành...'
                    : `Xác nhận Lưu hành (${selectedRecipientKeys.length} nhận)`}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
