import fs from 'node:fs';
import path from 'node:path';
import { JWT } from 'google-auth-library';
import {
  type BncAssignment,
  type BncGender,
  type BncStatus,
  type BncTargetKind,
  type StandardizedPatient,
  normalizeBncName,
} from '@/core/bnc-types';
import { nowVnIso } from '@/core/time';

export const BNC_PATIENTS_FILE = path.join(process.cwd(), 'data', 'standardized_patients.json');
export const BNC_ASSIGNMENTS_FILE = path.join(process.cwd(), 'data', 'bnc_assignments.json');

export const BNC_SHEET_TAB = 'StandardizedPatients';
export const BNC_ASSIGNMENTS_SHEET_TAB = 'BncAssignments';

const PATIENT_HEADERS = [
  'bnc_id',
  'stt',
  'ho_ten',
  'gioi_tinh',
  'nam_sinh',
  'so_dien_thoai',
  'ky_nang_vai_dien',
  'nam_hop_dong',
  'trang_thai',
  'ly_do_huy',
  'ghi_chu',
  'tao_luc',
  'cap_nhat_luc',
  'cap_nhat_boi',
] as const;

const ASSIGNMENT_HEADERS = [
  'assignment_id',
  'target_kind',
  'target_id',
  'ngay',
  'gio_bd',
  'gio_kt',
  'tieu_de_buoi',
  'lop',
  'phong',
  'bnc_id',
  'vai_dien',
  'ghi_chu',
  'trang_thai',
  'tao_boi',
  'tao_luc',
  'cap_nhat_luc',
] as const;

function isSheetsEnabled(): boolean {
  return (
    process.env.DATA_MODE === 'sheets' &&
    Boolean(process.env.GOOGLE_SHEETS_ID) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
  );
}

