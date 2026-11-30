import { NextResponse } from 'next/server';
import { getCurrentUser, isDemoModeEnabled } from '@/lib/auth';
import { getSnapshot } from '@/lib/repository';
import { todayVnYmd, getMondayOfWeek, addDaysYmd } from '@/core/time';
import {
  extractWeeklyScheduleItems,
  generateWeeklySchedulePrintHtml,
  getAcademicWeekNumber,
  getNextWeekRange,
  getWeekRangeByNumber,
} from '@/lib/weekly-schedule-print';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const db = await getSnapshot();
  let user = await getCurrentUser();
  if (!user && isDemoModeEnabled()) user = db.Users[0] || null;
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Vui lòng đăng nhập để xuất bản lịch tuần.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const weekParam = url.searchParams.get('week');
  const dateParam = url.searchParams.get('date');
  const target = url.searchParams.get('target');
  const download = url.searchParams.get('download') === 'true';
  const print = url.searchParams.get('print') === 'true';

  // Xác định tuần
  let weekNumber: number;
  let mondayYmd: string;
  let sundayYmd: string;
  if (weekParam && /^\d+$/.test(weekParam)) {
    ({ weekNumber, mondayYmd, sundayYmd } = getWeekRangeByNumber(Number(weekParam)));
  } else if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    mondayYmd = getMondayOfWeek(dateParam);
    sundayYmd = addDaysYmd(mondayYmd, 6);
    weekNumber = getAcademicWeekNumber(mondayYmd);
  } else if (target === 'next') {
    ({ weekNumber, mondayYmd, sundayYmd } = getNextWeekRange());
  } else {
    mondayYmd = getMondayOfWeek(todayVnYmd());
    sundayYmd = addDaysYmd(mondayYmd, 6);
    weekNumber = getAcademicWeekNumber(mondayYmd);
  }

  // Phục vụ file PDF tĩnh nếu có và yêu cầu tải về
  if (download) {
    const schedulesDir = path.join(process.cwd(), 'public', 'schedules');
    if (fs.existsSync(schedulesDir)) {
      const pdfFile = fs
        .readdirSync(schedulesDir)
        .find((f) => f.startsWith(`Lich_Tuan_${weekNumber}_`) && f.endsWith('.pdf'));
      if (pdfFile) {
        const headers = new Headers({
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${pdfFile}"`,
        });
        return new Response(fs.readFileSync(path.join(schedulesDir, pdfFile)), { status: 200, headers });
      }
    }
  }

  // Sinh HTML bản in động từ dữ liệu thực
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
