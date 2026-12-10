import { executeAction, type ActionName } from '@/core/mutations';
import type { DatabaseSnapshot } from '@/core/types';
import { readLocalDb, withLocalLock } from './local-store';
import { invalidateSheetsCache, readAllFromSheets } from './sheets';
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

export async function runAction<T = unknown>(
  action: ActionName,
  payload: Record<string, unknown>,
  actorEmail: string
): Promise<T> {
  if (getDataMode() === 'sheets') {
    try {
      return await invokeGasAction<T>(action, payload, actorEmail);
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
