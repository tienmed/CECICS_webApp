import path from 'node:path';
import type {
  EofficeProposalStatus,
  EofficeProposalThread,
  EofficeTimelineEvent,
} from '@/core/eoffice-types';
import {
  getSheetsAccessToken,
  isSheetsStorageConfigured,
  readJsonArrayFile,
  readSheetTabRows,
  replaceSheetTabRows,
  writeJsonFileAtomic,
} from './storage';

export const EOFFICE_PROPOSALS_FILE = path.join(process.cwd(), 'data', 'eoffice_proposals.json');
export const EOFFICE_SHEET_TAB = 'EofficeProposals';

const SHEET_HEADERS = [
  'proposal_id',
  'thread_key',
  'subject',
  'doc_number',
  'initiator_name',
  'initiator_email',
  'tags_json',
  'status',
  'detail_url',
  'created_at',
  'last_event_at',
  'events_json',
  'updated_at',
] as const;

const DEFAULT_TAG = 'Hành chính khác';

export function isSheetsStorageEnabled(): boolean {
  return isSheetsStorageConfigured();
}

function normalizeTagList(tags?: string[], fallbackToDefault = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags || []) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  if (out.length === 0 && fallbackToDefault) {
    return [DEFAULT_TAG];
  }
  return out;
}

function normalizeStatus(status?: string): EofficeProposalStatus {
  return status === 'Đã hoàn tất' ? 'Đã hoàn tất' : 'Đang theo dõi';
}

export function isEmailBacktrackEvent(ev: EofficeTimelineEvent): boolean {
  const lbl = String(ev?.action_label || '').trim().toLowerCase();
  return lbl.includes('truy ngược từ email') || lbl.includes('thông báo e-office (email)');
}

