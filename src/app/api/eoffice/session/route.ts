import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, getGoogleAccessTokenFromSession } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import {
  EOFFICE_SESSION_COOKIE,
  eoFetchCatalogs,
  eoLogin,
  eoLoginWithGoogle,
  eoVerifySession,
} from '@/lib/eoffice-api-client';

const postSessionSchema = z.union([
  z.object({
    mode: z.literal('google'),
  }),
  z.object({
    mode: z.literal('credentials').optional(),
    username: z.string().trim().min(1, 'Vui lòng nhập tài khoản E-Office').max(120),
    password: z.string().min(1, 'Vui lòng nhập mật khẩu E-Office').max(200),
  }),
]);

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

  try {
    // 1. Kiểm tra cookie phiên EO hiện có trên trình duyệt
    if (token) {
      const verified = await eoVerifySession(token);
      if (verified.ok) {
        const catalogs = await eoFetchCatalogs(token, getCurrentVnYear());
        return NextResponse.json({
          ok: true,
          connected: true,
          eoUser: verified.user,
          catalogs,
        });
      }
    }

    // 2. Nếu chưa có hoặc hết hạn, thử tự động đổi từ Google OAuth access_token đang đăng nhập trên trình duyệt
    const googleToken = await getGoogleAccessTokenFromSession();
    if (googleToken) {
      const googleLogin = await eoLoginWithGoogle(googleToken);
      if (googleLogin.ok) {
        const catalogs = await eoFetchCatalogs(googleLogin.token, getCurrentVnYear());
        const res = NextResponse.json({
          ok: true,
          connected: true,
          autoConnectedViaGoogle: true,
          eoUser: googleLogin.user,
          catalogs,
        });
        setSessionCookie(res, googleLogin.token);
        return res;
      }
    }

    const res = NextResponse.json({
      ok: true,
      connected: false,
      expired: Boolean(token),
      hasGoogleSessionToken: Boolean(googleToken),
    });
    if (token) clearSessionCookie(res);
    return res;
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

  const parsed = postSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Thông tin kích hoạt phiên E-Office không hợp lệ.' },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.mode === 'google') {
      const googleToken = await getGoogleAccessTokenFromSession();
      if (!googleToken) {
        return NextResponse.json(
          {
            ok: false,
            code: 'GOOGLE_REAUTH_REQUIRED',
            error: 'Cần xác thực lại tài khoản Google (@pnt.edu.vn) để lấy mã phiên mới cho E-Office.',
          },
          { status: 401 }
        );
      }

      const loginRes = await eoLoginWithGoogle(googleToken);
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
    }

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
