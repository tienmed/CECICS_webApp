import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getSnapshot, runAction } from '@/lib/repository';
import { computeDashboardMetrics } from '@/core/analytics';
import { buildHoursReportContext } from '@/core/hours-report';
import type { PeriodKind } from '@/core/time';
import { generateExcelReportBuffer } from '@/lib/excel-export';
import { sendDepartmentReportEmail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const authRes = await requireAuth({
    permission: 'send_department_reports',
    unauthorizedMessage: 'Chưa đăng nhập.',
    forbiddenMessage: 'Chỉ Quản trị viên hoặc Điều phối viên CECICS mới có quyền gửi báo cáo hàng loạt.',
  });
  if (!authRes.ok) return authRes.response;
  const { user } = authRes;

  try {
    const body = await request.json();
    const departmentIds: string[] = body.department_ids || [];
    const periodKind = (body.periodKind || 'month') as PeriodKind;
    const year = Number(body.year || new Date().getFullYear());
    const periodIndex = Number(body.periodIndex || new Date().getMonth() + 1);
    const campus = body.campus || 'ALL';

    if (!departmentIds.length) {
      return NextResponse.json(
        { ok: false, error: 'Vui lòng chọn ít nhất một Bộ môn để gửi báo cáo.' },
        { status: 400 }
      );
    }

    const db = await getSnapshot();
    const now = new Date();
    const metrics = computeDashboardMetrics(db, {
      periodKind,
      year,
      periodIndex,
      campusId: campus,
      now,
    });

    const hostHeader = request.headers.get('host') || 'localhost:3000';
    const protocol = request.headers.get('x-forwarded-proto') || 'http';
    const baseUrl = `${protocol}://${hostHeader}`;
    const webReviewUrl = `${baseUrl}/thong-ke-gio?kind=${periodKind}&year=${year}&index=${periodIndex}&campus=${campus}`;

    const results: { department_id: string; department_name: string; email: string; success: boolean; error?: string }[] = [];
    let sentCount = 0;

    for (const deptId of departmentIds) {
      const reportCtx = buildHoursReportContext(db, {
        periodKind,
        year,
        periodIndex,
        campusId: campus,
        departmentId: deptId,
        now,
        precomputedMetrics: metrics,
      });

      const excelBuffer = await generateExcelReportBuffer({
        metrics: reportCtx.metrics,
        campusName: reportCtx.campusName,
        departmentName: reportCtx.departmentName,
        departmentId: reportCtx.departmentId,
        layer1Lock: reportCtx.layer1Lock,
        layer2Lock: reportCtx.layer2Lock,
      });

      const filename = `CECICS_BaoCao_${deptId}_${periodKind}_${year}_${periodIndex}.xlsx`;

      const sendResult = await sendDepartmentReportEmail({
        to: reportCtx.recipientEmail,
        departmentName: reportCtx.departmentName,
        periodLabel: reportCtx.metrics.period.label,
        excelBuffer,
        filename,
        webReviewUrl: `${webReviewUrl}&departmentId=${deptId}`,
      });

      if (sendResult.ok) {
        sentCount++;
        const lockId = `vl_${reportCtx.periodKey}_${deptId}`;
        try {
          await runAction(
            'updateVerificationLock',
            {
              lock_id: lockId,
              period_key: reportCtx.periodKey,
              entity_type: 'BO_MON',
              entity_id: deptId,
              email_sent_at: new Date().toISOString(),
            },
            user.email
          );
        } catch {
          // Ignored
        }

        results.push({
          department_id: deptId,
          department_name: reportCtx.departmentName,
          email: reportCtx.recipientEmail,
          success: true,
        });
      } else {
        results.push({
          department_id: deptId,
          department_name: reportCtx.departmentName,
          email: reportCtx.recipientEmail,
          success: false,
          error: sendResult.error,
        });
      }
    }

    return NextResponse.json({
      ok: true,
      sentCount,
      totalRequested: departmentIds.length,
      results,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
