/**
 * Bộ sinh tệp Word (.docx - OOXML chuẩn) cho Biên bản họp CECICS theo quy chuẩn /vietnamese-docx
 * - Hỗ trợ 2 chế độ:
 *   1. 'nd30' (Mặc định): Hành chính theo Nghị định 30/2020/NĐ-CP (Quốc hiệu, Tiêu ngữ,
 *      Cơ quan chủ quản/ban hành, Số hiệu .../BB-CECICS, Địa danh ngày tháng, Khung ký không viền,
 *      đánh số trang Ả Rập giữa lề trên từ trang 2).
 *   2. 'internal': Họp nội bộ gọn nhẹ theo references/meeting-minutes.md (không Quốc hiệu/Tiêu ngữ,
 *      giữ chuẩn khổ A4, lề NĐ30, font Times New Roman 13pt, bảng đầu việc fixed + tblHeader + cantSplit).
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Header,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  UnderlineType,
  VerticalAlign,
  WidthType,
} from 'docx';

export type MinutesDocxProfile = 'nd30' | 'internal';

export interface MeetingMinutesDocxInput {
  markdown: string;
  title: string;
  ngayHop?: string; // YYYY-MM-DD hoặc dd/mm/yyyy
  chuTri?: string;
  thuKy?: string;
  soBienBan?: string;
  diaDanh?: string;
  profile?: MinutesDocxProfile;
}

const FONT_FAMILY = 'Times New Roman';
// Khổ A4: 210 x 297 mm -> twips (1 mm = 56.6929 twips)
const A4_WIDTH_TWIPS = 11906;
const A4_HEIGHT_TWIPS = 16838;
// Lề NĐ 30/2020/NĐ-CP: Trên 20mm, Dưới 20mm, Trái 30mm, Phải 15mm
const MARGIN_TOP_TWIPS = 1134;
const MARGIN_BOTTOM_TWIPS = 1134;
const MARGIN_LEFT_TWIPS = 1701;
const MARGIN_RIGHT_TWIPS = 851;
// Bề rộng khả dụng: 210 - 30 - 15 = 165mm = 9354 twips
const CONTENT_WIDTH_TWIPS = A4_WIDTH_TWIPS - MARGIN_LEFT_TWIPS - MARGIN_RIGHT_TWIPS;

const NO_BORDER = {
  top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
} as const;

const GRID_BORDER = {
  top: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  left: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  right: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
} as const;

/** Chuẩn hóa ký tự tiếng Việt: sửa lỗi chữ Ð (U+00D0) thành Đ (U+0110) theo chuẩn /vietnamese-docx */
export function sanitizeVietnameseText(text: string): string {
  return (text || '').replace(/\u00D0/g, '\u0110').normalize('NFC');
}

/** Chuẩn hóa ngày YYYY-MM-DD -> dd/mm/yyyy trong nội dung văn bản */
function normalizeIsoDatesToVn(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
}

function parseDateParts(raw?: string): { dd: string; mm: string; yyyy: string } | null {
  if (!raw) return null;
  const s = raw.trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return {
      dd: iso[3].padStart(2, '0'),
      mm: iso[2].padStart(2, '0'),
      yyyy: iso[1],
    };
  }
  const vn = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (vn) {
    return {
      dd: vn[1].padStart(2, '0'),
      mm: vn[2].padStart(2, '0'),
      yyyy: vn[3],
    };
  }
  return null;
}

function formatAdministrativeDateLine(diaDanh: string, ngayHop?: string): string {
  const parts = parseDateParts(ngayHop);
  if (parts) {
    return `${diaDanh}, ngày ${parts.dd} tháng ${parts.mm} năm ${parts.yyyy}`;
  }
  return `${diaDanh}, ngày ... tháng ... năm 20...`;
}

interface InlineRunOptions {
  sizeHalfPt?: number;
  baseBold?: boolean;
  baseItalic?: boolean;
}

/**
 * Chuyển văn bản có đánh dấu inline Markdown (**bold**, *italic*, __underline__, [CẦN BỔ SUNG: ...])
 * thành mảng TextRun chuẩn Times New Roman.
 */
