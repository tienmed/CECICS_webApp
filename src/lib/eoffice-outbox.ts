import crypto from 'node:crypto';
import path from 'node:path';
import type { EofficeOutboxItem, EofficeOutboxStatus } from '@/core/eoffice-types';
import {
  getSheetsAccessToken,
  isSheetsStorageConfigured,
  readJsonArrayFile,
  readSheetTabRows,
  replaceSheetTabRows,
  writeJsonFileAtomic,
} from './storage';

export const EOFFICE_OUTBOX_FILE = path.join(process.cwd(), 'data', 'eoffice_outbox.json');
export const EOFFICE_OUTBOX_SHEET_TAB = 'EofficeOutbox';

const SHEET_HEADERS = [
  'outbox_id',
  'title',
  'book_name',
  'doc_type',
  'doc_number',
  'sign_date',
  'signer_name',
  'recipients_note',
  'notes',
  'attachment_path',
  'created_by_name',
  'created_by_email',
  'status',
  'eo_doc_number',
  'eo_response_id',
  'eo_detail_url',
  'eo_message',
  'last_error',
  'created_at',
  'updated_at',
  'pushed_at',
] as const;

export interface CreateEofficeOutboxInput {
  title: string;
  book_name: string;
  doc_type: string;
  doc_number?: string;
  sign_date?: string;
  signer_name?: string;
  recipients_note?: string;
  notes?: string;
  attachment_path?: string;
  extra_attachment_paths?: string[];
  created_by_name: string;
  created_by_email: string;
}

export interface UpdateEofficeOutboxInput {
  status?: EofficeOutboxStatus;
  eo_doc_number?: string;
  eo_response_id?: string;
  eo_detail_url?: string;
  eo_message?: string;
  last_error?: string;
  pushed_at?: string;
}

function normalizeOutboxStatus(raw?: string): EofficeOutboxStatus {
  if (raw === 'pushing' || raw === 'draft_saved_on_eo' || raw === 'failed') {
    return raw;
  }
  return 'draft_pending';
}

function sortByNewest(items: EofficeOutboxItem[]): EofficeOutboxItem[] {
  return [...items].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

function parseSheetRow(row: unknown[]): EofficeOutboxItem | null {
  const outbox_id = String(row[0] ?? '').trim();
  if (!outbox_id) return null;
  const opt = (idx: number) => {
    const v = String(row[idx] ?? '').trim();
    return v || undefined;
  };
  return {
    outbox_id,
    title: String(row[1] ?? '').trim(),
    book_name: String(row[2] ?? '').trim(),
    doc_type: String(row[3] ?? '').trim(),
    doc_number: opt(4),
    sign_date: opt(5),
    signer_name: opt(6),
    recipients_note: opt(7),
    notes: opt(8),
    attachment_path: opt(9),
    created_by_name: String(row[10] ?? '').trim(),
    created_by_email: String(row[11] ?? '').trim(),
    status: normalizeOutboxStatus(String(row[12] ?? '').trim()),
    eo_doc_number: opt(13),
    eo_response_id: opt(14),
    eo_detail_url: opt(15),
    eo_message: opt(16),
    last_error: opt(17),
    created_at: String(row[18] ?? '').trim(),
    updated_at: String(row[19] ?? '').trim(),
    pushed_at: opt(20),
  };
}

function toSheetRow(item: EofficeOutboxItem): string[] {
  return [
    item.outbox_id,
    item.title,
    item.book_name,
    item.doc_type,
    item.doc_number || '',
    item.sign_date || '',
    item.signer_name || '',
    item.recipients_note || '',
    item.notes || '',
    item.attachment_path || '',
    item.created_by_name,
    item.created_by_email,
    item.status,
    item.eo_doc_number || '',
    item.eo_response_id || '',
    item.eo_detail_url || '',
    item.eo_message || '',
    item.last_error || '',
    item.created_at || '',
    item.updated_at || '',
    item.pushed_at || '',
  ];
}

function readLocalFile(): EofficeOutboxItem[] {
  return sortByNewest(readJsonArrayFile<EofficeOutboxItem>(EOFFICE_OUTBOX_FILE, 'eoffice-outbox'));
}

function writeLocalFileAtomic(items: EofficeOutboxItem[]): void {
  writeJsonFileAtomic(EOFFICE_OUTBOX_FILE, items, { logTag: 'eoffice-outbox' });
}

async function readFromSheets(): Promise<EofficeOutboxItem[]> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  const rows = await readSheetTabRows(sheetId, token, EOFFICE_OUTBOX_SHEET_TAB, 'U', {
    createIfMissing: true,
    headers: SHEET_HEADERS,
  });
  const items: EofficeOutboxItem[] = [];
  for (const row of rows) {
    const parsed = parseSheetRow(row);
    if (parsed) items.push(parsed);
  }
  return sortByNewest(items);
}

