import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import {
  EOFFICE_SESSION_COOKIE,
  eoFetchCatalogs,
  eoLogin,
  eoVerifySession,
} from '@/lib/eoffice-api-client';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập tài khoản E-Office').max(120),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu E-Office').max(200),
});

function getCurrentVnYear(): number {
  const y = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
  }).format(new Date());
  return Number(y) || new Date().getFullYear();
}

function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(EOFFICE_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60, // 8 giờ trên trình duyệt hiện tại
  });
}

function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(EOFFICE_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

async function requireAdminEoffice() {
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
        { ok: false, error: 'Bạn không có quyền truy cập phân hệ Hành chính & E-Office' },
        { status: 403 }
      ),
    };
  }
  return { ok: true as const, user };
}

export async function GET() {
  const auth = await requireAdminEoffice();
  if (!auth.ok) return auth.response;

  const cookieStore = await cookies();
  const token = cookieStore.get(EOFFICE_SESSION_COOKIE)?.value?.trim() || '';
  if (!token) {
    return NextResponse.json({ ok: true, connected: false });
  }

  try {
    const verified = await eoVerifySession(token);
    if (!verified.ok) {
      const res = NextResponse.json({ ok: true, connected: false, expired: true });
      clearSessionCookie(res);
      return res;
    }

    const catalogs = await eoFetchCatalogs(token, getCurrentVnYear());
    return NextResponse.json({
      ok: true,
      connected: true,
      eoUser: verified.user,
      catalogs,
    });
  } catch (err) {
    console.error('[GET /api/eoffice/session] Lỗi kiểm tra phiên EO:', err);
    return NextResponse.json(
      {
        ok: false,
        connected: false,
        error: 'Không thể kết nối tới máy chủ E-Office PNT (eofficeapi.pnt.edu.vn).',
      },
      { status: 502 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminEoffice();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu đăng nhập không hợp lệ' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu E-Office.' },
      { status: 400 }
    );
  }

  try {
    const loginRes = await eoLogin(parsed.data.username, parsed.data.password);
    if (!loginRes.ok) {
      return NextResponse.json({ ok: false, error: loginRes.error }, { status: 401 });
    }

    const catalogs = await eoFetchCatalogs(loginRes.token, getCurrentVnYear());
    const res = NextResponse.json({
      ok: true,
      connected: true,
      eoUser: loginRes.user,
      catalogs,
    });
    setSessionCookie(res, loginRes.token);
    return res;
  } catch (err) {
    console.error('[POST /api/eoffice/session] Lỗi đăng nhập EO:', err);
    return NextResponse.json(
      {
        ok: false,
        error: 'Không thể kết nối tới máy chủ đăng nhập E-Office PNT (eofficeapi.pnt.edu.vn).',
      },
      { status: 502 }
    );
  }
}

export async function DELETE() {
  const auth = await requireAdminEoffice();
  if (!auth.ok) return auth.response;

  const res = NextResponse.json({ ok: true, connected: false });
  clearSessionCookie(res);
  return res;
}
