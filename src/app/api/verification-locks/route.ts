import { NextResponse } from 'next/server';
import { DomainError, domainErrorToHttpStatus } from '@/core/mutations';
import { getCurrentUser } from '@/lib/auth';
import { getSnapshot, runAction } from '@/lib/repository';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập.' }, { status: 401 });
  }

  const url = new URL(request.url);
  const periodKey = url.searchParams.get('period_key');

  const db = await getSnapshot();
  const locks = (db.VerificationLocks || []).filter((l) =>
    periodKey ? l.period_key === periodKey : true
  );

  return NextResponse.json({ ok: true, locks });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập.' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { action, period_key, entity_type = 'BO_MON', entity_id, reason = '' } = body;

    const updated = await runAction(
      'transitionVerificationLock',
      { transition: action, period_key, entity_type, entity_id, reason },
      user.email
    );

    return NextResponse.json({ ok: true, lock: updated });
  } catch (err: unknown) {
    if (err instanceof DomainError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: domainErrorToHttpStatus(err.code) }
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
