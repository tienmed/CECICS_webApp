import { NextRequest, NextResponse } from 'next/server';
import { DomainError, domainErrorToHttpStatus } from '@/core/mutations';
import { getCurrentUser } from '@/lib/auth';
import { runAction } from '@/lib/repository';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Vui lòng đăng nhập.' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { courses, students, registrations, assessments } = body;

    const result = await runAction(
      'importLegacyCme',
      { courses, students, registrations, assessments },
      user.email
    );

    return NextResponse.json({
      success: true,
      result,
    });
  } catch (err: unknown) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { success: false, code: err.code, error: err.message },
        { status: domainErrorToHttpStatus(err.code) }
      );
    }
    console.error('Lỗi API import-legacy-cme:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Lỗi import dữ liệu CME cũ' },
      { status: 500 }
    );
  }
}
