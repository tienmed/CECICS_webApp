import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSnapshot } from '@/core/types';
import { addDaysYmd, getMondayOfWeek, todayVnYmd } from '@/core/time';
import { parseRoomIds } from '@/core/conflict';
import { activeSimSessions, resolveSessionKtv, resolveSessionRoom } from '@/core/sim-sessions';
import type { WeeklyScheduleItem } from '@/lib/weekly-schedule-email';

export type { WeeklyScheduleItem };
type AppSnapshot = DatabaseSnapshot;

/** Thứ 2 của Tuần 1 học kỳ (Tuần 12 = 2026-11-23). */
export const ACADEMIC_WEEK1_MONDAY = '2026-09-07';

const THU_LABELS = ['CHỦ NHẬT', 'THỨ 2', 'THỨ 3', 'THỨ 4', 'THỨ 5', 'THỨ 6', 'THỨ 7'];

function ymdToMs(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function formatDmy(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
}

export function getAcademicWeekNumber(ymd: string): number {
  const mon = getMondayOfWeek(ymd);
  return Math.floor((ymdToMs(mon) - ymdToMs(ACADEMIC_WEEK1_MONDAY)) / (7 * 86_400_000)) + 1;
}

export function getWeekRangeByNumber(week: number): { weekNumber: number; mondayYmd: string; sundayYmd: string } {
  const mondayYmd = addDaysYmd(ACADEMIC_WEEK1_MONDAY, (week - 1) * 7);
  return { weekNumber: week, mondayYmd, sundayYmd: addDaysYmd(mondayYmd, 6) };
}

export function getNextWeekRange(ymd: string = todayVnYmd()) {
  const mondayYmd = addDaysYmd(getMondayOfWeek(ymd), 7);
  return { weekNumber: getAcademicWeekNumber(mondayYmd), mondayYmd, sundayYmd: addDaysYmd(mondayYmd, 6) };
}

export interface ResolvedWeeklyScheduleRange {
  weekNumber: number;
  mondayYmd: string;
  sundayYmd: string;
  startDate: string;
  endDate: string;
}

/**
 * Single canonical week-range resolver shared by PDF export and weekly email publishing routes.
 */
export function resolveWeeklyScheduleRange(params: {
  week?: string | number | null;
  date?: string | null;
  target?: string | null;
  nowYmd?: string;
}): ResolvedWeeklyScheduleRange {
  const weekStr = params.week !== undefined && params.week !== null ? String(params.week).trim() : '';
  let weekNumber: number;
  let mondayYmd: string;
  let sundayYmd: string;

  if (weekStr && /^\d+$/.test(weekStr)) {
    ({ weekNumber, mondayYmd, sundayYmd } = getWeekRangeByNumber(Number(weekStr)));
  } else if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    mondayYmd = getMondayOfWeek(params.date);
    sundayYmd = addDaysYmd(mondayYmd, 6);
    weekNumber = getAcademicWeekNumber(mondayYmd);
  } else if (params.target === 'next') {
    ({ weekNumber, mondayYmd, sundayYmd } = getNextWeekRange(params.nowYmd || todayVnYmd()));
  } else {
    mondayYmd = getMondayOfWeek(params.nowYmd || todayVnYmd());
    sundayYmd = addDaysYmd(mondayYmd, 6);
    weekNumber = getAcademicWeekNumber(mondayYmd);
  }

  return {
    weekNumber,
    mondayYmd,
    sundayYmd,
    startDate: formatDmy(mondayYmd),
    endDate: formatDmy(sundayYmd),
  };
}

