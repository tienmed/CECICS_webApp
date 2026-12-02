'use client';

import React, { useState } from 'react';
import { formatVnDate } from '@/core/time';
import { useApp } from '@/components/AppProvider';
import { Badge, Modal } from '@/components/ui';
import type {
  IncomingScheduleEmailMeta,
  ScheduleDiffMatch,
  ScheduleDiffResult,
  ScheduleEmailSource,
} from '@/lib/email-schedule-sync';

interface EmailScheduleSyncModalProps {
  open: boolean;
  onClose: () => void;
}

type DiffTab = 'matched' | 'onlyInEmail' | 'onlyInSheets';

export function EmailScheduleSyncModal({ open, onClose }: EmailScheduleSyncModalProps) {
  const { refresh, notify } = useApp();

  const [source, setSource] = useState<ScheduleEmailSource>('both');
  const [daysBack, setDaysBack] = useState<number>(365);
  const [loadingList, setLoadingList] = useState(false);
  const [emails, setEmails] = useState<IncomingScheduleEmailMeta[]>([]);
  const [selectedUid, setSelectedUid] = useState<number | null>(null);

  const [scanning, setScanning] = useState(false);
  const [diff, setDiff] = useState<ScheduleDiffResult | null>(null);
  const [activeTab, setActiveTab] = useState<DiffTab>('matched');
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');

  async function handleFetchEmails() {
    setLoadingList(true);
    setErrorMsg('');
    setDiff(null);
    setAppliedIds({});
    try {
      const res = await fetch('/api/schedule/email-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list', source, daysBack, limit: 30 }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Không thể tải danh sách email.');
      }
      const list: IncomingScheduleEmailMeta[] = json.emails || [];
      setEmails(list);
      if (list.length > 0) {
        setSelectedUid(list[0].uid);
      } else {
        setSelectedUid(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi kết nối IMAP.');
    } finally {
      setLoadingList(false);
    }
  }

  async function handleScanEmail(uidToScan?: number) {
    const uid = uidToScan ?? selectedUid;
    if (!uid) return;
    setScanning(true);
    setErrorMsg('');
    setAppliedIds({});
    try {
      const res = await fetch('/api/schedule/email-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scan', uid, source }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Không thể bóc tách và đối soát email này.');
      }
      const result: ScheduleDiffResult = json.diff;
      setDiff(result);
      if (result.matched.length > 0) setActiveTab('matched');
      else if (result.onlyInEmail.length > 0) setActiveTab('onlyInEmail');
      else setActiveTab('onlyInSheets');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi bóc tách tệp đính kèm.');
    } finally {
      setScanning(false);
    }
  }

  async function handleUpdateMatched(m: ScheduleDiffMatch) {
    const key = `upd-${m.session.session_id}`;
    setApplyingId(key);
    try {
      const res = await fetch('/api/schedule/email-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          operations: [
            {
              op: 'update_session',
              session_id: m.session.session_id,
              gio_bd: m.emailItem.gio_bd || undefined,
              gio_kt: m.emailItem.gio_kt || undefined,
              room_id: m.suggestedRoomId || undefined,
              room_name: m.emailItem.phong || undefined,
              campus_id: m.suggestedCampusId || m.session.campus_id,
              create_room_if_missing: true,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.results?.[0]?.error || json.error || 'Cập nhật thất bại.');
      }
      setAppliedIds((prev) => ({ ...prev, [key]: true }));
      notify('success', `Đã đồng bộ giờ/phòng cho buổi ${m.session.session_id}.`);
      await refresh(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Lỗi cập nhật buổi giảng.');
    } finally {
      setApplyingId(null);
    }
  }

  async function handleImportEmailItem(item: ScheduleDiffResult['onlyInEmail'][number]) {
    const key = `imp-${item.id}`;
    if (!item.ngay || !item.gio_bd || !item.gio_kt) {
      notify('error', 'Dòng lịch thiếu ngày hoặc khung giờ chuẩn (HH:mm), không thể nhập tự động.');
      return;
    }
    setApplyingId(key);
    try {
      const noteParts = [
        item.giang_vien ? `GV/BM: ${item.giang_vien}` : '',
        item.ktv ? `KTV: ${item.ktv}` : '',
        item.chuan_bi ? `Chuẩn bị: ${item.chuan_bi}` : '',
        `Nguồn email: ${item.sourceFile}`,
      ].filter(Boolean);

      const res = await fetch('/api/schedule/email-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          operations: [
            {
              op: 'import_session',
              loai: 'Giảng dạy',
              he: (['ĐH', 'SĐH', 'CME', 'Hành chính'].includes(item.suggestedProgram)
                ? item.suggestedProgram
                : 'ĐH') as 'ĐH' | 'SĐH' | 'CME' | 'Hành chính',
              hoc_phan: item.noi_dung || item.nhom_lop || 'Thực hành mô phỏng',
              bai_giang: item.noi_dung || 'Thực hành mô phỏng',
              lop: item.nhom_lop || 'Lớp theo email',
              ngay: item.ngay,
              gio_bd: item.gio_bd,
              gio_kt: item.gio_kt,
              campus_id: item.suggestedCampusId || 'HH',
              giang_vien_id: item.suggestedLecturerId || 'U-CECICS-ALL',
              room_id: item.suggestedRoomId || undefined,
              room_name: item.phong || undefined,
              ghi_chu: noteParts.join(' · '),
              create_room_if_missing: true,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.results?.[0]?.error || json.error || 'Nhập lịch thất bại.');
      }
      setAppliedIds((prev) => ({ ...prev, [key]: true }));
      notify('success', `Đã nhập buổi mới (${formatVnDate(item.ngay)} ${item.gio_bd}–${item.gio_kt}) vào lịch CECICS.`);
      await refresh(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Lỗi nhập buổi giảng.');
    } finally {
      setApplyingId(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="📥 Quét & Đối soát Email Lịch giảng / Phân phòng / Giảng đường"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Chú thích quy tắc */}
        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900">
          Hệ thống chỉ quét <strong>email gửi ĐẾN</strong> từ Phòng QLĐT, Phòng SĐH, các Khoa và Bộ môn (đính kèm{' '}
          <strong>Excel</strong> hoặc <strong>PDF</strong>). Tự động <strong>loại trừ</strong> các email lịch tuần do
          chính <code className="font-mono">cecics@pnt.edu.vn</code> gửi đi.
        </div>

        {/* Bộ lọc & nút quét */}
        <div className="flex flex-wrap items-end gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nguồn tệp đính kèm</label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as ScheduleEmailSource)}
              className="text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
            >
              <option value="both">Cả 2 (Excel + PDF Giảng đường)</option>
              <option value="excel">Chỉ tệp Excel (.xlsx / .xls)</option>
              <option value="pdf">Chỉ tệp PDF (P.QLĐT / Bộ môn)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Khoảng thời gian</label>
            <select
              value={daysBack}
              onChange={(e) => setDaysBack(Number(e.target.value))}
              className="text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
            >
              <option value={30}>30 ngày gần đây</option>
              <option value={90}>90 ngày gần đây</option>
              <option value={180}>6 tháng gần đây</option>
              <option value={365}>1 năm gần đây</option>
              <option value={900}>2.5 năm (gồm lịch P.QLĐT cũ)</option>
            </select>
          </div>

          <button
            type="button"
            disabled={loadingList}
            onClick={handleFetchEmails}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {loadingList ? 'Đang quét hộp thư...' : '🔍 Quét hộp thư đến'}
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* Danh sách email tìm thấy */}
        {emails.length > 0 && (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Chọn email cần bóc tách & đối soát ({emails.length} email tìm thấy)
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                value={selectedUid ?? ''}
                onChange={(e) => setSelectedUid(Number(e.target.value))}
                className="flex-1 min-w-[260px] text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                {emails.map((em) => (
                  <option key={em.uid} value={em.uid}>
                    [{em.sourceType.toUpperCase()}] {em.isoDate ? formatVnDate(em.isoDate.slice(0, 10)) : em.date.slice(0, 16)} —{' '}
                    {em.subject.slice(0, 75)} ({em.excelFiles.length} Excel, {em.pdfFiles.length} PDF)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={scanning || !selectedUid}
                onClick={() => handleScanEmail()}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
              >
                {scanning ? 'Đang bóc tách...' : '⚡ Bóc tách & Đối soát'}
              </button>
            </div>
          </div>
        )}

        {/* Kết quả Smart Diff */}
        {diff && (
          <div className="space-y-4 border-t border-slate-200 pt-4">
            {/* Thông tin file đã quét */}
            <div className="text-xs text-slate-600 space-y-1">
              <div className="font-semibold text-slate-800">
                Email: {diff.email.subject}{' '}
                {diff.dateRange && (
                  <span className="font-normal text-slate-500">
                    ({formatVnDate(diff.dateRange.minDate)} – {formatVnDate(diff.dateRange.maxDate)})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {diff.scannedFiles.map((f) => (
                  <span
                    key={f.filename}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs ${
                      f.isScanPdf
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : f.extractedCount > 0
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                    title={f.warning || ''}
                  >
                    <span>{f.fileType === 'excel' ? '📊' : '📄'}</span>
                    <span className="max-w-[220px] truncate">{f.filename}</span>
                    <strong>({f.extractedCount} dòng)</strong>
                    {f.isScanPdf && <span>⚠️ Scan</span>}
                  </span>
                ))}
              </div>
            </div>

            {/* 3 Tab Smart Diff */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
              <button
                type="button"
                onClick={() => setActiveTab('matched')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'matched'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                ✅ Khớp & Lệch giờ/phòng ({diff.matched.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('onlyInEmail')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'onlyInEmail'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                ➕ Mới từ Email ({diff.onlyInEmail.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('onlyInSheets')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'onlyInSheets'
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                📌 Chỉ có trên WebApp ({diff.onlyInSheets.length})
              </button>
            </div>

            {/* Nội dung Tab 1: Matched */}
            {activeTab === 'matched' && (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {diff.matched.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Không có buổi nào trùng khớp với lịch hiện tại.</p>
                ) : (
                  diff.matched.map((m) => {
                    const key = `upd-${m.session.session_id}`;
                    const done = appliedIds[key];
                    const hasDiff = m.timeDiff || m.roomDiff;
                    return (
                      <div
                        key={key}
                        className="rounded-lg border border-slate-200 p-3 flex flex-wrap items-start justify-between gap-3 bg-white"
                      >
                        <div className="space-y-1 text-xs flex-1 min-w-[260px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="emerald">Khớp ({m.score})</Badge>
                            <span className="font-bold text-slate-800">
                              {formatVnDate(m.session.ngay)} · {m.emailItem.gio_bd}–{m.emailItem.gio_kt}
                            </span>
                            <span className="text-slate-500 font-mono">{m.session.session_id}</span>
                          </div>
                          <div className="text-slate-800 font-medium">
                            {m.session.bai_giang || m.session.hoc_phan} — <span className="text-slate-600">{m.session.lop}</span>
                          </div>
                          <div className="text-slate-600">GV: {m.lecturerName} · Phòng hiện tại: {m.roomName || '(trống)'}</div>
                          {hasDiff && (
                            <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">
                              ⚠️ {m.diffReasons.join(' | ')}
                            </div>
                          )}
                        </div>
                        {hasDiff && (
                          <button
                            type="button"
                            disabled={done || applyingId === key}
                            onClick={() => handleUpdateMatched(m)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              done
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50'
                            }`}
                          >
                            {done ? '✓ Đã cập nhật' : applyingId === key ? 'Đang lưu...' : 'Đồng bộ giờ/phòng'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Nội dung Tab 2: Only in Email */}
            {activeTab === 'onlyInEmail' && (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {diff.onlyInEmail.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Không có buổi mới phát sinh từ tệp email.</p>
                ) : (
                  diff.onlyInEmail.map((item) => {
                    const key = `imp-${item.id}`;
                    const done = appliedIds[key];
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-200 p-3 flex flex-wrap items-start justify-between gap-3 bg-white"
                      >
                        <div className="space-y-1 text-xs flex-1 min-w-[260px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="blue">{item.sourceType.toUpperCase()}</Badge>
                            <span className="font-bold text-slate-800">
                              {item.ngay ? formatVnDate(item.ngay) : '(chưa rõ ngày)'} · {item.gio_bd || '?'}–{item.gio_kt || '?'}
                            </span>
                            {item.nhom_lop && <span className="text-slate-600 font-semibold">Lớp: {item.nhom_lop}</span>}
                          </div>
                          <div className="text-slate-800 font-medium">{item.noi_dung || '(Chưa rõ nội dung)'}</div>
                          <div className="text-slate-600">
                            Phòng/GĐ: <strong>{item.phong || '(chưa ghi)'}</strong>
                            {item.giang_vien ? ` · GV/BM: ${item.giang_vien}` : ''}
                            {item.ktv ? ` · KTV: ${item.ktv}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={done || applyingId === key || !item.ngay || !item.gio_bd}
                          onClick={() => handleImportEmailItem(item)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                            done
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50'
                          }`}
                        >
                          {done ? '✓ Đã nhập' : applyingId === key ? 'Đang nhập...' : '+ Nhập vào lịch'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Nội dung Tab 3: Only in Sheets */}
            {activeTab === 'onlyInSheets' && (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {diff.onlyInSheets.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4 text-center">
                    Tất cả buổi trên WebApp trong khoảng ngày này đều đã có trong email.
                  </p>
                ) : (
                  diff.onlyInSheets.map(({ session, lecturerName, roomName }) => (
                    <div
                      key={session.session_id}
                      className="rounded-lg border border-slate-200 p-3 text-xs bg-slate-50 space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="amber">{session.loai}</Badge>
                        <span className="font-bold text-slate-800">
                          {formatVnDate(session.ngay)} · {session.gio_bd}–{session.gio_kt}
                        </span>
                        <span className="font-mono text-slate-500">{session.session_id}</span>
                      </div>
                      <div className="text-slate-800 font-medium">
                        {session.bai_giang || session.hoc_phan} — <span className="text-slate-600">{session.lop}</span>
                      </div>
                      <div className="text-slate-600">
                        GV: {lecturerName} · Phòng: {roomName || '(chưa gán)'}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
