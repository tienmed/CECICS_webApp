import { columnsOf, fromRow, normalizeAttendeeEmails, TABLE_NAMES, type TableName } from '@/core/schema';
import type { DatabaseSnapshot } from '@/core/types';
import {
  batchGetSheetRanges,
  buildEditorPermissionError,
  columnIndexToLetter,
  getSheetsAccessToken,
  getSheetTitles,
  hydrateSnapshot,
  type FetchLike,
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

/**
 * Ghi dự phòng trực tiếp cột `khach_moi_emails` trên tab `Sessions` qua Google Sheets API v4.
 * Bảo đảm lưu bền vững danh sách thành viên tham dự thêm kể cả khi Apps Script Web App chưa kịp redeploy schema mới.
 */
export async function patchSessionExtraAttendeesInSheets(
  sessionIds: string[],
  rawEmails: unknown,
  options?: { fetchImpl?: FetchLike; token?: string; sheetId?: string }
): Promise<boolean> {
  const uniqueIds = Array.from(new Set(sessionIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return false;

  const sheetId = options?.sheetId || process.env.GOOGLE_SHEETS_ID;
  if (!sheetId) return false;

  const cols = columnsOf('Sessions');
  const colIdx = cols.indexOf('khach_moi_emails');
  if (colIdx < 0) return false;

  const colLetter = columnIndexToLetter(colIdx + 1);
  const fetchFn = options?.fetchImpl || fetch;
  const token = options?.token || (await getSheetsAccessToken('readwrite'));
  const normalized = normalizeAttendeeEmails(rawEmails);
  const serialized = normalized.join(',');

  // Đọc song song cột A (session_id) và dòng tiêu đề A1:<colLetter>1
  const [idRange, headerRange] = await batchGetSheetRanges(
    sheetId,
    token,
    ['Sessions!A1:A', `Sessions!A1:${colLetter}1`],
    { fetchImpl: fetchFn }
  );

  const idRows = idRange?.values || [];
  const headerRow = headerRange?.values?.[0] || [];
  const hasHeader = String(headerRow[colIdx] || '').trim() === 'khach_moi_emails';

  // Nếu lưới cột trên Google Sheet nhỏ hơn vị trí cột khach_moi_emails, tự động mở rộng cột
  if (!hasHeader) {
    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties(sheetId,title,gridProperties)`;
    const metaRes = await fetchFn(metaUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as {
        sheets?: { properties?: { sheetId?: number; title?: string; gridProperties?: { columnCount?: number } } }[];
      };
      const sessionsSheet = (meta.sheets || []).find((s) => s.properties?.title === 'Sessions')?.properties;
      const currentCols = sessionsSheet?.gridProperties?.columnCount ?? 0;
      if (sessionsSheet?.sheetId !== undefined && currentCols < colIdx + 1) {
        const expandUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`;
        const expandRes = await fetchFn(expandUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: [
              {
                appendDimension: {
                  sheetId: sessionsSheet.sheetId,
                  dimension: 'COLUMNS',
                  length: colIdx + 1 - currentCols,
                },
              },
            ],
          }),
          cache: 'no-store',
        });
        if (!expandRes.ok) {
          const text = await expandRes.text();
          if (expandRes.status === 403) throw buildEditorPermissionError(sheetId, 'Sessions', text);
          throw new Error(`Không mở rộng được cột Sessions trên Google Sheets (${expandRes.status}): ${text}`);
        }
      }
    }
  }

  const rowMap = new Map<string, number>();
  for (let i = 1; i < idRows.length; i++) {
    const sid = String(idRows[i]?.[0] || '').trim();
    if (sid) rowMap.set(sid, i + 1); // 1-based row index
  }

  const data: { range: string; values: string[][] }[] = [];
  if (!hasHeader) {
    data.push({ range: `Sessions!${colLetter}1`, values: [['khach_moi_emails']] });
  }
  for (const sid of uniqueIds) {
    const rowNum = rowMap.get(sid);
    if (rowNum) {
      data.push({ range: `Sessions!${colLetter}${rowNum}`, values: [[serialized]] });
    }
  }
  if (data.length === 0) return false;

  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`;
  const updateRes = await fetchFn(updateUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ valueInputOption: 'RAW', data }),
    cache: 'no-store',
  });
  if (!updateRes.ok) {
    const text = await updateRes.text();
    if (updateRes.status === 403) {
      throw buildEditorPermissionError(sheetId, 'Sessions', text);
    }
    throw new Error(`Ghi cột khach_moi_emails thất bại (${updateRes.status}): ${text}`);
  }

  invalidateSheetsCache();
  return true;
}
