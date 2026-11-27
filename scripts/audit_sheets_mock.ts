/**
 * Rà soát (READ-ONLY) dữ liệu mock trên Google Sheets CECICS.
 * - So khớp khóa chính từng dòng với buildMockSeed() (ID tất định).
 * - Gắn cờ heuristic: chuỗi chứa demo/mock/test/giả lập/seed.
 * Không ghi bất kỳ thay đổi nào lên Sheets.
 *
 * Chạy: npx tsx --env-file=.env.local scripts/audit_sheets_mock.ts
 */
import fs from 'fs';
import path from 'path';
import { readAllFromSheets } from '../src/lib/sheets';
import { buildMockSeed } from '../src/lib/mock-seed';
import { TABLE_NAMES, idFieldOf, type TableName } from '../src/core/schema';

const TRANSACTIONAL: TableName[] = [
  'Sessions', 'SwapRequests', 'SimClasses', 'SimClassEquipment', 'EquipmentMaintenance',
  'Incidents', 'IncidentImpacts', 'Escalations', 'Notifications', 'AuditLog', 'Outbox',
  'VerificationLocks', 'CmeCourses', 'CmeStudents', 'CmeRegistrations', 'CmeAttendance',
  'CmeAssessments', 'CmeSurveys', 'CmeSettlements', 'MeetingMinutes', 'MeetingTasks',
].filter((t) => (TABLE_NAMES as string[]).includes(t)) as TableName[];

const SUSPICIOUS = /\b(demo|mock|test|seed|sample|dummy|lorem)\b|giả lập|giả định|mẫu thử/i;

async function main() {
  const live = await readAllFromSheets(true);
  const seed = buildMockSeed();
  const report: Record<string, unknown> = {};
  const lines: string[] = ['| Bảng | Loại | Tổng dòng | Trùng ID mock | Heuristic nghi vấn |', '|---|---|---:|---:|---:|'];

  for (const t of TABLE_NAMES) {
    const idf = idFieldOf(t);
    const rows = (live[t] || []) as Record<string, unknown>[];
    const seedIds = new Set(((seed[t] || []) as Record<string, unknown>[]).map((r) => String(r[idf])));
    const mockIdRows = rows.filter((r) => seedIds.has(String(r[idf])));
    const suspicious = rows.filter((r) => !seedIds.has(String(r[idf])) && SUSPICIOUS.test(JSON.stringify(r)));
    const kind = TRANSACTIONAL.includes(t) ? 'Nghiệp vụ' : 'Danh mục';
    if (rows.length === 0) continue;
    lines.push(`| ${t} | ${kind} | ${rows.length} | ${mockIdRows.length} | ${suspicious.length} |`);
    report[t] = {
      kind,
      total: rows.length,
      mockIdMatches: mockIdRows.map((r) => r[idf]),
      suspicious: suspicious.map((r) => ({ id: r[idf], preview: JSON.stringify(r).slice(0, 200) })),
    };
  }

  const outDir = path.join(process.cwd(), 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'sheets_mock_audit.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(lines.join('\n'));
  console.log('\nChi tiết: reports/sheets_mock_audit.json');
}

main().catch((e) => {
  console.error('Audit lỗi:', e instanceof Error ? e.message : e);
  process.exit(1);
});
