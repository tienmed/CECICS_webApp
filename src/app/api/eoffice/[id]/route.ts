import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import { updateEofficeProposal } from '@/lib/eoffice-storage';

const patchBodySchema = z
  .object({
    tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    status: z.enum(['Đang theo dõi', 'Đã hoàn tất']).optional(),
  })
  .refine((data) => data.tags !== undefined || data.status !== undefined, {
    message: 'Cần truyền ít nhất một trường tags hoặc status để cập nhật.',
  });

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền cập nhật phiếu E-Office' },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!id || !id.trim()) {
    return NextResponse.json({ ok: false, error: 'Thiếu mã phiếu E-Office' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message || 'Dữ liệu cập nhật không hợp lệ',
      },
      { status: 400 }
    );
  }

  try {
    const result = await updateEofficeProposal(id.trim(), parsed.data);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Không tìm thấy phiếu E-Office' }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      proposal: result.proposal,
      storageMode: result.storageMode,
    });
  } catch (err) {
    console.error(`[PATCH /api/eoffice/${id}] Lỗi cập nhật phiếu:`, err);
    const msg = err instanceof Error ? err.message : 'Không thể cập nhật phiếu E-Office';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
