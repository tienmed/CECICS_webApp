import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  formatMonthKeyLabel,
  getCurrentVnMonthKey,
  isValidMonthKey,
  type MonthlyAdminMetrics,
  type MonthlyReportNarrativeSuggestion,
  type MonthlyReportSectionKey,
} from '@/core/monthly-report-types';
import { canAccessAdminEoffice } from '@/core/permissions';
import { getCurrentUser } from '@/lib/auth';
import {
  buildRuleBasedNarrative,
  loadLiveMonthlyMetrics,
} from '@/lib/monthly-report-aggregator';

const suggestSchema = z.object({
  month_key: z.string().optional(),
  included_sections: z
    .array(z.enum(['hanh_chinh', 'dao_tao', 'ky_thuat', 'nghien_cuu']))
    .min(1)
    .optional(),
  metrics: z.any().optional(),
});

function extractJsonObject(raw: string): MonthlyReportNarrativeSuggestion | null {
  if (!raw || typeof raw !== 'string') return null;

  const candidates: string[] = [];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    candidates.push(fenced[1].trim());
  }
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(raw.slice(firstBrace, lastBrace + 1).trim());
  }

  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const a = typeof parsed.nhan_dinh_noi_bat === 'string' ? parsed.nhan_dinh_noi_bat.trim() : '';
      const b = typeof parsed.kho_khan_vuong_mac === 'string' ? parsed.kho_khan_vuong_mac.trim() : '';
      const c = typeof parsed.kien_nghi_ke_hoach === 'string' ? parsed.kien_nghi_ke_hoach.trim() : '';
      if (a && b && c) {
        return {
          nhan_dinh_noi_bat: a,
          kho_khan_vuong_mac: b,
          kien_nghi_ke_hoach: c,
        };
      }
    } catch {
      // Thử ứng viên tiếp theo
    }
  }
  return null;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền sử dụng tính năng gợi ý báo cáo tháng' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = suggestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Dữ liệu yêu cầu gợi ý không hợp lệ', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const monthKey = (parsed.data.month_key || '').trim() || getCurrentVnMonthKey();
    if (!isValidMonthKey(monthKey)) {
      return NextResponse.json(
        { ok: false, error: 'month_key phải có định dạng YYYY-MM' },
        { status: 400 }
      );
    }

    const includedSections: MonthlyReportSectionKey[] =
      parsed.data.included_sections && parsed.data.included_sections.length > 0
        ? Array.from(new Set(parsed.data.included_sections))
        : [...ALL_MONTHLY_REPORT_SECTION_KEYS];

    const metrics: MonthlyAdminMetrics =
      parsed.data.metrics && typeof parsed.data.metrics === 'object' && parsed.data.metrics.hanh_chinh
        ? (parsed.data.metrics as MonthlyAdminMetrics)
        : await loadLiveMonthlyMetrics(monthKey);

    const monthLabel = metrics.month_label || formatMonthKeyLabel(monthKey);

    // Lọc và cô đọng số liệu các khối được chọn cho AI Local Tầng 1 (bao gồm các chỉ số chi tiết mới)
    const scopedMetrics: Record<string, unknown> = {
      month_key: monthKey,
      month_label: monthLabel,
    };
    for (const sec of includedSections) {
      if (sec === 'dao_tao' && metrics.dao_tao) {
        const dt = metrics.dao_tao;
        scopedMetrics.dao_tao = {
          ...dt,
          program_breakdown: (dt.program_breakdown || []).filter(
            (p) => p.sessions > 0 || p.classes_count > 0 || p.hours > 0
          ),
          classes_in_month: (dt.classes_in_month || []).slice(0, 10),
        };
      } else if (sec === 'ky_thuat' && metrics.ky_thuat) {
        const kt = metrics.ky_thuat;
        scopedMetrics.ky_thuat = {
          ...kt,
          maintenance_details: (kt.maintenance_details || []).slice(0, 10),
          incident_details: (kt.incident_details || []).slice(0, 10),
        };
      } else if (sec === 'nghien_cuu' && metrics.nghien_cuu) {
        const nc = metrics.nghien_cuu;
        scopedMetrics.nghien_cuu = {
          ...nc,
          activities_in_month: (nc.activities_in_month || []).slice(0, 12),
        };
      } else {
        scopedMetrics[sec] = metrics[sec];
      }
    }

    // Strict Invariant [P0-TIER1-ADVICE-REPORT-INVARIANT]: CHỈ gọi AI Local Tầng 1, tuyệt đối không gọi Cloud
    const gemmaUrl = process.env.PNT_GEMMA_URL || 'https://pnt.badt.vn/gemma4/chat';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (process.env.PNT_AI_TOKEN) {
      headers.Authorization = `Bearer ${process.env.PNT_AI_TOKEN}`;
    }

    const systemPrompt =
      'Bạn là chuyên viên tổng hợp hành chính y khoa tại Trung tâm Kỹ năng và Sáng tạo Mô phỏng Lâm sàng (CECICS) — Trường Đại học Y khoa Phạm Ngọc Thạch. ' +
      'Hãy viết dự thảo 3 mục cho Báo cáo tháng bằng văn phong hành chính chuẩn mực, súc tích, chỉ dựa 100% trên số liệu JSON được cung cấp (TUYỆT ĐỐI không bịa thêm số liệu, dùng đơn vị tiền tệ VNĐ "đ", ngày dd/mm/yyyy). ' +
      'BẮT BUỘC chỉ trả về 1 đối tượng JSON hợp lệ duy nhất với đúng 3 khóa chuỗi: ' +
      '{"nhan_dinh_noi_bat": "...", "kho_khan_vuong_mac": "...", "kien_nghi_ke_hoach": "..."}. ' +
      'Mỗi khóa gồm 2-4 gạch đầu dòng (bắt đầu bằng "- ") ngăn cách bằng ký tự xuống dòng.';

    const userPrompt = `Tháng báo cáo: ${monthLabel}\nCác khối cần tổng hợp: ${includedSections.join(', ')}\nSố liệu thực tế:\n${JSON.stringify(scopedMetrics, null, 2)}`;

    try {
      const aiRes = await fetch(gemmaUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: userPrompt,
          system_prompt: systemPrompt,
          max_tokens: 1400,
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (aiRes.ok) {
        const data = (await aiRes.json()) as { response?: string; text?: string };
        const rawText = data.response || data.text || '';
        const extracted = extractJsonObject(rawText);
        if (extracted) {
          return NextResponse.json({
            ok: true,
            source: 'pnt_gemma4_local',
            suggestion: extracted,
          });
        }
      }
    } catch (err) {
      console.warn('[POST /api/monthly-reports/suggest] AI Local Tầng 1 tạm gián đoạn, chuyển rule-based:', err);
    }

    const fallbackSuggestion = buildRuleBasedNarrative(monthKey, metrics, includedSections);
    return NextResponse.json({
      ok: true,
      source: 'rule_based_fallback',
      suggestion: fallbackSuggestion,
    });
  } catch (err) {
    console.error('[POST /api/monthly-reports/suggest] Lỗi sinh gợi ý báo cáo tháng:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể sinh gợi ý báo cáo tháng.',
      },
      { status: 500 }
    );
  }
}