function dedupeAndSortEvents(events: EofficeTimelineEvent[]): EofficeTimelineEvent[] {
  const map = new Map<string, EofficeTimelineEvent>();
  for (const ev of events || []) {
    if (!ev || !ev.event_id) continue;
    // Chỉ giữ nội dung văn bản gốc từ E-Office, loại bỏ mốc truy ngược từ email
    if (isEmailBacktrackEvent(ev)) continue;
    if (!map.has(ev.event_id)) {
      map.set(ev.event_id, ev);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    String(a.timestamp_iso || '').localeCompare(String(b.timestamp_iso || ''))
  );
}

/**
 * Hợp nhất danh sách phiếu E-Office hiện có với đợt cào mới:
 * - Khớp theo `proposal_id` hoặc `thread_key`.
 * - Bảo toàn tuyệt đối `tags` và `status` của bản `existing` (tránh ghi đè chỉnh sửa tay trên UI).
 * - Chỉ nối thêm `events` mới chưa tồn tại `event_id`, sắp xếp tăng dần theo `timestamp_iso`.
 * - Sắp xếp danh sách trả về giảm dần theo `last_event_at`.
 */
export function mergeProposalThreads(
  existing: EofficeProposalThread[],
  incoming: EofficeProposalThread[]
): EofficeProposalThread[] {
  const byId = new Map<string, EofficeProposalThread>();
  const idByThreadKey = new Map<string, string>();

  for (const item of existing || []) {
    if (!item || !item.proposal_id) continue;
    const cloned: EofficeProposalThread = {
      ...item,
      tags: normalizeTagList(item.tags, true),
      status: normalizeStatus(item.status),
      events: dedupeAndSortEvents(item.events || []),
    };
    byId.set(cloned.proposal_id, cloned);
    if (cloned.thread_key) {
      idByThreadKey.set(cloned.thread_key, cloned.proposal_id);
    }
  }

  for (const inc of incoming || []) {
    if (!inc || (!inc.proposal_id && !inc.thread_key)) continue;
    const matchedId =
      (inc.proposal_id && byId.has(inc.proposal_id) ? inc.proposal_id : undefined) ||
      (inc.thread_key ? idByThreadKey.get(inc.thread_key) : undefined);

    if (matchedId) {
      const curr = byId.get(matchedId)!;
      const mergedEvents = dedupeAndSortEvents([...curr.events, ...(inc.events || [])]);
      const earliestIso = mergedEvents[0]?.timestamp_iso || curr.created_at || inc.created_at || '';
      const latestIso =
        mergedEvents[mergedEvents.length - 1]?.timestamp_iso ||
        (inc.last_event_at && inc.last_event_at > curr.last_event_at ? inc.last_event_at : curr.last_event_at) ||
        curr.last_event_at ||
        inc.last_event_at ||
        '';
      const nowIso = new Date().toISOString();

      const updated: EofficeProposalThread = {
        ...curr,
        doc_number: curr.doc_number || inc.doc_number || '',
        subject: curr.subject || inc.subject || '',
        initiator_name: curr.initiator_name || inc.initiator_name || '',
        initiator_email: curr.initiator_email || inc.initiator_email || '',
        // Bảo toàn tags & status của bản existing
        tags: curr.tags,
        status: curr.status,
        detail_url: inc.detail_url || curr.detail_url || '',
        created_at: earliestIso,
        last_event_at: latestIso,
        events: mergedEvents,
        updated_at: inc.updated_at && inc.updated_at > curr.updated_at ? inc.updated_at : nowIso,
      };
      byId.set(matchedId, updated);
      if (updated.thread_key) {
        idByThreadKey.set(updated.thread_key, matchedId);
      }
    } else {
      const sortedEvents = dedupeAndSortEvents(inc.events || []);
      const createdAt = sortedEvents[0]?.timestamp_iso || inc.created_at || new Date().toISOString();
      const lastEventAt =
        sortedEvents[sortedEvents.length - 1]?.timestamp_iso || inc.last_event_at || createdAt;
      const added: EofficeProposalThread = {
        ...inc,
        doc_number: inc.doc_number || '',
        tags: normalizeTagList(inc.tags, true),
        status: normalizeStatus(inc.status),
        detail_url: inc.detail_url || '',
        created_at: createdAt,
        last_event_at: lastEventAt,
        events: sortedEvents,
        updated_at: inc.updated_at || new Date().toISOString(),
      };
      byId.set(added.proposal_id, added);
      if (added.thread_key) {
        idByThreadKey.set(added.thread_key, added.proposal_id);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const cmp = String(b.last_event_at || '').localeCompare(String(a.last_event_at || ''));
    if (cmp !== 0) return cmp;
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });
}

function readLocalJsonFile(): EofficeProposalThread[] {
  return readJsonArrayFile<EofficeProposalThread>(EOFFICE_PROPOSALS_FILE, 'eoffice-storage')
    .map((p) => ({ ...p, events: dedupeAndSortEvents(p.events || []) }))
    .sort((a, b) => String(b.last_event_at || '').localeCompare(String(a.last_event_at || '')));
}

function writeLocalJsonFileAtomic(proposals: EofficeProposalThread[]): void {
  writeJsonFileAtomic(EOFFICE_PROPOSALS_FILE, proposals, { logTag: 'eoffice-storage' });
}

function parseSheetRow(row: unknown[]): EofficeProposalThread | null {
  const proposal_id = String(row[0] ?? '').trim();
  if (!proposal_id) return null;
  let tags: string[] = [];
  let events: EofficeTimelineEvent[] = [];
  try {
    const parsedTags = JSON.parse(String(row[6] ?? '[]'));
    if (Array.isArray(parsedTags)) tags = parsedTags.map((t) => String(t));
  } catch {
    tags = [];
  }
  try {
    const parsedEvents = JSON.parse(String(row[11] ?? '[]'));
    if (Array.isArray(parsedEvents)) events = parsedEvents as EofficeTimelineEvent[];
  } catch {
    events = [];
  }

  return {
    proposal_id,
    thread_key: String(row[1] ?? '').trim(),
    subject: String(row[2] ?? '').trim(),
    doc_number: String(row[3] ?? '').trim(),
    initiator_name: String(row[4] ?? '').trim(),
    initiator_email: String(row[5] ?? '').trim(),
    tags: normalizeTagList(tags, true),
    status: normalizeStatus(String(row[7] ?? '')),
    detail_url: String(row[8] ?? '').trim(),
    created_at: String(row[9] ?? '').trim(),
    last_event_at: String(row[10] ?? '').trim(),
    events: dedupeAndSortEvents(events),
    updated_at: String(row[12] ?? '').trim(),
  };
}

function toSheetRow(p: EofficeProposalThread): string[] {
  return [
    p.proposal_id,
    p.thread_key,
    p.subject,
    p.doc_number || '',
    p.initiator_name,
    p.initiator_email,
    JSON.stringify(p.tags || []),
    p.status,
    p.detail_url || '',
    p.created_at || '',
    p.last_event_at || '',
    JSON.stringify(p.events || []),
    p.updated_at || '',
  ];
}

async function readFromSheets(): Promise<EofficeProposalThread[]> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  const rows = await readSheetTabRows(sheetId, token, EOFFICE_SHEET_TAB, 'M', {
    createIfMissing: true,
    headers: SHEET_HEADERS,
  });
  const proposals: EofficeProposalThread[] = [];
  for (const row of rows) {
    const item = parseSheetRow(row);
    if (item) proposals.push(item);
  }
  return proposals.sort((a, b) =>
    String(b.last_event_at || '').localeCompare(String(a.last_event_at || ''))
  );
}

async function writeToSheets(proposals: EofficeProposalThread[]): Promise<void> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const token = await getSheetsAccessToken('readwrite');
  await replaceSheetTabRows(sheetId, token, EOFFICE_SHEET_TAB, SHEET_HEADERS, proposals.map(toSheetRow), {
    endCol: 'M',
  });
}

