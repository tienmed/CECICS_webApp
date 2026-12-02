/**
 * scripts/email_schedule_cron.ts
 * Pipeline tự động cào email phòng/giảng đường (T5, T6, T7) và gửi email xem trước chốt lịch cho CN. Phạm Nguyễn Tường Vân vào Chủ Nhật.
 *
 * Cách chạy:
 *   - Thứ 5, Thứ 6, Thứ 7 (1 lần/ngày): npx tsx scripts/email_schedule_cron.ts --mode=crawl
 *   - Chủ Nhật (gửi xem trước cho Vân):  npx tsx scripts/email_schedule_cron.ts --mode=send-preview
 *   - Kiểm thử không gửi email thật:     npx tsx scripts/email_schedule_cron.ts --mode=send-preview --dry-run
 */
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';

function loadEnvLocal(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    process.env[k] = v;
  }
}

loadEnvLocal(path.resolve(process.cwd(), '.env.local'));

import { getSnapshot } from '../src/lib/repository';
import {
  computeScheduleDiff,
  listIncomingScheduleEmails,
  scanIncomingScheduleEmail,
  type ScheduleDiffResult,
} from '../src/lib/email-schedule-sync';
import {
  buildVanWeeklyPreviewEmailHtml,
  getNextWeekRangeVn,
  loadCrawlCache,
  saveCrawlCache,
  VAN_RECIPIENT_EMAIL,
  VAN_RECIPIENT_NAME,
} from '../src/lib/email-schedule-digest';

function parseArgs() {
  const args = process.argv.slice(2);
  let mode: 'crawl' | 'send-preview' = 'crawl';
  let dryRun = false;
  let daysBack = 21;

  for (const a of args) {
    if (a.startsWith('--mode=')) {
      const v = a.slice(7);
      if (v === 'crawl' || v === 'send-preview') mode = v;
    } else if (a === '--dry-run') {
      dryRun = true;
    } else if (a.startsWith('--days=')) {
      const n = Number(a.slice(7));
      if (Number.isFinite(n) && n > 0) daysBack = n;
    }
  }
  return { mode, dryRun, daysBack };
}

async function sendViaCecicsSmtp(to: string, subject: string, html: string) {
  // BẮT BUỘC chỉ gửi từ cecics@pnt.edu.vn ([P0-CECICS-EMAIL-SENDER-INVARIANT])
  const user = process.env.SMTP_USER || 'cecics@pnt.edu.vn';
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  if (user.toLowerCase() !== 'cecics@pnt.edu.vn' || !pass) {
    throw new Error(`SMTP_USER phải là cecics@pnt.edu.vn và có SMTP_PASS hợp lệ trong .env.local (hiện tại: ${user}).`);
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    tls: { rejectUnauthorized: false },
  });

  const info = await transporter.sendMail({
    from: '"Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch" <cecics@pnt.edu.vn>',
    to,
    subject,
    html,
  });
  return info.messageId;
}

async function main() {
  const { mode, dryRun, daysBack } = parseArgs();
  const now = new Date();
  const nextWeek = getNextWeekRangeVn(now);
  console.log(`[${now.toISOString()}] Start email_schedule_cron | mode=${mode} | dryRun=${dryRun} | nextWeek=${nextWeek.label}`);

  const cache = loadCrawlCache(nextWeek.mondayYmd);

  // 1. Quét danh sách email gửi ĐẾN (đã tự loại trừ email từ cecics@pnt.edu.vn)
  const incomingEmails = await listIncomingScheduleEmails({
    source: 'both',
    daysBack,
    limit: 25,
  });
  console.log(`Found ${incomingEmails.length} incoming schedule emails (last ${daysBack} days).`);

  let newlyScanned = 0;
  let totalExtractedThisRun = 0;

  for (const em of incomingEmails) {
    const key = String(em.uid);
    if (cache.entries[key]) continue; // Đã cào ở đợt trước trong tuần
    try {
      console.log(`  Scanning UID ${em.uid}: ${em.subject}`);
      const diff = await scanIncomingScheduleEmail({ uid: em.uid, source: 'both' });
      const items = [
        ...diff.matched.map((m) => m.emailItem),
        ...diff.onlyInEmail.map(({ suggestedRoomId: _r, suggestedCampusId: _c, suggestedLecturerId: _l, suggestedProgram: _p, ...rest }) => rest),
      ];
      cache.entries[key] = {
        uid: em.uid,
        email: em,
        scannedAt: new Date().toISOString(),
        scannedFiles: diff.scannedFiles,
        items,
      };
      newlyScanned++;
      totalExtractedThisRun += items.length;
    } catch (err) {
      console.warn(`  ⚠️ Skip UID ${em.uid}:`, err instanceof Error ? err.message : String(err));
    }
  }

  cache.runHistory.push({
    ranAt: new Date().toISOString(),
    mode,
    emailsFound: incomingEmails.length,
    itemsExtracted: totalExtractedThisRun,
  });
  saveCrawlCache(cache);
  console.log(`Cache updated: newlyScanned=${newlyScanned}, totalCachedEmails=${Object.keys(cache.entries).length}`);

  if (mode === 'crawl') {
    console.log('Done crawl mode (T5/T6/T7).');
    return;
  }

  // 2. Mode send-preview (Chủ Nhật): Đối chiếu lại mới nhất với Google Sheets và gửi cho Vân
  const snapshot = await getSnapshot(true);
  const diffResults: ScheduleDiffResult[] = Object.values(cache.entries).map((entry) =>
    computeScheduleDiff(entry.email, entry.items, entry.scannedFiles, snapshot)
  );

  const { subject, html } = buildVanWeeklyPreviewEmailHtml({
    nextWeek,
    cache,
    diffResults,
    snapshot,
    webAppUrl: process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/lich-giang`
      : 'https://cecicswebapp.vercel.app/lich-giang',
  });

  const previewFile = path.resolve(process.cwd(), 'data/van_sunday_preview_latest.html');
  fs.mkdirSync(path.dirname(previewFile), { recursive: true });
  fs.writeFileSync(previewFile, html, 'utf8');
  console.log(`Saved HTML preview to ${previewFile}`);

  if (dryRun) {
    console.log(`[DRY-RUN] Would send email to ${VAN_RECIPIENT_NAME} <${VAN_RECIPIENT_EMAIL}>`);
    console.log(`[DRY-RUN] Subject: ${subject}`);
    return;
  }

  const msgId = await sendViaCecicsSmtp(VAN_RECIPIENT_EMAIL, subject, html);
  console.log(`✅ Sent Sunday preview email to ${VAN_RECIPIENT_EMAIL} (messageId=${msgId})`);
}

main().catch((err) => {
  console.error('[email_schedule_cron ERROR]:', err);
  process.exit(1);
});
