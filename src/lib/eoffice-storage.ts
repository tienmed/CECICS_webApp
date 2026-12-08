import fs from 'node:fs';
import path from 'node:path';
import { JWT } from 'google-auth-library';
import type {
  EofficeProposalStatus,
  EofficeProposalThread,
  EofficeTimelineEvent,
} from '@/core/eoffice-types';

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
  return (
    process.env.DATA_MODE === 'sheets' &&
    Boolean(process.env.GOOGLE_SHEETS_ID) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) &&
    Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
  );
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

function dedupeAndSortEvents(events: EofficeTimelineEvent[]): EofficeTimelineEvent[] {
  const map = new Map<string, EofficeTimelineEvent>();
  for (const ev of events || []) {
    if (!ev || !ev.event_id) continue;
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
  try {
    if (!fs.existsSync(EOFFICE_PROPOSALS_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(EOFFICE_PROPOSALS_FILE, 'utf-8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as EofficeProposalThread[]).sort((a, b) =>
      String(b.last_event_at || '').localeCompare(String(a.last_event_at || ''))
    );
  } catch (err) {
    console.warn('[eoffice-storage] Không đọc được data/eoffice_proposals.json:', err);
    return [];
  }
}

function writeLocalJsonFileAtomic(proposals: EofficeProposalThread[]): void {
  const dir = path.dirname(EOFFICE_PROPOSALS_FILE);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${EOFFICE_PROPOSALS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(proposals, null, 2), 'utf-8');
  fs.renameSync(tempPath, EOFFICE_PROPOSALS_FILE);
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
    `Không có quyền ghi Google Sheets tab "${EOFFICE_SHEET_TAB}" trên Sheet ${sheetId}. ` +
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
  if (titles.has(EOFFICE_SHEET_TAB)) {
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
      requests: [{ addSheet: { properties: { title: EOFFICE_SHEET_TAB } } }],
    }),
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403) {
      throw buildEditorPermissionError(sheetId, text);
    }
    throw new Error(`Không tạo được tab ${EOFFICE_SHEET_TAB} (${res.status}): ${text}`);
  }
  return false;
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
  const auth = getReadWriteJwtClient();
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  const titles = await getSheetTitles(sheetId, token);
  if (!titles.has(EOFFICE_SHEET_TAB)) {
    try {
      await ensureSheetTabExists(sheetId, token);
    } catch (err) {
      console.warn('[eoffice-storage] Tab EofficeProposals chưa tồn tại và không tự tạo được:', err);
    }
    return [];
  }

  const range = encodeURIComponent(`${EOFFICE_SHEET_TAB}!A2:M`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Đọc tab ${EOFFICE_SHEET_TAB} thất bại (${res.status}): ${text}`);
  }
  const json = (await res.json()) as { values?: unknown[][] };
  const proposals: EofficeProposalThread[] = [];
  for (const row of json.values || []) {
    const item = parseSheetRow(row);
    if (item) proposals.push(item);
  }
  return proposals.sort((a, b) =>
    String(b.last_event_at || '').localeCompare(String(a.last_event_at || ''))
  );
}

async function writeToSheets(proposals: EofficeProposalThread[]): Promise<void> {
  const sheetId = process.env.GOOGLE_SHEETS_ID!;
  const auth = getReadWriteJwtClient();
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  await ensureSheetTabExists(sheetId, token);

  const clearRange = encodeURIComponent(`${EOFFICE_SHEET_TAB}!A:M`);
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
    throw new Error(`Clear tab ${EOFFICE_SHEET_TAB} thất bại (${clearRes.status}): ${text}`);
  }

  const values: string[][] = [Array.from(SHEET_HEADERS), ...proposals.map(toSheetRow)];
  const writeRange = encodeURIComponent(`${EOFFICE_SHEET_TAB}!A1`);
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
    throw new Error(`Ghi tab ${EOFFICE_SHEET_TAB} thất bại (${writeRes.status}): ${text}`);
  }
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
