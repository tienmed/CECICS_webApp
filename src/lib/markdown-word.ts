/**
 * Bộ chuyển đổi hai chiều Markdown <-> HTML dạng văn bản Word (WYSIWYG)
 * Phục vụ trình soạn thảo Biên bản họp trực quan cho Thư ký CECICS.
 * Hỗ trợ đầy đủ: Tiêu đề H1-H4, Đậm/Nghiêng/Gạch chân/Gạch ngang, Danh sách, Trích dẫn, Bảng biểu,
 * tô sáng mục [CẦN BỔ SUNG: ...], và xuất tệp Word (.doc) chuẩn khổ A4 / Times New Roman.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInlineMarkdown(raw: string): string {
  let html = escapeHtml(raw);

  // Code inline: `code`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Bold + Italic: ***text***
  html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');

  // Bold: **text**
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  // Underline: __text__
  html = html.replace(/__([^_]+)__/g, '<u>$1</u>');

  // Italic: *text* (tránh khớp dấu * đứng một mình)
  html = html.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');

  // Strikethrough: ~~text~~
  html = html.replace(/~~([^~]+)~~/g, '<s>$1</s>');

  // Tô sáng các trường còn thiếu [CẦN BỔ SUNG: ...]
  html = html.replace(
    /(\[CẦN BỔ SUNG:[^\]]*\])/gi,
    '<span class="word-placeholder" data-placeholder="true">$1</span>'
  );

  return html;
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
  return trimmed.split('|').map((cell) => cell.trim());
}

/**
 * Chuyển Markdown chuẩn hành chính sang HTML để hiển thị & chỉnh sửa trong trình soạn thảo dạng Word.
 */
export function markdownToWordHtml(markdown: string): string {
  if (!markdown || !markdown.trim()) {
    return '<p><br></p>';
  }

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Dòng trống
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Đường kẻ ngang
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push('<hr>');
      i += 1;
      continue;
    }

    // Tiêu đề H1 - H4
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${formatInlineMarkdown(headingMatch[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    // Bảng Markdown (dòng hiện tại có '|' và dòng kế tiếp là separator | --- | --- |)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headerCells = splitTableRow(trimmed);
      i += 2; // bỏ qua dòng header và dòng separator
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }

      const theadHtml = `<thead><tr>${headerCells
        .map((c) => `<th>${formatInlineMarkdown(c)}</th>`)
        .join('')}</tr></thead>`;
      const tbodyHtml = `<tbody>${bodyRows
        .map((row) => {
          const normalizedRow = headerCells.map((_, colIdx) => row[colIdx] ?? '');
          return `<tr>${normalizedRow
            .map((c) => `<td>${formatInlineMarkdown(c)}</td>`)
            .join('')}</tr>`;
        })
        .join('')}</tbody>`;

      blocks.push(`<table>${theadHtml}${tbodyHtml}</table>`);
      continue;
    }

    // Trích dẫn (Blockquote)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(`<blockquote>${quoteLines.map((l) => formatInlineMarkdown(l)).join('<br>')}</blockquote>`);
      continue;
    }

    // Danh sách gạch đầu dòng (Unordered list)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>`);
        i += 1;
      }
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Danh sách đánh số (Ordered list)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Đoạn văn thường (gom các dòng liên tiếp không phải block đặc biệt)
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
      paraLines.push(formatInlineMarkdown(lines[i].trim()));
      i += 1;
    }
    blocks.push(`<p>${paraLines.join('<br>')}</p>`);
  }

  return blocks.join('\n');
}

function cleanCellText(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === 3) {
    return (node.textContent || '').replace(/\u00A0/g, ' ');
  }
  if (node.nodeType !== 1) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') return '\n';

  const childrenText = Array.from(el.childNodes).map(serializeInlineNode).join('');

  if (tag === 'strong' || tag === 'b') {
    const t = childrenText.trim();
    return t ? `**${t}**` : '';
  }
  if (tag === 'em' || tag === 'i') {
    const t = childrenText.trim();
    return t ? `*${t}*` : '';
  }
  if (tag === 'u') {
    const t = childrenText.trim();
    return t ? `__${t}__` : '';
  }
  if (tag === 's' || tag === 'strike' || tag === 'del') {
    const t = childrenText.trim();
    return t ? `~~${t}~~` : '';
  }
  if (tag === 'code') {
    const t = childrenText.trim();
    return t ? `\`${t}\`` : '';
  }

  return childrenText;
}

