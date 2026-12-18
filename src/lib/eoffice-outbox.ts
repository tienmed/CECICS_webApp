import crypto from 'node:crypto';
import path from 'node:path';
import type { EofficeOutboxItem, EofficeOutboxStatus } from '@/core/eoffice-types';
import { readJsonArrayFile, writeJsonFileAtomic } from './storage';

export const EOFFICE_OUTBOX_FILE = path.join(process.cwd(), 'data', 'eoffice_outbox.json');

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

export function readEofficeOutbox(): EofficeOutboxItem[] {
  return readJsonArrayFile<EofficeOutboxItem>(EOFFICE_OUTBOX_FILE, 'eoffice-outbox').sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
}

export function saveEofficeOutbox(items: EofficeOutboxItem[]): void {
  writeJsonFileAtomic(EOFFICE_OUTBOX_FILE, items, { logTag: 'eoffice-outbox' });
}

export function enqueueEofficeOutboxItem(input: CreateEofficeOutboxInput): EofficeOutboxItem {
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

  const current = readEofficeOutbox();
  saveEofficeOutbox([item, ...current]);
  return item;
}

export function updateEofficeOutboxItem(
  outboxId: string,
  patch: UpdateEofficeOutboxInput
): EofficeOutboxItem | null {
  const current = readEofficeOutbox();
  const idx = current.findIndex((item) => item.outbox_id === outboxId);
  if (idx === -1) return null;

  const updated: EofficeOutboxItem = {
    ...current[idx],
    ...patch,
    updated_at: new Date().toISOString(),
  };
  const next = [...current];
  next[idx] = updated;
  saveEofficeOutbox(next);
  return updated;
}
