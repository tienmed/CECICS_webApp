import tls from 'tls';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import ExcelJS from 'exceljs';
import type { DatabaseSnapshot, SessionRecord } from '@/core/types';
import { getSnapshot } from './repository';

const execFileAsync = promisify(execFile);

export type ScheduleEmailSource = 'excel' | 'pdf' | 'both';

export interface IncomingScheduleEmailMeta {
  uid: number;
  folder: string;
  date: string;
  isoDate: string;
  from: string;
  subject: string;
  attachments: string[];
  excelFiles: string[];
  pdfFiles: string[];
  sourceType: ScheduleEmailSource;
  matchedKeywords: string[];
}

export interface ParsedScheduleItem {
  id: string;
  sourceFile: string;
  sourceType: 'excel' | 'pdf';
  rowRef: string;
  ngay: string; // YYYY-MM-DD (hoặc '' nếu chưa xác định)
  buoi: string;
  gio_bd: string; // HH:mm
  gio_kt: string; // HH:mm
  nhom_lop: string;
  phong: string;
  noi_dung: string;
  giang_vien: string;
  chuan_bi: string;
  ktv: string;
  rawLine?: string;
}

export interface ScheduleDiffMatch {
  emailItem: ParsedScheduleItem;
  session: SessionRecord;
  lecturerName: string;
  roomName: string;
  score: number;
  timeDiff: boolean;
  roomDiff: boolean;
  diffReasons: string[];
  suggestedRoomId: string;
  suggestedCampusId: string;
}

export interface ScheduleDiffResult {
  email: IncomingScheduleEmailMeta;
  scannedFiles: Array<{
    filename: string;
    fileType: 'excel' | 'pdf';
    extractedCount: number;
    isScanPdf?: boolean;
    warning?: string;
  }>;
  dateRange: { minDate: string; maxDate: string } | null;
  matched: ScheduleDiffMatch[];
  onlyInEmail: Array<
    ParsedScheduleItem & {
      suggestedRoomId: string;
      suggestedCampusId: string;
      suggestedLecturerId: string;
      suggestedProgram: string;
    }
  >;
  onlyInSheets: Array<{
    session: SessionRecord;
    lecturerName: string;
    roomName: string;
  }>;
}

// ============================================================================
// 1. CHUẨN HÓA CHUỖI, BỘ LỌC EMAIL GỬI ĐẾN (LOẠI TRỪ EMAIL CECICS TỰ GỬI)
// ============================================================================

export function normalizeText(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function expandClassAbbr(s: string): string {
  return normalizeText(s)
    .replace(/\bths\b/g, 'thac si')
    .replace(/\bcki\b/g, 'chuyen khoa i')
    .replace(/\bck1\b/g, 'chuyen khoa i')
    .replace(/\bckii\b/g, 'chuyen khoa ii')
    .replace(/\bdd\b/g, 'dieu duong')
    .replace(/\bxnyh\s*(\d{4})?\b/g, 'xet nghiem y hoc $1')
    .replace(/\bsdh\b/g, 'sau dai hoc')
    .replace(/\brhm\b/g, 'rang ham mat')
    .replace(/\byvd\b/g, 'y viet duc')
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodeMimeWord(str: string): string {
  if (!str) return '';
  const unfolded = str.replace(/\r?\n[ \t]+/g, ' ');
  const joined = unfolded.replace(/\?=\s+=\?/g, '?==?');
  return joined.replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=/g, (_m, _charset, encoding, text) => {
    try {
      if (encoding.toUpperCase() === 'B') {
        return Buffer.from(text, 'base64').toString('utf8');
      }
      const bytes: number[] = [];
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '_') {
          bytes.push(0x20);
        } else if (text[i] === '=' && i + 2 < text.length) {
          bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
          i += 2;
        } else {
          bytes.push(text.charCodeAt(i));
        }
      }
      return Buffer.from(bytes).toString('utf8');
    } catch {
      return text;
    }
  });
}

/**
 * BẮT BUỘC loại trừ hoàn toàn các email lịch tuần do chính CECICS gửi ra
 * hoặc bản ký lưu [AppCECICS] gửi từ hệ thống nội bộ.
 */
export function isSelfSentCecicsEmail(from: string, subject: string): boolean {
  const fromLower = (from || '').toLowerCase();
  const subjNorm = normalizeText(subject);

  if (fromLower.includes('cecics@pnt.edu.vn')) return true;
  if (fromLower.includes('nghiepvupk@pnt.edu.vn')) return true;
  if (subjNorm.includes('appcecics')) return true;
  if (/^(re |fwd )*(cap nhat |bo sung )?lich tuan \d+/.test(subjNorm) && fromLower.includes('cecics')) {
    return true;
  }
  if (subjNorm.includes('lich hoat dong tuan') && subjNorm.includes('cecics')) return true;
  return false;
}

const NOISE_PATTERNS = [
  'kiem ke',
  'mua sam',
  'tai chinh',
  'nang bac luong',
  'ky niem chuong',
  'chu ky so',
  'kham suc khoe',
  'nhu cau nhan luc',
  'dong co huu',
  'xep loai',
  'nghi huu',
  'bao cao nckh',
  'hoat dong nghien cuu khoa hoc',
  'du toan',
  'kinh phi',
  'quy che chi tieu',
  'du thao quy che',
  'gop y du thao',
  'hoi nghi khoa hoc',
  'tuyen dung',
  'tham nien nha giao',
  'treo co',
  'thuc hanh tiet kiem',
  'tap huan kpi',
  'chuc mung nam moi',
  'merry christmas',
];

