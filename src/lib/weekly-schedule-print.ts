import type { DatabaseSnapshot } from '@/core/types';
import { addDaysYmd, getMondayOfWeek, todayVnYmd } from '@/core/time';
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
        phong: rooms.get(s.room_id) || '',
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
    let slots: { ngay: string; gio_bd: string; gio_kt: string }[] = [];
    try {
      const arr = JSON.parse(c.danh_sach_buoi_json || '[]');
      if (Array.isArray(arr)) slots = arr.filter((x) => x && x.ngay).map((x) => ({ ngay: x.ngay, gio_bd: x.gio_bd || c.gio_bd, gio_kt: x.gio_kt || c.gio_kt }));
    } catch {
      /* ignore */
    }
    if (slots.length === 0 && c.ngay) slots = [{ ngay: c.ngay, gio_bd: c.gio_bd, gio_kt: c.gio_kt }];
    for (const sl of slots) {
      if (!inRange(sl.ngay)) continue;
      push(
        sl.ngay,
        sl.gio_bd,
        sl.gio_kt,
        {
          nhom_lop: c.doi_tuong_hoc_vien || '',
          phong: rooms.get(c.room_id) || '',
          noi_dung: (c.noi_dung || '').toUpperCase(),
          giang_vien: c.giang_vien_phu_trach || '',
          chuan_bi: c.thiet_bi_yeu_cau || '',
          ktv: c.ktv_phu_trach || '',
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
  let prevDay = '';
  const rows = items.length
    ? items
        .map((it) => {
          const text = `${it.noi_dung} ${it.nhom_lop}`;
          const cls = /NGHỈ LỄ/i.test(text) ? 'le' : /HỌP GIAO BAN|^HỌP/i.test(it.noi_dung) ? 'hop' : '';
          const first = it.thu + (it.ngay || '') !== prevDay;
          prevDay = it.thu + (it.ngay || '');
          return `<tr class="${cls}"><td class="c b">${first ? `${esc(it.thu)}<br><span class="d">${esc(it.ngay)}</span>` : ''}</td><td class="c">${esc(it.buoi)}</td><td class="c">${esc(it.gio)}</td><td>${esc(it.nhom_lop)}</td><td>${esc(it.phong)}</td><td class="b">${esc(it.noi_dung)}</td><td>${esc(it.giang_vien)}</td><td>${esc(it.chuan_bi)}</td><td>${esc(it.ktv)}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="9" class="c">Không có hoạt động nào được lên lịch trong tuần này.</td></tr>';

  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><title>Lịch hoạt động Tuần ${weekNumber} - CECICS</title>
<style>
@page { size: A4 landscape; margin: 5mm 6mm; }
body{font-family:"Times New Roman",serif;font-size:11px;color:#000;margin:0;padding:6px}
h1{font-size:16px;text-align:center;margin:4px 0 2px;text-transform:uppercase}
.sub{text-align:center;font-style:italic;margin-bottom:6px}
table{width:100%;border-collapse:collapse}
th,td{border:1px solid #000;padding:3px 4px;vertical-align:middle}
th{background:#e5e7eb;text-transform:uppercase;font-size:10.5px}
.c{text-align:center}.b{font-weight:bold}.d{font-weight:normal;font-size:10px}
tr.le td{background:#fecaca;color:#991b1b;font-weight:bold}
tr.hop td{background:#fef08a;font-weight:bold}
tr{page-break-inside:avoid}
.sign{display:flex;justify-content:space-around;margin-top:14px;text-align:center;page-break-inside:avoid}
.sign div{width:40%}.sign .n{margin-top:50px;font-weight:bold}
@media print{body{padding:0}}
</style></head><body>
<h1>LỊCH HOẠT ĐỘNG TUẦN ${weekNumber} TẠI CECICS</h1>
<div class="sub">(Từ ${formatDmy(mondayYmd)} đến ${formatDmy(sundayYmd)})</div>
<table><thead><tr><th>Thứ</th><th>Buổi</th><th>Giờ</th><th>Nhóm - Lớp</th><th>Phòng</th><th>Nội dung</th><th>Giảng viên</th><th>Chuẩn bị</th><th>KTV</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="sign"><div><b>NGƯỜI LẬP BẢNG</b><div class="n">${esc(preparedBy)}</div></div><div><b>TRƯỞNG TRUNG TÂM</b><div class="n">${esc(leaderBy)}</div></div></div>
${print ? '<script>window.onload = function() { window.print(); };</script>' : ''}
</body></html>`;
}
