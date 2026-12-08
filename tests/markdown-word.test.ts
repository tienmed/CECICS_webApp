import { describe, it, expect } from 'vitest';
import {
  markdownToWordHtml,
  wordHtmlToMarkdown,
  countMissingPlaceholders,
  countWords,
  buildWordDocHtml,
  createBlankMinutesTemplate,
} from '../src/lib/markdown-word';

describe('markdown-word converter & Word export', () => {
  it('chuyển đổi Markdown chuẩn hành chính (tiêu đề, danh sách, bảng, placeholder) sang HTML Word', () => {
    const md = `# BIÊN BẢN CUỘC HỌP GIAO BAN

## I. THÔNG TIN CHUNG

- **Thời gian**: Ngày 08/12/2026, lúc [CẦN BỔ SUNG: giờ họp]
- **Chủ trì**: *BS. Nguyễn Minh Luân*

## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC

| STT | Đầu việc | Người phụ trách | Hạn chót |
| --- | --- | --- | --- |
| 1 | Rà soát phòng mô phỏng | Cao Tấn Tải | 15/12/2026 |`;

    const html = markdownToWordHtml(md);

    expect(html).toContain('<h1>BIÊN BẢN CUỘC HỌP GIAO BAN</h1>');
    expect(html).toContain('<h2>I. THÔNG TIN CHUNG</h2>');
    expect(html).toContain('<strong>Thời gian</strong>');
    expect(html).toContain('<em>BS. Nguyễn Minh Luân</em>');
    expect(html).toContain('class="word-placeholder"');
    expect(html).toContain('<table><thead><tr><th>STT</th>');
    expect(html).toContain('<td>Cao Tấn Tải</td>');
  });

  it('chống XSS bằng cách escape thẻ HTML thô trong Markdown đầu vào', () => {
    const html = markdownToWordHtml('Nội dung có <script>alert(1)</script> độc hại');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('chuyển ngược HTML từ trình soạn thảo Word về Markdown chuẩn, giữ nguyên bảng và định dạng', () => {
    const html = `
      <h1>BIÊN BẢN HỌP</h1>
      <h2>I. THÔNG TIN CHUNG</h2>
      <ul>
        <li><strong>Chủ trì</strong>: <span class="word-placeholder">[CẦN BỔ SUNG: chủ trì]</span></li>
      </ul>
      <table>
        <thead><tr><th>STT</th><th>Đầu việc</th></tr></thead>
        <tbody><tr><td>1</td><td>Gửi báo cáo tuần</td></tr></tbody>
      </table>
    `;

    const md = wordHtmlToMarkdown(html);
    expect(md).toContain('# BIÊN BẢN HỌP');
    expect(md).toContain('## I. THÔNG TIN CHUNG');
    expect(md).toContain('- **Chủ trì**: [CẦN BỔ SUNG: chủ trì]');
    expect(md).toContain('| STT | Đầu việc |');
    expect(md).toContain('| --- | --- |');
    expect(md).toContain('| 1 | Gửi báo cáo tuần |');
  });

  it('đếm chính xác số mục [CẦN BỔ SUNG] và số từ trong biên bản', () => {
    const md = createBlankMinutesTemplate({
      tieuDe: 'Giao ban tuần 49',
      ngayHopVn: '08/12/2026',
      chuTri: 'BS. Nguyễn Minh Luân',
      thuKy: 'CN. Phạm Nguyễn Tường Vân',
    });

    expect(md).toContain('Ngày 08/12/2026');
    expect(md).toContain('## I. THÔNG TIN CHUNG');
    expect(md).toContain('## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC & TIẾN ĐỘ THỰC HIỆN');
    expect(countMissingPlaceholders(md)).toBe(4);
    expect(countWords(md)).toBeGreaterThan(40);
  });

  it('đóng gói tệp Word (.doc) chuẩn khổ A4, font Times New Roman và lề NĐ 30/2020/NĐ-CP', () => {
    const docHtml = buildWordDocHtml('Biên bản tuần 49', '<h1>BIÊN BẢN</h1><p>Nội dung</p>');
    expect(docHtml).toContain('xmlns:w="urn:schemas-microsoft-com:office:word"');
    expect(docHtml).toContain('size: 21.0cm 29.7cm');
    expect(docHtml).toContain('margin: 2.0cm 1.5cm 2.0cm 3.0cm');
    expect(docHtml).toContain('Times New Roman');
    expect(docHtml).toContain('<h1>BIÊN BẢN</h1><p>Nội dung</p>');
  });
});
