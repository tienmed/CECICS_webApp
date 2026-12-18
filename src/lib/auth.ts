import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { canPerform, evaluateLoginAccess, type PermissionAction } from '@/core/permissions';
import type { DatabaseSnapshot, UserRecord } from '@/core/types';
import { getSnapshot } from './repository';

export const DEMO_COOKIE_NAME = 'cecics_demo_email';

// Đảm bảo AUTH_SECRET luôn có giá trị để Auth.js không crash trên môi trường production/Vercel
if (!process.env.AUTH_SECRET && !process.env.NEXTAUTH_SECRET) {
  process.env.AUTH_SECRET = 'cecics-production-fallback-auth-secret-key-32chars';
}

export function isDemoModeEnabled(): boolean {
  // Mặc định bật demo ở local khi chưa cấu hình Google OAuth thật
  if (process.env.DEMO_MODE === 'false') return false;
  if (process.env.DEMO_MODE === 'true') return true;
  return !process.env.AUTH_GOOGLE_ID;
}

const providers = [];
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      authorization: {
        params: {
          scope: 'openid email profile',
          prompt: 'select_account',
        },
      },
    })
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers,
  pages: {
    signIn: '/dang-nhap',
    error: '/dang-nhap',
  },
  callbacks: {
    async signIn({ user }) {
      const email = user.email;
      if (!email) return false;
      try {
        const db = await getSnapshot();
        const allowedDomain = process.env.ALLOWED_EMAIL_DOMAIN || 'pnt.edu.vn';
        const verdict = evaluateLoginAccess(email, db.Users, allowedDomain);
        if (!verdict.allowed) {
          return `/dang-nhap?error=${encodeURIComponent(verdict.reason)}`;
        }
        return true;
      } catch {
        return `/dang-nhap?error=${encodeURIComponent('Không thể kiểm tra danh sách người dùng trên hệ thống.')}`;
      }
    },
    async jwt({ token, account }) {
      if (account?.provider === 'google' && account.access_token) {
        token.googleAccessToken = account.access_token;
        token.googleAccessTokenExpiresAt = account.expires_at ?? Math.floor(Date.now() / 1000) + 3500;
      }
      return token;
    },
    async session({ session, token }) {
      // Gắn nội bộ trên server-side để /api/eoffice/session đổi sang phiên E-Office (không render ra HTML)
      const ext = session as typeof session & {
        googleAccessToken?: string;
        googleAccessTokenExpiresAt?: number;
      };
      if (typeof token.googleAccessToken === 'string') {
        ext.googleAccessToken = token.googleAccessToken;
      }
      if (typeof token.googleAccessTokenExpiresAt === 'number') {
        ext.googleAccessTokenExpiresAt = token.googleAccessTokenExpiresAt;
      }
      return session;
    },
  },
  secret: process.env.AUTH_SECRET || 'cecics-dev-fallback-secret-change-in-prod',
});

export async function getGoogleAccessTokenFromSession(): Promise<string | null> {
  try {
    const session = (await auth()) as
      | ({
          googleAccessToken?: string;
          googleAccessTokenExpiresAt?: number;
        } & Record<string, unknown>)
      | null;
    const token = session?.googleAccessToken?.trim();
    if (!token) return null;
    const exp = session?.googleAccessTokenExpiresAt;
    if (typeof exp === 'number' && exp > 0 && Date.now() / 1000 >= exp - 30) {
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

/**
 * Lấy bản ghi UserRecord hiện tại (từ Google Auth session hoặc Demo cookie khi DEMO_MODE=true).
 */
export async function getCurrentUser(): Promise<UserRecord | null> {
  try {
    const db = await getSnapshot();
    const allowedDomain = process.env.ALLOWED_EMAIL_DOMAIN || 'pnt.edu.vn';

    // 1. Ưu tiên session Google Auth thật
    try {
      const session = await auth();
      const email = session?.user?.email;
      if (email) {
        const verdict = evaluateLoginAccess(email, db.Users, allowedDomain);
        if (verdict.allowed) return verdict.user;
      }
    } catch {
      // Bỏ qua nếu chưa cấu hình Google OAuth ở local hoặc session không hợp lệ
    }

    // 2. Dự phòng Demo Mode cho thử nghiệm nội bộ
    if (isDemoModeEnabled()) {
      try {
        const cookieStore = await cookies();
        const rawDemoEmail = cookieStore.get(DEMO_COOKIE_NAME)?.value;
        if (rawDemoEmail) {
          let demoEmail = rawDemoEmail;
          try {
            demoEmail = decodeURIComponent(rawDemoEmail);
          } catch {
            // Giữ nguyên nếu không decode được
          }
          const verdict = evaluateLoginAccess(demoEmail, db.Users, allowedDomain);
          if (verdict.allowed) return verdict.user;
        }
      } catch (cookieErr) {
        console.warn('[getCurrentUser] Cảnh báo truy cập cookie:', cookieErr);
      }
    }
  } catch (err) {
    console.warn('[getCurrentUser] Lỗi xác định người dùng hiện tại:', err);
  }

  return null;
}

export interface RequireAuthOptions {
  permission?: PermissionAction;
  allowDemoFallback?: boolean;
  unauthorizedMessage?: string;
  forbiddenMessage?: string;
  snapshot?: DatabaseSnapshot;
}

export type RequireAuthResult =
  | { ok: true; user: UserRecord; db?: DatabaseSnapshot }
  | { ok: false; response: NextResponse };

/**
 * Unified route authentication & capability-guard seam.
 * Absorbs session lookup, controlled demo fallback, canPerform() RBAC checks, and 401/403 replies.
 */
export async function requireAuth(options: RequireAuthOptions = {}): Promise<RequireAuthResult> {
  let user = await getCurrentUser();
  let db = options.snapshot;

  if (!user && options.allowDemoFallback && isDemoModeEnabled()) {
    db = db || (await getSnapshot());
    user = db.Users[0] || null;
  }

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'UNAUTHORIZED',
          error: options.unauthorizedMessage || 'Vui lòng đăng nhập.',
        },
        { status: 401 }
      ),
    };
  }

  if (options.permission && !canPerform(user, options.permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'FORBIDDEN',
          error: options.forbiddenMessage || 'Bạn không có quyền thực hiện thao tác này.',
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user, db };
}