export async function readEofficeProposals(): Promise<{
  proposals: EofficeProposalThread[];
  storageMode: 'local' | 'sheets';
}> {
  if (isSheetsStorageEnabled()) {
    try {
      const proposals = await readFromSheets();
      return { proposals, storageMode: 'sheets' };
    } catch (err) {
      if (process.env.VERCEL !== '1') {
        console.warn(
          '[eoffice-storage] Lỗi kết nối Google Sheets trên local, fallback đọc data/eoffice_proposals.json:',
          err
        );
        return { proposals: readLocalJsonFile(), storageMode: 'local' };
      }
      throw err;
    }
  }
  return { proposals: readLocalJsonFile(), storageMode: 'local' };
}

export async function saveEofficeProposals(
  proposals: EofficeProposalThread[]
): Promise<{ storageMode: 'local' | 'sheets' }> {
  if (isSheetsStorageEnabled()) {
    await writeToSheets(proposals);
    if (process.env.VERCEL !== '1') {
      try {
        writeLocalJsonFileAtomic(proposals);
      } catch (err) {
        console.warn('[eoffice-storage] Không ghi được bản sao local data/eoffice_proposals.json:', err);
      }
    }
    return { storageMode: 'sheets' };
  }
  writeLocalJsonFileAtomic(proposals);
  return { storageMode: 'local' };
}

export async function mergeAndSaveEofficeProposals(
  incoming: EofficeProposalThread[]
): Promise<{
  proposals: EofficeProposalThread[];
  total: number;
  insertedOrUpdated: number;
  storageMode: 'local' | 'sheets';
}> {
  const { proposals: existing } = await readEofficeProposals();
  const merged = mergeProposalThreads(existing, incoming);
  const { storageMode } = await saveEofficeProposals(merged);
  return {
    proposals: merged,
    total: merged.length,
    insertedOrUpdated: incoming.length,
    storageMode,
  };
}

export async function updateEofficeProposal(
  proposalId: string,
  patch: { tags?: string[]; status?: EofficeProposalStatus }
): Promise<{ proposal: EofficeProposalThread; storageMode: 'local' | 'sheets' } | null> {
  const { proposals } = await readEofficeProposals();
  const idx = proposals.findIndex((p) => p.proposal_id === proposalId);
  if (idx === -1) return null;

  const current = proposals[idx];
  const updated: EofficeProposalThread = {
    ...current,
    tags: patch.tags !== undefined ? normalizeTagList(patch.tags, false) : current.tags,
    status: patch.status !== undefined ? normalizeStatus(patch.status) : current.status,
    updated_at: new Date().toISOString(),
  };

  const nextList = [...proposals];
  nextList[idx] = updated;
  const { storageMode } = await saveEofficeProposals(nextList);
  return { proposal: updated, storageMode };
}
