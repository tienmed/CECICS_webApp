import fs from 'node:fs';
import path from 'node:path';
import { JWT } from 'google-auth-library';
import {
  ALL_MONTHLY_REPORT_SECTION_KEYS,
  getDefaultDocxMeta,
  type MonthlyAdminMetrics,
  type MonthlyAdminReportRecord,
  type MonthlyReportDocxMeta,
  type MonthlyReportSectionKey,
  type MonthlyReportStatus,
  type MonthlyReportTemplateMode,
} from '@/core/monthly-report-types';

export const MONTHLY_REPORTS_FILE = path.join(process.cwd(), 'data', 'monthly_admin_reports.json');
export const MONTHLY_REPORTS_SHEET_TAB = 'MonthlyAdminReports';

const SHEET_HEADERS = [
  'report_id',
  'month_key',
  'status',
  'included_sections_json',
  'template_mode',
  'docx_meta_json',
  'nhan_dinh_noi_bat',
  'kho_khan_vuong_mac',
  'kien_nghi_ke_hoach',
  'metrics_snapshot_json',
  'updated_by',
  'updated_at',
  'finalized_by',
  'finalized_at',
] as const;

export function isMonthlyReportSheetsEnabled(): boolean {
  return (
    process.env.DATA_MODE === 'sheets' &&
    Boolean(process.env.GOOGLE_SHEETS_ID) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
  );
}

function normalizeSections(raw?: unknown): MonthlyReportSectionKey[] {
  if (!Array.isArray(raw)) return [...ALL_MONTHLY_REPORT_SECTION_KEYS];
  const valid = new Set<string>(ALL_MONTHLY_REPORT_SECTION_KEYS);
  const out: MonthlyReportSectionKey[] = [];
  for (const item of raw) {
    const k = String(item || '').trim();
    if (valid.has(k) && !out.includes(k as MonthlyReportSectionKey)) {
      out.push(k as MonthlyReportSectionKey);
    }
  }
  return out.length > 0 ? out : [...ALL_MONTHLY_REPORT_SECTION_KEYS];
}

function normalizeTemplateMode(raw?: unknown): MonthlyReportTemplateMode {
  return raw === 'giao_ban_noi_bo' ? 'giao_ban_noi_bo' : 'truong_bgh';
}

function normalizeStatus(raw?: unknown): MonthlyReportStatus {
  return raw === 'finalized' ? 'finalized' : 'draft';
}

function sortReportsDesc(reports: MonthlyAdminReportRecord[]): MonthlyAdminReportRecord[] {
  return [...reports].sort((a, b) => {
    const cmp = String(b.month_key || '').localeCompare(String(a.month_key || ''));
    if (cmp !== 0) return cmp;
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });
}

