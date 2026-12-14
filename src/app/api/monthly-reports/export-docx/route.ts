import { NextResponse } from 'next/server';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  getDefaultDocxMeta,
  isValidMonthKey,
  type MonthlyAdminReportRecord,
  type MonthlyReportTemplateMode,
} from '@/core/monthly-report-types';
import { canAccessAdminEoffice } from '@/core/permissions';
import { getCurrentUser } from '@/lib/auth';
import { loadLiveMonthlyMetrics } from '@/lib/monthly-report-aggregator';
import { buildMonthlyAdminReportDocx } from '@/lib/monthly-report-docx';
import { getMonthlyReport } from '@/lib/monthly-report-storage';

function buildExportFilename(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return 'Bao_cao_thang_CECICS.docx';
  return `Bao_cao_thang_${m[2]}_${m[1]}_CECICS.docx`;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền xuất tệp Word báo cáo tháng' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as Partial<MonthlyAdminReportRecord>;
    const monthKey = String(body?.month_key || '').trim();

    if (!isValidMonthKey(monthKey)) {
      return NextResponse.json(
        { ok: false, error: 'Thiếu hoặc sai định dạng month_key (YYYY-MM)' },
        { status: 400 }
      );
    }

    let report: MonthlyAdminReportRecord;

    if (body.metrics_snapshot && typeof body.metrics_snapshot === 'object') {
      const templateMode: MonthlyReportTemplateMode =
        body.template_mode === 'giao_ban_noi_bo' ? 'giao_ban_noi_bo' : 'truong_bgh';
      const defaultMeta = getDefaultDocxMeta(monthKey, templateMode);
      report = {
        report_id: body.report_id || `MR-${monthKey}`,
        month_key: monthKey,
        status: body.status === 'finalized' ? 'finalized' : 'draft',
        included_sections:
          Array.isArray(body.included_sections) && body.included_sections.length > 0
            ? body.included_sections
            : [...ALL_MONTHLY_REPORT_SECTION_KEYS],
        template_mode: templateMode,
        docx_meta: {
          ...defaultMeta,
          ...(body.docx_meta || {}),
          noi_nhan: body.docx_meta?.noi_nhan ?? defaultMeta.noi_nhan,
        },
        nhan_dinh_noi_bat: body.nhan_dinh_noi_bat || '',
        kho_khan_vuong_mac: body.kho_khan_vuong_mac || '',
        kien_nghi_ke_hoach: body.kien_nghi_ke_hoach || '',
        metrics_snapshot: body.metrics_snapshot,
        updated_by: body.updated_by || user.ho_ten || user.email || '',
        updated_at: body.updated_at || new Date().toISOString(),
        ...(body.finalized_by ? { finalized_by: body.finalized_by } : {}),
        ...(body.finalized_at ? { finalized_at: body.finalized_at } : {}),
      };
    } else {
      const { report: stored } = await getMonthlyReport(monthKey);
      if (stored) {
        report = stored;
      } else {
        const liveMetrics = await loadLiveMonthlyMetrics(monthKey);
        const templateMode: MonthlyReportTemplateMode =
          body.template_mode === 'giao_ban_noi_bo' ? 'giao_ban_noi_bo' : 'truong_bgh';
        report = {
          report_id: `MR-${monthKey}`,
          month_key: monthKey,
          status: 'draft',
          included_sections:
            Array.isArray(body.included_sections) && body.included_sections.length > 0
              ? body.included_sections
              : [...ALL_MONTHLY_REPORT_SECTION_KEYS],
          template_mode: templateMode,
          docx_meta: getDefaultDocxMeta(monthKey, templateMode),
          nhan_dinh_noi_bat: body.nhan_dinh_noi_bat || '',
          kho_khan_vuong_mac: body.kho_khan_vuong_mac || '',
          kien_nghi_ke_hoach: body.kien_nghi_ke_hoach || '',
          metrics_snapshot: liveMetrics,
          updated_by: user.ho_ten || user.email || '',
          updated_at: new Date().toISOString(),
        };
      }
    }

    const buffer = await buildMonthlyAdminReportDocx(report);
    const filename = buildExportFilename(monthKey);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[POST /api/monthly-reports/export-docx] Lỗi xuất file Word:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể xuất tệp Word báo cáo tháng.',
      },
      { status: 500 }
    );
  }
}
