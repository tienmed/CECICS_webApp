import { NextResponse } from 'next/server';
import { getCurrentUser, getGoogleAccessTokenFromSession } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';

/**
 * Cấp Google OAuth access_token hiện có từ phiên NextAuth trên server cho trình duyệt
 * để trình duyệt gọi trực tiếp https://eofficeapi.pnt.edu.vn/api/v1/Authentication/LoginGoogle
 * (tránh bị tường lửa E-Office chặn IP máy chủ Vercel).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền truy cập phân hệ Hành chính & E-Office' },
      { status: 403 }
    );
  }

  const googleAccessToken = await getGoogleAccessTokenFromSession();
  return NextResponse.json(
    {
      ok: true,
      hasGoogleToken: Boolean(googleAccessToken),
      googleAccessToken: googleAccessToken || null,
      appUserEmail: user.email || '',
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    }
  );
}
