/**
 * Xóa dữ liệu mock đã xác nhận trên Google Sheets CECICS (có sao lưu).
 * Mặc định DRY-RUN; thêm --apply để xóa thật.
 *
 * Chạy: npx tsx --env-file=.env.local scripts/purge_sheets_mock.ts [--apply]
 */
import fs from 'fs';
import path from 'path';
import { JWT } from 'google-auth-library';

const TARGETS: Record<string, string[]> = {
  SwapRequests: ['DL-2026-0001'],
  SimClasses: ['MP-2026-0001', 'MP-2026-0002', 'MP-2026-0003', 'MP-2026-0004'],
  SimClassEquipment: ['MP-2026-0001-1', 'MP-2026-0004-1', 'MP-2026-0004-2'],
  Incidents: ['SC-2026-0001'],
  // LT-2026-0009: escalation tự sinh "LOP_TRE_TON_DONG" cho lớp mock MP-2026-0002
  Escalations: ['LT-2026-0001', 'LT-2026-0002', 'LT-2026-0009'],
  Notifications: ['NTF-SEED-1', 'NTF-SEED-2', 'NTF-SEED-3'],
  AuditLog: ['LOG-SEED-1'],
};
const APPLY = process.argv.includes('--apply');

async function main() {
  const sheetId = process.env.GOOGLE_SHEETS_ID;
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!sheetId || !email || !key) throw new Error('Thiếu cấu hình Service Account / GOOGLE_SHEETS_ID');
  const { token } = await new JWT({ email, key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] }).getAccessToken();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
  const api = async (url: string, init?: RequestInit) => {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`Sheets API ${res.status}: ${await res.text()}`);
    return res.json();
  };

  // gid của từng tab
  const meta = await api(`${base}?fields=sheets.properties(sheetId,title)`);
  const gid = new Map<string, number>(meta.sheets.map((s: { properties: { title: string; sheetId: number } }) => [s.properties.title, s.properties.sheetId]));

  // Đọc toàn bộ tab (để sao lưu + kiểm tra tham chiếu chéo)
  const titles = [...gid.keys()];
  const all = await api(`${base}/values:batchGet?${titles.map((t) => `ranges=${encodeURIComponent(`${t}!A1:ZZ`)}`).join('&')}&valueRenderOption=UNFORMATTED_VALUE`);
  const values = new Map<string, unknown[][]>(titles.map((t, i) => [t, all.valueRanges[i]?.values || []]));

  const backup: Record<string, { row: number; header: unknown[]; values: unknown[] }[]> = {};
  const requests: { deleteDimension: { range: { sheetId: number; dimension: 'ROWS'; startIndex: number; endIndex: number } } }[] = [];
  const allIds = new Set(Object.values(TARGETS).flat());

  for (const [tab, ids] of Object.entries(TARGETS)) {
    const rows = values.get(tab);
    if (!rows || !gid.has(tab)) { console.warn(`⚠ Không có tab ${tab}`); continue; }
    const header = rows[0] || [];
    const hits = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => i > 0 && ids.includes(String(r[0])));
    const missing = ids.filter((id) => !hits.some((h) => String(h.r[0]) === id));
    if (missing.length) console.warn(`⚠ ${tab}: không tìm thấy ${missing.join(', ')}`);
    backup[tab] = hits.map(({ r, i }) => ({ row: i + 1, header, values: r }));
    // xóa từ dưới lên để index không lệch
    hits.sort((a, b) => b.i - a.i).forEach(({ i }) =>
      requests.push({ deleteDimension: { range: { sheetId: gid.get(tab)!, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } }),
    );
    console.log(`${tab}: ${hits.length}/${ids.length} dòng → ${hits.map((h) => h.r[0]).join(', ')}`);
  }

  // Tham chiếu chéo từ các dòng KHÔNG bị xóa
  for (const [tab, rows] of values) {
    rows.slice(1).forEach((r, idx) => {
      if (allIds.has(String(r[0]))) return;
      const refs = r.filter((c) => allIds.has(String(c)));
      if (refs.length) console.warn(`⚠ Tham chiếu còn lại: ${tab} dòng ${idx + 2} (${r[0]}) → ${refs.join(', ')}`);
    });
  }

  console.log(`\nTổng: ${requests.length} dòng sẽ xóa.`);
  if (!APPLY) { console.log('DRY-RUN — thêm --apply để xóa thật.'); return; }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(process.cwd(), 'reports', `sheets_mock_backup_${stamp}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(backup, null, 2), 'utf8');
  console.log(`Đã sao lưu: ${out}`);

  // Sắp xếp theo tab, mỗi tab giảm dần → an toàn trong 1 batchUpdate
  await api(`${base}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
  console.log(`✅ Đã xóa ${requests.length} dòng mock.`);
}

main().catch((e) => { console.error('Lỗi:', e instanceof Error ? e.message : e); process.exit(1); });
