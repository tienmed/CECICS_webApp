import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { EofficeOutboxItem, EofficeOutboxStatus } from '@/core/eoffice-types';
import {
  getSheetsAccessToken,
  isSheetsStorageConfigured,
  readJsonArrayFile,
  readSheetTabRows,
  replaceSheetTabRows,
  resolveLocalDataPath,
  writeJsonFileAtomic,
} from './storage';

export const EOFFICE_OUTBOX_FILE = path.join(process.cwd(), 'data', 'eoffice_outbox.json');
export const EOFFICE_OUTBOX_FILES_DIR = path.join(process.cwd(), 'data', 'eoffice_outbox_files');
export const EOFFICE_OUTBOX_SHEET_TAB = 'EofficeOutbox';
export const EOFFICE_OUTBOX_FILES_SHEET_TAB = 'EofficeOutboxFiles';

export const MAX_OUTBOX_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB (an toàn cho Vercel Serverless & Sheets)
const SHEETS_BASE64_CHUNK_SIZE = 40_000;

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
  'attachment_filename',
  'attachment_mime',
  'attachment_size',
] as const;

const FILES_SHEET_HEADERS = [
  'outbox_id',
  'filename',
  'mime_type',
  'size_bytes',
  'chunk_index',
  'chunk_data',
] as const;

export interface OutboxAttachmentPayload {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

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
  attachment_file?: OutboxAttachmentPayload;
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

export function sanitizeAttachmentFilename(rawName: string): string {
  const base = path.basename(String(rawName || 'van-ban.pdf')).trim();
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/\s+/g, ' ');
  return cleaned.slice(0, 140) || 'van-ban.pdf';
}

function normalizeOutboxStatus(raw?: string): EofficeOutboxStatus {
  if (
    raw === 'pushing' ||
    raw === 'draft_saved_on_eo' ||
    raw === 'published_on_eo' ||
    raw === 'failed'
  ) {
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
  const sizeRaw = Number(row[23]);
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
    attachment_filename: opt(21),
    attachment_mime: opt(22),
    attachment_size: Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : undefined,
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
    item.attachment_filename || '',
    item.attachment_mime || '',
    item.attachment_size ? String(item.attachment_size) : '',
  ];
}

function readLocalFile(): EofficeOutboxItem[] {
  return sortByNewest(readJsonArrayFile<EofficeOutboxItem>(EOFFICE_OUTBOX_FILE, 'eoffice-outbox'));
}

function writeLocalFileAtomic(items: EofficeOutboxItem[]): void {
  writeJsonFileAtomic(EOFFICE_OUTBOX_FILE, items, { logTag: 'eoffice-outbox' });
}

function resolveLocalAttachmentPath(outboxId: string, filename: string): string {
  const safeId = outboxId.replace(/[^A-Za-z0-9_-]/g, '');
  const safeName = sanitizeAttachmentFilename(filename);
  const baseDir = resolveLocalDataPath(['eoffice_outbox_files']);
  const fullPath = path.resolve(baseDir, safeId, safeName);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    throw new Error('Đường dẫn tệp đính kèm không hợp lệ.');
  }
  return fullPath;
}

function saveLocalAttachment(outboxId: string, file: OutboxAttachmentPayload): string {
  const fullPath = resolveLocalAttachmentPath(outboxId, file.filename);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, file.buffer);
  return fullPath;
}

async function saveAttachmentToSheets(outboxId: string, file: OutboxAttachmentPayload): Promise<void> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  const existingRows = await readSheetTabRows(sheetId, token, EOFFICE_OUTBOX_FILES_SHEET_TAB, 'F', {
    createIfMissing: true,
    headers: FILES_SHEET_HEADERS,
  });

  const keptRows = existingRows
    .filter((r) => String(r[0] ?? '').trim() !== outboxId)
    .map((r) => [
      String(r[0] ?? ''),
      String(r[1] ?? ''),
      String(r[2] ?? ''),
      String(r[3] ?? ''),
      String(r[4] ?? ''),
      String(r[5] ?? ''),
    ]);

  const b64 = file.buffer.toString('base64');
  const safeName = sanitizeAttachmentFilename(file.filename);
  const newRows: string[][] = [];
  for (let offset = 0, idx = 0; offset < b64.length; offset += SHEETS_BASE64_CHUNK_SIZE, idx += 1) {
    newRows.push([
      outboxId,
      safeName,
      file.mimeType || 'application/octet-stream',
      String(file.buffer.length),
      String(idx),
      b64.slice(offset, offset + SHEETS_BASE64_CHUNK_SIZE),
    ]);
  }
  if (newRows.length === 0) {
    newRows.push([outboxId, safeName, file.mimeType || 'application/octet-stream', '0', '0', '']);
  }

  await replaceSheetTabRows(
    sheetId,
    token,
    EOFFICE_OUTBOX_FILES_SHEET_TAB,
    FILES_SHEET_HEADERS,
    [...keptRows, ...newRows],
    { endCol: 'F' }
  );
}

