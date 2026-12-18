'use client';

import React, { useMemo, useState } from 'react';
import { CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS } from '@/core/cecics-staff';
import { normalizeAttendeeEmails } from '@/core/schema';
import type { UserRecord } from '@/core/types';

interface SessionAttendeesPickerProps {
  users: UserRecord[];
  value: string[];
  onChange: (emails: string[]) => void;
  loai: string;
  primaryLecturerId: string;
}

const OFFICIAL_STAFF_SET = new Set(CECICS_OFFICIAL_STAFF_PRIMARY_EMAILS.map((e) => e.toLowerCase()));

export function SessionAttendeesPicker({
  users,
  value,
  onChange,
  loai,
  primaryLecturerId,
}: SessionAttendeesPickerProps) {
  const [query, setQuery] = useState('');
  const [inputError, setInputError] = useState('');

  const isAllCecicsMeeting = loai === 'Họp' || primaryLecturerId === 'U-CECICS-ALL';

  const selectedSet = useMemo(
    () => new Set(value.map((e) => e.trim().toLowerCase())),
    [value]
  );

  const emailToUser = useMemo(() => {
    const map = new Map<string, UserRecord>();
    for (const u of users) {
      const em = String(u.email || '').trim().toLowerCase();
      if (em && !map.has(em)) map.set(em, u);
    }
    return map;
  }, [users]);

  const primaryUserEmail = useMemo(() => {
    if (!primaryLecturerId || primaryLecturerId === 'U-CECICS-ALL') return '';
    const u = users.find((x) => x.user_id === primaryLecturerId);
    return String(u?.email || '').trim().toLowerCase();
  }, [users, primaryLecturerId]);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    const list: { user: UserRecord; email: string; inDefault: boolean }[] = [];

    for (const u of users) {
      if (!u.kich_hoat || u.user_id === 'U-CECICS-ALL') continue;
      const email = String(u.email || '').trim().toLowerCase();
      if (!email || email === 'cecics@pnt.edu.vn' || seen.has(email)) continue;
      seen.add(email);

      const inDefault = isAllCecicsMeeting
        ? OFFICIAL_STAFF_SET.has(email)
        : email === primaryUserEmail;

      if (q) {
        const hay = `${u.ho_ten} ${email} ${u.don_vi || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      list.push({ user: u, email, inDefault });
    }

    // Ưu tiên đưa người đã chọn và người chưa có trong mặc định lên đầu danh sách
    list.sort((a, b) => {
      const aSel = selectedSet.has(a.email) ? 0 : 1;
      const bSel = selectedSet.has(b.email) ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      if (a.inDefault !== b.inDefault) return a.inDefault ? 1 : -1;
      return a.user.ho_ten.localeCompare(b.user.ho_ten, 'vi');
    });

    return list;
  }, [users, query, isAllCecicsMeeting, primaryUserEmail, selectedSet]);

  function toggleEmail(email: string) {
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    if (selectedSet.has(clean)) {
      onChange(value.filter((e) => e.trim().toLowerCase() !== clean));
    } else {
      onChange(normalizeAttendeeEmails([...value, clean]));
    }
  }

  function addFromInput() {
    const raw = query.trim();
    if (!raw) return;
    const parsed = normalizeAttendeeEmails(raw);
    if (parsed.length === 0) {
      setInputError('Chưa có email hợp lệ (VD: ten@pnt.edu.vn, khach@gmail.com).');
      return;
    }
    setInputError('');
    onChange(normalizeAttendeeEmails([...value, ...parsed]));
    setQuery('');
  }

  const hasValidEmailInQuery = useMemo(
    () => normalizeAttendeeEmails(query).length > 0,
    [query]
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">
          Thành viên tham dự thêm (Attendees Google Calendar)
          {value.length > 0 && (
            <span className="ml-1.5 inline-flex items-center rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-800">
              +{value.length}
            </span>
          )}
        </label>
        {value.length > 1 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-[11px] font-medium text-slate-500 hover:text-red-600"
          >
            Xóa tất cả
          </button>
        )}
      </div>

      <p className="text-[11px] text-slate-500 leading-snug">
        {isAllCecicsMeeting
          ? 'Mặc định đã mời 18 nhân sự chính thức CECICS. Chọn hoặc nhập thêm email khách mời / thành viên bổ sung.'
          : 'Mặc định đã mời Giảng viên / Người chủ trì chính. Chọn hoặc nhập thêm đồng giảng, giám thị hoặc khách mời.'}
      </p>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((email) => {
            const matched = emailToUser.get(email.toLowerCase());
            return (
              <span
                key={email}
                className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2.5 py-0.5 text-xs text-slate-800 shadow-2xs"
              >
                <span className="font-medium">{matched ? matched.ho_ten : email}</span>
                {matched && <span className="text-[11px] text-slate-500">({email})</span>}
                {matched?.la_nguoi_ngoai && (
                  <span className="rounded bg-amber-100 px-1 py-0.2 text-[10px] font-semibold text-amber-800">
                    Ngoài CECICS
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Xóa ${email}`}
                  onClick={() => toggleEmail(email)}
                  className="ml-0.5 rounded-full px-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (inputError) setInputError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addFromInput();
            }
          }}
          placeholder="Tìm theo tên/email hoặc nhập nhiều email (ngăn cách dấu phẩy)..."
          className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800"
        />
        <button
          type="button"
          onClick={addFromInput}
          disabled={!hasValidEmailInQuery}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-teal-600 text-teal-700 bg-white hover:bg-teal-50 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          + Thêm email
        </button>
      </div>

      {inputError && <p className="text-[11px] text-red-600">{inputError}</p>}

      <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {candidates.length === 0 ? (
          <div className="px-3 py-2 text-xs text-slate-400">
            Không tìm thấy nhân sự khớp từ khóa. Nhập email hợp lệ rồi bấm &quot;+ Thêm email&quot;.
          </div>
        ) : (
          candidates.map(({ user: u, email, inDefault }) => {
            const checked = selectedSet.has(email);
            return (
              <label
                key={u.user_id}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50 ${
                  checked ? 'bg-teal-50/60' : ''
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEmail(email)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-500"
                  />
                  <span className="truncate font-medium text-slate-800">{u.ho_ten}</span>
                  <span className="truncate text-[11px] text-slate-500">{email}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {inDefault && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      Mặc định
                    </span>
                  )}
                  {u.la_nguoi_ngoai && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      Ngoài CECICS
                    </span>
                  )}
                </span>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
