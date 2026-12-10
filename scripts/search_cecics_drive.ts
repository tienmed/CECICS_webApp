import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadEnv(): { url: string; secret: string } {
  const env: Record<string, string> = {
    GAS_WEBAPP_URL: process.env.GAS_WEBAPP_URL || '',
    GAS_HMAC_SECRET: process.env.GAS_HMAC_SECRET || '',
  };
  const envPath = path.join(rootDir, '.env.local');
  if (fs.existsSync(envPath)) {
    for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      let v = line.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k === 'GAS_WEBAPP_URL' || k === 'GAS_HMAC_SECRET') {
        env[k] = v;
      }
    }
  }
  return { url: env.GAS_WEBAPP_URL, secret: env.GAS_HMAC_SECRET };
}

async function callGas(action: string, payload: Record<string, unknown>) {
  const { url, secret } = loadEnv();
  if (!url || !secret) {
    throw new Error('Thiếu GAS_WEBAPP_URL hoặc GAS_HMAC_SECRET trong .env.local');
  }
  const actor = 'cecics@pnt.edu.vn';
  const ts = Date.now();
  const canonical = `${action}|${actor}|${ts}|${JSON.stringify(payload)}`;
  const sig = crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({ action, actor, ts, payload, sig }),
  });

  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`GAS trả về non-JSON (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  if (!json.ok) {
    throw new Error(`GAS lỗi [${json.code || 'ERR'}]: ${json.error}`);
  }
  return json.data;
}

function formatDateVn(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('day')}/${get('month')}/${get('year')}, ${hh}:${get('minute')}`;
}

function printItems(title: string, data: any) {
  console.log(`\n=== ${title} (${data.total} mục${data.truncated ? ', có cắt bớt' : ''}) ===`);
  if (!data.items || data.items.length === 0) {
    console.log('  (Không tìm thấy tệp/thư mục khớp)');
    return;
  }
  for (const item of data.items) {
    const tag = item.kind === 'folder' ? '[DIR]' : '[FILE]';
    const parentStr = item.parents?.length ? ` | Thư mục: ${item.parents.join(', ')}` : '';
    console.log(`- ${tag} ${item.name}`);
    console.log(`    ID: ${item.id} | Cập nhật: ${formatDateVn(item.lastUpdated)}${parentStr}`);
    console.log(`    URL: ${item.url}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const inspectIdx = args.indexOf('--inspect');
  if (inspectIdx !== -1 && args[inspectIdx + 1]) {
    const id = args[inspectIdx + 1];
    const kind = args.includes('--folder') ? 'folder' : undefined;
    const res = await callGas('inspectDriveItem', { id, kind, maxRows: 20 });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const downloadIdx = args.indexOf('--download');
  if (downloadIdx !== -1 && args[downloadIdx + 1]) {
    const id = args[downloadIdx + 1];
    const outIdx = args.indexOf('--out');
    const res = await callGas('downloadDriveFile', { id });
    const outPath = outIdx !== -1 && args[outIdx + 1]
      ? path.resolve(args[outIdx + 1])
      : path.join(rootDir, 'data', res.name);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, Buffer.from(res.base64, 'base64'));
    console.log(JSON.stringify({ ok: true, id: res.id, name: res.name, size: res.size, savedTo: outPath }, null, 2));
    return;
  }

  const kwIdx = args.indexOf('--keywords');
  if (kwIdx !== -1 && args[kwIdx + 1]) {
    const keywords = args[kwIdx + 1].split(',').map((s) => s.trim()).filter(Boolean);
    const fullText = args.includes('--fulltext');
    const res = await callGas('searchDrive', { keywords, fullText, includeFolders: true, limit: 80 });
    printItems(`TÌM KIẾM: ${keywords.join(', ')}`, res);
    return;
  }

  // Mặc định: quét đồng thời cả DS BNC và Giải chi các lớp CME
  const [bncName, bncText, cmeGiaiChi] = await Promise.all([
    callGas('searchDrive', {
      keywords: ['BNC', 'bệnh nhân chuẩn', 'người bệnh chuẩn', 'NBC', 'standardized patient'],
      fullText: false,
      includeFolders: true,
      limit: 60,
    }),
    callGas('searchDrive', {
      keywords: ['bệnh nhân chuẩn', 'người bệnh chuẩn', 'DS BNC'],
      fullText: true,
      includeFolders: false,
      limit: 40,
    }),
    callGas('searchDrive', {
      keywords: ['giải chi', 'quyết toán', 'thanh toán CME', 'dự trù CME', 'thù lao CME', 'chi phí CME', 'CME'],
      fullText: false,
      includeFolders: true,
      limit: 80,
    }),
  ]);

  printItems('1. DANH SÁCH BỆNH NHÂN CHUẨN (BNC / NBC) — THEO TÊN', bncName);
  printItems('2. DANH SÁCH BỆNH NHÂN CHUẨN — THEO NỘI DUNG (FULLTEXT)', bncText);
  printItems('3. GIẢI CHI / QUYẾT TOÁN CÁC LỚP CME', cmeGiaiChi);
}

main().catch((err) => {
  console.error('LỖI:', err?.message || err);
  process.exit(1);
});
