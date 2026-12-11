import fs from 'node:fs';
import path from 'node:path';

/**
 * Server-only helper: looks up a pre-signed static PDF archive for the given
 * academic week in public/schedules. Kept separate from weekly-schedule-print.ts
 * so Client Components can safely import isomorphic schedule formatters.
 */
export function findStaticWeeklySchedulePdf(
  weekNumber: number,
  schedulesDir: string = path.join(process.cwd(), 'public', 'schedules')
): { filename: string; fullPath: string; content: Buffer } | null {
  if (!fs.existsSync(schedulesDir)) return null;
  const pdfFile = fs
    .readdirSync(schedulesDir)
    .find((f) => f.startsWith(`Lich_Tuan_${weekNumber}_`) && f.endsWith('.pdf'));
  if (!pdfFile) return null;
  const fullPath = path.join(schedulesDir, pdfFile);
  return {
    filename: pdfFile,
    fullPath,
    content: fs.readFileSync(fullPath),
  };
}
