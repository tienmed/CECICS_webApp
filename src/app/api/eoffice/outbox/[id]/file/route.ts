import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import { readEofficeOutboxAttachment } from '@/lib/eoffice-outbox';

function verifyBearerSecret(authHeader: string | null): boolean {
  const secret = (process.env.EOFFICE_INGEST_SECRET || '').trim();
  if (!secret || !authHeader || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(secret, 'utf-8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const isBridge = verifyBearerSecret(req.headers.get('authorization'));
  if (!isBridge) {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
    }
    if (!canAccessAdminEoffice(user)) {
      return NextResponse.json(
        { ok: false, error: 'Bạn không có quyền tải tệp đính kèm văn bản đi' },
        { status: 403 }
      );
    }
  }

  try {
    const { id } = await context.params;
    const outboxId = decodeURIComponent(id || '').trim();
    if (!outboxId) {
      return NextResponse.json({ ok: false, error: 'Thiếu mã phiếu' }, { status: 400 });
    }

    const file = await readEofficeOutboxAttachment(outboxId);
    if (!file) {
      return NextResponse.json({ ok: false, error: 'Không tìm thấy tệp đính kèm' }, { status: 404 });
    }

    const encodedName = encodeURIComponent(file.filename);
    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': file.mimeType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="attachment"; filename*=UTF-8''${encodedName}`,
        'Content-Length': String(file.buffer.length),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('[GET /api/eoffice/outbox/[id]/file] Lỗi tải tệp đính kèm:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể tải tệp đính kèm.' },
      { status: 500 }
    );
  }
}
