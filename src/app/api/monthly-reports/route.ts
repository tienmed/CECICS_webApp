import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  formatMonthKeyLabel,
  getCurrentVnMonthKey,
  getDefaultDocxMeta,
  isValidMonthKey,
  type MonthlyAdminReportRecord,
  type MonthlyReportHistoryItem,
  type MonthlyReportSectionKey,
  type MonthlyReportTemplateMode,
} from '@/core/monthly-report-types';
import { canAccessAdminEoffice } from '@/core/permissions';
import { getCurrentUser } from '@/lib/auth';
import { loadLiveMonthlyMetrics } from '@/lib/monthly-report-aggregator';
import {
  getMonthlyReport,
  listMonthlyReports,
  upsertMonthlyReport,
} from '@/lib/monthly-report-storage';

const sectionEnum = z.enum(['hanh_chinh', 'dao_tao', 'ky_thuat', 'nghien_cuu']);

const docxMetaSchema = z
  .object({
    so_hieu: z.string().optional(),
    ngay_bao_cao: z.string().optional(),
    dia_danh: z.string().optional(),
    noi_nhan: z.array(z.string()).optional(),
    chuc_danh_ky: z.string().optional(),
    nguoi_ky: z.string().optional(),
  })
  .optional();

const postSchema = z.object({
  action: z.enum(['save_draft', 'finalize', 'reopen', 'refresh_metrics']),
  month_key: z.string().refine(isValidMonthKey, 'month_key phải có định dạng YYYY-MM'),
  included_sections: z.array(sectionEnum).min(1).optional(),
  template_mode: z.enum(['truong_bgh', 'giao_ban_noi_bo']).optional(),
  docx_meta: docxMetaSchema,
  nhan_dinh_noi_bat: z.string().optional(),
  kho_khan_vuong_mac: z.string().optional(),
  kien_nghi_ke_hoach: z.string().optional(),
});

function toHistoryItem(r: MonthlyAdminReportRecord): MonthlyReportHistoryItem {
  return {
    report_id: r.report_id,
    month_key: r.month_key,
    month_label: r.metrics_snapshot?.month_label || formatMonthKeyLabel(r.month_key),
    status: r.status,
    template_mode: r.template_mode,
    included_sections: r.included_sections,
    updated_by: r.updated_by,
    updated_at: r.updated_at,
    ...(r.finalized_by ? { finalized_by: r.finalized_by } : {}),
    ...(r.finalized_at ? { finalized_at: r.finalized_at } : {}),
  };
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền truy cập phân hệ Báo cáo tháng Hành chính' },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawMonth = (searchParams.get('month') || '').trim();
    const monthKey = rawMonth || getCurrentVnMonthKey();

    if (!isValidMonthKey(monthKey)) {
      return NextResponse.json(
        { ok: false, error: 'Tham số month phải đúng định dạng YYYY-MM (ví dụ: 2026-12)' },
        { status: 400 }
      );
    }

    const [{ reports, storageMode }, liveMetrics] = await Promise.all([
      listMonthlyReports(),
      loadLiveMonthlyMetrics(monthKey),
    ]);

    const report = reports.find((r) => r.month_key === monthKey) || null;
    const history = reports.map(toHistoryItem);

    return NextResponse.json({
      ok: true,
      monthKey,
      report,
      liveMetrics,
      history,
      storageMode,
    });
  } catch (err) {
    console.error('[GET /api/monthly-reports] Lỗi tải báo cáo tháng:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể tải dữ liệu báo cáo tháng.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền thao tác trên phân hệ Báo cáo tháng Hành chính' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Dữ liệu báo cáo tháng không hợp lệ',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const { report: existing } = await getMonthlyReport(input.month_key);
    const actor = user.ho_ten || user.email || 'ADMIN';
    const nowIso = new Date().toISOString();

    if (
      existing?.status === 'finalized' &&
      (input.action === 'save_draft' || input.action === 'refresh_metrics')
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Báo cáo tháng này đã chốt sổ. Vui lòng bấm "Mở khóa để chỉnh sửa" trước khi cập nhật.',
        },
        { status: 409 }
      );
    }

    const templateMode: MonthlyReportTemplateMode =
      input.template_mode || existing?.template_mode || 'truong_bgh';

    const includedSections: MonthlyReportSectionKey[] =
      input.included_sections && input.included_sections.length > 0
        ? Array.from(new Set(input.included_sections))
        : existing?.included_sections || [...ALL_MONTHLY_REPORT_SECTION_KEYS];

    const defaultMeta = getDefaultDocxMeta(input.month_key, templateMode);
    const mergedDocxMeta = {
      ...defaultMeta,
      ...(existing?.docx_meta || {}),
      ...(input.docx_meta || {}),
      noi_nhan:
        input.docx_meta?.noi_nhan ??
        existing?.docx_meta?.noi_nhan ??
        defaultMeta.noi_nhan,
    };

    let metricsSnapshot = existing?.metrics_snapshot;
    if (input.action === 'refresh_metrics' || !metricsSnapshot) {
      metricsSnapshot = await loadLiveMonthlyMetrics(input.month_key);
    }

    const baseRecord: MonthlyAdminReportRecord = {
      report_id: existing?.report_id || `MR-${input.month_key}`,
      month_key: input.month_key,
      status: existing?.status || 'draft',
      included_sections: includedSections,
      template_mode: templateMode,
      docx_meta: mergedDocxMeta,
      nhan_dinh_noi_bat: input.nhan_dinh_noi_bat ?? existing?.nhan_dinh_noi_bat ?? '',
      kho_khan_vuong_mac: input.kho_khan_vuong_mac ?? existing?.kho_khan_vuong_mac ?? '',
      kien_nghi_ke_hoach: input.kien_nghi_ke_hoach ?? existing?.kien_nghi_ke_hoach ?? '',
      metrics_snapshot: metricsSnapshot,
      updated_by: actor,
      updated_at: nowIso,
    };

    if (input.action === 'finalize') {
      baseRecord.status = 'finalized';
      baseRecord.finalized_by = actor;
      baseRecord.finalized_at = nowIso;
    } else if (input.action === 'reopen') {
      baseRecord.status = 'draft';
      delete baseRecord.finalized_by;
      delete baseRecord.finalized_at;
    } else {
      baseRecord.status = 'draft';
    }

    const { report: saved, storageMode } = await upsertMonthlyReport(baseRecord);

    return NextResponse.json({
      ok: true,
      report: saved,
      storageMode,
    });
  } catch (err) {
    console.error('[POST /api/monthly-reports] Lỗi lưu báo cáo tháng:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể lưu báo cáo tháng.',
      },
      { status: 500 }
    );
  }
}
