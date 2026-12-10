import { JWT } from 'google-auth-library';

export type SheetsScope = 'readonly' | 'readwrite';
export type FetchLike = typeof fetch;

interface SheetTitlesCache {
  sheetId: string;
  names: Set<string>;
  expiresAt: number;
}

const METADATA_TTL_MS = 300_000; // 5 phút
let sheetTitlesCache: SheetTitlesCache | null = null;

export function invalidateSheetTitlesCache(): void {
  sheetTitlesCache = null;
}

export function isSheetsStorageConfigured(): boolean {
  return (
    process.env.DATA_MODE === 'sheets' &&
    Boolean(process.env.GOOGLE_SHEETS_ID) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
  );
}

export function columnIndexToLetter(colCount: number): string {
  let n = Math.max(1, Math.floor(colCount));
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function buildEditorPermissionError(sheetId: string, tabName: string, detail: string): Error {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '<GOOGLE_SERVICE_ACCOUNT_EMAIL>';
  return new Error(
    `Không có quyền ghi Google Sheets tab "${tabName}" trên Sheet ${sheetId}. ` +
      `Vui lòng cấp quyền Editor cho Service Account (${email}) trên Google Sheet này. Chi tiết: ${detail}`
  );
}

export function createSheetsJwtClient(scope: SheetsScope = 'readwrite'): JWT {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!email || !key) {
    throw new Error('Thiếu GOOGLE_SERVICE_ACCOUNT_EMAIL hoặc GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY');
  }
  return new JWT({
    email,
    key,
    scopes: [
      scope === 'readonly'
        ? 'https://www.googleapis.com/auth/spreadsheets.readonly'
        : 'https://www.googleapis.com/auth/spreadsheets',
    ],
  });
}

export async function getSheetsAccessToken(scope: SheetsScope = 'readwrite'): Promise<string> {
  const { token } = await createSheetsJwtClient(scope).getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');
  return token;
}

export async function getSheetTitles(
  sheetId: string,
  token: string,
  options?: { bypassCache?: boolean; fetchImpl?: FetchLike }
): Promise<Set<string>> {
  const now = Date.now();
  if (
    !options?.bypassCache &&
    sheetTitlesCache &&
    sheetTitlesCache.sheetId === sheetId &&
    sheetTitlesCache.expiresAt > now
  ) {
    return sheetTitlesCache.names;
  }

  const fetchFn = options?.fetchImpl || fetch;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets metadata lỗi (${res.status}): ${text}`);
  }
  const meta = (await res.json()) as { sheets?: { properties?: { title?: string } }[] };
  const names = new Set(
    (meta.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
  );
  sheetTitlesCache = { sheetId, names, expiresAt: now + METADATA_TTL_MS };
  return names;
}

/**
 * Ensures a tab exists on Google Sheets, creating it (and optionally writing headers) if absent.
 * Returns true if the tab already existed, false if newly created.
 */
export async function ensureSheetTab(
  sheetId: string,
  token: string,
  tabName: string,
  headers?: readonly string[],
  options?: { fetchImpl?: FetchLike }
): Promise<boolean> {
  const fetchFn = options?.fetchImpl || fetch;
  const titles = await getSheetTitles(sheetId, token, { fetchImpl: fetchFn });
  if (titles.has(tabName)) {
    return true;
  }

  const addUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`;
  const addRes = await fetchFn(addUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title: tabName } } }],
    }),
    cache: 'no-store',
  });

  if (!addRes.ok) {
    const text = await addRes.text();
    if (addRes.status === 403) {
      throw buildEditorPermissionError(sheetId, tabName, text);
    }
    throw new Error(`Không tạo được tab ${tabName} trên Google Sheets (${addRes.status}): ${text}`);
  }

  titles.add(tabName);

  if (headers && headers.length > 0) {
    const headerUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`${tabName}!A1`)}?valueInputOption=RAW`;
    await fetchFn(headerUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [Array.from(headers)] }),
      cache: 'no-store',
    });
  }

  return false;
}

export async function readSheetTabRows(
  sheetId: string,
  token: string,
  tabName: string,
  endCol: string,
  options?: { fetchImpl?: FetchLike; createIfMissing?: boolean; headers?: readonly string[] }
): Promise<unknown[][]> {
  const fetchFn = options?.fetchImpl || fetch;

  if (options?.createIfMissing) {
    const titles = await getSheetTitles(sheetId, token, { fetchImpl: fetchFn });
    if (!titles.has(tabName)) {
      try {
        await ensureSheetTab(sheetId, token, tabName, options.headers, { fetchImpl: fetchFn });
      } catch (err) {
        console.warn(`[sheets-client] Tab ${tabName} chưa tồn tại và không tự tạo được:`, err);
      }
      return [];
    }
  }

  const range = encodeURIComponent(`${tabName}!A2:${endCol}`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (res.status === 400) return [];
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Đọc tab ${tabName} thất bại (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { values?: unknown[][] };
  return (json.values || []).filter((r) => r && r.length > 0 && r[0] !== '' && r[0] !== undefined);
}

export async function replaceSheetTabRows(
  sheetId: string,
  token: string,
  tabName: string,
  headers: readonly string[],
  rows: (string | number)[][],
  options?: { endCol?: string; fetchImpl?: FetchLike }
): Promise<void> {
  const fetchFn = options?.fetchImpl || fetch;
  const endCol = options?.endCol || columnIndexToLetter(headers.length);

  await ensureSheetTab(sheetId, token, tabName, headers, { fetchImpl: fetchFn });

  const clearRange = encodeURIComponent(`${tabName}!A:${endCol}`);
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${clearRange}:clear`;
  const clearRes = await fetchFn(clearUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!clearRes.ok) {
    const text = await clearRes.text();
    if (clearRes.status === 403) {
      throw buildEditorPermissionError(sheetId, tabName, text);
    }
    throw new Error(`Clear tab ${tabName} thất bại (${clearRes.status}): ${text}`);
  }

  const values = [Array.from(headers), ...rows];
  const writeRange = encodeURIComponent(`${tabName}!A1`);
  const writeUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${writeRange}?valueInputOption=RAW`;
  const writeRes = await fetchFn(writeUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
    cache: 'no-store',
  });
  if (!writeRes.ok) {
    const text = await writeRes.text();
    if (writeRes.status === 403) {
      throw buildEditorPermissionError(sheetId, tabName, text);
    }
    throw new Error(`Ghi tab ${tabName} thất bại (${writeRes.status}): ${text}`);
  }
}

export async function batchGetSheetRanges(
  sheetId: string,
  token: string,
  ranges: string[],
  options?: { fetchImpl?: FetchLike }
): Promise<{ values?: unknown[][] }[]> {
  if (ranges.length === 0) return [];
  const fetchFn = options?.fetchImpl || fetch;
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets API lỗi (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { valueRanges?: { values?: unknown[][] }[] };
  return json.valueRanges || [];
}
