import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getSnapshot } from '@/lib/repository';
import { sendNotificationEmail } from '@/lib/mailer';
import { resolveAppBaseUrl } from '@/lib/action-effects';
import { buildWeeklyScheduleEmailHtml, type WeeklyScheduleItem } from '@/lib/weekly-schedule-email';
import {
  extractWeeklyScheduleItems,
  resolveWeeklyScheduleRange,
} from '@/lib/weekly-schedule-print';
import { findStaticWeeklySchedulePdf } from '@/lib/weekly-schedule-archive';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const db = await getSnapshot();
  const authRes = await requireAuth({
    allowDemoFallback: true,
    snapshot: db,
    unauthorizedMessage: 'Vui lòng đăng nhập để gửi email lịch tuần.',
  });
  if (!authRes.ok) return authRes.response;
  const { user } = authRes;

  try {
    const body = await request.json().catch(() => ({}));
    const range = resolveWeeklyScheduleRange({
      week: body.weekNumber,
      date: body.date,
      target: body.target,
    });
    const startDate = String(body.startDate || range.startDate);
    const endDate = String(body.endDate || range.endDate);
    const recipientEmail = String(body.to || user.email || 'cecics@pnt.edu.vn');

    const providedItems: WeeklyScheduleItem[] = Array.isArray(body.items) ? body.items : [];
    const finalItems =
      providedItems.length > 0
        ? providedItems
        : extractWeeklyScheduleItems(db, range.mondayYmd, range.sundayYmd);

    const host = resolveAppBaseUrl();
    const pdfPrintUrl = `${host}/api/export-weekly-schedule-pdf?week=${range.weekNumber}&print=true`;
    const pdfDownloadUrl = `${host}/api/export-weekly-schedule-pdf?week=${range.weekNumber}&download=true`;

    const htmlBody = buildWeeklyScheduleEmailHtml({
      weekNumber: range.weekNumber,
      startDate,
      endDate,
      items: finalItems,
      preparedBy: String(body.preparedBy || user.ho_ten || 'Phạm Nguyễn Tường Vân'),
      leaderBy: String(body.leaderBy || 'TS.BS. Nguyễn Ngọc Phương Thư'),
      pdfPrintUrl,
      pdfDownloadUrl,
      webAppUrl: host,
    });

    const staticPdf = findStaticWeeklySchedulePdf(range.weekNumber);
    const attachments = staticPdf
      ? [{ filename: staticPdf.filename, content: staticPdf.content, contentType: 'application/pdf' }]
      : [];

    const subject = `Lịch Hoạt Động Tuần ${range.weekNumber} (${startDate} - ${endDate}) - Bản Ký Lưu Trữ`;

    const sendRes = await sendNotificationEmail({
      to: recipientEmail,
      subject,
      htmlBody,
      attachments,
    });

    return NextResponse.json({
      ok: sendRes.ok,
      messageId: sendRes.messageId,
      error: sendRes.error,
      movedToTrash: sendRes.movedToTrash,
      itemCount: finalItems.length,
      previewHtml: htmlBody,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Lỗi xử lý gửi email.' },
      { status: 500 }
    );
  }
}
