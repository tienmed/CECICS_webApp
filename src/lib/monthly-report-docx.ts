/**
 * Bộ sinh tệp Word (.docx - OOXML chuẩn) cho Báo cáo tháng tổng hợp khối Hành chính CECICS
 * Tuân thủ Nghị định 30/2020/NĐ-CP & /vietnamese-docx:
 * - Khổ A4 (210 x 297 mm), lề Trên 20mm, Dưới 20mm, Trái 30mm, Phải 15mm
 * - Font Times New Roman 13-14pt, bảng Table Grid cố định (FIXED), tblHeader, cantSplit
 * - Đánh số trang Ả Rập giữa lề trên từ trang 2 (titlePage: true)
 * - Đơn vị tiền tệ 100% VNĐ (đ)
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
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  formatMonthKeyLabel,
  getDefaultDocxMeta,
  type MonthlyAdminReportRecord,
  type MonthlyReportSectionKey,
} from '@/core/monthly-report-types';
import { sanitizeVietnameseText } from '@/lib/vietnamese-docx-builder';

const FONT_FAMILY = 'Times New Roman';
const A4_WIDTH_TWIPS = 11906;
const A4_HEIGHT_TWIPS = 16838;
const MARGIN_TOP_TWIPS = 1134; // 20mm
const MARGIN_BOTTOM_TWIPS = 1134; // 20mm
const MARGIN_LEFT_TWIPS = 1701; // 30mm
const MARGIN_RIGHT_TWIPS = 851; // 15mm
const CONTENT_WIDTH_TWIPS = A4_WIDTH_TWIPS - MARGIN_LEFT_TWIPS - MARGIN_RIGHT_TWIPS; // 9354 twips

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

function clean(text?: string | number | null): string {
  return sanitizeVietnameseText(String(text ?? ''));
}

function fmtNum(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(Number.isFinite(n) ? n : 0);
}

function fmtVnd(n: number): string {
  return `${fmtNum(Math.round(n || 0))} đ`;
}

function parseVnDateLine(diaDanh: string, ngayBaoCao?: string): string {
  const safeDiaDanh = clean(diaDanh || 'TP. Hồ Chí Minh');
  const s = String(ngayBaoCao || '').trim();
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (vn) {
    return `${safeDiaDanh}, ngày ${vn[1].padStart(2, '0')} tháng ${vn[2].padStart(2, '0')} năm ${vn[3]}`;
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    return `${safeDiaDanh}, ngày ${iso[3].padStart(2, '0')} tháng ${iso[2].padStart(2, '0')} năm ${iso[1]}`;
  }
  return `${safeDiaDanh}, ngày ... tháng ... năm 20...`;
}

function buildSectionHeading(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    keepNext: true,
    spacing: { before: 200, after: 100, line: 276 },
    children: [
      new TextRun({
        text: clean(text),
        font: FONT_FAMILY,
        size: 26, // 13pt
        bold: true,
        color: '000000',
      }),
    ],
  });
}

function buildSubHeading(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    keepNext: true,
    spacing: { before: 140, after: 80, line: 276 },
    children: [
      new TextRun({
        text: clean(text),
        font: FONT_FAMILY,
        size: 26, // 13pt
        bold: true,
        color: '000000',
      }),
    ],
  });
}

function buildBodyParagraph(text: string, indentFirstLine = true): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    indent: indentFirstLine ? { firstLine: 567 } : undefined,
    spacing: { before: 40, after: 80, line: 288 },
    children: [
      new TextRun({
        text: clean(text),
        font: FONT_FAMILY,
        size: 26, // 13pt
        color: '000000',
      }),
    ],
  });
}

function buildNarrativeParagraphs(rawText: string): Paragraph[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const isBullet = /^[-–•+]\s+/.test(line);
    return buildBodyParagraph(line, !isBullet);
  });
}

function buildGridTable(
  headers: string[],
  rows: string[][],
  weights: number[],
  alignRightCols: number[] = []
): Table {
  const colWidths = weights.map((w) => Math.floor(CONTENT_WIDTH_TWIPS * w));
  const diff = CONTENT_WIDTH_TWIPS - colWidths.reduce((a, b) => a + b, 0);
  if (colWidths.length > 0) {
    colWidths[colWidths.length > 1 ? 1 : 0] += diff;
  }

  const rightSet = new Set(alignRightCols);
  const cellMargins = { top: 80, bottom: 80, left: 100, right: 100 };

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          width: { size: colWidths[idx], type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
          margins: cellMargins,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 40, after: 40, line: 260 },
              children: [
                new TextRun({
                  text: clean(h),
                  font: FONT_FAMILY,
                  size: 24, // 12pt
                  bold: true,
                  color: '000000',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (r) =>
      new TableRow({
        cantSplit: true,
        children: headers.map((_, idx) => {
          const val = r[idx] ?? '';
          const isStt = idx === 0 && /^stt$/i.test(headers[0].trim());
          const alignment = isStt
            ? AlignmentType.CENTER
            : rightSet.has(idx)
              ? AlignmentType.RIGHT
              : AlignmentType.LEFT;

          return new TableCell({
            width: { size: colWidths[idx], type: WidthType.DXA },
            verticalAlign: VerticalAlign.TOP,
            margins: cellMargins,
            children: [
              new Paragraph({
                alignment,
                spacing: { before: 40, after: 40, line: 260 },
                children: [
                  new TextRun({
                    text: clean(val),
                    font: FONT_FAMILY,
                    size: 24, // 12pt
                    color: '000000',
                  }),
                ],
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

function buildHeaderAndTitle(report: MonthlyAdminReportRecord): (Paragraph | Table)[] {
  const meta = {
    ...getDefaultDocxMeta(report.month_key, report.template_mode),
    ...(report.docx_meta || {}),
  };
  const monthLabel = report.metrics_snapshot?.month_label || formatMonthKeyLabel(report.month_key);
  const leftW = Math.floor(CONTENT_WIDTH_TWIPS * 0.44);
  const rightW = CONTENT_WIDTH_TWIPS - leftW;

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
                    size: 22,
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
                spacing: { before: 0, after: 60, line: 200 },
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
                    text: `Số: ${clean(meta.so_hieu || '     /BC-CECICS')}`,
                    font: FONT_FAMILY,
                    size: 26,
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
                    size: 24,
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
                    size: 26,
                    bold: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 60, line: 200 },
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
                    text: parseVnDateLine(meta.dia_danh, meta.ngay_bao_cao),
                    font: FONT_FAMILY,
                    size: 26,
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

  const mainTitle =
    report.template_mode === 'giao_ban_noi_bo' ? 'BÁO CÁO TỔNG HỢP GIAO BAN' : 'BÁO CÁO';
  const subTitle =
    report.template_mode === 'giao_ban_noi_bo'
      ? `Kết quả hoạt động tháng ${monthLabel} các khối chuyên môn CECICS`
      : `Tình hình hoạt động tháng ${monthLabel} và kế hoạch tháng tiếp theo`;

  return [
    headerTable,
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 240, after: 60, line: 276 },
      children: [
        new TextRun({
          text: clean(mainTitle),
          font: FONT_FAMILY,
          size: 28, // 14pt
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
          text: clean(subTitle),
          font: FONT_FAMILY,
          size: 26, // 13pt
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
}

function buildTableCaption(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    keepNext: true,
    spacing: { before: 120, after: 60, line: 260 },
    children: [
      new TextRun({
        text: clean(text),
        font: FONT_FAMILY,
        size: 26, // 13pt
        italics: true,
        color: '000000',
      }),
    ],
  });
}

function buildSectionBlocks(
  key: MonthlyReportSectionKey,
  orderNum: number,
  report: MonthlyAdminReportRecord
): (Paragraph | Table)[] {
  const m = report.metrics_snapshot;
  const blocks: (Paragraph | Table)[] = [];

  if (key === 'hanh_chinh') {
    const hc = m.hanh_chinh;
    blocks.push(buildSubHeading(`${orderNum}. Khối Hành chính & Văn thư`));
    blocks.push(
      buildGridTable(
        ['STT', 'Chỉ tiêu nghiệp vụ Hành chính', 'Số liệu'],
        [
          ['1', 'Tổng số phiếu trình / văn bản E-Office trong tháng', fmtNum(hc.eoffice_total)],
          ['2', 'Phiếu E-Office đã hoàn tất / Đang theo dõi', `${fmtNum(hc.eoffice_completed)} / ${fmtNum(hc.eoffice_tracking)}`],
          ['3', 'Số cuộc họp giao ban / chuyên môn đã ghi nhận biên bản', fmtNum(hc.meetings_count)],
          [
            '4',
            'Đầu việc sau họp (Hoàn thành / Đang làm / Chưa bắt đầu / Quá hạn)',
            `${fmtNum(hc.tasks_done)} / ${fmtNum(hc.tasks_in_progress)} / ${fmtNum(hc.tasks_pending)} / ${fmtNum(hc.tasks_overdue)}`,
          ],
          ['5', 'Tổng doanh thu đào tạo liên tục (CME) ghi nhận', fmtVnd(hc.cme_total_revenue_vnd)],
          ['6', 'Chi phí quản lý gián tiếp 3% CME (đối soát Phòng TCKT)', fmtVnd(hc.cme_indirect_3pct_vnd)],
        ],
        [0.08, 0.62, 0.3],
        [2]
      )
    );

    if (hc.eoffice_highlights.length > 0) {
      blocks.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          keepNext: true,
          spacing: { before: 120, after: 60, line: 260 },
          children: [
            new TextRun({
              text: 'Danh mục phiếu E-Office tiêu biểu trong tháng:',
              font: FONT_FAMILY,
              size: 26,
              italics: true,
              color: '000000',
            }),
          ],
        })
      );
      blocks.push(
        buildGridTable(
          ['STT', 'Số hiệu', 'Trích yếu nội dung', 'Người trình', 'Trạng thái'],
          hc.eoffice_highlights.map((item, idx) => [
            String(idx + 1),
            item.doc_number || '—',
            item.subject || '—',
            item.initiator_name || '—',
            item.status || '—',
          ]),
          [0.07, 0.14, 0.43, 0.2, 0.16]
        )
      );
    }
  } else if (key === 'dao_tao') {
    const dt = m.dao_tao;
    blocks.push(buildSubHeading(`${orderNum}. Khối Đào tạo & Mô phỏng`));
    const dtKpiRows: string[][] = [
      ['1', 'Tổng số buổi hoạt động trong tháng (không tính buổi hủy)', fmtNum(dt.sessions_total)],
      [
        '2',
        'Phân loại buổi (Giảng dạy / Coi thi / Họp chuyên môn)',
        `${fmtNum(dt.sessions_teaching)} / ${fmtNum(dt.sessions_exam)} / ${fmtNum(dt.sessions_meeting)}`,
      ],
      ['3', 'Tổng thời lượng giờ giảng mô phỏng (giờ)', fmtNum(dt.teaching_hours_total)],
      [
        '4',
        'Lớp thực hành mô phỏng (Tổng / Đã duyệt / Chờ rà soát)',
        `${fmtNum(dt.sim_classes_total)} / ${fmtNum(dt.sim_classes_approved)} / ${fmtNum(dt.sim_classes_pending)}`,
      ],
      ['5', 'Tổng lượt sinh viên / học viên thực hành mô phỏng', fmtNum(dt.sim_students_total)],
      [
        '6',
        'Số khóa CME đang hoạt động / Lượt đăng ký mới trong tháng',
        `${fmtNum(dt.cme_courses_active)} / ${fmtNum(dt.cme_registrations_count)}`,
      ],
    ];
    if (dt.location_breakdown) {
      dtKpiRows.push([
        '7',
        'Phân bổ địa điểm tổ chức (Tại Trung tâm / Nơi khác — số buổi)',
        `${fmtNum(dt.location_breakdown.at_center.sessions)} / ${fmtNum(dt.location_breakdown.external.sessions)}`,
      ]);
    }
    blocks.push(
      buildGridTable(['STT', 'Chỉ tiêu nghiệp vụ Đào tạo', 'Số liệu'], dtKpiRows, [0.08, 0.62, 0.3], [2])
    );

    const activePrograms = (dt.program_breakdown || []).filter(
      (p) => p.sessions > 0 || p.classes_count > 0 || p.hours > 0
    );
    if (activePrograms.length > 0) {
      blocks.push(
        buildTableCaption(
          'Phân bổ các lớp diễn ra trong tháng theo đối tượng & địa điểm (Tại Trung tâm / Nơi khác):'
        )
      );
      blocks.push(
        buildGridTable(
          ['STT', 'Nhóm đối tượng / Chương trình', 'Số lớp', 'Tại TT (buổi)', 'Nơi khác (buổi)', 'Tổng giờ'],
          activePrograms.map((p, idx) => [
            String(idx + 1),
            p.label,
            fmtNum(p.classes_count),
            fmtNum(p.at_center_sessions),
            fmtNum(p.external_sessions),
            fmtNum(p.hours),
          ]),
          [0.07, 0.37, 0.12, 0.15, 0.15, 0.14],
          [2, 3, 4, 5]
        )
      );
    }

    const classesInMonth = dt.classes_in_month || [];
    if (classesInMonth.length > 0) {
      blocks.push(buildTableCaption('Danh sách các lớp/khóa tiêu biểu diễn ra trong tháng:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Tên lớp / Khóa học', 'Nhóm đối tượng', 'Địa điểm', 'Số buổi', 'Tổng giờ'],
          classesInMonth.map((c, idx) => [
            String(idx + 1),
            c.name,
            c.program_label,
            c.location,
            fmtNum(c.sessions),
            fmtNum(c.hours),
          ]),
          [0.06, 0.34, 0.22, 0.16, 0.11, 0.11],
          [4, 5]
        )
      );
    }

    if (dt.top_departments.length > 0) {
      blocks.push(buildTableCaption('Thống kê giờ giảng theo Bộ môn / Học phần tiêu biểu:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Bộ môn / Học phần', 'Số buổi', 'Tổng giờ giảng'],
          dt.top_departments.map((d, idx) => [
            String(idx + 1),
            d.department,
            fmtNum(d.sessions),
            fmtNum(d.hours),
          ]),
          [0.08, 0.56, 0.16, 0.2],
          [2, 3]
        )
      );
    }
  } else if (key === 'ky_thuat') {
    const kt = m.ky_thuat;
    blocks.push(buildSubHeading(`${orderNum}. Khối Kỹ thuật & Vật tư Mô phỏng`));
    blocks.push(
      buildGridTable(
        ['STT', 'Chỉ tiêu nghiệp vụ Kỹ thuật & Hạ tầng', 'Số liệu'],
        [
          ['1', 'Số phòng thực hành đã khai thác / Tổng phòng hoạt động', `${fmtNum(kt.rooms_used_count)} / ${fmtNum(kt.rooms_total_active)}`],
          ['2', 'Tổng số lượt phân bổ phòng học & mô phỏng trong tháng', fmtNum(kt.room_assignments_count)],
          ['3', 'Tổng số thiết bị mô phỏng đang quản lý', fmtNum(kt.equipment_total)],
          [
            '4',
            'Tình trạng thiết bị (Hoạt động / Bảo trì / Hỏng)',
            `${fmtNum(kt.equipment_operational)} / ${fmtNum(kt.equipment_maintenance)} / ${fmtNum(kt.equipment_broken)}`,
          ],
          ['5', 'Số lượt bảo trì, kiểm định thiết bị trong tháng', fmtNum(kt.maintenance_logs_in_month)],
          ['6', 'Số sự cố kỹ thuật phát sinh trong tháng', fmtNum(kt.incidents_in_month)],
        ],
        [0.08, 0.62, 0.3],
        [2]
      )
    );

    const maintenanceDetails = kt.maintenance_details || [];
    if (maintenanceDetails.length > 0) {
      blocks.push(buildTableCaption('Chi tiết công tác bảo trì mô hình – thiết bị trong tháng:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Ngày', 'Thiết bị / Mô hình', 'Loại bảo trì', 'Nội dung & Tình trạng sau'],
          maintenanceDetails.map((item, idx) => [
            String(idx + 1),
            item.ngay_thuc_hien || '—',
            item.equipment_name || '—',
            item.loai || '—',
            item.tinh_trang_sau && item.tinh_trang_sau !== '—'
              ? `${item.noi_dung} (${item.tinh_trang_sau})`
              : item.noi_dung || '—',
          ]),
          [0.06, 0.13, 0.26, 0.18, 0.37]
        )
      );
    }

    const incidentDetails = kt.incident_details || [];
    if (incidentDetails.length > 0) {
      blocks.push(buildTableCaption('Chi tiết sự cố kỹ thuật thiết bị phát sinh trong tháng:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Ngày báo', 'Thiết bị / Mô hình', 'Mô tả sự cố', 'Đánh giá / Trạng thái'],
          incidentDetails.map((item, idx) => [
            String(idx + 1),
            item.ngay_bao || '—',
            item.equipment_name || '—',
            item.mo_ta || '—',
            `${item.danh_gia || 'Chưa đánh giá'} / ${item.trang_thai || '—'}`,
          ]),
          [0.06, 0.13, 0.25, 0.34, 0.22]
        )
      );
    }
  } else if (key === 'nghien_cuu') {
    const nc = m.nghien_cuu;
    blocks.push(buildSubHeading(`${orderNum}. Khối Nghiên cứu Khoa học`));
    const ncKpiRows: string[][] = [
      ['1', 'Tổng số đề tài / sáng kiến đang theo dõi tại Trung tâm', fmtNum(nc.projects_total)],
      ['2', 'Đề tài ở giai đoạn Ý tưởng / Đang thực hiện', `${fmtNum(nc.projects_idea)} / ${fmtNum(nc.projects_in_progress)}`],
      ['3', 'Đề tài Đã nghiệm thu / Đã công bố (Bài báo, Hội nghị)', `${fmtNum(nc.projects_accepted)} / ${fmtNum(nc.projects_published)}`],
    ];
    if (
      typeof nc.eoffice_nckh_count === 'number' ||
      typeof nc.active_milestones_in_month === 'number'
    ) {
      ncKpiRows.push([
        '4',
        'Văn bản E-Office NCKH / Mốc tiến độ đề tài trong tháng',
        `${fmtNum(nc.eoffice_nckh_count || 0)} / ${fmtNum(nc.active_milestones_in_month || 0)}`,
      ]);
    }
    blocks.push(
      buildGridTable(['STT', 'Chỉ tiêu Nghiên cứu Khoa học', 'Số liệu'], ncKpiRows, [0.08, 0.62, 0.3], [2])
    );

    const activitiesInMonth = nc.activities_in_month || [];
    if (activitiesInMonth.length > 0) {
      blocks.push(buildTableCaption('Hoạt động NCKH phát sinh trong tháng:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Ngày', 'Phân loại', 'Nội dung / Tiêu đề', 'Phụ trách & Trạng thái'],
          activitiesInMonth.map((act, idx) => [
            String(idx + 1),
            act.ngay || '—',
            act.loai || '—',
            act.tieu_de || '—',
            `${act.nguoi_phu_trach || '—'} (${act.trang_thai || '—'})`,
          ]),
          [0.06, 0.13, 0.2, 0.37, 0.24]
        )
      );
    }

    if (nc.projects_list.length > 0) {
      blocks.push(buildTableCaption('Danh mục đề tài nghiên cứu khoa học đang quản lý:'));
      blocks.push(
        buildGridTable(
          ['STT', 'Tên đề tài / Sáng kiến', 'Chủ nhiệm', 'Trạng thái'],
          nc.projects_list.map((p, idx) => [
            String(idx + 1),
            p.ten_de_tai,
            p.chu_nhiem,
            p.trang_thai,
          ]),
          [0.07, 0.49, 0.22, 0.22]
        )
      );
    }
  }

  return blocks;
}

function buildFooterSignatureBlock(report: MonthlyAdminReportRecord): Table {
  const meta = {
    ...getDefaultDocxMeta(report.month_key, report.template_mode),
    ...(report.docx_meta || {}),
  };

  const leftW = Math.floor(CONTENT_WIDTH_TWIPS * 0.48);
  const rightW = CONTENT_WIDTH_TWIPS - leftW;

  const noiNhanParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 120, after: 40, line: 240 },
      children: [
        new TextRun({
          text: 'Nơi nhận:',
          font: FONT_FAMILY,
          size: 22, // 11pt
          bold: true,
          italics: true,
          color: '000000',
        }),
      ],
    }),
    ...(meta.noi_nhan || []).map(
      (line) =>
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 20, line: 240 },
          children: [
            new TextRun({
              text: `- ${clean(line).replace(/^[-–•]\s*/, '')}`,
              font: FONT_FAMILY,
              size: 22, // 11pt
              color: '000000',
            }),
          ],
        })
    ),
  ];

  const sigParagraphs: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 120, after: 20, line: 260 },
      children: [
        new TextRun({
          text: clean(meta.chuc_danh_ky || 'GIÁM ĐỐC').toUpperCase(),
          font: FONT_FAMILY,
          size: 26, // 13pt
          bold: true,
          color: '000000',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: 840, line: 240 },
      children: [
        new TextRun({
          text: '(Ký, ghi rõ họ tên và đóng dấu)',
          font: FONT_FAMILY,
          size: 24, // 12pt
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
          text: clean(meta.nguoi_ky || ''),
          font: FONT_FAMILY,
          size: 26, // 13pt
          bold: true,
          color: '000000',
        }),
      ],
    }),
  ];

  return new Table({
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
            children: noiNhanParagraphs,
          }),
          new TableCell({
            width: { size: rightW, type: WidthType.DXA },
            borders: NO_BORDER,
            children: sigParagraphs,
          }),
        ],
      }),
    ],
  });
}

export async function buildMonthlyAdminReportDocx(
  report: MonthlyAdminReportRecord
): Promise<Buffer> {
  const monthLabel = report.metrics_snapshot?.month_label || formatMonthKeyLabel(report.month_key);
  const children: (Paragraph | Table)[] = [...buildHeaderAndTitle(report)];

  // Phần I: Kết quả hoạt động trong tháng
  children.push(buildSectionHeading(`I. KẾT QUẢ HOẠT ĐỘNG TRONG THÁNG ${monthLabel}`));
  const sections = report.included_sections || [];
  sections.forEach((secKey, idx) => {
    children.push(...buildSectionBlocks(secKey, idx + 1, report));
  });

  // Phần II, III, IV (chỉ đánh số La Mã tuần tự nếu có nội dung)
  const romanNumerals = ['II', 'III', 'IV'];
  let nextRomanIdx = 0;

  if (report.nhan_dinh_noi_bat?.trim()) {
    children.push(
      buildSectionHeading(`${romanNumerals[nextRomanIdx++]}. NHẬN ĐỊNH NỔI BẬT VÀ ĐÁNH GIÁ CHUNG`)
    );
    children.push(...buildNarrativeParagraphs(report.nhan_dinh_noi_bat));
  }

  if (report.kho_khan_vuong_mac?.trim()) {
    children.push(
      buildSectionHeading(`${romanNumerals[nextRomanIdx++]}. KHÓ KHĂN, VƯỚNG MẮC`)
    );
    children.push(...buildNarrativeParagraphs(report.kho_khan_vuong_mac));
  }

  if (report.kien_nghi_ke_hoach?.trim()) {
    children.push(
      buildSectionHeading(`${romanNumerals[nextRomanIdx++]}. KIẾN NGHỊ VÀ KẾ HOẠCH THÁNG TIẾP THEO`)
    );
    children.push(...buildNarrativeParagraphs(report.kien_nghi_ke_hoach));
  }

  // Khoảng cách trước khung ký
  children.push(new Paragraph({ spacing: { before: 160, after: 80 }, children: [] }));
  children.push(buildFooterSignatureBlock(report));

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

  const doc = new Document({
    creator: 'CECICS WebApp — Báo cáo tháng tổng hợp khối Hành chính (/vietnamese-docx)',
    title: clean(`Báo cáo tháng ${monthLabel} - Trung tâm CECICS`),
    styles: {
      default: {
        document: {
          run: {
            font: FONT_FAMILY,
            size: 26,
            color: '000000',
          },
          paragraph: {
            spacing: { line: 288, after: 100 },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          titlePage: true,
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
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