/**
 * Looks up a pre-signed static PDF archive for the given academic week in public/schedules.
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

export interface WeekListEntry {
  weekNumber: number;
  mondayYmd: string;
  sundayYmd: string;
  label: string;
  tag: '' | 'Tuần này' | 'Tuần sau';
}

export function getWeekList(currentYmd: string = todayVnYmd(), totalWeeks = 20): WeekListEntry[] {
  const cur = getAcademicWeekNumber(currentYmd);
  const list: WeekListEntry[] = [];
  for (let w = 1; w <= totalWeeks; w++) {
    const r = getWeekRangeByNumber(w);
    const tag = w === cur ? 'Tuần này' : w === cur + 1 ? 'Tuần sau' : '';
    list.push({
      ...r,
      tag,
      label: `${tag ? tag + ' – ' : ''}Tuần ${w} (${formatDmy(r.mondayYmd).slice(0, 5)} - ${formatDmy(r.sundayYmd).slice(0, 5)})`,
    });
  }
  return list;
}

function dowOf(ymd: string): number {
  return new Date(ymdToMs(ymd)).getUTCDay();
}

function buoiOf(gioBd: string): 'SÁNG' | 'CHIỀU' | 'TỐI' {
  const h = Number((gioBd || '0').split(':')[0]);
  return h < 12 ? 'SÁNG' : h < 18 ? 'CHIỀU' : 'TỐI';
}

function fmtGio(bd: string, kt: string): string {
  const f = (t: string) => {
    const [h, m] = (t || '').split(':');
    return h ? `${Number(h)}g${m && m !== '00' ? m : ''}` : '';
  };
  return kt ? `${f(bd)} - ${f(kt)}` : f(bd);
}

interface Sortable extends WeeklyScheduleItem {
  _key: string;
  _kind: 'LE' | 'HOP' | 'NORMAL';
}

export function extractWeeklyScheduleItems(db: AppSnapshot, mondayYmd: string, sundayYmd: string): WeeklyScheduleItem[] {
  const users = new Map((db.Users || []).map((u) => [u.user_id, u.ho_ten]));
  const rooms = new Map((db.Rooms || []).map((r) => [r.room_id, r.ten]));
  const inRange = (d: string) => !!d && d >= mondayYmd && d <= sundayYmd;
  const out: Sortable[] = [];

  const push = (ngay: string, bd: string, kt: string, it: Omit<WeeklyScheduleItem, 'thu' | 'ngay' | 'buoi' | 'gio'>, kind: Sortable['_kind']) => {
    const dow = dowOf(ngay);
    out.push({
      ...it,
      thu: THU_LABELS[dow],
      ngay: formatDmy(ngay),
      buoi: buoiOf(bd),
      gio: fmtGio(bd, kt),
      _kind: kind,
      _key: `${ngay}|${dow === 0 ? 7 : dow}|${bd || '00:00'}`,
    });
  };

  const formatRoomNames = (rawRoomId: string | undefined) =>
    parseRoomIds(rawRoomId)
      .map((id) => rooms.get(id) || id)
      .join(', ');

  for (const s of db.Sessions || []) {
    if (!inRange(s.ngay) || s.trang_thai === 'Đã hủy') continue;
    const isMeet = s.loai === 'Họp';
    const isLe = /nghỉ lễ/i.test(`${s.bai_giang} ${s.hoc_phan} ${s.ghi_chu}`);
    push(
      s.ngay,
      s.gio_bd,
      s.gio_kt,
      {
        nhom_lop: s.lop || '',
        phong: formatRoomNames(s.room_id),
        noi_dung: [s.loai !== 'Giảng dạy' ? s.loai : '', s.hoc_phan, s.bai_giang].filter(Boolean).join(' – ').toUpperCase(),
        giang_vien: users.get(s.giang_vien_id) || s.giang_vien_id || '',
        chuan_bi: s.ghi_chu || '',
        ktv: '',
      },
      isLe ? 'LE' : isMeet ? 'HOP' : 'NORMAL',
    );
  }

  for (const c of db.SimClasses || []) {
    if (['Từ chối', 'Đã hủy'].includes(c.trang_thai)) continue;
    for (const sl of activeSimSessions(c)) {
      if (!inRange(sl.ngay)) continue;
      const resolvedRoom = resolveSessionRoom(c, sl);
      const resolvedKtv = resolveSessionKtv(c, sl);
      push(
        sl.ngay,
        sl.gio_bd,
        sl.gio_kt,
        {
          nhom_lop: c.doi_tuong_hoc_vien || '',
          phong: formatRoomNames(resolvedRoom),
          noi_dung: (c.noi_dung || '').toUpperCase(),
          giang_vien: c.giang_vien_phu_trach || '',
          chuan_bi: c.thiet_bi_yeu_cau || '',
          ktv: users.get(resolvedKtv) || resolvedKtv || '',
        },
        'NORMAL',
      );
    }
  }

  out.sort((a, b) => a._key.localeCompare(b._key));
  return out.map((o) => {
    const { _key, _kind, ...rest } = o;
    void _key;
    return { ...rest, ...(_kind !== 'NORMAL' ? { noi_dung: rest.noi_dung } : {}) } as WeeklyScheduleItem;
  });
}

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function generateWeeklySchedulePrintHtml(params: {
  weekNumber: number;
  mondayYmd: string;
  sundayYmd: string;
  items: WeeklyScheduleItem[];
  print?: boolean;
  preparedBy?: string;
  leaderBy?: string;
}): string {
  const { weekNumber, mondayYmd, sundayYmd, items, print, preparedBy = '', leaderBy = '' } = params;
  const dayKeyOf = (it: WeeklyScheduleItem) => `${it.thu || ''}|${it.ngay || ''}`;
  const buoiKeyOf = (it: WeeklyScheduleItem) => `${dayKeyOf(it)}|${it.buoi || ''}`;
  const rows = items.length
    ? items
        .map((it, idx) => {
          const text = `${it.noi_dung} ${it.nhom_lop}`;
          const cls = /NGHỈ LỄ/i.test(text) ? 'le' : /HỌP GIAO BAN|^HỌP/i.test(it.noi_dung) ? 'hop' : '';
          const dKey = dayKeyOf(it);
          const isFirstOfDay = idx === 0 || dayKeyOf(items[idx - 1]) !== dKey;
          let daySpan = 1;
          if (isFirstOfDay) {
            while (idx + daySpan < items.length && dayKeyOf(items[idx + daySpan]) === dKey) daySpan++;
          }
          const bKey = buoiKeyOf(it);
          const isFirstOfBuoi = idx === 0 || buoiKeyOf(items[idx - 1]) !== bKey;
          let buoiSpan = 1;
          if (isFirstOfBuoi) {
            while (idx + buoiSpan < items.length && buoiKeyOf(items[idx + buoiSpan]) === bKey) buoiSpan++;
          }
          const dayCell = isFirstOfDay
            ? `<td class="c b day-cell"${daySpan > 1 ? ` rowspan="${daySpan}"` : ''}>${esc(it.thu)}<br><span class="d">${esc(it.ngay)}</span></td>`
            : '';
          const buoiCell = isFirstOfBuoi
            ? `<td class="c buoi-cell"${buoiSpan > 1 ? ` rowspan="${buoiSpan}"` : ''}>${esc(it.buoi)}</td>`
            : '';
          return `<tr class="${cls}">${dayCell}${buoiCell}<td class="c">${esc(it.gio)}</td><td>${esc(it.nhom_lop)}</td><td>${esc(it.phong)}</td><td class="b">${esc(it.noi_dung)}</td><td>${esc(it.giang_vien)}</td><td>${esc(it.chuan_bi)}</td><td>${esc(it.ktv)}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="9" class="c">Không có hoạt động nào được lên lịch trong tuần này.</td></tr>';

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();

  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Lịch hoạt động Tuần ${weekNumber} - CECICS</title>
<style>
@page { size: A4 landscape; margin: 20mm 15mm 20mm 30mm; @top-center { content: counter(page); font-family: "Times New Roman", Times, serif; font-size: 13pt; color: #000000; } }
@page :first { @top-center { content: none; } }
body{font-family:"Times New Roman",Times,serif;font-size:13pt;line-height:1.35;color:#000000;background:#ffffff;margin:0;padding:12pt}
.hdr{width:100%;border-collapse:collapse;margin-bottom:10pt}
.hdr td{border:none;vertical-align:top;text-align:center;padding:0}
.org-parent{font-size:12pt;font-weight:normal;text-transform:uppercase}
.org-name{font-size:12pt;font-weight:bold;text-transform:uppercase}
.org-line{display:inline-block;width:40%;border-bottom:1px solid #000000;margin-top:2pt}
.motto-top{font-size:12pt;font-weight:bold;text-transform:uppercase}
.motto-sub{font-size:13pt;font-weight:bold;display:inline-block;border-bottom:1px solid #000000;padding-bottom:2pt}
.date-line{font-size:13pt;font-style:italic;margin-top:4pt}
h1{font-size:14pt;font-weight:bold;text-align:center;margin:8pt 0 3pt;text-transform:uppercase;color:#000000}
.sub{font-size:13pt;text-align:center;font-style:italic;margin-bottom:8pt;color:#000000}
table.sched{width:100%;border-collapse:collapse}
table.sched thead{display:table-header-group}
table.sched th,table.sched td{border:1px solid #000000;padding:4pt 5pt;vertical-align:middle;font-size:11pt;color:#000000}
table.sched th{background:#f2f2f2;text-transform:uppercase;font-weight:bold;text-align:center}
.c{text-align:center}.b{font-weight:bold}.d{font-weight:normal;font-size:10.5pt}
tr.le td{background:#f3f4f6;color:#000000;font-weight:bold}
tr.hop td{background:#f9fafb;color:#000000;font-weight:bold}
td.day-cell,td.buoi-cell{background:#ffffff;vertical-align:middle}
tr.le td.day-cell,tr.le td.buoi-cell{background:#f3f4f6}
tr{break-inside:avoid;page-break-inside:avoid}
.sign{display:flex;justify-content:space-around;margin-top:16pt;text-align:center;font-size:13pt;color:#000000;break-inside:avoid;page-break-inside:avoid}
.sign div{width:42%}.sign .role{font-weight:bold;text-transform:uppercase}.sign .note{font-style:italic;font-size:12pt}.sign .n{margin-top:48pt;font-weight:bold}
@media print{body{padding:0}}
</style></head><body>
<table class="hdr"><tr>
  <td style="width:45%">
    <div class="org-parent">TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH</div>
    <div class="org-name">TRUNG TÂM MÔ PHỎNG LÂM SÀNG (CECICS)</div>
    <span class="org-line"></span>
  </td>
  <td style="width:55%">
    <div class="motto-top">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
    <div><span class="motto-sub">Độc lập - Tự do - Hạnh phúc</span></div>
    <div class="date-line">TP. Hồ Chí Minh, ngày ${dd} tháng ${mm} năm ${yyyy}</div>
  </td>
</tr></table>
<h1>LỊCH HOẠT ĐỘNG TUẦN ${weekNumber} TẠI CECICS</h1>
<div class="sub">(Từ ngày ${formatDmy(mondayYmd)} đến ngày ${formatDmy(sundayYmd)})</div>
<table class="sched"><thead><tr><th>Thứ</th><th>Buổi</th><th>Giờ</th><th>Nhóm - Lớp</th><th>Phòng</th><th>Nội dung</th><th>Giảng viên</th><th>Chuẩn bị</th><th>KTV</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="sign"><div><div class="role">NGƯỜI LẬP BẢNG</div><div class="note">(Ký, ghi rõ họ tên)</div><div class="n">${esc(preparedBy)}</div></div><div><div class="role">TRƯỞNG TRUNG TÂM</div><div class="note">(Ký, ghi rõ họ tên)</div><div class="n">${esc(leaderBy)}</div></div></div>
${print ? '<script>window.onload = function() { window.print(); };</script>' : ''}
</body></html>`;
}