async function writeToSheets(items: EofficeOutboxItem[]): Promise<void> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  await replaceSheetTabRows(
    sheetId,
    token,
    EOFFICE_OUTBOX_SHEET_TAB,
    SHEET_HEADERS,
    items.map(toSheetRow),
    { endCol: 'U' }
  );
}

export async function readEofficeOutbox(): Promise<{
  items: EofficeOutboxItem[];
  storageMode: 'local' | 'sheets';
}> {
  if (isSheetsStorageConfigured()) {
    try {
      const items = await readFromSheets();
      return { items, storageMode: 'sheets' };
    } catch (err) {
      if (process.env.VERCEL !== '1') {
        console.warn(
          '[eoffice-outbox] Lỗi đọc Google Sheets trên local, fallback data/eoffice_outbox.json:',
          err
        );
        return { items: readLocalFile(), storageMode: 'local' };
      }
      throw err;
    }
  }
  return { items: readLocalFile(), storageMode: 'local' };
}

export async function saveEofficeOutbox(
  items: EofficeOutboxItem[]
): Promise<{ storageMode: 'local' | 'sheets' }> {
  if (isSheetsStorageConfigured()) {
    await writeToSheets(items);
    if (process.env.VERCEL !== '1') {
      try {
        writeLocalFileAtomic(items);
      } catch (err) {
        console.warn('[eoffice-outbox] Không ghi được bản sao local:', err);
      }
    }
    return { storageMode: 'sheets' };
  }
  writeLocalFileAtomic(items);
  return { storageMode: 'local' };
}

export async function enqueueEofficeOutboxItem(
  input: CreateEofficeOutboxInput
): Promise<{ item: EofficeOutboxItem; storageMode: 'local' | 'sheets' }> {
  const nowIso = new Date().toISOString();
  const compactDate = nowIso.slice(0, 10).replace(/-/g, '');
  const shortHex = crypto.randomBytes(3).toString('hex').toUpperCase();
  const item: EofficeOutboxItem = {
    outbox_id: `EO-OUT-${compactDate}-${shortHex}`,
    title: input.title.trim(),
    book_name: input.book_name.trim(),
    doc_type: input.doc_type.trim(),
    doc_number: input.doc_number?.trim() || undefined,
    sign_date: input.sign_date?.trim() || undefined,
    signer_name: input.signer_name?.trim() || undefined,
    recipients_note: input.recipients_note?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    attachment_path: input.attachment_path?.trim() || undefined,
    extra_attachment_paths: input.extra_attachment_paths?.filter((p) => p.trim()) || undefined,
    created_by_name: input.created_by_name.trim(),
    created_by_email: input.created_by_email.trim(),
    status: 'draft_pending',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { items: current } = await readEofficeOutbox();
  const { storageMode } = await saveEofficeOutbox([item, ...current]);
  return { item, storageMode };
}

export async function updateEofficeOutboxItem(
  outboxId: string,
  patch: UpdateEofficeOutboxInput
): Promise<{ item: EofficeOutboxItem; storageMode: 'local' | 'sheets' } | null> {
  const { items: current } = await readEofficeOutbox();
  const idx = current.findIndex((item) => item.outbox_id === outboxId);
  if (idx === -1) return null;

  const updated: EofficeOutboxItem = {
    ...current[idx],
    ...patch,
    updated_at: new Date().toISOString(),
  };
  const next = [...current];
  next[idx] = updated;
  const { storageMode } = await saveEofficeOutbox(next);
  return { item: updated, storageMode };
}