function parseInlineRuns(rawText: string, opts: InlineRunOptions = {}): TextRun[] {
  const size = opts.sizeHalfPt ?? 26; // 13pt
  const text = sanitizeVietnameseText(normalizeIsoDatesToVn(rawText));
  const runs: TextRun[] = [];

  const tokenRe =
    /(\[CẦN BỔ SUNG:[^\]]*\]|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`]+`)/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      runs.push(
        new TextRun({
          text: text.slice(lastIdx, match.index),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: opts.baseBold,
          italics: opts.baseItalic,
        })
      );
    }

    const tok = match[0];
    if (/^\[CẦN BỔ SUNG:/i.test(tok)) {
      runs.push(
        new TextRun({
          text: tok,
          font: FONT_FAMILY,
          size,
          bold: true,
          color: '92400E',
          shading: { type: ShadingType.CLEAR, fill: 'FEF3C7', color: 'auto' },
        })
      );
    } else if (tok.startsWith('***') && tok.endsWith('***')) {
      runs.push(
        new TextRun({
          text: tok.slice(3, -3),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: true,
          italics: true,
        })
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      runs.push(
        new TextRun({
          text: tok.slice(2, -2),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: true,
          italics: opts.baseItalic,
        })
      );
    } else if (tok.startsWith('__') && tok.endsWith('__')) {
      runs.push(
        new TextRun({
          text: tok.slice(2, -2),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: opts.baseBold,
          italics: opts.baseItalic,
          underline: { type: UnderlineType.SINGLE },
        })
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      runs.push(
        new TextRun({
          text: tok.slice(1, -1),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: opts.baseBold,
          italics: true,
        })
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      runs.push(
        new TextRun({
          text: tok.slice(1, -1),
          font: FONT_FAMILY,
          size,
          color: '000000',
          bold: opts.baseBold,
          italics: opts.baseItalic,
        })
      );
    }

    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    runs.push(
      new TextRun({
        text: text.slice(lastIdx),
        font: FONT_FAMILY,
        size,
        color: '000000',
        bold: opts.baseBold,
        italics: opts.baseItalic,
      })
    );
  }

  if (runs.length === 0) {
    runs.push(new TextRun({ text: '', font: FONT_FAMILY, size, color: '000000' }));
  }

  return runs;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cleaned = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = cleaned.split('|').map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

/** Tính độ rộng cột hợp lý (twips) cho bảng phân công đầu việc hoặc bảng dữ liệu chung */
function computeColumnWidths(headerCells: string[]): number[] {
  const count = headerCells.length;
  if (count === 6 && /stt/i.test(headerCells[0])) {
    // STT | Đầu việc | Người phụ trách | Hạn chót | Mức độ | Ghi chú
    const weights = [0.06, 0.34, 0.2, 0.14, 0.11, 0.15];
    const widths = weights.map((w) => Math.floor(CONTENT_WIDTH_TWIPS * w));
    widths[1] += CONTENT_WIDTH_TWIPS - widths.reduce((a, b) => a + b, 0);
    return widths;
  }
  if (count === 4 && /stt/i.test(headerCells[0])) {
    const weights = [0.08, 0.48, 0.26, 0.18];
    const widths = weights.map((w) => Math.floor(CONTENT_WIDTH_TWIPS * w));
    widths[1] += CONTENT_WIDTH_TWIPS - widths.reduce((a, b) => a + b, 0);
    return widths;
  }
  const base = Math.floor(CONTENT_WIDTH_TWIPS / Math.max(count, 1));
  const widths = Array.from({ length: count }, () => base);
  widths[0] += CONTENT_WIDTH_TWIPS - widths.reduce((a, b) => a + b, 0);
  return widths;
}

function buildDataTable(headerCells: string[], bodyRows: string[][]): Table {
  const colWidths = computeColumnWidths(headerCells);
  const cellMargins = { top: 80, bottom: 80, left: 100, right: 100 };

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headerCells.map(
      (cellText, idx) =>
        new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
          margins: cellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 40, after: 40, line: 276 },
              children: parseInlineRuns(cellText, { sizeHalfPt: 24, baseBold: true }),
            }),
          ],
        })
    ),
  });

  const dataRows = bodyRows.map(
    (row) =>
      new TableRow({
        cantSplit: true,
        children: headerCells.map((_, idx) => {
          const cellVal = row[idx] ?? '';
          const isNarrowCenter = idx === 0 && /stt/i.test(headerCells[0]);
          return new TableCell({
            width: { size: colWidths[idx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            margins: cellMargins,
            children: [
              new Paragraph({
                alignment: isNarrowCenter ? AlignmentType.CENTER : AlignmentType.LEFT,
                spacing: { before: 40, after: 40, line: 276 },
                children: parseInlineRuns(cellVal, { sizeHalfPt: 24 }),
              }),
            ],
          });
        }),
      })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: colWidths,
    layout: TableLayoutType.FIXED,
    borders: GRID_BORDER,
    rows: [headerRow, ...dataRows],
  });
}

