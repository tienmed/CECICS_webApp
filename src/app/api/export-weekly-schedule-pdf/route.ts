import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getSnapshot } from '@/lib/repository';
import {
  extractWeeklyScheduleItems,
  generateWeeklySchedulePrintHtml,
  resolveWeeklyScheduleRange,
} from '@/lib/weekly-schedule-print';
import { findStaticWeeklySchedulePdf } from '@/lib/weekly-schedule-archive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const db = await getSnapshot();
  const authRes = await requireAuth({
    allowDemoFallback: true,
    snapshot: db,
    unauthorizedMessage: 'Vui lòng đăng nhập để xuất bản lịch tuần.',
  });
  if (!authRes.ok) return authRes.response;
  const { user } = authRes;

  const url = new URL(request.url);
  const download = url.searchParams.get('download') === 'true';
  const print = url.searchParams.get('print') === 'true';
  const { weekNumber, mondayYmd, sundayYmd } = resolveWeeklyScheduleRange({
    week: url.searchParams.get('week'),
    date: url.searchParams.get('date'),
    target: url.searchParams.get('target'),
  });

  if (download) {
    const staticPdf = findStaticWeeklySchedulePdf(weekNumber);
    if (staticPdf) {
      const headers = new Headers({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${staticPdf.filename}"`,
      });
      return new Response(new Uint8Array(staticPdf.content), { status: 200, headers });
    }
  }

  const items = extractWeeklyScheduleItems(db, mondayYmd, sundayYmd);
  const html = generateWeeklySchedulePrintHtml({
    weekNumber,
    mondayYmd,
    sundayYmd,
    items,
    print,
    preparedBy: user.ho_ten || '',
  });
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