function readLocalJsonFile(): MonthlyAdminReportRecord[] {
  try {
    if (!fs.existsSync(MONTHLY_REPORTS_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(MONTHLY_REPORTS_FILE, 'utf-8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortReportsDesc(parsed as MonthlyAdminReportRecord[]);
  } catch (err) {
    console.warn('[monthly-report-storage] Không đọc được data/monthly_admin_reports.json:', err);
    return [];
  }
}

function writeLocalJsonFileAtomic(reports: MonthlyAdminReportRecord[]): void {
  const dir = path.dirname(MONTHLY_REPORTS_FILE);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${MONTHLY_REPORTS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(sortReportsDesc(reports), null, 2), 'utf-8');
  fs.renameSync(tempPath, MONTHLY_REPORTS_FILE);
}

function getReadWriteJwtClient(): JWT {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!email || !key) {
    throw new Error('Thiếu GOOGLE_SERVICE_ACCOUNT_EMAIL hoặc GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY');
  }
  return new JWT({
    email,
    key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

function buildEditorPermissionError(sheetId: string, detail: string): Error {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '<GOOGLE_SERVICE_ACCOUNT_EMAIL>';
  return new Error(
    `Không có quyền ghi Google Sheets tab "${MONTHLY_REPORTS_SHEET_TAB}" trên Sheet ${sheetId}. ` +
      `Vui lòng cấp quyền Editor cho Service Account (${email}) trên Google Sheet này. Chi tiết: ${detail}`
  );
}

async function getSheetTitles(sheetId: string, token: string): Promise<Set<string>> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}?fields=sheets.properties.title`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets metadata lỗi (${res.status}): ${text}`);
  }
  const meta = (await res.json()) as { sheets?: { properties?: { title?: string } }[] };
  return new Set(
    (meta.sheets || []).map((s) => s.properties?.title).filter((t): t is string => Boolean(t))
  );
}

async function ensureSheetTabExists(sheetId: string, token: string): Promise<boolean> {
  const titles = await getSheetTitles(sheetId, token);
  if (titles.has(MONTHLY_REPORTS_SHEET_TAB)) {
    return true;
  }
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}:batchUpdate`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title: MONTHLY_REPORTS_SHEET_TAB } } }],
    }),
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403) {
      throw buildEditorPermissionError(sheetId, text);
    }
    throw new Error(`Không tạo được tab ${MONTHLY_REPORTS_SHEET_TAB} (${res.status}): ${text}`);
  }
  return false;
}

function parseSheetRow(row: unknown[]): MonthlyAdminReportRecord | null {
  const report_id = String(row[0] ?? '').trim();
  const month_key = String(row[1] ?? '').trim();
  if (!report_id || !month_key) return null;

  const template_mode = normalizeTemplateMode(row[4]);
  let included_sections: MonthlyReportSectionKey[] = [...ALL_MONTHLY_REPORT_SECTION_KEYS];
  let docx_meta: MonthlyReportDocxMeta = getDefaultDocxMeta(month_key, template_mode);
  let metrics_snapshot: MonthlyAdminMetrics | null = null;

  try {
    const parsed = JSON.parse(String(row[3] ?? '[]'));
    included_sections = normalizeSections(parsed);
  } catch {
    included_sections = [...ALL_MONTHLY_REPORT_SECTION_KEYS];
  }

  try {
    const parsed = JSON.parse(String(row[5] ?? '{}'));
    if (parsed && typeof parsed === 'object') {
      docx_meta = { ...docx_meta, ...parsed };
    }
  } catch {
    // giữ default
  }

  try {
    const parsed = JSON.parse(String(row[9] ?? 'null'));
    if (parsed && typeof parsed === 'object') {
      metrics_snapshot = parsed as MonthlyAdminMetrics;
    }
  } catch {
    metrics_snapshot = null;
  }

  if (!metrics_snapshot) return null;

  const finalized_by = String(row[12] ?? '').trim() || undefined;
  const finalized_at = String(row[13] ?? '').trim() || undefined;

  return {
    report_id,
    month_key,
    status: normalizeStatus(row[2]),
    included_sections,
    template_mode,
    docx_meta,
    nhan_dinh_noi_bat: String(row[6] ?? ''),
    kho_khan_vuong_mac: String(row[7] ?? ''),
    kien_nghi_ke_hoach: String(row[8] ?? ''),
    metrics_snapshot,
    updated_by: String(row[10] ?? '').trim(),
    updated_at: String(row[11] ?? '').trim(),
    ...(finalized_by ? { finalized_by } : {}),
    ...(finalized_at ? { finalized_at } : {}),
  };
}

function toSheetRow(r: MonthlyAdminReportRecord): string[] {
  return [
    r.report_id,
    r.month_key,
    r.status,
    JSON.stringify(r.included_sections || ALL_MONTHLY_REPORT_SECTION_KEYS),
    r.template_mode,
    JSON.stringify(r.docx_meta || getDefaultDocxMeta(r.month_key, r.template_mode)),
    r.nhan_dinh_noi_bat || '',
    r.kho_khan_vuong_mac || '',
    r.kien_nghi_ke_hoach || '',
    JSON.stringify(r.metrics_snapshot),
    r.updated_by || '',
    r.updated_at || '',
    r.finalized_by || '',
    r.finalized_at || '',
  ];
}

async function readFromSheets(): Promise<MonthlyAdminReportRecord[]> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const auth = getReadWriteJwtClient();
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  const titles = await getSheetTitles(sheetId, token);
  if (!titles.has(MONTHLY_REPORTS_SHEET_TAB)) {
    try {
      await ensureSheetTabExists(sheetId, token);
    } catch (err) {
      console.warn(
        `[monthly-report-storage] Tab ${MONTHLY_REPORTS_SHEET_TAB} chưa tồn tại và không tự tạo được:`,
        err
      );
    }
    return [];
  }

  const range = encodeURIComponent(`${MONTHLY_REPORTS_SHEET_TAB}!A2:N`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Đọc tab ${MONTHLY_REPORTS_SHEET_TAB} thất bại (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { values?: unknown[][] };
  const reports: MonthlyAdminReportRecord[] = [];
  for (const row of json.values || []) {
    const item = parseSheetRow(row);
    if (item) reports.push(item);
  }
  return sortReportsDesc(reports);
}

async function writeToSheets(reports: MonthlyAdminReportRecord[]): Promise<void> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const auth = getReadWriteJwtClient();
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  await ensureSheetTabExists(sheetId, token);

  const clearRange = encodeURIComponent(`${MONTHLY_REPORTS_SHEET_TAB}!A:N`);
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${clearRange}:clear`;
  const clearRes = await fetch(clearUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!clearRes.ok) {
    const text = await clearRes.text();
    if (clearRes.status === 403) {
      throw buildEditorPermissionError(sheetId, text);
    }
    throw new Error(`Clear tab ${MONTHLY_REPORTS_SHEET_TAB} thất bại (${clearRes.status}): ${text}`);
  }

  const sorted = sortReportsDesc(reports);
  const values: string[][] = [Array.from(SHEET_HEADERS), ...sorted.map(toSheetRow)];
  const writeRange = encodeURIComponent(`${MONTHLY_REPORTS_SHEET_TAB}!A1`);
  const writeUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${writeRange}?valueInputOption=RAW`;
  const writeRes = await fetch(writeUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values }),
    cache: 'no-store',
  });
  if (!writeRes.ok) {
    const text = await writeRes.text();
    if (writeRes.status === 403) {
      throw buildEditorPermissionError(sheetId, text);
    }
    throw new Error(`Ghi tab ${MONTHLY_REPORTS_SHEET_TAB} thất bại (${writeRes.status}): ${text}`);
  }
}

export async function listMonthlyReports(): Promise<{
  reports: MonthlyAdminReportRecord[];
  storageMode: 'local' | 'sheets';
}> {
  if (isMonthlyReportSheetsEnabled()) {
    try {
      const reports = await readFromSheets();
      return { reports, storageMode: 'sheets' };
    } catch (err) {
      if (process.env.VERCEL !== '1') {
        console.warn(
          '[monthly-report-storage] Lỗi kết nối Google Sheets trên local, fallback đọc data/monthly_admin_reports.json:',
          err
        );
        return { reports: readLocalJsonFile(), storageMode: 'local' };
      }
      throw err;
    }
  }
  return { reports: readLocalJsonFile(), storageMode: 'local' };
}

export async function getMonthlyReport(monthKey: string): Promise<{
  report: MonthlyAdminReportRecord | null;
  storageMode: 'local' | 'sheets';
}> {
  const { reports, storageMode } = await listMonthlyReports();
  const found = reports.find((r) => r.month_key === monthKey) || null;
  return { report: found, storageMode };
}

export async function upsertMonthlyReport(record: MonthlyAdminReportRecord): Promise<{
  report: MonthlyAdminReportRecord;
  storageMode: 'local' | 'sheets';
}> {
  const { reports: existing } = await listMonthlyReports();
  const nextList = existing.filter(
    (r) => r.month_key !== record.month_key && r.report_id !== record.report_id
  );
  nextList.push(record);
  const sorted = sortReportsDesc(nextList);

  if (isMonthlyReportSheetsEnabled()) {
    await writeToSheets(sorted);
    if (process.env.VERCEL !== '1') {
      try {
        writeLocalJsonFileAtomic(sorted);
      } catch (err) {
        console.warn(
          '[monthly-report-storage] Không ghi được bản sao local data/monthly_admin_reports.json:',
          err
        );
      }
    }
    return { report: record, storageMode: 'sheets' };
  }

  writeLocalJsonFileAtomic(sorted);
  return { report: record, storageMode: 'local' };
}
