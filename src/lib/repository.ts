import { executeAction, type ActionName } from '@/core/mutations';
import { normalizeAttendeeEmails } from '@/core/schema';
import type { DatabaseSnapshot } from '@/core/types';
import { readLocalDb, withLocalLock } from './local-store';
import { invalidateSheetsCache, patchSessionExtraAttendeesInSheets, readAllFromSheets } from './sheets';
import { invokeGasAction } from './gas-client';
import { dispatchLocalActionEffects } from './action-effects';
import { hydrateSnapshot } from './storage';

export function getDataMode(): 'sheets' | 'local' {
  if (process.env.DATA_MODE === 'sheets' && process.env.GOOGLE_SHEETS_ID) {
    return 'sheets';
  }
  return 'local';
}

export async function getSnapshot(bypassCache = false): Promise<DatabaseSnapshot> {
  if (getDataMode() === 'sheets') {
    try {
      const snap = await readAllFromSheets(bypassCache);
      return hydrateSnapshot(snap);
    } catch (err) {
      const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      console.error('[getSnapshot] Lỗi kết nối Google Sheets API, tự động dự phòng sang Local Store:', errMsg);
      const fallback = hydrateSnapshot(readLocalDb());
      (fallback as unknown as { _sheetsError?: string })._sheetsError = errMsg;
      return fallback;
    }
  }
  return hydrateSnapshot(readLocalDb());
}

async function ensureSessionAttendeesPersistedInSheets(
  action: ActionName,
  payload: Record<string, unknown>,
  data: unknown
): Promise<void> {
  if ((action !== 'updateSession' && action !== 'createSession') || payload.khach_moi_emails === undefined) {
    return;
  }

  const expected = normalizeAttendeeEmails(payload.khach_moi_emails);
  const expectedKey = expected.join(',');
  const records = (Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : []) as Record<
    string,
    unknown
  >[];

  const missingRecords: { sid: string; rec?: Record<string, unknown> }[] = [];
  for (const rec of records) {
    const sid = String(rec.session_id || '').trim();
    if (!sid) continue;
    const returnedArr = rec.khach_moi_emails;
    const alreadyPersisted =
      Array.isArray(returnedArr) && normalizeAttendeeEmails(returnedArr).join(',') === expectedKey;
    if (!alreadyPersisted) {
      missingRecords.push({ sid, rec });
    }
  }

  if (missingRecords.length === 0 && action === 'updateSession' && records.length === 0 && payload.session_id) {
    missingRecords.push({ sid: String(payload.session_id).trim() });
  }

  if (missingRecords.length === 0) return;

  await patchSessionExtraAttendeesInSheets(
    missingRecords.map((m) => m.sid),
    expected
  );

  for (const m of missingRecords) {
    if (m.rec) {
      m.rec.khach_moi_emails = expected;
    }
  }
}

export async function runAction<T = unknown>(
  action: ActionName,
  payload: Record<string, unknown>,
  actorEmail: string
): Promise<T> {
  if (getDataMode() === 'sheets') {
    try {
      const data = await invokeGasAction<T>(action, payload, actorEmail);
      await ensureSessionAttendeesPersistedInSheets(action, payload, data);
      return data;
    } finally {
      invalidateSheetsCache();
    }
  }
  const result = await withLocalLock((store) => executeAction(store, action, payload, actorEmail));

  // Tự động kích hoạt side effects (Google Calendar sync & SMTP email cecics@pnt.edu.vn) qua ActionEffectAdapter
  try {
    await dispatchLocalActionEffects(action, result, readLocalDb());
  } catch (err) {
    console.error('[runAction side-effects error]:', err);
  }

  return result.data as T;
}
