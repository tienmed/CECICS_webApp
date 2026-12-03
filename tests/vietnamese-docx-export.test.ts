import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { generateSimClassEOfficeHtml } from '../src/lib/sim-pdf';
import { generateWeeklySchedulePrintHtml } from '../src/lib/weekly-schedule-print';
import { generateExcelReportBuffer } from '../src/lib/excel-export';
import { computeDashboardMetrics } from '../src/core/analytics';
import { buildMockSeed } from '../src/lib/mock-seed';

describe('Chuẩn xuất tài liệu /vietnamese-docx & Nghị định 30/2020/NĐ-CP', () => {
  it('PDF E-Office (sim-pdf.ts): lề NĐ30, số trang bỏ trang 1, Tiêu ngữ gạch chân, giãn dòng <= 1.5', () => {
    const html = generateSimClassEOfficeHtml({
      simClass: {
        sim_id: 'SIM-TEST-01',
        ngay: '2026-12-10',
        gio_bd: '08:00',
        gio_kt: '11:30',
        buoi_hoc: 'Sáng',
        noi_dung: 'Thực hành đặt nội khí quản mô phỏng',
        so_hoc_vien: 30,
        so_nhom: 3,
        so_hv_moi_nhom: 10,
        campus_id: 'CS1',
        room_id: 'R801',
        doi_tuong_hoc_vien: 'Y5',
        danh_muc_mo_hinh_json: '[]',
        nhu_cau_sp: '[]',
        boi_canh_lam_sang: '[]',
        trang_thai: 'Đã duyệt',
      } as any,
      leaderName: 'BS. Nguyễn Minh Luân',
      deptHeadName: 'PGS.TS. Trần Thị B',
    });

    expect(html).toContain('size: A4 portrait;');
    expect(html).toContain('margin: 20mm 15mm 20mm 30mm;');
    expect(html).toContain('@top-center');
    expect(html).toContain('content: counter(page);');
    expect(html).toContain('@page :first');
    expect(html).toContain('class="motto-sub">Độc lập - Tự do - Hạnh phúc</span>');
    expect(html).toContain('border-bottom: 1px solid #000000;');
    expect(html).not.toContain('line-height: 1.6');
    expect(html).toContain('break-inside: avoid;');
  });

  it('PDF Lịch tuần (weekly-schedule-print.ts): A4 ngang lề NĐ30, font pt Times New Roman đen, Quốc hiệu/Tiêu ngữ & số trang', () => {
    const html = generateWeeklySchedulePrintHtml({
      weekNumber: 15,
      mondayYmd: '2026-12-07',
      sundayYmd: '2026-12-13',
      items: [],
      preparedBy: 'CN. Nguyễn Như Quỳnh',
      leaderBy: 'BS. Nguyễn Minh Luân',
    });

    expect(html).toContain('@page { size: A4 landscape; margin: 20mm 15mm 20mm 30mm;');
    expect(html).toContain('@top-center { content: counter(page);');
    expect(html).toContain('@page :first { @top-center { content: none; } }');
    expect(html).toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
    expect(html).toContain('Độc lập - Tự do - Hạnh phúc');
    expect(html).toContain('font-size:13pt');
    expect(html).toContain('font-size:14pt');
    expect(html).not.toContain('font-size:11px');
  });

  it('Excel Thống kê giờ giảng (excel-export.ts): A4 lề NĐ30, số trang bỏ trang 1, Quốc hiệu/Tiêu ngữ & chữ đen chuẩn cả 2 sheet', async () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: new Date('2026-11-20T08:00:00Z'),
    });
    const buf = await generateExcelReportBuffer({
      campusName: 'Cơ sở 1 - Dương Quang Trung',
      departmentName: 'Bộ môn Nội tổng quát',
      metrics,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    expect(wb.worksheets.length).toBeGreaterThanOrEqual(2);

    for (const ws of wb.worksheets) {
      expect(ws.pageSetup.paperSize).toBe(9); // A4
      expect(ws.pageSetup.margins?.top).toBeCloseTo(0.79, 2);
      expect(ws.pageSetup.margins?.left).toBeCloseTo(1.18, 2);
      expect(ws.pageSetup.margins?.right).toBeCloseTo(0.59, 2);
      expect(ws.headerFooter.differentFirst).toBe(true);
      expect(ws.headerFooter.oddHeader).toContain('&P');
    }
  });

  it('Markdown Biên bản họp (meeting-minutes/route.ts): quy ước [CẦN BỔ SUNG: ...], không bịa giờ/chủ trì ở fallback', () => {
    const routePath = path.join(process.cwd(), 'src/app/api/meeting-minutes/route.ts');
    const src = fs.readFileSync(routePath, 'utf8');

    expect(src).toContain('[CẦN BỔ SUNG:');
    expect(src).toContain('Ý kiến thảo luận');
    expect(src).toContain('Đề xuất (chưa chốt)');
    expect(src).toContain('Quyết định / Kết luận đã chốt');
    expect(src).not.toContain('lúc 08:30');
    expect(src).not.toContain("chu_tri: 'Ban Giám đốc Trung tâm CECICS'");
  });
});
