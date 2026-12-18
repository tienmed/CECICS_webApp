import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import {
  EOFFICE_SESSION_COOKIE,
  eoFetchRecipients,
  eoPublishOutgoingDocument,
  eoVerifySession,
} from '@/lib/eoffice-api-client';
import { updateEofficeOutboxItem } from '@/lib/eoffice-outbox';

const recipientSchema = z.object({
  nguoiDungId: z.string().trim().optional(),
  tenNguoiDung: z.string().trim().optional(),
  donViId: z.string().trim().min(1),
  tenDonVi: z.string().trim().default(''),
  loaiXuLy: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
});

const publishBodySchema = z.object({
  outbox_id: z.string().trim().min(1),
  vb_id: z.string().trim().min(1),
  noi_dung: z.string().trim().max(1000).optional(),
  recipients: z.array(recipientSchema).min(1, 'Cần chọn ít nhất 1 đơn vị hoặc cá nhân nhận lưu hành'),
});

async function requireAdminAndEoToken() {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false as const,
      response: NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 }),
    };
  }
  if (!canAccessAdminEoffice(user)) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { ok: false, error: 'Bạn không có quyền lưu hành văn bản E-Office' },
        { status: 403 }
      ),
    };
  }
  const cookieStore = await cookies();
  const eoToken = cookieStore.get(EOFFICE_SESSION_COOKIE)?.value?.trim() || '';
  if (!eoToken) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          ok: false,
          code: 'EO_SESSION_REQUIRED',
          error: 'Chưa có phiên đăng nhập E-Office trên trình duyệt này. Vui lòng đăng nhập E-Office trước.',
        },
        { status: 401 }
      ),
    };
  }
  return { ok: true as const, user, eoToken };
}

export async function GET() {
  const auth = await requireAdminAndEoToken();
  if (!auth.ok) return auth.response;

  try {
    const res = await eoFetchRecipients(auth.eoToken);
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        const expired = NextResponse.json(
          { ok: false, code: 'EO_SESSION_REQUIRED', error: res.error },
          { status: 401 }
        );
        expired.cookies.set(EOFFICE_SESSION_COOKIE, '', { path: '/', maxAge: 0 });
        return expired;
      }
      return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
    }

    return NextResponse.json({ ok: true, recipients: res.recipients });
  } catch (err) {
    console.error('[GET /api/eoffice/publish] Lỗi tải danh sách người nhận:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể tải danh sách người nhận từ E-Office.' },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminAndEoToken();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = publishBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Thiếu thông tin người nhận lưu hành.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const verified = await eoVerifySession(auth.eoToken);
    if (!verified.ok) {
      const expired = NextResponse.json(
        {
          ok: false,
          code: 'EO_SESSION_REQUIRED',
          error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng đăng nhập lại E-Office.',
        },
        { status: 401 }
      );
      expired.cookies.set(EOFFICE_SESSION_COOKIE, '', { path: '/', maxAge: 0 });
      return expired;
    }

    const publishRes = await eoPublishOutgoingDocument(auth.eoToken, {
      vbId: parsed.data.vb_id,
      donViNguoiTaoViecId: verified.user.donViId,
      donViNguoiTaoViec: verified.user.tenDonVi,
      noiDung: parsed.data.noi_dung,
      recipients: parsed.data.recipients,
    });

    if (!publishRes.ok) {
      if (publishRes.status === 401 || publishRes.status === 403) {
        const expired = NextResponse.json(
          { ok: false, code: 'EO_SESSION_REQUIRED', error: publishRes.error },
          { status: 401 }
        );
        expired.cookies.set(EOFFICE_SESSION_COOKIE, '', { path: '/', maxAge: 0 });
        return expired;
      }
      return NextResponse.json({ ok: false, error: publishRes.error }, { status: 502 });
    }

    const updated = await updateEofficeOutboxItem(parsed.data.outbox_id, {
      status: 'published_on_eo',
      eo_message: publishRes.message,
      pushed_at: new Date().toISOString(),
    });

    return NextResponse.json({
      ok: true,
      message: publishRes.message,
      item: updated?.item ?? null,
    });
  } catch (err) {
    console.error('[POST /api/eoffice/publish] Lỗi lưu hành văn bản:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể kết nối tới E-Office để lưu hành văn bản.' },
      { status: 502 }
    );
  }
}
