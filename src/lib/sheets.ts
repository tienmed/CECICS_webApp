import { columnsOf, fromRow, TABLE_NAMES, type TableName } from '@/core/schema';
import type { DatabaseSnapshot } from '@/core/types';
import {
  batchGetSheetRanges,
  columnIndexToLetter,
  getSheetsAccessToken,
  getSheetTitles,
  hydrateSnapshot,
} from './storage';

interface CacheEntry {
  data: DatabaseSnapshot;
  expiresAt: number;
}

let snapshotCache: CacheEntry | null = null;
const CACHE_TTL_MS = 30_000;

export function invalidateSheetsCache() {
  snapshotCache = null;
}

/**
 * Đọc toàn bộ các bảng bằng 1 lần gọi Sheets API v4 `values:batchGet` + cache 30 giây.
 * Tự động lọc các tab thực tế tồn tại trên Google Sheets để ngăn chặn lỗi HTTP 400.
 */
export async function readAllFromSheets(bypassCache = false): Promise<DatabaseSnapshot> {
  if (!bypassCache && snapshotCache && snapshotCache.expiresAt > Date.now()) {
    return snapshotCache.data;
  }

  const sheetId = process.env.GOOGLE_SHEETS_ID;
  if (!sheetId) throw new Error('Thiếu biến môi trường GOOGLE_SHEETS_ID');

  const token = await getSheetsAccessToken('readonly');
  let availableSheets = new Set<string>();
  try {
    availableSheets = await getSheetTitles(sheetId, token);
  } catch (err) {
    console.warn('[readAllFromSheets] Không lấy được metadata danh sách sheet:', err);
  }

  const activeTables = TABLE_NAMES.filter((name) => availableSheets.size === 0 || availableSheets.has(name));
  const ranges = activeTables.map((name) => `${name}!A2:${columnIndexToLetter(columnsOf(name).length)}`);
  const valueRanges = await batchGetSheetRanges(sheetId, token, ranges);

  const snap = {} as Record<TableName, unknown[]>;
  TABLE_NAMES.forEach((name) => {
    snap[name] = [];
  });

  activeTables.forEach((name, idx) => {
    const rows = valueRanges[idx]?.values || [];
    snap[name] = rows
      .filter((r) => r && r.length > 0 && r[0] !== '' && r[0] !== undefined)
      .map((r) => fromRow(name, r));
  });

  const typed = hydrateSnapshot(snap as unknown as DatabaseSnapshot);
  snapshotCache = { data: typed, expiresAt: Date.now() + CACHE_TTL_MS };
  return typed;
}
