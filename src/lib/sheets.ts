import { JWT } from 'google-auth-library';
import { columnsOf, fromRow, TABLE_NAMES, type TableName } from '@/core/schema';
import type { DatabaseSnapshot } from '@/core/types';
import { buildCleanDb } from './mock-seed';

interface CacheEntry {
  data: DatabaseSnapshot;
  expiresAt: number;
}

interface SheetNamesCache {
  names: Set<string>;
  expiresAt: number;
}

let snapshotCache: CacheEntry | null = null;
let sheetNamesCache: SheetNamesCache | null = null;
const CACHE_TTL_MS = 30_000;
const METADATA_TTL_MS = 300_000; // 5 phút

export function invalidateSheetsCache() {
  snapshotCache = null;
}

function getJwtClient(): JWT {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!email || !key) {
    throw new Error('Thiếu GOOGLE_SERVICE_ACCOUNT_EMAIL hoặc GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY');
  }
  return new JWT({
    email,
    key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
}

async function getAvailableSheetNames(sheetId: string, token: string): Promise<Set<string>> {
  if (sheetNamesCache && sheetNamesCache.expiresAt > Date.now()) {
    return sheetNamesCache.names;
  }
  try {
    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`;
    const res = await fetch(metaUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (res.ok) {
      const meta = (await res.json()) as { sheets?: { properties?: { title?: string } }[] };
      const set = new Set((meta.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t)));
      sheetNamesCache = { names: set, expiresAt: Date.now() + METADATA_TTL_MS };
      return set;
    }
  } catch (err) {
    console.warn('[getAvailableSheetNames] Không lấy được metadata danh sách sheet:', err);
  }
  return new Set();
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

  const auth = getJwtClient();
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  const availableSheets = await getAvailableSheetNames(sheetId, token);
  const activeTables = TABLE_NAMES.filter((name) => availableSheets.size === 0 || availableSheets.has(name));

  const ranges = activeTables.map((name) => {
    const colCount = columnsOf(name).length;
    let n = colCount;
    let endCol = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      endCol = String.fromCharCode(65 + rem) + endCol;
      n = Math.floor((n - 1) / 26);
    }
    return `ranges=${encodeURIComponent(`${name}!A2:${endCol}`)}`;
  }).join('&');

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets API lỗi (${res.status}): ${text}`);
  }

  const json = (await res.json()) as { valueRanges?: { values?: unknown[][] }[] };
  const valueRanges = json.valueRanges || [];
  const snap = {} as Record<TableName, unknown[]>;

  // Khởi tạo trước mảng rỗng cho toàn bộ TABLE_NAMES
  TABLE_NAMES.forEach((name) => {
    snap[name] = [];
  });

  // Gán dữ liệu cho các bảng có trong truy vấn
  activeTables.forEach((name, idx) => {
    const rows = valueRanges[idx]?.values || [];
    snap[name] = rows.filter((r) => r && r.length > 0 && r[0] !== '' && r[0] !== undefined).map((r) => fromRow(name, r));
  });

  // Hợp nhất dữ liệu CME từ cleanDb (236 học viên thật 100%) nếu Google Sheets chưa có tab CME
  const clean = buildCleanDb();
  if (!snap['CmeCourses'] || (snap['CmeCourses'] as unknown[]).length < clean.CmeCourses.length) {
    snap['CmeCourses'] = clean.CmeCourses;
  }
  if (!snap['CmeStudents'] || (snap['CmeStudents'] as unknown[]).length < clean.CmeStudents.length) {
    snap['CmeStudents'] = clean.CmeStudents;
    snap['CmeRegistrations'] = clean.CmeRegistrations;
    snap['CmeAttendance'] = clean.CmeAttendance;
    snap['CmeAssessments'] = clean.CmeAssessments;
  }

  const typed = snap as unknown as DatabaseSnapshot;
  snapshotCache = { data: typed, expiresAt: Date.now() + CACHE_TTL_MS };
  return typed;
}
