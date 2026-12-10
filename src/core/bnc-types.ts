export type BncGender = 'Nam' | 'Nữ';

export type BncStatus = 'Đang hoạt động' | 'Tạm ngưng' | 'Đã hủy hợp đồng';

export interface StandardizedPatient {
  bnc_id: string;
  stt: number;
  ho_ten: string;
  gioi_tinh: BncGender;
  nam_sinh: number;
  so_dien_thoai: string;
  ky_nang_vai_dien: string;
  nam_hop_dong: number;
  trang_thai: BncStatus;
  ly_do_huy: string;
  ghi_chu: string;
  tao_luc: string;
  cap_nhat_luc: string;
  cap_nhat_boi: string;
}

export type BncTargetKind = 'session' | 'sim_class';

export interface BncAssignment {
  assignment_id: string;
  target_kind: BncTargetKind;
  target_id: string; // session_id hoặc sim_id
  ngay: string; // YYYY-MM-DD
  gio_bd: string; // HH:mm
  gio_kt: string; // HH:mm
  tieu_de_buoi: string; // Học phần / Nội dung lớp mô phỏng
  lop: string;
  phong: string;
  bnc_id: string;
  vai_dien: string; // Kịch bản / trạm OSCE (tùy chọn)
  ghi_chu: string;
  trang_thai: 'Đã điều phối' | 'Đã hủy';
  tao_boi: string;
  tao_luc: string;
  cap_nhat_luc: string;
}

export interface BncConflict {
  bnc_id: string;
  bnc_name: string;
  conflicting_assignment: BncAssignment;
}