function serializeBlockNode(node: Node): string {
  if (node.nodeType === 3) {
    const text = (node.textContent || '').replace(/\u00A0/g, ' ').trim();
    return text;
  }
  if (node.nodeType !== 1) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'hr') return '---';

  if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
    const level = Number(tag[1]);
    const text = Array.from(el.childNodes).map(serializeInlineNode).join('').replace(/\n+/g, ' ').trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }

  if (tag === 'blockquote') {
    const inner = Array.from(el.childNodes).map(serializeInlineNode).join('').trim();
    if (!inner) return '';
    return inner
      .split('\n')
      .map((l) => `> ${l.trim()}`)
      .join('\n');
  }

  if (tag === 'ul') {
    const items = Array.from(el.children)
      .filter((c) => c.tagName.toLowerCase() === 'li')
      .map((li) => {
        const text = Array.from(li.childNodes).map(serializeInlineNode).join('').replace(/\n+/g, ' ').trim();
        return text ? `- ${text}` : '';
      })
      .filter(Boolean);
    return items.join('\n');
  }

  if (tag === 'ol') {
    const items = Array.from(el.children)
      .filter((c) => c.tagName.toLowerCase() === 'li')
      .map((li, idx) => {
        const text = Array.from(li.childNodes).map(serializeInlineNode).join('').replace(/\n+/g, ' ').trim();
        return text ? `${idx + 1}. ${text}` : '';
      })
      .filter(Boolean);
    return items.join('\n');
  }

  if (tag === 'table') {
    const rows = Array.from(el.querySelectorAll('tr'));
    if (rows.length === 0) return '';
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        cleanCellText(Array.from(cell.childNodes).map(serializeInlineNode).join(''))
      )
    );
    const colCount = Math.max(...matrix.map((r) => r.length), 1);
    const normalized = matrix.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
    const header = `| ${normalized[0].join(' | ')} |`;
    const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
    const body = normalized.slice(1).map((r) => `| ${r.join(' | ')} |`);
    return [header, sep, ...body].join('\n');
  }

  if (tag === 'p' || tag === 'div') {
    // Nếu div lồng các block con (như h1, table, ul, p), duyệt đệ quy
    const hasBlockChild = Array.from(el.children).some((c) =>
      ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'table', 'blockquote', 'hr'].includes(c.tagName.toLowerCase())
    );
    if (hasBlockChild) {
      return Array.from(el.childNodes)
        .map(serializeBlockNode)
        .filter(Boolean)
        .join('\n\n');
    }
    const text = Array.from(el.childNodes).map(serializeInlineNode).join('').trim();
    return text;
  }

  return serializeInlineNode(el).trim();
}

/**
 * Fallback chuyển HTML -> Markdown thuần cho môi trường Node (Vitest không có DOM).
 */
function fallbackHtmlToMarkdown(html: string): string {
  let text = html;

  // Bảng HTML
  text = text.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner: string) => {
    const rows: string[][] = [];
    const rowMatches = tableInner.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const rowHtml of rowMatches) {
      const cells: string[] = [];
      const cellMatches = rowHtml.match(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi) || [];
      for (const cellHtml of cellMatches) {
        const inner = cellHtml
          .replace(/^<(?:th|td)[^>]*>/i, '')
          .replace(/<\/(?:th|td)>$/i, '');
        cells.push(cleanCellText(fallbackInlineHtmlToMd(inner)));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return '';
    const colCount = Math.max(...rows.map((r) => r.length), 1);
    const norm = rows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
    const header = `| ${norm[0].join(' | ')} |`;
    const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
    const body = norm.slice(1).map((r) => `| ${r.join(' | ')} |`);
    return `\n\n${[header, sep, ...body].join('\n')}\n\n`;
  });

  // Headings
  text = text.replace(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl: string, inner: string) => {
    return `\n\n${'#'.repeat(Number(lvl))} ${fallbackInlineHtmlToMd(inner).trim()}\n\n`;
  });

  // Unordered list
  text = text.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, inner: string) => {
    const items = (inner.match(/<li[^>]*>[\s\S]*?<\/li>/gi) || []).map((li) => {
      const content = li.replace(/^<li[^>]*>/i, '').replace(/<\/li>$/i, '');
      return `- ${fallbackInlineHtmlToMd(content).trim()}`;
    });
    return `\n\n${items.join('\n')}\n\n`;
  });

  // Ordered list
  text = text.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner: string) => {
    const items = (inner.match(/<li[^>]*>[\s\S]*?<\/li>/gi) || []).map((li, idx) => {
      const content = li.replace(/^<li[^>]*>/i, '').replace(/<\/li>$/i, '');
      return `${idx + 1}. ${fallbackInlineHtmlToMd(content).trim()}`;
    });
    return `\n\n${items.join('\n')}\n\n`;
  });

  // Blockquote
  text = text.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner: string) => {
    const lines = fallbackInlineHtmlToMd(inner)
      .split('\n')
      .map((l) => `> ${l.trim()}`);
    return `\n\n${lines.join('\n')}\n\n`;
  });

  // HR
  text = text.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');

  // Paragraphs / divs
  text = text.replace(/<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/gi, (_, inner: string) => {
    const content = fallbackInlineHtmlToMd(inner).trim();
    return content ? `\n\n${content}\n\n` : '\n\n';
  });

  text = fallbackInlineHtmlToMd(text);
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function fallbackInlineHtmlToMd(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, '__$1__')
    .replace(/<(?:s|strike|del)[^>]*>([\s\S]*?)<\/(?:s|strike|del)>/gi, '~~$1~~')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Chuyển ngược HTML từ trình soạn thảo dạng Word về Markdown sạch chuẩn hành chính.
 */