/**
 * Xây dựng phần Quốc hiệu, Tiêu ngữ, Cơ quan chủ quản/ban hành, Số hiệu & Địa danh ngày tháng
 * chuẩn Nghị định 30/2020/NĐ-CP (Phụ lục I).
 */
function buildNd30HeaderBlocks(input: MeetingMinutesDocxInput): (Paragraph | Table)[] {
  const leftW = Math.floor(CONTENT_WIDTH_TWIPS * 0.44);
  const rightW = CONTENT_WIDTH_TWIPS - leftW;
  const diaDanh = sanitizeVietnameseText(input.diaDanh || 'Thành phố Hồ Chí Minh');
  const soBb = sanitizeVietnameseText(input.soBienBan || '     /BB-CECICS');
  const dateLine = formatAdministrativeDateLine(diaDanh, input.ngayHop);

  const headerTable = new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [leftW, rightW],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDER,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: leftW, type: WidthType.DXA },
            borders: NO_BORDER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20, line: 240 },
                children: [
                  new TextRun({
                    text: 'TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH',
                    font: FONT_FAMILY,
                    size: 22, // 11pt để vừa 1 dòng gọn gàng trong cột 44%
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 40, line: 240 },
                children: [
                  new TextRun({
                    text: 'TRUNG TÂM KỸ NĂNG VÀ SÁNG TẠO MÔ PHỎNG LÂM SÀNG',
                    font: FONT_FAMILY,
                    size: 22,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80, line: 200 },
                children: [
                  new TextRun({
                    text: '──────────────',
                    font: FONT_FAMILY,
                    size: 20,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 40, line: 240 },
                children: [
                  new TextRun({
                    text: `Số: ${soBb}`,
                    font: FONT_FAMILY,
                    size: 26, // 13pt
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: rightW, type: WidthType.DXA },
            borders: NO_BORDER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20, line: 240 },
                children: [
                  new TextRun({
                    text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
                    font: FONT_FAMILY,
                    size: 24, // 12pt
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 40, line: 240 },
                children: [
                  new TextRun({
                    text: 'Độc lập - Tự do - Hạnh phúc',
                    font: FONT_FAMILY,
                    size: 26, // 13pt
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80, line: 200 },
                children: [
                  new TextRun({
                    text: '──────────────────',
                    font: FONT_FAMILY,
                    size: 20,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 40, line: 240 },
                children: [
                  new TextRun({
                    text: dateLine,
                    font: FONT_FAMILY,
                    size: 26, // 13pt nghiêng
                    italics: true,
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const cleanTitle = sanitizeVietnameseText(
    (input.title || 'CUỘC HỌP TRUNG TÂM CECICS')
      .replace(/^BIÊN BẢN(\s+CUỘC HỌP)?\s*[:\-–]?\s*/i, '')
      .trim()
  );

  const titleBlocks: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 240, after: 60, line: 276 },
      children: [
        new TextRun({
          text: 'BIÊN BẢN',
          font: FONT_FAMILY,
          size: 28, // 14pt hoa đậm
          bold: true,
          color: '000000',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: 40, line: 276 },
      children: [
        new TextRun({
          text: cleanTitle,
          font: FONT_FAMILY,
          size: 26, // 13pt đậm
          bold: true,
          color: '000000',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: 180, line: 200 },
      children: [
        new TextRun({
          text: '──────────────────',
          font: FONT_FAMILY,
          size: 20,
          color: '000000',
        }),
      ],
    }),
  ];

  return [headerTable, ...titleBlocks];
}

function buildInternalHeaderBlocks(input: MeetingMinutesDocxInput): Paragraph[] {
  const cleanTitle = sanitizeVietnameseText(
    (input.title || 'BIÊN BẢN CUỘC HỌP NỘI BỘ CECICS').toUpperCase()
  );
  const fullTitle = cleanTitle.startsWith('BIÊN BẢN') ? cleanTitle : `BIÊN BẢN CUỘC HỌP: ${cleanTitle}`;
  const parts = parseDateParts(input.ngayHop);
  const dateSub = parts
    ? `Trung tâm CECICS — Ngày ${parts.dd}/${parts.mm}/${parts.yyyy}`
    : 'Trung tâm Kỹ năng và Sáng tạo Mô phỏng Lâm sàng (CECICS)';

  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: 60, line: 276 },
      children: [
        new TextRun({
          text: fullTitle,
          font: FONT_FAMILY,
          size: 28, // 14pt hoa đậm
          bold: true,
          color: '000000',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: 180, line: 260 },
      children: [
        new TextRun({
          text: dateSub,
          font: FONT_FAMILY,
          size: 24, // 12pt nghiêng
          italics: true,
          color: '334155',
        }),
      ],
    }),
  ];
}

/**
 * Khung chữ ký 2 cột không viền (Thư ký | Chủ tọa), chống tách trang mồ côi (cantSplit).
 */
function buildSignatureBlock(chuTri?: string, thuKy?: string): (Paragraph | Table)[] {
  const halfW = Math.floor(CONTENT_WIDTH_TWIPS / 2);
  const leftName = sanitizeVietnameseText(thuKy || '').trim();
  const rightName = sanitizeVietnameseText(chuTri || '').trim();

  const closingLine = new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    keepNext: true,
    indent: { firstLine: 567 },
    spacing: { before: 200, after: 160, line: 288 },
    children: [
      new TextRun({
        text: 'Biên bản được thông qua và kết thúc cùng ngày./.',
        font: FONT_FAMILY,
        size: 26,
        italics: true,
        color: '000000',
      }),
    ],
  });

  const sigTable = new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [halfW, CONTENT_WIDTH_TWIPS - halfW],
    layout: TableLayoutType.FIXED,
    borders: NO_BORDER,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: halfW, type: WidthType.DXA },
            borders: NO_BORDER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                keepNext: true,
                spacing: { before: 60, after: 20, line: 260 },
                children: [
                  new TextRun({
                    text: 'THƯ KÝ',
                    font: FONT_FAMILY,
                    size: 26,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                keepNext: true,
                spacing: { before: 0, after: 720, line: 240 },
                children: [
                  new TextRun({
                    text: '(Ký và ghi rõ họ tên)',
                    font: FONT_FAMILY,
                    size: 24,
                    italics: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: 260 },
                children: [
                  new TextRun({
                    text: leftName && !leftName.includes('CẦN BỔ SUNG') ? leftName : '',
                    font: FONT_FAMILY,
                    size: 26,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: CONTENT_WIDTH_TWIPS - halfW, type: WidthType.DXA },
            borders: NO_BORDER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                keepNext: true,
                spacing: { before: 60, after: 20, line: 260 },
                children: [
                  new TextRun({
                    text: 'CHỦ TỌA',
                    font: FONT_FAMILY,
                    size: 26,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                keepNext: true,
                spacing: { before: 0, after: 720, line: 240 },
                children: [
                  new TextRun({
                    text: '(Ký và ghi rõ họ tên)',
                    font: FONT_FAMILY,
                    size: 24,
                    italics: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0, line: 260 },
                children: [
                  new TextRun({
                    text: rightName && !rightName.includes('CẦN BỔ SUNG') ? rightName : '',
                    font: FONT_FAMILY,
                    size: 26,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  return [closingLine, sigTable];
}

function parseMarkdownToDocxChildren(markdown: string, skipLeadingH1: boolean): (Paragraph | Table)[] {
  const lines = sanitizeVietnameseText(normalizeIsoDatesToVn(markdown || ''))
    .replace(/\r\n/g, '\n')
    .split('\n');
  const blocks: (Paragraph | Table)[] = [];
  let i = 0;
  let skippedFirstH1 = false;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      i += 1;
      continue;
    }

    // Heading H1 - H4
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const headingText = hMatch[2].trim();
      if (level === 1 && skipLeadingH1 && !skippedFirstH1) {
        skippedFirstH1 = true;
        i += 1;
        continue;
      }
      blocks.push(
        new Paragraph({
          alignment: level === 1 ? AlignmentType.CENTER : AlignmentType.LEFT,
          keepNext: true,
          spacing: {
            before: level === 1 ? 180 : level === 2 ? 180 : 120,
            after: 80,
            line: 288,
          },
          children: parseInlineRuns(headingText, {
            sizeHalfPt: level === 1 ? 28 : 26,
            baseBold: true,
          }),
        })
      );
      i += 1;
      continue;
    }

    // Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headerCells = splitTableRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(buildDataTable(headerCells, bodyRows));
      blocks.push(new Paragraph({ spacing: { before: 0, after: 80 }, children: [] }));
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          indent: { left: 420 },
          spacing: { before: 80, after: 100, line: 288 },
          children: parseInlineRuns(qLines.join(' '), { sizeHalfPt: 24, baseItalic: true }),
        })
      );
      continue;
    }

    // Unordered list (- / * / +) -> gạch đầu dòng chuẩn hành chính tiếng Việt ("- ")
    if (/^[-*+]\s+/.test(trimmed)) {
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*+]\s+/, '');
        blocks.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 567, hanging: 220 },
            spacing: { before: 40, after: 80, line: 288 },
            children: [
              new TextRun({ text: '- ', font: FONT_FAMILY, size: 26, color: '000000' }),
              ...parseInlineRuns(itemText, { sizeHalfPt: 26 }),
            ],
          })
        );
        i += 1;
      }
      continue;
    }

    // Ordered list (1. 2. 3.)
    if (/^\d+\.\s+/.test(trimmed)) {
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const m = lines[i].trim().match(/^(\d+\.)\s+(.+)$/);
        if (m) {
          blocks.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              indent: { left: 567, hanging: 280 },
              spacing: { before: 40, after: 80, line: 288 },
              children: [
                new TextRun({ text: `${m[1]} `, font: FONT_FAMILY, size: 26, color: '000000' }),
                ...parseInlineRuns(m[2], { sizeHalfPt: 26 }),
              ],
            })
          );
        }
        i += 1;
      }
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    blocks.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        indent: { firstLine: 567 }, // Lùi đầu dòng 1cm chuẩn NĐ30
        spacing: { before: 60, after: 120, line: 288 }, // >= 6pt, giãn dòng 1.2
        children: parseInlineRuns(paraLines.join(' '), { sizeHalfPt: 26 }),
      })
    );
  }

  return blocks;
}

export function createMeetingMinutesDocxDocument(input: MeetingMinutesDocxInput): Document {
  const profile: MinutesDocxProfile = input.profile === 'internal' ? 'internal' : 'nd30';
  const headerBlocks =
    profile === 'nd30' ? buildNd30HeaderBlocks(input) : buildInternalHeaderBlocks(input);
  const bodyBlocks = parseMarkdownToDocxChildren(input.markdown, true);

  const hasExistingSignature = /THƯ KÝ CUỘC HỌP|CHỦ TRÌ CUỘC HỌP|CHỦ TỌA/i.test(
    input.markdown || ''
  );
  const signatureBlocks = hasExistingSignature
    ? []
    : buildSignatureBlock(input.chuTri, input.thuKy);

  // Số trang Ả Rập 13pt đứng, căn giữa ở lề trên, KHÔNG hiển thị trang 1 (Phụ lục I NĐ30)
  const pageNumberHeader = new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            children: [PageNumber.CURRENT],
            font: FONT_FAMILY,
            size: 26,
            color: '000000',
          }),
        ],
      }),
    ],
  });

  const emptyFirstPageHeader = new Header({
    children: [new Paragraph({ children: [] })],
  });

  return new Document({
    creator: 'CECICS WebApp — Thư Ký & Biên Bản Họp Tự Động (/vietnamese-docx)',
    title: sanitizeVietnameseText(input.title || 'Biên bản cuộc họp CECICS'),
    styles: {
      default: {
        document: {
          run: {
            font: FONT_FAMILY,
            size: 26, // 13pt
            color: '000000',
          },
          paragraph: {
            spacing: { line: 288, after: 120 },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          titlePage: true, // Ẩn số trang ở trang 1 theo NĐ 30/2020/NĐ-CP
          page: {
            size: {
              width: A4_WIDTH_TWIPS,
              height: A4_HEIGHT_TWIPS,
            },
            margin: {
              top: MARGIN_TOP_TWIPS,
              bottom: MARGIN_BOTTOM_TWIPS,
              left: MARGIN_LEFT_TWIPS,
              right: MARGIN_RIGHT_TWIPS,
              header: 720,
              footer: 720,
            },
          },
        },
        headers: {
          first: emptyFirstPageHeader,
          default: pageNumberHeader,
        },
        children: [...headerBlocks, ...bodyBlocks, ...signatureBlocks],
      },
    ],
  });
}

export async function buildMeetingMinutesDocxBuffer(
  input: MeetingMinutesDocxInput
): Promise<Buffer> {
  const doc = createMeetingMinutesDocxDocument(input);
  return Packer.toBuffer(doc);
}

export async function buildMeetingMinutesDocxBlob(
  input: MeetingMinutesDocxInput
): Promise<Blob> {
  const doc = createMeetingMinutesDocxDocument(input);
  return Packer.toBlob(doc);
}
