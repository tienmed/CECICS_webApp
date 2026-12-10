import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCleanDb } from '../src/lib/mock-seed';
import {
  columnIndexToLetter,
  ensureSheetTab,
  getSheetTitles,
  hydrateSnapshot,
  invalidateSheetTitlesCache,
  readJsonArrayFile,
  replaceSheetTabRows,
  writeJsonFileAtomic,
  type FetchLike,
} from '../src/lib/storage';

describe('Unified Dual-Mode Storage Module (src/lib/storage)', () => {
  beforeEach(() => {
    invalidateSheetTitlesCache();
  });

  it('converts column indices to Google Sheets column letters accurately', () => {
    expect(columnIndexToLetter(1)).toBe('A');
    expect(columnIndexToLetter(13)).toBe('M');
    expect(columnIndexToLetter(16)).toBe('P');
    expect(columnIndexToLetter(26)).toBe('Z');
    expect(columnIndexToLetter(27)).toBe('AA');
  });

  it('hydrates missing CME tables and consumable defaults in one canonical pass', () => {
    const clean = buildCleanDb();
    const partial = {
      ...clean,
      CmeCourses: [],
      CmeStudents: [],
      CmeRegistrations: [],
      CmeAttendance: [],
      CmeAssessments: [],
      SimClassConsumables: undefined as unknown as typeof clean.SimClassConsumables,
      ConsumableTransactions: undefined as unknown as typeof clean.ConsumableTransactions,
      Consumables: [
        {
          consumable_id: 'VT-TEST-1',
          ten: 'Găng tay vô khuẩn',
          nhom: 'Tiêu hao chung',
          dvt: 'Đôi',
          ton_kho: 50,
          tong_nhap_dau_vao: 0,
          dinh_muc_mac_dinh: 2,
          nguong_canh_bao: 0,
          ghi_chu: '',
        },
      ],
    };

    const hydrated = hydrateSnapshot(partial, clean);
    expect(hydrated.CmeCourses.length).toBe(clean.CmeCourses.length);
    expect(hydrated.CmeStudents.length).toBe(clean.CmeStudents.length);
    expect(Array.isArray(hydrated.SimClassConsumables)).toBe(true);
    expect(Array.isArray(hydrated.ConsumableTransactions)).toBe(true);
    expect(hydrated.Consumables[0].tong_nhap_dau_vao).toBe(50);
    expect(hydrated.Consumables[0].nguong_canh_bao).toBe(10);
  });

  it('reads and atomically writes JSON arrays in a temp directory without leaving .tmp files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cecics-storage-test-'));
    const filePath = path.join(dir, 'nested', 'items.json');

    expect(readJsonArrayFile<{ id: string }>(filePath)).toEqual([]);
    const ok = writeJsonFileAtomic(filePath, [{ id: 'A-1' }, { id: 'A-2' }]);
    expect(ok).toBe(true);
    expect(readJsonArrayFile<{ id: string }>(filePath)).toEqual([{ id: 'A-1' }, { id: 'A-2' }]);

    const filesInDir = fs.readdirSync(path.dirname(filePath));
    expect(filesInDir).toEqual(['items.json']);

    // Corrupt JSON returns [] safely
    fs.writeFileSync(filePath, '{invalid-json', 'utf8');
    expect(readJsonArrayFile(filePath, 'test')).toEqual([]);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('caches sheet titles, creates missing tabs, and throws unified 403 Editor diagnostics', async () => {
    const calls: { url: string; method: string }[] = [];
    const mockFetch: FetchLike = vi.fn(async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ url, method });

      if (url.includes('fields=sheets.properties.title')) {
        return new Response(
          JSON.stringify({ sheets: [{ properties: { title: 'Sessions' } }] }),
          { status: 200 }
        );
      }
      if (url.includes(':batchUpdate')) {
        return new Response(JSON.stringify({ replies: [{}] }), { status: 200 });
      }
      if (url.includes(':clear')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(JSON.stringify({ updatedCells: 4 }), { status: 200 });
    });

    // 1. Metadata fetch is cached across calls
    const titles1 = await getSheetTitles('SHEET_1', 'tok', { fetchImpl: mockFetch });
    const titles2 = await getSheetTitles('SHEET_1', 'tok', { fetchImpl: mockFetch });
    expect(titles1.has('Sessions')).toBe(true);
    expect(titles2.has('Sessions')).toBe(true);
    expect(calls.filter((c) => c.url.includes('fields=sheets.properties.title')).length).toBe(1);

    // 2. ensureSheetTab adds missing tab and updates cache
    const existed = await ensureSheetTab('SHEET_1', 'tok', 'BncAssignments', ['id', 'name'], {
      fetchImpl: mockFetch,
    });
    expect(existed).toBe(false);
    expect(titles1.has('BncAssignments')).toBe(true);

    // 3. replaceSheetTabRows clears and writes using cached tab existence
    await replaceSheetTabRows('SHEET_1', 'tok', 'BncAssignments', ['id', 'name'], [['1', 'A']], {
      fetchImpl: mockFetch,
    });
    expect(calls.some((c) => c.url.includes(':clear') && c.method === 'POST')).toBe(true);
    expect(calls.some((c) => c.url.includes('valueInputOption=RAW') && c.method === 'PUT')).toBe(true);

    // 4. Unified 403 diagnostic message
    invalidateSheetTitlesCache();
    const forbiddenFetch: FetchLike = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('fields=sheets.properties.title')) {
        return new Response(JSON.stringify({ sheets: [] }), { status: 200 });
      }
      return new Response('The caller does not have permission', { status: 403 });
    });

    await expect(
      ensureSheetTab('SHEET_1', 'tok', 'EofficeProposals', ['id'], { fetchImpl: forbiddenFetch })
    ).rejects.toThrow(/quyền Editor cho Service Account/);
  });
});
