'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { signIn } from 'next-auth/react';
import {
  eoBrowserFetchCatalogs,
  eoBrowserFetchOutgoingDocuments,
  eoBrowserFetchRecipients,
  eoBrowserInsertDraft,
  eoBrowserLoginWithGoogle,
  eoBrowserPublishDocument,
  eoBrowserVerifySession,
  readStoredEoToken,
  saveStoredEoToken,
  type EoCatalogs,
  type EoOutgoingDocument,
  type EoRecipientOption,
  type EoSessionUser,
} from '@/lib/eoffice-browser-client';

const EO_OUTGOING_COMPOSE_URL = 'https://e-office.pnt.edu.vn/app/outgoing-composed-document';
const EO_OUTGOING_LIST_URL = 'https://e-office.pnt.edu.vn/app/outgoing-document';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

type GroupByMode = 'book' | 'type' | 'status' | 'month';
type DocStatusFilter = 'ALL' | 'DRAFT' | 'PUBLISHED';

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

function formatVnDate(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')}`;
}

function formatVnMonth(iso?: string | null): string {
  if (!iso) return 'Chưa có ngày ký';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Chưa có ngày ký';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const m = parts.find((p) => p.type === 'month')?.value ?? '00';
  const y = parts.find((p) => p.type === 'year')?.value ?? '0000';
  return `Tháng ${m}/${y}`;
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
  const currentYear = useMemo(() => getCurrentVnYear(), []);

  // Phiên E-Office chạy trực tiếp trên trình duyệt người dùng
  const [eoChecking, setEoChecking] = useState(true);
  const [eoConnected, setEoConnected] = useState(false);
  const [eoToken, setEoToken] = useState('');
  const [eoUser, setEoUser] = useState<EoSessionUser | null>(null);
  const [catalogs, setCatalogs] = useState<EoCatalogs | null>(null);
  const [eoGoogleLoading, setEoGoogleLoading] = useState(false);
  const [eoAuthError, setEoAuthError] = useState<string | null>(null);

  // Danh sách văn bản đi thực tế tải trực tiếp từ E-Office (/app/outgoing-document)
  const [eoDocs, setEoDocs] = useState<EoOutgoingDocument[]>([]);
  const [eoTotalCount, setEoTotalCount] = useState<number>(0);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);

  // Bộ lọc & phân nhóm tra cứu
  const [selectedYear, setSelectedYear] = useState<number | null>(currentYear);
  const [groupBy, setGroupBy] = useState<GroupByMode>('book');
  const [docStatusFilter, setDocStatusFilter] = useState<DocStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Biểu mẫu soạn & đẩy thẳng lên E-Office
  const [showForm, setShowForm] = useState(defaultOpenForm);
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
  const [publishTarget, setPublishTarget] = useState<EoOutgoingDocument | null>(null);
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

  const loadOutgoingDocuments = useCallback(
    async (tok: string, cat: EoCatalogs | null, yearVal: number | null) => {
      if (!tok) return;
      setLoadingDocs(true);
      setDocsError(null);
      try {
        const res = await eoBrowserFetchOutgoingDocuments(tok, {
          year: yearVal,
          page: 1,
          pageSize: 100,
          catalogs: cat,
        });
        if (!res.ok) {
          if (res.expired) {
            setEoConnected(false);
            setEoToken('');
            setEoUser(null);
            setEoAuthError(res.error);
          }
          setDocsError(res.error);
          return;
        }
        setEoDocs(res.documents);
        setEoTotalCount(res.totalCount);
        const draftCount = res.documents.filter((d) => !d.isPublished).length;
        onPendingCountChange?.(draftCount);
      } catch (err) {
        setDocsError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách văn bản đi từ E-Office.'
        );
      } finally {
        setLoadingDocs(false);
      }
    },
    [onPendingCountChange]
  );

  const activateWithToken = useCallback(
    async (tok: string, userObj: EoSessionUser) => {
      const cat = await eoBrowserFetchCatalogs(tok, getCurrentVnYear());
      setEoToken(tok);
      setEoUser(userObj);
      setEoConnected(true);
      applyCatalogDefaults(cat);
      await loadOutgoingDocuments(tok, cat, selectedYear);
    },
    [applyCatalogDefaults, loadOutgoingDocuments, selectedYear]
  );

  const checkEoSession = useCallback(async () => {
    setEoChecking(true);
    setEoAuthError(null);
    try {
      const saved = readStoredEoToken();
      if (saved) {
        const verified = await eoBrowserVerifySession(saved);
        if (verified.ok) {
          await activateWithToken(saved, verified.user);
          return;
        }
        saveStoredEoToken('');
      }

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
      setEoDocs([]);
    } catch {
      setEoConnected(false);
      setEoAuthError(
        'Trình duyệt không kết nối được tới eofficeapi.pnt.edu.vn. Vui lòng kiểm tra kết nối mạng tới E-Office PNT.'
      );
    } finally {
      setEoChecking(false);
    }
  }, [activateWithToken]);

  useEffect(() => {
    void checkEoSession();
  }, [checkEoSession]);

  const handleYearChange = (nextYear: number | null) => {
    setSelectedYear(nextYear);
    if (eoConnected && eoToken) {
      void loadOutgoingDocuments(eoToken, catalogs, nextYear);
    }
  };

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
    setEoDocs([]);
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

      // Ghi nhận lịch sử về Google Sheets của App (best-effort, không chặn luồng)
      void fetch('/api/eoffice/outbox/record', {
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
      }).catch(() => {});

      setTitle('');
      setDocNumber('');
      setRecipientsNote('');
      setNotes('');
      setSelectedFile(null);
      setFileInputKey((k) => k + 1);
      setFeedback({
        type: 'success',
        text: `Đã lưu Nháp thành công trực tiếp trên E-Office${eoRes.data.soKyHieu ? ` (Số: ${eoRes.data.soKyHieu})` : ''}!`,
        detailUrl: eoRes.data.detailUrl,
      });
      await loadOutgoingDocuments(eoToken, catalogs, selectedYear);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể đẩy phiếu lên E-Office.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openPublishModal = async (doc: EoOutgoingDocument) => {
    setPublishTarget(doc);
    setPublishError(null);
    setRecipientQuery('');
    setSelectedRecipientKeys([]);
    setPublishRole(1);
    setPublishMessage('');

    if (!eoConnected || !eoToken) {
      setPublishError('Vui lòng kích hoạt phiên E-Office bằng Google trước khi lưu hành.');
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
    if (!publishTarget || !eoToken) return;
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
        vbId: publishTarget.id,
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

      setPublishTarget(null);
      setFeedback({
        type: 'success',
        text: pubRes.message,
        detailUrl: publishTarget.detailUrl,
      });
      await loadOutgoingDocuments(eoToken, catalogs, selectedYear);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Không thể lưu hành văn bản.');
    } finally {
      setPublishing(false);
    }
  };

  // Thống kê nhanh
  const stats = useMemo(() => {
    let drafts = 0;
    let published = 0;
    for (const d of eoDocs) {
      if (d.isPublished) published += 1;
      else drafts += 1;
    }
    return { total: eoDocs.length, drafts, published };
  }, [eoDocs]);

  // Lọc văn bản theo trạng thái & từ khóa
  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eoDocs.filter((d) => {
      if (docStatusFilter === 'DRAFT' && d.isPublished) return false;
      if (docStatusFilter === 'PUBLISHED' && !d.isPublished) return false;
      if (!q) return true;
      const haystack = [
        d.soKyHieu,
        d.trichYeu,
        d.tenSoVanBan,
        d.tenLoaiVanBan,
        d.nguoiKy,
        d.donViSoan,
        d.noiNhan,
        ...d.files.map((f) => f.fileName),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [eoDocs, docStatusFilter, searchQuery]);

  // Phân nhóm văn bản tiện tra cứu
  const groupedDocs = useMemo(() => {
    const map = new Map<string, { key: string; label: string; icon: string; docs: EoOutgoingDocument[] }>();

    for (const doc of filteredDocs) {
      let key = '';
      let label = '';
      let icon = '📘';
      if (groupBy === 'book') {
        key = doc.tenSoVanBan || 'Sổ văn bản khác';
        label = key;
        icon = '📘';
      } else if (groupBy === 'type') {
        key = doc.tenLoaiVanBan || 'Loại văn bản khác';
        label = key;
        icon = '📑';
      } else if (groupBy === 'status') {
        key = doc.isPublished ? 'published' : 'draft';
        label = doc.isPublished
          ? 'Đã lưu hành (Phát hành) trên E-Office'
          : 'Bản Nháp (chưa lưu hành)';
        icon = doc.isPublished ? '📢' : '📝';
      } else {
        key = formatVnMonth(doc.ngayKy || doc.createdAt);
        label = key;
        icon = '📅';
      }

      const existing = map.get(key);
      if (existing) {
        existing.docs.push(doc);
      } else {
        map.set(key, { key, label, icon, docs: [doc] });
      }
    }

    const groups = Array.from(map.values());
    if (groupBy === 'status') {
      groups.sort((a, b) => (a.key === 'draft' ? -1 : b.key === 'draft' ? 1 : 0));
    } else if (groupBy === 'month') {
      // Giữ thứ tự thời gian giảm dần (tháng mới nhất lên đầu)
      groups.sort((a, b) => b.label.localeCompare(a.label, 'vi'));
    } else {
      // Nhóm có nhiều văn bản hơn lên trên
      groups.sort((a, b) => b.docs.length - a.docs.length || a.label.localeCompare(b.label, 'vi'));
    }
    return groups;
  }, [filteredDocs, groupBy]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4">
      {/* Khung trạng thái phiên E-Office & nút thao tác nhanh */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Văn bản đi E-Office PNT (Tra cứu phân nhóm · Tạo Nháp · Lưu hành)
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
              Đồng bộ trực tiếp từ{' '}
              <a
                href={EO_OUTGOING_LIST_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-700 font-medium underline hover:text-teal-900"
              >
                outgoing-document
              </a>{' '}
              và đẩy Nháp sang{' '}
              <a
                href={EO_OUTGOING_COMPOSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-700 font-medium underline hover:text-teal-900"
              >
                outgoing-composed-document
              </a>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 transition-colors"
            >
              <span>{showForm ? '✕' : '＋'}</span>
              <span>{showForm ? 'Thu gọn biểu mẫu tạo' : 'Soạn văn bản đi mới'}</span>
            </button>
            {eoConnected && (
              <button
                type="button"
                onClick={handleEoLogout}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
              >
                Đăng xuất EO
              </button>
            )}
            <a
              href={EO_OUTGOING_LIST_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
            >
              <span>🔗</span>
              <span>Mở DS trên EO</span>
            </a>
            <button
              type="button"
              onClick={() => {
                if (eoConnected && eoToken) {
                  void loadOutgoingDocuments(eoToken, catalogs, selectedYear);
                } else {
                  void checkEoSession();
                }
              }}
              disabled={loadingDocs || eoChecking}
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
              Đăng nhập bằng tài khoản <strong>Google (<code>cecics@pnt.edu.vn</code> hoặc <code>@pnt.edu.vn</code>)</strong> để tải toàn bộ danh sách văn bản đi từ E-Office và đẩy thẳng Nháp / Lưu hành.
            </p>
            {eoAuthError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
                ⚠️ {eoAuthError}
              </div>
            )}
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
        )}
      </div>

      {/* Thông báo kết quả đẩy / lưu hành */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>
            {feedback.type === 'success' ? '✅ ' : '⚠️ '}
            {feedback.text}
          </span>
          <div className="flex items-center gap-2">
            {feedback.detailUrl && (
              <a
                href={feedback.detailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
              >
                <span>🔗</span>
                <span>Mở trên E-Office</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-500 hover:text-slate-800 text-xs font-bold px-1"
              aria-label="Đóng thông báo"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Biểu mẫu Soạn & Đẩy thẳng lên E-Office */}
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
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting || !eoConnected}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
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

      {/* Thanh bộ lọc & Phân nhóm văn bản đi từ E-Office */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700">Phân nhóm theo:</span>
            {(
              [
                { id: 'book', label: '📘 Sổ văn bản' },
                { id: 'type', label: '📑 Loại văn bản' },
                { id: 'status', label: '🏷️ Trạng thái' },
                { id: 'month', label: '📅 Tháng ký' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGroupBy(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  groupBy === opt.id
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedYear === null ? 'ALL' : String(selectedYear)}
              onChange={(e) =>
                handleYearChange(e.target.value === 'ALL' ? null : Number(e.target.value))
              }
              aria-label="Chọn năm văn bản đi"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
            >
              <option value={String(currentYear)}>Năm {currentYear}</option>
              <option value={String(currentYear - 1)}>Năm {currentYear - 1}</option>
              <option value="ALL">Tất cả các năm</option>
            </select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  { id: 'ALL', label: `Tất cả (${stats.total})` },
                  { id: 'DRAFT', label: `Nháp (${stats.drafts})` },
                  { id: 'PUBLISHED', label: `Đã lưu hành (${stats.published})` },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setDocStatusFilter(st.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                    docStatusFilter === st.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="🔍 Tìm nhanh theo số ký hiệu, trích yếu, người ký, tên sổ, tệp đính kèm..."
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Xóa lọc
            </button>
          )}
        </div>
      </div>

      {/* Danh sách văn bản đi trên E-Office được phân nhóm */}
      <div className="space-y-3">
        {!eoConnected && !eoChecking ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
            <div className="text-2xl" aria-hidden="true">
              🔒
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Cần kích hoạt phiên E-Office bằng Google để tải danh sách văn bản đi.
            </p>
            <p className="text-xs text-slate-500">
              Bấm nút <strong>Đăng nhập E-Office bằng Google (cecics@pnt.edu.vn)</strong> ở khung phía trên để xem toàn bộ văn bản đi đã tạo trên E-Office.
            </p>
          </div>
        ) : loadingDocs ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            ⏳ Đang tải danh sách văn bản đi trực tiếp từ E-Office PNT...
          </div>
        ) : docsError ? (
          <div className="bg-white rounded-xl border border-red-200 p-6 text-center text-sm text-red-600">
            ⚠️ {docsError}
          </div>
        ) : groupedDocs.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-1.5">
            <div className="text-2xl" aria-hidden="true">
              📭
            </div>
            <p className="text-sm font-medium text-slate-700">
              Không tìm thấy văn bản đi nào phù hợp bộ lọc hiện tại.
            </p>
            <p className="text-xs text-slate-500">
              Thử đổi Năm sang <strong>Tất cả các năm</strong> hoặc xóa từ khóa tìm kiếm.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
              <span>
                Hiển thị <strong>{filteredDocs.length}</strong> / {eoTotalCount} văn bản đi trên E-Office ·{' '}
                <strong>{groupedDocs.length}</strong> nhóm
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCollapsedGroups({})}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Mở tất cả nhóm
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const g of groupedDocs) next[g.key] = true;
                    setCollapsedGroups(next);
                  }}
                  className="text-slate-600 font-semibold hover:underline"
                >
                  Thu gọn tất cả
                </button>
              </div>
            </div>

            {groupedDocs.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.key]);
              return (
                <div
                  key={group.key}
                  className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    className="w-full px-4 py-3 bg-slate-50/90 hover:bg-slate-100/80 border-b border-slate-200/80 flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm" aria-hidden="true">
                        {group.icon}
                      </span>
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {group.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 shrink-0">
                        {group.docs.length} văn bản
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 shrink-0">
                      {isCollapsed ? '▸ Mở rộng' : '▾ Thu gọn'}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-slate-100">
                      {group.docs.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                        >
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {doc.isPublished ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 text-indigo-800 border-indigo-200">
                                  📢 Đã lưu hành
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-amber-50 text-amber-800 border-amber-200">
                                  📝 Bản Nháp
                                </span>
                              )}
                              {doc.soKyHieu && (
                                <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-900 border border-teal-200 text-xs font-bold">
                                  {doc.soKyHieu}
                                </span>
                              )}
                              <span className="text-xs text-slate-500">
                                📅 {formatVnDate(doc.ngayKy || doc.createdAt)}
                              </span>
                              {groupBy !== 'type' && doc.tenLoaiVanBan && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                                  {doc.tenLoaiVanBan}
                                </span>
                              )}
                              {groupBy !== 'book' && doc.tenSoVanBan && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px]">
                                  📘 {doc.tenSoVanBan}
                                </span>
                              )}
                            </div>

                            <div className="text-sm font-semibold text-slate-900 leading-snug">
                              {doc.trichYeu}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                              {doc.nguoiKy && <span>✍️ Người ký: {doc.nguoiKy}</span>}
                              {doc.donViSoan && <span>🏢 {doc.donViSoan}</span>}
                              {doc.noiNhan && <span>📬 Nơi nhận: {doc.noiNhan}</span>}
                            </div>

                            {doc.files.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {doc.files.map((f, idx) => (
                                  <span
                                    key={`${doc.id}-f-${idx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                                  >
                                    📎 {f.fileName}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {!doc.isPublished && (
                              <button
                                type="button"
                                onClick={() => void openPublishModal(doc)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                              >
                                <span>📢</span>
                                <span>Lưu hành</span>
                              </button>
                            )}
                            <a
                              href={doc.detailUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                            >
                              <span>🔗</span>
                              <span>{doc.isPublished ? 'Xem trên EO' : 'Mở Nháp EO'}</span>
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </>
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
                  {publishTarget.soKyHieu ? `Số ${publishTarget.soKyHieu} · ` : ''}
                  {publishTarget.trichYeu}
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