export function normalizeBncName(name: string): string {
  return String(name || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

export function bncDedupKey(ho_ten: string, nam_sinh: number): string {
  return `${normalizeBncName(ho_ten).toLowerCase()}|${Number(nam_sinh) || 0}`;
}

export function timeToMinutes(hhmm: string): number {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Kiểm tra xung đột lịch điều phối của 1 BNC trên cùng ngày:
 * Giao thoa khoảng thời gian chuẩn (startA < endB && endA > startB).
 */
export function findBncScheduleConflicts(
  assignments: BncAssignment[],
  bncIds: string[],
  ngay: string,
  gio_bd: string,
  gio_kt: string,
  excludeTarget?: { target_kind: BncTargetKind; target_id: string },
  patientMap?: Map<string, StandardizedPatient>
): BncConflict[] {
  const startA = timeToMinutes(gio_bd);
  const endA = timeToMinutes(gio_kt);
  if (!ngay || startA < 0 || endA < 0 || startA >= endA) return [];

  const targetSet = new Set(bncIds);
  const conflicts: BncConflict[] = [];

  for (const a of assignments) {
    if (a.trang_thai === 'Đã hủy') continue;
    if (!targetSet.has(a.bnc_id)) continue;
    if (a.ngay !== ngay) continue;
    if (
      excludeTarget &&
      a.target_kind === excludeTarget.target_kind &&
      a.target_id === excludeTarget.target_id
    ) {
      continue;
    }
    const startB = timeToMinutes(a.gio_bd);
    const endB = timeToMinutes(a.gio_kt);
    if (startB < 0 || endB < 0) continue;
    if (startA < endB && endA > startB) {
      conflicts.push({
        bnc_id: a.bnc_id,
        bnc_name: patientMap?.get(a.bnc_id)?.ho_ten || a.bnc_id,
        conflicting_assignment: a,
      });
    }
  }
  return conflicts;
}

export interface ParsedBulkBncRow {
  stt?: number;
  ho_ten: string;
  gioi_tinh: BncGender;
  nam_sinh: number;
  so_dien_thoai?: string;
  ky_nang_vai_dien?: string;
  ghi_chu?: string;
}

/**
 * Phân tích văn bản dán từ Excel / Google Sheets:
 * Hỗ trợ cả 2 định dạng phổ biến:
 *  - Mẫu HĐ 2026: STT | HỌ VÀ TÊN | NAM (x) | NỮ (x) | NĂM SINH [| SĐT | Ghi chú]
 *  - Mẫu gọn:     [STT |] HỌ VÀ TÊN | Nam/Nữ | NĂM SINH [| SĐT | Ghi chú]
 */
export function parseBulkBncText(rawText: string): {
  rows: ParsedBulkBncRow[];
  skipped: string[];
} {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const rows: ParsedBulkBncRow[] = [];
  const skipped: string[] = [];

  for (const line of lines) {
    const cols = line.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : line.split(/[;|,]/).map((c) => c.trim());

    const joinedLower = cols.join(' ').toLowerCase();
    // Bỏ qua dòng tiêu đề
    if (
      joinedLower.includes('họ và tên') ||
      joinedLower.includes('ho va ten') ||
      joinedLower.includes('giới tính') ||
      joinedLower.includes('năm sinh') ||
      (cols.every((c) => !c || /^(nam|nữ|nu|stt)$/i.test(c)))
    ) {
      continue;
    }

    let stt: number | undefined;
    let ho_ten = '';
    let gioi_tinh: BncGender | '' = '';
    let nam_sinh = 0;
    let so_dien_thoai = '';
    let ghi_chu = '';

    // Kiểm tra cột đầu có phải STT không
    let offset = 0;
    if (/^\d+$/.test(cols[0]) && cols.length >= 3) {
      stt = Number(cols[0]);
      offset = 1;
    }

    ho_ten = normalizeBncName(cols[offset] || '');
    if (!ho_ten || /^\d+$/.test(ho_ten)) {
      skipped.push(line);
      continue;
    }

    const c1 = (cols[offset + 1] || '').toLowerCase();
    const c2 = (cols[offset + 2] || '').toLowerCase();
    const c3 = (cols[offset + 3] || '').toLowerCase();

    // Dạng 2 cột giới tính (NAM | NỮ | NĂM SINH): một trong hai cột là 'x'/'1'/'✓' và cột thứ 3 là năm sinh 4 chữ số
    const isMark = (v: string) => /^(x|✓|✔|1|có|co|nam|nữ|nu)$/i.test(v);
    if (/^(19|20)\d{2}$/.test(c3)) {
      if (isMark(c1) && !c2) gioi_tinh = 'Nam';
      else if (!c1 && isMark(c2)) gioi_tinh = 'Nữ';
      else if (c1 === 'x') gioi_tinh = 'Nam';
      else if (c2 === 'x') gioi_tinh = 'Nữ';
      nam_sinh = Number(c3);
      so_dien_thoai = cols[offset + 4] || '';
      ghi_chu = cols[offset + 5] || '';
    } else if (/^(19|20)\d{2}$/.test(c2)) {
      // Dạng 1 cột giới tính (Nam/Nữ | Năm sinh)
      if (/^nam$|^m$/i.test(c1)) gioi_tinh = 'Nam';
      else if (/^nữ$|^nu$|^f$/i.test(c1)) gioi_tinh = 'Nữ';
      nam_sinh = Number(c2);
      so_dien_thoai = cols[offset + 3] || '';
      ghi_chu = cols[offset + 4] || '';
    } else {
      // Thử tìm năm sinh 4 chữ số ở bất kỳ cột nào phía sau
      const yearIdx = cols.findIndex((c, i) => i > offset && /^(19|20)\d{2}$/.test(c));
      if (yearIdx !== -1) {
        nam_sinh = Number(cols[yearIdx]);
        const between = cols.slice(offset + 1, yearIdx);
        if (between.some((v) => /^nam$/i.test(v))) gioi_tinh = 'Nam';
        else if (between.some((v) => /^nữ$|^nu$/i.test(v))) gioi_tinh = 'Nữ';
        else if (between.length >= 2) {
          if (between[0]) gioi_tinh = 'Nam';
          else if (between[1]) gioi_tinh = 'Nữ';
        }
        so_dien_thoai = cols[yearIdx + 1] || '';
        ghi_chu = cols[yearIdx + 2] || '';
      }
    }

    if (!gioi_tinh || !nam_sinh) {
      skipped.push(line);
      continue;
    }

    rows.push({
      stt,
      ho_ten,
      gioi_tinh,
      nam_sinh,
      so_dien_thoai: so_dien_thoai.trim(),
      ghi_chu: ghi_chu.trim(),
    });
  }

  return { rows, skipped };
}