export function wordHtmlToMarkdown(html: string): string {
  if (!html || !html.trim()) return '';

  if (typeof document !== 'undefined') {
    const container = document.createElement('div');
    container.innerHTML = html;
    const blocks = Array.from(container.childNodes)
      .map(serializeBlockNode)
      .filter((b) => b.trim() !== '');
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  return fallbackHtmlToMarkdown(html);
}

/**
 * Đếm số mục [CẦN BỔ SUNG: ...] còn sót trong biên bản để nhắc Thư ký hoàn thiện.
 */
export function countMissingPlaceholders(markdown: string): number {
  if (!markdown) return 0;
  const matches = markdown.match(/\[CẦN BỔ SUNG:[^\]]*\]/gi);
  return matches ? matches.length : 0;
}

/**
 * Đếm số từ trong biên bản (loại bỏ ký hiệu Markdown).
 */
export function countWords(markdown: string): number {
  if (!markdown || !markdown.trim()) return 0;
  const plain = markdown
    .replace(/[#*_~`|>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain ? plain.split(' ').length : 0;
}

export interface WordDocHtmlOptions {
  profile?: 'nd30' | 'internal';
  ngayHopVn?: string;
  soBienBan?: string;
}

/**
 * Tạo nội dung HTML chuẩn khổ A4, font Times New Roman 13pt để in / lưu PDF,
 * căn lề theo Nghị định 30/2020/NĐ-CP (trên 2cm, dưới 2cm, trái 3cm, phải 1.5cm).
 */
export function buildWordDocHtml(
  title: string,
  bodyHtml: string,
  options?: WordDocHtmlOptions
): string {
  const safeTitle = escapeHtml(title || 'Biên bản cuộc họp CECICS');
  const profile = options?.profile ?? 'internal';
  const dateMatch = (options?.ngayHopVn || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const dateLine = dateMatch
    ? `Thành phố Hồ Chí Minh, ngày ${dateMatch[1].padStart(2, '0')} tháng ${dateMatch[2].padStart(2, '0')} năm ${dateMatch[3]}`
    : 'Thành phố Hồ Chí Minh, ngày ... tháng ... năm 20...';
  const soBb = escapeHtml(options?.soBienBan || '     /BB-CECICS');
  const nd30HeaderHtml =
    profile === 'nd30'
      ? `<table style="border:none; margin-bottom:10pt;">
      <tr>
        <td style="border:none; width:44%; text-align:center; padding:2pt 4pt; vertical-align:top;">
          <div style="font-size:11pt; text-transform:uppercase;">TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH</div>
          <div style="font-size:11pt; font-weight:bold; text-transform:uppercase;">TRUNG TÂM KỸ NĂNG VÀ SÁNG TẠO MÔ PHỎNG LÂM SÀNG</div>
          <div style="font-size:10pt; margin:2pt 0 4pt 0;">──────────────</div>
          <div style="font-size:13pt;">Số: ${soBb}</div>
        </td>
        <td style="border:none; width:56%; text-align:center; padding:2pt 4pt; vertical-align:top;">
          <div style="font-size:12pt; font-weight:bold; text-transform:uppercase;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div style="font-size:13pt; font-weight:bold;">Độc lập - Tự do - Hạnh phúc</div>
          <div style="font-size:10pt; margin:2pt 0 4pt 0;">──────────────────</div>
          <div style="font-size:13pt; font-style:italic;">${escapeHtml(dateLine)}</div>
        </td>
      </tr>
    </table>`
      : '';
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40" lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page WordSection1 {
      size: 21.0cm 29.7cm;
      margin: 2.0cm 1.5cm 2.0cm 3.0cm;
      mso-header-margin: 1.27cm;
      mso-footer-margin: 1.27cm;
    }
    div.WordSection1 { page: WordSection1; }
    body {
      font-family: "Times New Roman", Times, serif;
      font-size: 13pt;
      line-height: 1.45;
      color: #000000;
    }
    h1 {
      font-size: 15pt;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
      margin: 10pt 0 12pt 0;
    }
    h2 {
      font-size: 13.5pt;
      font-weight: bold;
      margin: 12pt 0 6pt 0;
    }
    h3 {
      font-size: 13pt;
      font-weight: bold;
      margin: 8pt 0 4pt 0;
    }
    p {
      margin: 4pt 0;
      text-align: justify;
    }
    ul, ol {
      margin: 4pt 0 8pt 20pt;
      padding: 0;
    }
    li {
      margin: 3pt 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 12pt 0;
      table-layout: fixed;
    }
    th, td {
      border: 1pt solid #000000;
      padding: 5pt 6pt;
      vertical-align: top;
      font-size: 12pt;
      word-wrap: break-word;
    }
    th {
      background-color: #f1f5f9;
      font-weight: bold;
      text-align: center;
    }
    blockquote {
      border-left: 3pt solid #0f766e;
      margin: 6pt 0;
      padding: 4pt 10pt;
      font-style: italic;
    }
    hr {
      border: none;
      border-top: 1pt solid #94a3b8;
      margin: 10pt 0;
    }
    .word-placeholder {
      background-color: #fef3c7;
      color: #92400e;
      font-weight: bold;
    }
  </style>
</head>
<body>
  <div class="WordSection1">
    ${nd30HeaderHtml}
    ${bodyHtml}
  </div>
</body>
</html>`;
}

/**
 * Tạo mẫu biên bản họp trống theo chuẩn 4 phần CECICS (ngày dd/mm/yyyy).
 */
export function createBlankMinutesTemplate(params: {
  tieuDe: string;
  ngayHopVn: string;
  chuTri: string;
  thuKy: string;
}): string {
  const title = params.tieuDe.trim() || 'CUỘC HỌP GIAO BAN TUẦN CECICS';
  return `# BIÊN BẢN CUỘC HỌP: ${title.toUpperCase()}

## I. THÔNG TIN CHUNG

- **Thời gian**: Ngày ${params.ngayHopVn}, lúc [CẦN BỔ SUNG: giờ họp]
- **Địa điểm**: Phòng họp Trung tâm CECICS
- **Chủ trì**: ${params.chuTri || '[CẦN BỔ SUNG: chủ trì]'}
- **Thư ký**: ${params.thuKy || '[CẦN BỔ SUNG: thư ký]'}
- **Thành phần tham dự**: [CẦN BỔ SUNG: thành phần tham dự]

## II. NỘI DUNG THẢO LUẬN & BÁO CÁO

### 1. Báo cáo & Ý kiến thảo luận

- [Nhập nội dung báo cáo và ý kiến trao đổi tại cuộc họp...]

### 2. Đề xuất chưa chốt / Ý kiến còn khác biệt

- Không ghi nhận.

## III. KẾT LUẬN & CHỈ ĐẠO ĐÃ CHỐT CỦA CHỦ TRÌ

- [Nhập các kết luận đã được chủ trì chốt tại cuộc họp...]

## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC & TIẾN ĐỘ THỰC HIỆN

| STT | Đầu Việc / Nhiệm Vụ | Người Phụ Trách | Hạn Chót (dd/mm/yyyy) | Mức Độ | Ghi Chú |
| --- | --- | --- | --- | --- | --- |
| 1 | [Nhập đầu việc] | [CẦN BỔ SUNG: người phụ trách] | [CẦN BỔ SUNG: hạn chót] | Trung bình | |`;
}