export async function readEofficeOutboxAttachment(
  outboxId: string
): Promise<{ filename: string; mimeType: string; buffer: Buffer } | null> {
  const { items, storageMode } = await readEofficeOutbox();
  const target = items.find((i) => i.outbox_id === outboxId);
  if (!target) return null;

  if (storageMode === 'sheets') {
    const sheetId = process.env.GOOGLE_SHEETS_ID!;
    const token = await getSheetsAccessToken('readwrite');
    const rows = await readSheetTabRows(sheetId, token, EOFFICE_OUTBOX_FILES_SHEET_TAB, 'F', {
      createIfMissing: true,
      headers: FILES_SHEET_HEADERS,
    });
    const matched = rows
      .filter((r) => String(r[0] ?? '').trim() === outboxId)
      .sort((a, b) => Number(a[4] ?? 0) - Number(b[4] ?? 0));
    if (matched.length > 0) {
      const filename = sanitizeAttachmentFilename(
        String(matched[0][1] ?? target.attachment_filename ?? 'van-ban.pdf')
      );
      const mimeType = String(matched[0][2] ?? target.attachment_mime ?? 'application/octet-stream');
      const b64 = matched.map((r) => String(r[5] ?? '')).join('');
      return { filename, mimeType, buffer: Buffer.from(b64, 'base64') };
    }
  }

  // Fallback đọc file local nếu có
  if (target.attachment_filename) {
    const localPath = resolveLocalAttachmentPath(outboxId, target.attachment_filename);
    if (fs.existsSync(localPath)) {
      return {
        filename: sanitizeAttachmentFilename(target.attachment_filename),
        mimeType: target.attachment_mime || 'application/octet-stream',
        buffer: fs.readFileSync(localPath),
      };
    }
  }
  return null;
}

async function readFromSheets(): Promise<EofficeOutboxItem[]> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  const rows = await readSheetTabRows(sheetId, token, EOFFICE_OUTBOX_SHEET_TAB, 'X', {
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
    { endCol: 'X' }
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
  if (input.attachment_file && input.attachment_file.buffer.length > MAX_OUTBOX_ATTACHMENT_BYTES) {
    throw new Error('Tệp đính kèm vượt quá dung lượng tối đa 3 MB.');
  }

  const nowIso = new Date().toISOString();
  const compactDate = nowIso.slice(0, 10).replace(/-/g, '');
  const shortHex = crypto.randomBytes(3).toString('hex').toUpperCase();
  const outboxId = `EO-OUT-${compactDate}-${shortHex}`;

  let savedLocalAttachmentPath = input.attachment_path?.trim() || undefined;
  let attachmentFilename: string | undefined;
  let attachmentMime: string | undefined;
  let attachmentSize: number | undefined;

  if (input.attachment_file && input.attachment_file.buffer.length > 0) {
    attachmentFilename = sanitizeAttachmentFilename(input.attachment_file.filename);
    attachmentMime = input.attachment_file.mimeType || 'application/octet-stream';
    attachmentSize = input.attachment_file.buffer.length;

    if (isSheetsStorageConfigured()) {
      await saveAttachmentToSheets(outboxId, input.attachment_file);
      if (process.env.VERCEL !== '1') {
        try {
          savedLocalAttachmentPath = saveLocalAttachment(outboxId, input.attachment_file);
        } catch (err) {
          console.warn('[eoffice-outbox] Không lưu được bản sao tệp local:', err);
        }
      }
    } else {
      savedLocalAttachmentPath = saveLocalAttachment(outboxId, input.attachment_file);
    }
  }

  const item: EofficeOutboxItem = {
    outbox_id: outboxId,
    title: input.title.trim(),
    book_name: input.book_name.trim(),
    doc_type: input.doc_type.trim(),
    doc_number: input.doc_number?.trim() || undefined,
    sign_date: input.sign_date?.trim() || undefined,
    signer_name: input.signer_name?.trim() || undefined,
    recipients_note: input.recipients_note?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    attachment_path: savedLocalAttachmentPath,
    attachment_filename: attachmentFilename,
    attachment_mime: attachmentMime,
    attachment_size: attachmentSize,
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

export interface RecordSyncedEofficeInput {
  title: string;
  book_name: string;
  doc_type: string;
  sign_date?: string;
  recipients_note?: string;
  notes?: string;
  attachment_filename?: string;
  attachment_mime?: string;
  attachment_size?: number;
  created_by_name: string;
  created_by_email: string;
  eo_doc_number: string;
  eo_response_id: string;
  eo_detail_url: string;
  eo_message: string;
}

/** Ghi nhận phiếu văn bản đi CHỈ SAU KHI E-Office đã xác nhận lưu thành công (có vbId thật). */
export async function recordSyncedEofficeDocument(
  input: RecordSyncedEofficeInput
): Promise<{ item: EofficeOutboxItem; storageMode: 'local' | 'sheets' }> {
  const nowIso = new Date().toISOString();
  const compactDate = nowIso.slice(0, 10).replace(/-/g, '');
  const shortHex = crypto.randomBytes(3).toString('hex').toUpperCase();
  const item: EofficeOutboxItem = {
    outbox_id: `EO-DOC-${compactDate}-${shortHex}`,
    title: input.title.trim(),
    book_name: input.book_name.trim(),
    doc_type: input.doc_type.trim(),
    doc_number: input.eo_doc_number || undefined,
    sign_date: input.sign_date?.trim() || undefined,
    recipients_note: input.recipients_note?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    attachment_filename: input.attachment_filename?.trim() || undefined,
    attachment_mime: input.attachment_mime?.trim() || undefined,
    attachment_size: input.attachment_size,
    created_by_name: input.created_by_name.trim(),
    created_by_email: input.created_by_email.trim(),
    status: 'draft_saved_on_eo',
    eo_doc_number: input.eo_doc_number.trim(),
    eo_response_id: input.eo_response_id.trim(),
    eo_detail_url: input.eo_detail_url.trim(),
    eo_message: input.eo_message.trim(),
    created_at: nowIso,
    updated_at: nowIso,
    pushed_at: nowIso,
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
