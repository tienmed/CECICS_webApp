import type { ActionName, ActionResult } from '@/core/mutations';
import type { DatabaseSnapshot, SwapRequestRecord } from '@/core/types';
import { formatVnDate } from '@/core/time';
import { invokeGasAction } from './gas-client';
import { buildSwapRequestEmailHtml, buildSwapResponseEmailHtml, sendNotificationEmail } from './mailer';

/**
 * Injectable side-effect adapter seam for post-mutation delivery
 * (Google Calendar sync via GAS + notification emails via cecics@pnt.edu.vn SMTP).
 */
export interface ActionEffectAdapter {
  syncCalendarSessions(sessionIds: string[]): Promise<unknown>;
  sendEmail(params: {
    to: string;
    subject: string;
    htmlBody: string;
    keepInSent?: boolean;
  }): Promise<unknown>;
}

export function createDefaultActionEffectAdapter(): ActionEffectAdapter {
  return {
    async syncCalendarSessions(sessionIds: string[]) {
      if (!process.env.GAS_WEBAPP_URL || !process.env.GAS_HMAC_SECRET || sessionIds.length === 0) {
        return;
      }
      await invokeGasAction('syncCalendarSessions' as ActionName, { sessionIds }, 'cecics@pnt.edu.vn');
    },
    async sendEmail(params) {
      await sendNotificationEmail(params);
    },
  };
}

export function resolveAppBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

/**
 * Dispatches post-mutation side effects through the ActionEffectAdapter seam.
 * Safe to invoke in both production (default adapter) and tests (in-memory spy adapter).
 */
export async function dispatchLocalActionEffects(
  action: ActionName,
  result: ActionResult,
  db: DatabaseSnapshot,
  adapter: ActionEffectAdapter = createDefaultActionEffectAdapter(),
  baseUrl: string = resolveAppBaseUrl()
): Promise<void> {
  // 1. Đồng bộ Google Calendar chính thức của CECICS (cecics@pnt.edu.vn, sendInvites: false)
  if (result.effects?.calendarSync && result.effects.calendarSync.length > 0) {
    const sessionIds = Array.from(new Set(result.effects.calendarSync.map((item) => item.session.session_id)));
    if (sessionIds.length > 0) {
      adapter
        .syncCalendarSessions(sessionIds)
        .catch((err) => console.error('[CalendarSync direct GAS error]:', err));
    }
  }

  const reviewUrl = `${baseUrl}/doi-lich`;

  // 2. Gửi email thông báo khi tạo yêu cầu hoán đổi lịch
  if (action === 'createSwapRequest') {
    const swap = result.data as SwapRequestRecord;
    const requester = db.Users.find((u) => u.user_id === swap.tu_gv);
    const recipient = db.Users.find((u) => u.user_id === swap.den_gv);
    const sessionA = db.Sessions.find((s) => s.session_id === swap.session_id);
    const sessionB = swap.target_session_id
      ? db.Sessions.find((s) => s.session_id === swap.target_session_id)
      : undefined;

    if (recipient?.email && sessionA) {
      const html = buildSwapRequestEmailHtml({
        requesterName: requester?.ho_ten || swap.tu_gv,
        receiverName: recipient.ho_ten,
        sessionA: {
          ngay: formatVnDate(sessionA.ngay),
          gio: `${sessionA.gio_bd}–${sessionA.gio_kt}`,
          hoc_phan: sessionA.hoc_phan,
          bai_giang: sessionA.bai_giang,
        },
        sessionB: sessionB
          ? {
              ngay: formatVnDate(sessionB.ngay),
              gio: `${sessionB.gio_bd}–${sessionB.gio_kt}`,
              hoc_phan: sessionB.hoc_phan,
              bai_giang: sessionB.bai_giang,
            }
          : { ngay: 'N/A', gio: 'N/A', hoc_phan: 'Dạy thay', bai_giang: 'Không đổi đối ứng' },
        message: swap.loi_nhan,
        reviewUrl,
      });

      adapter
        .sendEmail({
          to: recipient.email,
          subject: `[AppCECICS] Yêu cầu hoán đổi lịch giảng từ ${requester?.ho_ten || 'Đồng nghiệp'} (${swap.swap_id})`,
          htmlBody: html,
          keepInSent: false,
        })
        .catch((err) => console.error('[Swap Email error]:', err));
    }
  }

  // 3. Gửi email thông báo khi phản hồi yêu cầu hoán đổi lịch
  if (action === 'respondSwapRequest') {
    const swap = result.data as SwapRequestRecord;
    const requester = db.Users.find((u) => u.user_id === swap.tu_gv);
    const responder = db.Users.find((u) => u.user_id === swap.den_gv);
    const sessionA = db.Sessions.find((s) => s.session_id === swap.session_id);
    const sessionB = swap.target_session_id
      ? db.Sessions.find((s) => s.session_id === swap.target_session_id)
      : undefined;

    if (requester?.email && sessionA && (swap.trang_thai === 'Đồng ý' || swap.trang_thai === 'Từ chối')) {
      const html = buildSwapResponseEmailHtml({
        requesterName: requester.ho_ten,
        responderName: responder?.ho_ten || swap.den_gv,
        sessionA: {
          ngay: formatVnDate(sessionA.ngay),
          gio: `${sessionA.gio_bd}–${sessionA.gio_kt}`,
          hoc_phan: sessionA.hoc_phan,
          bai_giang: sessionA.bai_giang,
        },
        sessionB: sessionB
          ? {
              ngay: formatVnDate(sessionB.ngay),
              gio: `${sessionB.gio_bd}–${sessionB.gio_kt}`,
              hoc_phan: sessionB.hoc_phan,
              bai_giang: sessionB.bai_giang,
            }
          : { ngay: '', gio: '', hoc_phan: '', bai_giang: '' },
        decision: swap.trang_thai as 'Đồng ý' | 'Từ chối',
        rejectionReason: swap.ly_do_tu_choi,
        reviewUrl,
      });

      adapter
        .sendEmail({
          to: requester.email,
          subject: `[AppCECICS] ${responder?.ho_ten || 'Đồng nghiệp'} đã ${swap.trang_thai.toLowerCase()} yêu cầu hoán đổi lịch (${swap.swap_id})`,
          htmlBody: html,
          keepInSent: false,
        })
        .catch((err) => console.error('[Swap Response Email error]:', err));
    }
  }
}
