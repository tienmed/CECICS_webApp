import { NextResponse } from 'next/server';
import { buildHoursReportContext } from '@/core/hours-report';
import type { PeriodKind } from '@/core/time';
import { requireAuth } from '@/lib/auth';
import { generateExcelReportBuffer } from '@/lib/excel-export';
import { getSnapshot } from '@/lib/repository';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const authRes = await requireAuth({ unauthorizedMessage: 'Vui lòng đăng nhập để xuất báo cáo.' });
  if (!authRes.ok) return authRes.response;

  const url = new URL(request.url);
  const kind = (url.searchParams.get('kind') || 'month') as PeriodKind;
  const now = new Date();
  const year = Number(url.searchParams.get('year') || now.getFullYear());
  const index = Number(url.searchParams.get('index') || now.getMonth() + 1);
  const campus = url.searchParams.get('campus') || 'ALL';
  const departmentId = url.searchParams.get('departmentId') || 'CECICS';

  const db = await getSnapshot();
  const reportCtx = buildHoursReportContext(db, {
    periodKind: kind,
    year,
    periodIndex: index,
    campusId: campus,
    departmentId,
    now,
  });

  const excelBuffer = await generateExcelReportBuffer({
    metrics: reportCtx.metrics,
    campusName: reportCtx.campusName,
    departmentName: reportCtx.departmentName,
    departmentId: reportCtx.departmentId,
    layer1Lock: reportCtx.layer1Lock,
    layer2Lock: reportCtx.layer2Lock,
  });

  const deptSuffix = departmentId && departmentId !== 'ALL' ? `_${departmentId}` : '';
  const filename = `CECICS_BaoCao_ThongKe_${kind}_${year}_${index}_${campus}${deptSuffix}.xlsx`;

  return new NextResponse(new Uint8Array(excelBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