const SCHEDULE_KEYWORDS = [
  'lich giang',
  'lich day',
  'phan phong',
  'giang duong',
  'thoi khoa bieu',
  'tkb',
  'lich hoc',
  'lich thuc hanh',
  'lich mo phong',
  'ke hoach thuc hanh',
  'ke hoach thi thuc hanh',
  'ke hoach su dung mo hinh',
  'muon phong',
  'dang ky phong',
  'lich su dung phong',
  'phan bo phong',
  'coi thi',
  'lich thi',
  'osce',
  'lich tuan y khoa',
  'lich rhm',
  'lich duoc',
  'lich yvd',
  'lich phong',
];

export function isNoiseAdminEmail(subject: string, attachments: string[]): boolean {
  const text = normalizeText(`${subject} ${attachments.join(' ')}`);
  return NOISE_PATTERNS.some((p) => text.includes(p));
}

export function classifyIncomingScheduleEmail(
  from: string,
  subject: string,
  attachments: string[]
): { sourceType: ScheduleEmailSource; matchedKeywords: string[]; excelFiles: string[]; pdfFiles: string[] } | null {
  if (isSelfSentCecicsEmail(from, subject)) return null;
  if (isNoiseAdminEmail(subject, attachments)) return null;

  const excelFiles = attachments.filter((f) => /\.xlsx?$/i.test(f));
  const pdfFiles = attachments.filter((f) => /\.pdf$/i.test(f));
  if (excelFiles.length === 0 && pdfFiles.length === 0) return null;

  const haystack = normalizeText(`${subject} ${attachments.join(' ')}`);
  const matchedKeywords = SCHEDULE_KEYWORDS.filter((kw) => haystack.includes(kw));
  if (matchedKeywords.length === 0) return null;

  const sourceType: ScheduleEmailSource =
    excelFiles.length > 0 && pdfFiles.length > 0 ? 'both' : excelFiles.length > 0 ? 'excel' : 'pdf';
  return { sourceType, matchedKeywords, excelFiles, pdfFiles };
}

// ============================================================================
// 2. TIỆN ÍCH PARSE NGÀY / GIỜ / EXCEL / PDF (MARKITDOWN)
// ============================================================================