function getWriteJwt(): JWT {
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

async function getAccessToken(): Promise<string> {
  const { token } = await getWriteJwt().getAccessToken();
  if (!token) throw new Error('Không lấy được access token Service Account');
  return token;
}

async function ensureSheetTab(sheetId: string, token: string, tabName: string, headers: readonly string[]) {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`;
  const metaRes = await fetch(metaUrl, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!metaRes.ok) {
    throw new Error(`Không đọc được metadata Google Sheets (${metaRes.status})`);
  }
  const meta = (await metaRes.json()) as { sheets?: { properties?: { title?: string } }[] };
  const exists = (meta.sheets || []).some((s) => s.properties?.title === tabName);
  if (!exists) {
    const addUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`;
    const addRes = await fetch(addUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: tabName } } }],
      }),
    });
    if (!addRes.ok) {
      throw new Error(`Không tạo được tab ${tabName} trên Google Sheets (${addRes.status})`);
    }
    const headerUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`${tabName}!A1`)}?valueInputOption=RAW`;
    await fetch(headerUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [Array.from(headers)] }),
    });
  }
}

function normalizeGender(v: unknown): BncGender {
  const s = String(v || '').trim().toLowerCase();
  return s === 'nam' ? 'Nam' : 'Nữ';
}

function normalizeStatus(v: unknown): BncStatus {
  const s = String(v || '').trim();
  if (s === 'Tạm ngưng' || s === 'Đã hủy hợp đồng') return s;
  return 'Đang hoạt động';
}

function patientFromRow(r: unknown[]): StandardizedPatient {
  return {
    bnc_id: String(r[0] || ''),
    stt: Number(r[1]) || 0,
    ho_ten: normalizeBncName(String(r[2] || '')),
    gioi_tinh: normalizeGender(r[3]),
    nam_sinh: Number(r[4]) || 0,
    so_dien_thoai: String(r[5] || ''),
    ky_nang_vai_dien: String(r[6] || ''),
    nam_hop_dong: Number(r[7]) || 2026,
    trang_thai: normalizeStatus(r[8]),
    ly_do_huy: String(r[9] || ''),
    ghi_chu: String(r[10] || ''),
    tao_luc: String(r[11] || ''),
    cap_nhat_luc: String(r[12] || ''),
    cap_nhat_boi: String(r[13] || ''),
  };
}

function patientToRow(p: StandardizedPatient): (string | number)[] {
  return [
    p.bnc_id,
    p.stt,
    normalizeBncName(p.ho_ten),
    p.gioi_tinh,
    p.nam_sinh,
    p.so_dien_thoai || '',
    p.ky_nang_vai_dien || '',
    p.nam_hop_dong || 2026,
    p.trang_thai,
    p.ly_do_huy || '',
    p.ghi_chu || '',
    p.tao_luc || '',
    p.cap_nhat_luc || '',
    p.cap_nhat_boi || '',
  ];
}

function assignmentFromRow(r: unknown[]): BncAssignment {
  return {
    assignment_id: String(r[0] || ''),
    target_kind: (String(r[1] || 'session') === 'sim_class' ? 'sim_class' : 'session') as BncTargetKind,
    target_id: String(r[2] || ''),
    ngay: String(r[3] || ''),
    gio_bd: String(r[4] || ''),
    gio_kt: String(r[5] || ''),
    tieu_de_buoi: String(r[6] || ''),
    lop: String(r[7] || ''),
    phong: String(r[8] || ''),
    bnc_id: String(r[9] || ''),
    vai_dien: String(r[10] || ''),
    ghi_chu: String(r[11] || ''),
    trang_thai: String(r[12] || '') === 'Đã hủy' ? 'Đã hủy' : 'Đã điều phối',
    tao_boi: String(r[13] || ''),
    tao_luc: String(r[14] || ''),
    cap_nhat_luc: String(r[15] || ''),
  };
}

function assignmentToRow(a: BncAssignment): string[] {
  return [
    a.assignment_id,
    a.target_kind,
    a.target_id,
    a.ngay,
    a.gio_bd,
    a.gio_kt,
    a.tieu_de_buoi || '',
    a.lop || '',
    a.phong || '',
    a.bnc_id,
    a.vai_dien || '',
    a.ghi_chu || '',
    a.trang_thai,
    a.tao_boi || '',
    a.tao_luc || '',
    a.cap_nhat_luc || '',
  ];
}

export function readLocalPatients(): StandardizedPatient[] {
  try {
    if (!fs.existsSync(BNC_PATIENTS_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(BNC_PATIENTS_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function writeLocalPatients(items: StandardizedPatient[]) {
  try {
    fs.mkdirSync(path.dirname(BNC_PATIENTS_FILE), { recursive: true });
    fs.writeFileSync(BNC_PATIENTS_FILE, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    // Trên Vercel serverless filesystem chỉ đọc — bỏ qua ghi cục bộ khi đã ghi Sheets
    console.warn('[bnc-storage] Không ghi được file cục bộ standardized_patients.json:', err);
  }
}

export function readLocalAssignments(): BncAssignment[] {
  try {
    if (!fs.existsSync(BNC_ASSIGNMENTS_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(BNC_ASSIGNMENTS_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function writeLocalAssignments(items: BncAssignment[]) {
  try {
    fs.mkdirSync(path.dirname(BNC_ASSIGNMENTS_FILE), { recursive: true });
    fs.writeFileSync(BNC_ASSIGNMENTS_FILE, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    console.warn('[bnc-storage] Không ghi được file cục bộ bnc_assignments.json:', err);
  }
}

async function readSheetRows(tabName: string): Promise<unknown[][] | null> {
  if (!isSheetsEnabled()) return null;
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getAccessToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`${tabName}!A2:P`)}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (res.status === 400) return []; // Tab chưa tồn tại
  if (!res.ok) {
    throw new Error(`Sheets read ${tabName} lỗi (${res.status})`);
  }
  const data = (await res.json()) as { values?: unknown[][] };
  return (data.values || []).filter((r) => r && r.length > 0 && r[0]);
}

async function replaceSheetRows(tabName: string, headers: readonly string[], rows: (string | number)[][]) {
  if (!isSheetsEnabled()) return;
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getAccessToken();
  await ensureSheetTab(sheetId, token, tabName, headers);

  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`${tabName}!A1:P`)}:clear`;
  await fetch(clearUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });

  const values = [Array.from(headers), ...rows];
  const putUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`${tabName}!A1`)}?valueInputOption=RAW`;
  const putRes = await fetch(putUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  });
  if (!putRes.ok) {
    throw new Error(`Sheets write ${tabName} lỗi (${putRes.status})`);
  }
}

export async function loadBncPatients(): Promise<StandardizedPatient[]> {
  const localSeed = readLocalPatients();
  if (!isSheetsEnabled()) return localSeed;

  try {
    const rows = await readSheetRows(BNC_SHEET_TAB);
    if (rows && rows.length > 0) {
      return rows.map(patientFromRow).sort((a, b) => a.stt - b.stt || a.bnc_id.localeCompare(b.bnc_id));
    }
    // Tự động đẩy danh sách 43 BNC ký HĐ 2026 lên tab StandardizedPatients nếu tab còn trống
    if (localSeed.length > 0) {
      await replaceSheetRows(BNC_SHEET_TAB, PATIENT_HEADERS, localSeed.map(patientToRow));
    }
    return localSeed;
  } catch (err) {
    console.warn('[bnc-storage] Fallback về danh sách BNC cục bộ:', err);
    return localSeed;
  }
}

export async function saveBncPatients(items: StandardizedPatient[]): Promise<StandardizedPatient[]> {
  const sorted = [...items]
    .sort((a, b) => a.stt - b.stt || a.bnc_id.localeCompare(b.bnc_id))
    .map((p, idx) => ({ ...p, stt: p.stt || idx + 1 }));
  writeLocalPatients(sorted);
  if (isSheetsEnabled()) {
    await replaceSheetRows(BNC_SHEET_TAB, PATIENT_HEADERS, sorted.map(patientToRow));
  }
  return sorted;
}

export async function loadBncAssignments(): Promise<BncAssignment[]> {
  const local = readLocalAssignments();
  if (!isSheetsEnabled()) return local;
  try {
    const rows = await readSheetRows(BNC_ASSIGNMENTS_SHEET_TAB);
    if (rows && rows.length > 0) {
      return rows.map(assignmentFromRow);
    }
    return local;
  } catch (err) {
    console.warn('[bnc-storage] Fallback về lịch điều phối BNC cục bộ:', err);
    return local;
  }
}

export async function saveBncAssignments(items: BncAssignment[]): Promise<BncAssignment[]> {
  writeLocalAssignments(items);
  if (isSheetsEnabled()) {
    await replaceSheetRows(BNC_ASSIGNMENTS_SHEET_TAB, ASSIGNMENT_HEADERS, items.map(assignmentToRow));
  }
  return items;
}

export function generateNextBncId(existing: StandardizedPatient[], year = 2026): string {
  const prefix = `BNC-${year}-`;
  let max = 0;
  for (const p of existing) {
    if (p.bnc_id.startsWith(prefix)) {
      const n = Number(p.bnc_id.slice(prefix.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

export function generateAssignmentId(now = new Date()): string {
  return `BNCA-${now.getTime()}-${Math.floor(Math.random() * 10000)}`;
}

export function makeBncTimestamp(now = new Date()): string {
  return nowVnIso(now);
}
