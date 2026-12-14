'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CURRENT_RELEASE,
  getSeenVersionStorageKey,
  shouldShowReleaseNotes,
} from '@/core/release-notes';

export interface ReleaseNotesModalProps {
  userKey: string;
  canAccessAdmin?: boolean;
}

export function ReleaseNotesModal({
  userKey,
  canAccessAdmin = false,
}: ReleaseNotesModalProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const normalized = userKey.trim();
    if (!normalized) {
      setOpen(false);
      return;
    }

    let seenVersion: string | null = null;
    try {
      seenVersion = window.localStorage.getItem(getSeenVersionStorageKey(normalized));
    } catch {
      seenVersion = null;
    }

    setOpen(shouldShowReleaseNotes(normalized, seenVersion, CURRENT_RELEASE.version));
  }, [userKey]);

  const handleAcknowledge = useCallback(() => {
    const normalized = userKey.trim();
    if (normalized) {
      try {
        window.localStorage.setItem(
          getSeenVersionStorageKey(normalized),
          CURRENT_RELEASE.version
        );
      } catch {
        // Bỏ qua khi trình duyệt chặn localStorage (chế độ ẩn danh/quota)
      }
    }
    setOpen(false);
  }, [userKey]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        handleAcknowledge();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleAcknowledge]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleAcknowledge();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="release-notes-modal-title"
        className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-700 to-emerald-600 px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/20 font-semibold tracking-wide">
                ✨ Phiên bản mới v{CURRENT_RELEASE.version}
              </span>
              <span className="text-teal-100">Ngày {CURRENT_RELEASE.releasedAt}</span>
            </div>
            <h2
              id="release-notes-modal-title"
              className="text-base sm:text-lg font-bold leading-snug text-white"
            >
              {CURRENT_RELEASE.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleAcknowledge}
            aria-label="Đóng thông báo phiên bản mới"
            className="shrink-0 rounded-lg p-1.5 text-teal-100 hover:text-white hover:bg-white/15 transition-colors text-lg leading-none"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 py-4 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">{CURRENT_RELEASE.summary}</p>

          <ul className="space-y-2.5">
            {CURRENT_RELEASE.highlights.map((item) => {
              const canNavigate = Boolean(item.href && (!item.adminOnly || canAccessAdmin));
              return (
                <li
                  key={item.title}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-start gap-3"
                >
                  <span
                    aria-hidden="true"
                    className="shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 border border-teal-100 text-lg"
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                      {canNavigate && item.href ? (
                        <Link
                          href={item.href}
                          onClick={handleAcknowledge}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap"
                        >
                          Mở ngay →
                        </Link>
                      ) : null}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <span className="text-xs text-slate-500 text-center sm:text-left">
            Thông báo sẽ không hiển thị lại cho đến bản cập nhật tiếp theo.
          </span>
          <button
            type="button"
            onClick={handleAcknowledge}
            className="w-full sm:w-auto px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer"
          >
            Đã xem
          </button>
        </div>
      </div>
    </div>
  );
}