export function parseVnDate(text: string, defaultYear?: number): string {
  if (!text) return '';
  const iso = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2})\b/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  if (defaultYear) {
    const dm = text.match(/\b(\d{1,2})[\/.](\d{1,2})\b/);
    if (dm) {
      const d = Number(dm[1]);
      const m = Number(dm[2]);
      if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
        return `${defaultYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }
  return '';
}

export function parseTimeRange(text: string, buoiHint = ''): { gio_bd: string; gio_kt: string } {
  const matches = Array.from((text || '').matchAll(/(\d{1,2})\s*[g:h]\s*(\d{2})?/gi));
  const fmt = (m?: RegExpMatchArray) => {
    if (!m) return '';
    const h = Number(m[1]);
    const min = Number(m[2] || '0');
    if (h > 23 || min > 59) return '';
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };
  const start = fmt(matches[0]);
  const end = fmt(matches[1]);
  if (start) {
    return {
      gio_bd: start,
      gio_kt: end || (Number(start.slice(0, 2)) < 12 ? '11:30' : '16:30'),
    };
  }
  const b = normalizeText(buoiHint || text);
  if (b.includes('sang')) return { gio_bd: '07:30', gio_kt: '11:30' };
  if (b.includes('chieu')) return { gio_bd: '13:30', gio_kt: '16:30' };
  if (b.includes('toi')) return { gio_bd: '18:00', gio_kt: '21:00' };
  return { gio_bd: '', gio_kt: '' };
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray((val as { richText: Array<{ text: string }> }).richText)) {
      return (val as { richText: Array<{ text: string }> }).richText.map((r) => r.text).join('');
    }
    if ('result' in val) return cellToString((val as { result: ExcelJS.CellValue }).result);
    if ('text' in val) return String((val as { text: string }).text);
    return '';
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

/**
 * Parse linh hoạt bảng lịch giảng / phân phòng / lịch thực hành từ buffer Excel (.xlsx).
 * Tự nhận diện vị trí cột theo tiêu đề (THỨ/NGÀY, BUỔI, GIỜ, LỚP, PHÒNG/GIẢNG ĐƯỜNG, NỘI DUNG/MÔN, GIẢNG VIÊN/BỘ MÔN, CHUẨN BỊ, KTV).
 */
export async function parseScheduleFromExcelBuffer(
  buffer: Buffer,
  filename: string,
  defaultYear = new Date().getFullYear()
): Promise<ParsedScheduleItem[]> {
  const wb = new ExcelJS.Workbook();
  // @ts-expect-error ExcelJS accepts Node Buffer
  await wb.xlsx.load(buffer);

  const items: ParsedScheduleItem[] = [];
  const ws = wb.worksheets[0];
  if (!ws) return items;

  // Tìm dòng tiêu đề trong 15 dòng đầu
  let headerRow = -1;
  const colMap = {
    ngay: -1,
    buoi: -1,
    gio: -1,
    lop: -1,
    phong: -1,
    noiDung: -1,
    giangVien: -1,
    chuanBi: -1,
    ktv: -1,
  };

  for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) {
    const row = ws.getRow(r);
    const candidate = { ...colMap };
    let score = 0;
    for (let c = 1; c <= Math.min(ws.columnCount, 18); c++) {
      const t = normalizeText(cellToString(row.getCell(c).value));
      if (!t) continue;
      if (candidate.ngay < 0 && (t.includes('ngay') || t === 'thu' || t.includes('thu ngay'))) {
        candidate.ngay = c;
        score++;
      } else if (candidate.buoi < 0 && t.includes('buoi')) {
        candidate.buoi = c;
        score++;
      } else if (candidate.gio < 0 && (t.includes('gio') || t.includes('thoi gian') || t.includes('tiet'))) {
        candidate.gio = c;
        score++;
      } else if (candidate.lop < 0 && (t.includes('lop') || t.includes('nhom') || t.includes('doi tuong'))) {
        candidate.lop = c;
        score++;
      } else if (candidate.phong < 0 && (t.includes('phong') || t.includes('giang duong') || t.includes('dia diem'))) {
        candidate.phong = c;
        score++;
      } else if (
        candidate.noiDung < 0 &&
        (t.includes('noi dung') || t.includes('mon hoc') || t.includes('hoc phan') || t.includes('bai giang') || t.includes('ten bai'))
      ) {
        candidate.noiDung = c;
        score++;
      } else if (candidate.giangVien < 0 && (t.includes('giang vien') || t.includes('bo mon') || t.includes('can bo'))) {
        candidate.giangVien = c;
        score++;
      } else if (candidate.chuanBi < 0 && (t.includes('chuan bi') || t.includes('mo hinh') || t.includes('vat tu'))) {
        candidate.chuanBi = c;
      } else if (candidate.ktv < 0 && t.includes('ktv')) {
        candidate.ktv = c;
      }
    }
    if (score >= 3) {
      headerRow = r;
      Object.assign(colMap, candidate);
      break;
    }
  }

  if (headerRow < 0) return items;

  let lastDate = '';
  for (let r = headerRow + 1; r <= Math.min(ws.rowCount, 300); r++) {
    const row = ws.getRow(r);
    const get = (c: number) => (c > 0 ? cellToString(row.getCell(c).value) : '');

    const rawNgay = get(colMap.ngay);
    const buoi = get(colMap.buoi);
    const gio = get(colMap.gio);
    const nhomLop = get(colMap.lop);
    const phong = get(colMap.phong);
    const noiDung = get(colMap.noiDung);
    const giangVien = get(colMap.giangVien);
    const chuanBi = get(colMap.chuanBi);
    const ktv = get(colMap.ktv);

    const joinedNorm = normalizeText(`${rawNgay} ${buoi} ${nhomLop} ${noiDung}`);
    if (joinedNorm.includes('nguoi lap bang') || joinedNorm.includes('truong trung tam') || joinedNorm.includes('truong phong')) {
      break;
    }
    if (joinedNorm.includes('nghi le')) continue;

    const parsedDate = parseVnDate(rawNgay, defaultYear);
    if (parsedDate) lastDate = parsedDate;

    if (!nhomLop && !noiDung && !giangVien && !phong) continue;
    if (!lastDate) continue;

    const { gio_bd, gio_kt } = parseTimeRange(gio, buoi);
    items.push({
      id: `EXL-${r}-${items.length + 1}`,
      sourceFile: filename,
      sourceType: 'excel',
      rowRef: `Dòng ${r}`,
      ngay: lastDate,
      buoi,
      gio_bd,
      gio_kt,
      nhom_lop: nhomLop,
      phong,
      noi_dung: noiDung,
      giang_vien: giangVien,
      chuan_bi: chuanBi,
      ktv,
    });
  }

  return items;
}

/**
 * Chuyển đổi tệp PDF (hoặc .xls cũ) sang Markdown thông qua Microsoft MarkItDown.
 * Tuân thủ [P0-GLOBAL-MARKITDOWN-INGEST-RULE].
 */
export async function convertFileToMarkdownWithMarkItDown(buffer: Buffer, filename: string): Promise<string> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cecics-md-'));
  const safeName = filename.replace(/[<>:"/\\|?*]/g, '_');
  const tmpFile = path.join(tmpDir, safeName);
  fs.writeFileSync(tmpFile, buffer);

  try {
    const cmdPath =
      process.env.MARKITDOWN_CMD ||
      path.join(os.homedir(), '.gemini', 'scripts', 'markitdown.cmd');
    if (fs.existsSync(cmdPath)) {
      const { stdout } = await execFileAsync('cmd.exe', ['/c', cmdPath, tmpFile], {
        maxBuffer: 15 * 1024 * 1024,
        timeout: 45_000,
      });
      return stdout || '';
    }
    const { stdout } = await execFileAsync('python', ['-m', 'markitdown', tmpFile], {
      maxBuffer: 15 * 1024 * 1024,
      timeout: 45_000,
    });
    return stdout || '';
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Parse lịch học / giảng đường / kế hoạch thực hành từ văn bản Markdown trích xuất từ PDF (P.QLĐT ĐH, Bộ môn, SĐH).
 */
export function parseScheduleFromMarkdown(
  markdown: string,
  filename: string,
  defaultYear = new Date().getFullYear()
): ParsedScheduleItem[] {
  const items: ParsedScheduleItem[] = [];
  if (!markdown || markdown.trim().length < 20) return items;

  // Suy ra năm và tên lớp gợi ý từ tên file (VD: LICH TUAN Y KHOA 41.pdf -> Y khoa)
  const fnNorm = normalizeText(filename);
  let fileClassHint = '';
  if (fnNorm.includes('y khoa')) fileClassHint = 'Y khoa';
  else if (fnNorm.includes('rhm')) fileClassHint = 'RHM';
  else if (fnNorm.includes('duoc')) fileClassHint = 'Dược';
  else if (fnNorm.includes('yvd')) fileClassHint = 'Y Việt Đức';
  else if (fnNorm.includes('satqth')) fileClassHint = 'SATQTH';

  const yearInDoc = markdown.match(/\b(202\d)\b/);
  const year = yearInDoc ? Number(yearInDoc[1]) : defaultYear;

  const lines = markdown.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let currentDate = '';
  let currentBuoi = '';

  const roomRe =
    /(?:phòng|p\.|giảng đường|gđ|hội trường|ht|lầu\s*\d|khu\s*[a-z]\d?|cơ sở\s*(?:hòa hưng|tân nhựt)|[a-d]\d{3}|d\d{3}|a\d{3}|b\d{3})[^|;\n]{0,45}/i;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNorm = normalizeText(line);
    if (lineNorm.includes('nghi le')) continue;

    // Cập nhật ngày ngữ cảnh nếu dòng có ngày dd/mm/yyyy hoặc dd/mm
    const foundDate = parseVnDate(line, year);
    if (foundDate) currentDate = foundDate;
    if (/\bsang\b/.test(lineNorm)) currentBuoi = 'Sáng';
    else if (/\bchieu\b/.test(lineNorm)) currentBuoi = 'Chiều';
    else if (/\btoi\b/.test(lineNorm)) currentBuoi = 'Tối';

    // Bỏ qua dòng phân cách bảng Markdown |---|---|
    if (/^\|?[\s:-]+\|/.test(line)) continue;

    // 1. Dạng bảng Markdown (| col1 | col2 | ...)
    if (line.includes('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter((c, i, arr) => !(i === 0 && !c) && !(i === arr.length - 1 && !c));
      if (cells.length < 3) continue;

      const joinedCells = cells.join(' ');
      const rowDate = parseVnDate(joinedCells, year);
      const headerNorm = normalizeText(joinedCells);
      if (
        !rowDate &&
        headerNorm.includes('thu') &&
        (headerNorm.includes('gio') || headerNorm.includes('mon hoc') || headerNorm.includes('giang duong'))
      ) {
        continue;
      }

      const finalDate = rowDate || currentDate;
      if (!finalDate) continue;

      const { gio_bd, gio_kt } = parseTimeRange(joinedCells, currentBuoi);
      const roomCell = cells.find((c) => roomRe.test(c));
      const roomMatch = roomCell ? roomCell.match(roomRe) : joinedCells.match(roomRe);
      const phong = roomCell ? roomCell.trim() : roomMatch ? roomMatch[0].trim() : '';

      // Tìm ô nội dung dài nhất không phải ngày/giờ/phòng
      const textCells = cells.filter((c) => {
        const cn = normalizeText(c);
        return (
          c.length >= 4 &&
          !parseVnDate(c, year) &&
          !/^\d{1,2}[g:h]\d{0,2}/.test(cn) &&
          cn !== normalizeText(phong)
        );
      });

      const noiDung = textCells[0] || '';
      const giangVien = textCells.find((c) => /(bs\.|ths\.|ts\.|pgs\.|gs\.|cn\.|bm\s|bộ môn)/i.test(c)) || '';
      const nhomLop =
        textCells.find((c) => /\b(y\d|rhm\d?|yvd\d?|dd\d?|ths|cki|sdh|xnyh|k\d{2}|d\d{2})\b/i.test(c)) || fileClassHint;

      if (!noiDung && !phong) continue;

      items.push({
        id: `PDF-${idx + 1}-${items.length + 1}`,
        sourceFile: filename,
        sourceType: 'pdf',
        rowRef: `Mục ${idx + 1}`,
        ngay: finalDate,
        buoi: currentBuoi,
        gio_bd,
        gio_kt,
        nhom_lop: nhomLop,
        phong,
        noi_dung: noiDung,
        giang_vien: giangVien,
        chuan_bi: '',
        ktv: '',
        rawLine: joinedCells.slice(0, 220),
      });
      continue;
    }

    // 2. Dạng dòng văn bản tự do (bỏ qua dòng tiêu đề Markdown # ...) có chứa giờ + phòng/giảng đường
    if (/^#{1,6}\s/.test(line)) continue;
    const hasTime = /(\d{1,2})\s*[g:h]\s*(\d{2})?/i.test(line);
    const roomMatch = line.match(roomRe);
    if (currentDate && hasTime && roomMatch && line.length >= 15) {
      const { gio_bd, gio_kt } = parseTimeRange(line, currentBuoi);
      const phong = roomMatch ? roomMatch[0].trim() : '';
      if (!gio_bd && !phong) continue;
      items.push({
        id: `PDF-${idx + 1}-${items.length + 1}`,
        sourceFile: filename,
        sourceType: 'pdf',
        rowRef: `Dòng ${idx + 1}`,
        ngay: currentDate,
        buoi: currentBuoi,
        gio_bd,
        gio_kt,
        nhom_lop: fileClassHint,
        phong,
        noi_dung: line.slice(0, 140),
        giang_vien: '',
        chuan_bi: '',
        ktv: '',
        rawLine: line.slice(0, 220),
      });
    }
  }

  return items;
}

// ============================================================================
// 3. THUẬT TOÁN SMART DIFF & MAPPING VỚI GOOGLE SHEETS
// ============================================================================

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(normalizeText(a).split(' ').filter((w) => w.length >= 2));
  const tb = new Set(normalizeText(b).split(' ').filter((w) => w.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.min(ta.size, tb.size);
}

export function inferCampusFromRoom(roomText: string): string {
  const n = normalizeText(roomText);
  if (n.includes('tan nhut') || n.includes('khu d') || /\bd\d{3}\b/.test(n) || n.includes('lau 5 khu d')) {
    return 'TN';
  }
  return 'HH';
}

export function inferProgramFromClass(classText: string): string {
  const n = normalizeText(classText);
  if (n.includes('sdh') || n.includes('ths') || n.includes('cki') || n.includes('ck1') || n.includes('ck2') || n.includes('sau dai hoc')) {
    return 'SĐH';
  }
  if (n.includes('cme') || n.includes('satqth')) return 'CME';
  return 'ĐH';
}

export function matchRoomInSnapshot(roomText: string, snapshot: DatabaseSnapshot): string {
  if (!roomText) return '';
  const target = normalizeText(roomText);
  let bestId = '';
  let bestScore = 0;
  for (const r of snapshot.Rooms || []) {
    if (!r.kich_hoat) continue;
    const rn = normalizeText(r.ten);
    if (rn === target) return r.room_id;
    const ov = tokenOverlap(target, rn);
    if (ov > bestScore && ov >= 0.7) {
      bestScore = ov;
      bestId = r.room_id;
    }
  }
  return bestId;
}

export function matchLecturerInSnapshot(lecturerText: string, snapshot: DatabaseSnapshot): string {
  if (!lecturerText) return '';
  const target = normalizeText(lecturerText);
  let bestId = '';
  let bestScore = 0;
  for (const u of snapshot.Users || []) {
    if (!u.kich_hoat) continue;
    const un = normalizeText(u.ho_ten);
    const ov = tokenOverlap(target, un);
    if (ov > bestScore && ov >= 0.65) {
      bestScore = ov;
      bestId = u.user_id;
    }
  }
  return bestId;
}

export function computeScheduleDiff(
  email: IncomingScheduleEmailMeta,
  emailItems: ParsedScheduleItem[],
  scannedFiles: ScheduleDiffResult['scannedFiles'],
  snapshot: DatabaseSnapshot
): ScheduleDiffResult {
  const userById = new Map((snapshot.Users || []).map((u) => [u.user_id, u]));
  const roomById = new Map((snapshot.Rooms || []).map((r) => [r.room_id, r]));

  const validDates = emailItems.map((i) => i.ngay).filter(Boolean).sort();
  const dateRange =
    validDates.length > 0 ? { minDate: validDates[0], maxDate: validDates[validDates.length - 1] } : null;

  const activeSessions = (snapshot.Sessions || []).filter((s) => {
    if (s.trang_thai === 'Đã hủy') return false;
    if (!dateRange) return false;
    return s.ngay >= dateRange.minDate && s.ngay <= dateRange.maxDate;
  });

  const matched: ScheduleDiffMatch[] = [];
  const onlyInEmail: ScheduleDiffResult['onlyInEmail'] = [];
  const matchedSessionIds = new Set<string>();

  for (const item of emailItems) {
    let best: ScheduleDiffMatch | null = null;

    for (const s of activeSessions) {
      if (s.ngay !== item.ngay) continue;
      const lecturerName = userById.get(s.giang_vien_id)?.ho_ten || s.giang_vien_id || '';
      const roomName = roomById.get(s.room_id)?.ten || s.room_id || '';

      let score = 0;
      if (s.gio_bd && item.gio_bd) {
        if (s.gio_bd === item.gio_bd) score += 2.5;
        else if (s.gio_bd.slice(0, 2) === item.gio_bd.slice(0, 2)) score += 1.5;
      }

      const gvOv = tokenOverlap(item.giang_vien, lecturerName);
      const contentOv = tokenOverlap(item.noi_dung, `${s.bai_giang || ''} ${s.hoc_phan || ''} ${s.ghi_chu || ''}`);
      const classOv = tokenOverlap(expandClassAbbr(item.nhom_lop), expandClassAbbr(s.lop || ''));
      const isMeetingMatch = normalizeText(item.noi_dung).includes('hop') && normalizeText(s.loai).includes('hop');

      score += gvOv * 4 + contentOv * 3.5 + classOv * 2.5 + (isMeetingMatch ? 5 : 0);

      // Ngưỡng >= 6.0 để triệt tiêu false positive khi trùng ngày/buổi nhưng khác lớp & khác bài
      if (score >= 6.0 && (!best || score > best.score)) {
        const timeDiff = Boolean(
          item.gio_bd &&
            (s.gio_bd !== item.gio_bd || (item.gio_kt && s.gio_kt !== item.gio_kt))
        );
        const roomDiff = Boolean(
          item.phong && normalizeText(roomName) !== normalizeText(item.phong)
        );
        const diffReasons: string[] = [];
        if (timeDiff) {
          diffReasons.push(`Giờ: Email (${item.gio_bd}–${item.gio_kt || '?'}) ≠ Sheets (${s.gio_bd}–${s.gio_kt})`);
        }
        if (roomDiff) {
          diffReasons.push(`Phòng: Email ("${item.phong}") ≠ Sheets ("${roomName || 'chưa gán'}")`);
        }

        best = {
          emailItem: item,
          session: s,
          lecturerName,
          roomName,
          score: Number(score.toFixed(2)),
          timeDiff,
          roomDiff,
          diffReasons,
          suggestedRoomId: matchRoomInSnapshot(item.phong, snapshot),
          suggestedCampusId: inferCampusFromRoom(item.phong),
        };
      }
    }

    if (best) {
      matched.push(best);
      matchedSessionIds.add(best.session.session_id);
    } else {
      onlyInEmail.push({
        ...item,
        suggestedRoomId: matchRoomInSnapshot(item.phong, snapshot),
        suggestedCampusId: inferCampusFromRoom(item.phong),
        suggestedLecturerId: matchLecturerInSnapshot(item.giang_vien, snapshot) || 'U-CECICS-ALL',
        suggestedProgram: inferProgramFromClass(item.nhom_lop),
      });
    }
  }

  const onlyInSheets = activeSessions
    .filter((s) => !matchedSessionIds.has(s.session_id))
    .map((s) => ({
      session: s,
      lecturerName: userById.get(s.giang_vien_id)?.ho_ten || s.giang_vien_id || '',
      roomName: roomById.get(s.room_id)?.ten || s.room_id || '',
    }));

  return {
    email,
    scannedFiles,
    dateRange,
    matched,
    onlyInEmail,
    onlyInSheets,
  };
}

// ============================================================================
// 4. GMAIL IMAP CLIENT (CHỈ ĐỌC TỪ BIẾN MÔI TRƯỜNG, KHÔNG HARDCODE SECRET)
// ============================================================================

function getImapCredentials(): { user: string; pass: string } {
  // Đọc trực tiếp .env.local nếu biến môi trường hệ thống bị ghi đè sang tài khoản khác
  let user = process.env.SMTP_USER || '';
  let pass = process.env.SMTP_PASS || '';

  if (user.toLowerCase() !== 'cecics@pnt.edu.vn' || !pass) {
    const envLocalPath = path.resolve(process.cwd(), '.env.local');
    if (fs.existsSync(envLocalPath)) {
      const content = fs.readFileSync(envLocalPath, 'utf8');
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
        if (k === 'SMTP_USER') user = v;
        if (k === 'SMTP_PASS') pass = v;
      }
    }
  }

  if (!user || !pass) {
    throw new Error('Chưa cấu hình SMTP_USER / SMTP_PASS cho hộp thư cecics@pnt.edu.vn trong .env.local.');
  }
  return { user, pass };
}

class GmailImapClient {
  private socket: tls.TLSSocket;
  private tagCounter = 1;
  private currentTag: string | null = null;
  private currentChunks: Buffer[] = [];
  private currentResolve: ((data: Buffer) => void) | null = null;
  private currentReject: ((err: Error) => void) | null = null;
  private waitPlusResolve: (() => void) | null = null;

  constructor(host = 'imap.gmail.com', port = 993) {
    this.socket = tls.connect({ host, port, rejectUnauthorized: false });
    this.socket.setTimeout(30_000);
    this.socket.on('data', (chunk: Buffer) => this.onData(chunk));
    this.socket.on('error', (err) => {
      if (this.currentReject) this.currentReject(err);
    });
    this.socket.on('timeout', () => {
      if (this.currentReject) this.currentReject(new Error('IMAP connection timeout'));
      this.socket.destroy();
    });
  }

  private onData(chunk: Buffer) {
    const strChunk = chunk.toString('latin1');
    if (this.waitPlusResolve && /(?:^|\r\n)\+ /.test(strChunk)) {
      const r = this.waitPlusResolve;
      this.waitPlusResolve = null;
      r();
    }
    if (!this.currentTag) return;
    this.currentChunks.push(chunk);
    const tail = Buffer.concat(this.currentChunks.slice(-4)).toString('latin1');
    const tagRe = new RegExp(`(?:^|\\r\\n)${this.currentTag} (OK|NO|BAD)[^\\r\\n]*\\r\\n`);
    if (tagRe.test(tail)) {
      const resolve = this.currentResolve!;
      const full = Buffer.concat(this.currentChunks);
      this.currentTag = null;
      this.currentChunks = [];
      this.currentResolve = null;
      this.currentReject = null;
      resolve(full);
    }
  }

  async connectAndLogin(): Promise<void> {
    const { user, pass } = getImapCredentials();
    await new Promise((r) => setTimeout(r, 600));
    const res = await this.cmd(`LOGIN "${user}" "${pass}"`);
    if (!res.includes(' OK ')) {
      throw new Error('Đăng nhập IMAP cecics@pnt.edu.vn thất bại. Vui lòng kiểm tra App Password.');
    }
  }

  async cmd(command: string): Promise<string> {
    const buf = await this.cmdRaw(command);
    return buf.toString('utf8');
  }

  async cmdRaw(command: string): Promise<Buffer> {
    const tag = `A${this.tagCounter++}`;
    return new Promise((resolve, reject) => {
      this.currentTag = tag;
      this.currentChunks = [];
      this.currentResolve = resolve;
      this.currentReject = reject;
      this.socket.write(`${tag} ${command}\r\n`);
    });
  }

  async searchGmRawUtf8(query: string): Promise<number[]> {
    const tag = `A${this.tagCounter++}`;
    const qBuf = Buffer.from(query, 'utf8');
    const buf = await new Promise<Buffer>((resolve, reject) => {
      this.currentTag = tag;
      this.currentChunks = [];
      this.currentResolve = resolve;
      this.currentReject = reject;
      this.waitPlusResolve = () => {
        this.socket.write(qBuf);
        this.socket.write('\r\n');
      };
      this.socket.write(`${tag} UID SEARCH CHARSET UTF-8 X-GM-RAW {${qBuf.length}}\r\n`);
    });
    const res = buf.toString('utf8');
    return (res.match(/\* SEARCH([0-9 ]*)/)?.[1] || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(Number)
      .sort((a, b) => b - a);
  }

  close() {
    try {
      this.socket.end();
    } catch {
      // ignore
    }
  }
}

function extractAttachmentNames(bs: string): string[] {
  const names: string[] = [];
  const re1 = /"(?:NAME|FILENAME)"\s+"([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re1.exec(bs)) !== null) {
    const d = decodeMimeWord(m[1]);
    if (d && !names.includes(d)) names.push(d);
  }
  const re2 = /"(?:NAME|FILENAME)\*0?\*?"\s+"(?:utf-8''|UTF-8'')?([^"]+)"/gi;
  while ((m = re2.exec(bs)) !== null) {
    try {
      const d = decodeURIComponent(m[1]);
      if (d && !names.includes(d)) names.push(d);
    } catch {
      // ignore
    }
  }
  return names;
}

function extractAttachmentsBuffersFromRaw(
  rawLatin1: string,
  allowedExts: RegExp
): Array<{ filename: string; buffer: Buffer }> {
  const out: Array<{ filename: string; buffer: Buffer }> = [];
  const seen = new Set<string>();
  const boundaries = Array.from(
    new Set(Array.from(rawLatin1.matchAll(/boundary="?([^"\r\n;]+)"?/gi)).map((m) => m[1]))
  );

  for (const boundary of boundaries) {
    const parts = rawLatin1.split(`--${boundary}`);
    for (const part of parts) {
      const sepIdx = part.indexOf('\r\n\r\n');
      if (sepIdx < 0) continue;
      const headers = part.slice(0, sepIdx);
      const body = part.slice(sepIdx + 4);

      const fnMatch =
        headers.match(/filename\*?=(?:"([^"]+)"|([^\r\n;]+))/i) ||
        headers.match(/name\*?=(?:"([^"]+)"|([^\r\n;]+))/i);
      if (!fnMatch) continue;

      let filename = (fnMatch[1] || fnMatch[2] || '').trim();
      if (filename.toLowerCase().startsWith("utf-8''")) {
        try {
          filename = decodeURIComponent(filename.slice(7));
        } catch {
          // ignore
        }
      } else {
        filename = decodeMimeWord(filename);
      }

      if (!allowedExts.test(filename) || seen.has(filename)) continue;
      if (!/Content-Transfer-Encoding:\s*base64/i.test(headers)) continue;

      const cleanB64 = body.replace(/[\r\n\s]+/g, '').replace(/--$/, '');
      if (!cleanB64) continue;
      seen.add(filename);
      out.push({ filename, buffer: Buffer.from(cleanB64, 'base64') });
    }
  }

  return out;
}

const ALL_MAIL_FOLDER = '"[Gmail]/T&HqU-t c&HqM- th&AbA-"';

export async function listIncomingScheduleEmails(options: {
  source?: ScheduleEmailSource;
  daysBack?: number;
  limit?: number;
} = {}): Promise<IncomingScheduleEmailMeta[]> {
  const source = options.source || 'both';
  const daysBack = options.daysBack ?? 365;
  const limit = Math.min(options.limit ?? 30, 60);

  const afterDate = new Date(Date.now() - daysBack * 86_400_000);
  const afterStr = `${afterDate.getFullYear()}/${String(afterDate.getMonth() + 1).padStart(2, '0')}/${String(
    afterDate.getDate()
  ).padStart(2, '0')}`;

  const imap = new GmailImapClient();
  try {
    await imap.connectAndLogin();
    await imap.cmd(`EXAMINE ${ALL_MAIL_FOLDER}`);

    const uidSet = new Set<number>();

    if (source === 'excel' || source === 'both') {
      const qExcel = `-from:cecics@pnt.edu.vn -from:nghiepvupk@pnt.edu.vn after:${afterStr} has:attachment (filename:xlsx OR filename:xls)`;
      const uids = await imap.searchGmRawUtf8(qExcel);
      for (const u of uids.slice(0, 120)) uidSet.add(u);
    }

    if (source === 'pdf' || source === 'both') {
      const qPdf = `-from:cecics@pnt.edu.vn -from:nghiepvupk@pnt.edu.vn after:${afterStr} has:attachment filename:pdf ("lịch giảng" OR "giảng đường" OR "phân phòng" OR "thời khóa biểu" OR "lịch học" OR "lịch thực hành" OR "kế hoạch thực hành" OR "kế hoạch sử dụng mô hình" OR "coi thi")`;
      const uids = await imap.searchGmRawUtf8(qPdf);
      for (const u of uids.slice(0, 100)) uidSet.add(u);
    }

    const sortedUids = Array.from(uidSet).sort((a, b) => b - a);
    const results: IncomingScheduleEmailMeta[] = [];

    for (let i = 0; i < sortedUids.length && results.length < limit; i += 25) {
      const chunk = sortedUids.slice(i, i + 25);
      const res = await imap.cmd(
        `UID FETCH ${chunk.join(',')} (UID BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`
      );
      const parts = res.split(/(?:^|\r\n)\* \d+ FETCH \(/);
      for (const part of parts.slice(1)) {
        const uid = Number(part.match(/UID (\d+)/)?.[1] || 0);
        if (!uid) continue;
        const hs = part.indexOf('BODY[HEADER.FIELDS');
        const bs = hs > 0 ? part.slice(0, hs) : '';
        const hdr = hs > 0 ? part.slice(hs) : '';
        const from = decodeMimeWord(
          (hdr.match(/^From:\s*([\s\S]*?)(?=\r?\n[A-Za-z-]+:|\r?\n\r?\n)/im) || [])[1]?.trim() || ''
        );
        const subject = decodeMimeWord(
          (hdr.match(/^Subject:\s*([\s\S]*?)(?=\r?\n[A-Za-z-]+:|\r?\n\r?\n)/im) || [])[1]?.trim() || ''
        );
        const date = (hdr.match(/^Date:\s*([^\r\n]+)/im) || [])[1]?.trim() || '';
        const attachments = extractAttachmentNames(bs);

        const classified = classifyIncomingScheduleEmail(from, subject, attachments);
        if (!classified) continue;
        if (source === 'excel' && classified.excelFiles.length === 0) continue;
        if (source === 'pdf' && classified.pdfFiles.length === 0) continue;

        let isoDate = '';
        try {
          const parsed = new Date(date);
          if (!Number.isNaN(parsed.getTime())) isoDate = parsed.toISOString();
        } catch {
          // ignore
        }

        results.push({
          uid,
          folder: ALL_MAIL_FOLDER,
          date,
          isoDate,
          from,
          subject,
          attachments,
          excelFiles: classified.excelFiles,
          pdfFiles: classified.pdfFiles,
          sourceType: classified.sourceType,
          matchedKeywords: classified.matchedKeywords,
        });
      }
    }

    results.sort((a, b) => b.uid - a.uid);
    return results.slice(0, limit);
  } finally {
    imap.close();
  }
}

export async function scanIncomingScheduleEmail(params: {
  uid: number;
  source?: ScheduleEmailSource;
}): Promise<ScheduleDiffResult> {
  const source = params.source || 'both';
  const imap = new GmailImapClient();

  try {
    await imap.connectAndLogin();
    await imap.cmd(`EXAMINE ${ALL_MAIL_FOLDER}`);

    const metaRes = await imap.cmd(
      `UID FETCH ${params.uid} (UID BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`
    );
    const hs = metaRes.indexOf('BODY[HEADER.FIELDS');
    const bs = hs > 0 ? metaRes.slice(0, hs) : '';
    const hdr = hs > 0 ? metaRes.slice(hs) : '';
    const from = decodeMimeWord(
      (hdr.match(/^From:\s*([\s\S]*?)(?=\r?\n[A-Za-z-]+:|\r?\n\r?\n)/im) || [])[1]?.trim() || ''
    );
    const subject = decodeMimeWord(
      (hdr.match(/^Subject:\s*([\s\S]*?)(?=\r?\n[A-Za-z-]+:|\r?\n\r?\n)/im) || [])[1]?.trim() || ''
    );
    const date = (hdr.match(/^Date:\s*([^\r\n]+)/im) || [])[1]?.trim() || '';
    const attachments = extractAttachmentNames(bs);

    if (isSelfSentCecicsEmail(from, subject)) {
      throw new Error('Email này là lịch tuần do chính CECICS gửi đi nên đã bị chặn theo quy tắc không lấy ngược.');
    }

    const emailMeta: IncomingScheduleEmailMeta = {
      uid: params.uid,
      folder: ALL_MAIL_FOLDER,
      date,
      isoDate: (() => {
        const d = new Date(date);
        return Number.isNaN(d.getTime()) ? '' : d.toISOString();
      })(),
      from,
      subject,
      attachments,
      excelFiles: attachments.filter((f) => /\.xlsx?$/i.test(f)),
      pdfFiles: attachments.filter((f) => /\.pdf$/i.test(f)),
      sourceType: source,
      matchedKeywords: [],
    };

    const rawBuf = await imap.cmdRaw(`UID FETCH ${params.uid} (BODY.PEEK[])`);
    const rawLatin1 = rawBuf.toString('latin1');

    const extRe =
      source === 'excel' ? /\.xlsx?$/i : source === 'pdf' ? /\.pdf$/i : /\.(xlsx?|pdf)$/i;
    const files = extractAttachmentsBuffersFromRaw(rawLatin1, extRe);

    const parsedYear = emailMeta.isoDate ? Number(emailMeta.isoDate.slice(0, 4)) : new Date().getFullYear();
    const allItems: ParsedScheduleItem[] = [];
    const scannedFiles: ScheduleDiffResult['scannedFiles'] = [];

    for (const f of files) {
      const lower = f.filename.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        try {
          const rows = await parseScheduleFromExcelBuffer(f.buffer, f.filename, parsedYear);
          allItems.push(...rows);
          scannedFiles.push({
            filename: f.filename,
            fileType: 'excel',
            extractedCount: rows.length,
            warning: rows.length === 0 ? 'Không nhận diện được cột ngày/giờ/phòng chuẩn trong sheet đầu tiên.' : undefined,
          });
        } catch (err) {
          scannedFiles.push({
            filename: f.filename,
            fileType: 'excel',
            extractedCount: 0,
            warning: `Lỗi đọc Excel: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      } else if (lower.endsWith('.xls') || lower.endsWith('.pdf')) {
        const fileType = lower.endsWith('.pdf') ? 'pdf' : 'excel';
        try {
          const md = await convertFileToMarkdownWithMarkItDown(f.buffer, f.filename);
          const isScanPdf = fileType === 'pdf' && md.trim().length < 50;
          if (isScanPdf) {
            scannedFiles.push({
              filename: f.filename,
              fileType,
              extractedCount: 0,
              isScanPdf: true,
              warning: 'PDF dạng ảnh scan (< 50 ký tự văn bản), cần OCR hình ảnh.',
            });
          } else {
            const rows = parseScheduleFromMarkdown(md, f.filename, parsedYear);
            allItems.push(...rows);
            scannedFiles.push({
              filename: f.filename,
              fileType,
              extractedCount: rows.length,
              warning: rows.length === 0 ? 'Đã trích xuất văn bản nhưng chưa tìm thấy dòng lịch ngày/giờ/phòng.' : undefined,
            });
          }
        } catch (err) {
          scannedFiles.push({
            filename: f.filename,
            fileType,
            extractedCount: 0,
            warning: `Lỗi MarkItDown: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }

    const snapshot = await getSnapshot(true);
    return computeScheduleDiff(emailMeta, allItems, scannedFiles, snapshot);
  } finally {
    imap.close();
  }
}
