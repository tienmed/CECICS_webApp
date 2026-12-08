'use client';

import React, { useEffect, useRef, useState, useCallback, ChangeEvent } from 'react';
import {
  markdownToWordHtml,
  wordHtmlToMarkdown,
  countMissingPlaceholders,
  countWords,
} from '@/lib/markdown-word';

interface WordMinutesEditorProps {
  value: string;
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  chuTri?: string;
  thuKy?: string;
  minHeightClass?: string;
}

export function WordMinutesEditor({
  value,
  onChange,
  readOnly = false,
  placeholder = 'Bắt đầu soạn thảo nội dung biên bản cuộc họp...',
  chuTri = 'Chủ trì cuộc họp',
  thuKy = 'Thư ký cuộc họp',
  minHeightClass = 'min-h-[460px]',
}: WordMinutesEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSyncedMdRef = useRef<string>('');
  const [viewMode, setViewMode] = useState<'word' | 'markdown'>('word');
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeBlockTag, setActiveBlockTag] = useState<string>('p');

  // Đồng bộ từ Markdown bên ngoài (ví dụ AI vừa sinh hoặc chuyển từ chế độ Markdown sang Word)
  useEffect(() => {
    if (viewMode !== 'word') return;
    const el = editorRef.current;
    if (!el) return;

    if (value !== lastSyncedMdRef.current) {
      el.innerHTML = markdownToWordHtml(value);
      lastSyncedMdRef.current = value;
    }
  }, [value, viewMode]);

  // Đóng chế độ toàn màn hình khi bấm Escape
  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  const emitChangeFromDom = useCallback(() => {
    if (readOnly || !onChange || !editorRef.current) return;
    const nextMd = wordHtmlToMarkdown(editorRef.current.innerHTML);
    lastSyncedMdRef.current = nextMd;
    onChange(nextMd);
  }, [onChange, readOnly]);

  const updateToolbarState = useCallback(() => {
    if (typeof document === 'undefined' || readOnly) return;
    try {
      const block = (document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
      if (['p', 'h1', 'h2', 'h3', 'h4', 'blockquote'].includes(block)) {
        setActiveBlockTag(block);
      } else {
        setActiveBlockTag('p');
      }
    } catch {
      // Bỏ qua nếu trình duyệt không hỗ trợ queryCommandValue
    }
  }, [readOnly]);

  const execCmd = useCallback(
    (command: string, arg?: string) => {
      if (readOnly || !editorRef.current) return;
      editorRef.current.focus();
      document.execCommand(command, false, arg);
      emitChangeFromDom();
      updateToolbarState();
    },
    [emitChangeFromDom, readOnly, updateToolbarState]
  );

  const handleBlockChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const tag = e.target.value;
    setActiveBlockTag(tag);
    execCmd('formatBlock', `<${tag}>`);
  };

  const handleInsertTable = () => {
    const tableHtml = `
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Nội dung / Đầu việc</th>
            <th>Người phụ trách</th>
            <th>Hạn chót</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>Nhập nội dung...</td>
            <td>Nhập họ tên...</td>
            <td>dd/mm/yyyy</td>
          </tr>
        </tbody>
      </table>
      <p><br></p>
    `;
    execCmd('insertHTML', tableHtml);
  };

  const handleAddTableRow = () => {
    if (readOnly || !editorRef.current) return;
    const selection = window.getSelection();
    let targetTable: HTMLTableElement | null = null;

    if (selection && selection.anchorNode) {
      let curr: Node | null = selection.anchorNode;
      while (curr && curr !== editorRef.current) {
        if (curr.nodeType === 1 && (curr as HTMLElement).tagName.toLowerCase() === 'table') {
          targetTable = curr as HTMLTableElement;
          break;
        }
        curr = curr.parentNode;
      }
    }

    if (!targetTable) {
      const tables = editorRef.current.querySelectorAll('table');
      if (tables.length > 0) {
        targetTable = tables[tables.length - 1] as HTMLTableElement;
      }
    }

    if (!targetTable) {
      handleInsertTable();
      return;
    }

    const tbody = targetTable.querySelector('tbody') || targetTable;
    const firstRow = targetTable.querySelector('tr');
    const colCount = firstRow ? firstRow.querySelectorAll('th, td').length : 4;
    const existingBodyRows = tbody.querySelectorAll('tr').length;

    const newRow = document.createElement('tr');
    for (let c = 0; c < colCount; c += 1) {
      const td = document.createElement('td');
      td.textContent = c === 0 ? String(existingBodyRows + 1) : '';
      newRow.appendChild(td);
    }
    tbody.appendChild(newRow);
    emitChangeFromDom();
  };

  const handleInsertSignatureBlock = () => {
    const sigHtml = `
      <hr>
      <table>
        <thead>
          <tr>
            <th>THƯ KÝ CUỘC HỌP</th>
            <th>CHỦ TRÌ CUỘC HỌP</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><em>(Ký và ghi rõ họ tên)</em><br><br><br><strong>${thuKy || 'Thư ký'}</strong></td>
            <td><em>(Ký và ghi rõ họ tên)</em><br><br><br><strong>${chuTri || 'Chủ trì'}</strong></td>
          </tr>
        </tbody>
      </table>
      <p><br></p>
    `;
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.insertAdjacentHTML('beforeend', sigHtml);
      emitChangeFromDom();
    }
  };

  const handleSwitchMode = (nextMode: 'word' | 'markdown') => {
    if (nextMode === viewMode) return;
    if (nextMode === 'markdown' && editorRef.current && !readOnly) {
      emitChangeFromDom();
    } else if (nextMode === 'word') {
      lastSyncedMdRef.current = '';
    }
    setViewMode(nextMode);
  };

  const missingCount = countMissingPlaceholders(value);
  const wordCount = countWords(value);

  const wrapperClass = isExpanded
    ? 'fixed inset-4 z-50 flex flex-col bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden'
    : 'flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm';

  return (
    <>
      {isExpanded && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px]"
          onClick={() => setIsExpanded(false)}
        />
      )}

      <div className={wrapperClass}>
        {/* Thanh Ribbon kiểu Microsoft Word */}
        {!readOnly && (
          <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-2 flex flex-wrap items-center gap-1.5 select-none">
            {/* Chuyển chế độ Word / Markdown */}
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => handleSwitchMode('word')}
                className={`px-2 py-1 rounded-md transition ${
                  viewMode === 'word'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Soạn thảo trực quan như Microsoft Word"
              >
                📝 Soạn như Word
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('markdown')}
                className={`px-2 py-1 rounded-md transition ${
                  viewMode === 'markdown'
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Xem hoặc chỉnh sửa mã Markdown thô"
              >
                {'</>'} Markdown
              </button>
            </div>

            {viewMode === 'word' && (
              <>
                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Undo / Redo */}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('undo');
                  }}
                  className="word-tb-btn"
                  title="Hoàn tác (Ctrl+Z)"
                >
                  ↩
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('redo');
                  }}
                  className="word-tb-btn"
                  title="Làm lại (Ctrl+Y)"
                >
                  ↪
                </button>

                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Kiểu đoạn (Styles) */}
                <select
                  value={activeBlockTag}
                  onChange={handleBlockChange}
                  className="text-xs bg-white border border-slate-300 rounded-md px-2 py-1 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
                  title="Kiểu đoạn văn bản"
                >
                  <option value="p">Văn bản thường</option>
                  <option value="h1">Tiêu đề chính (H1)</option>
                  <option value="h2">Mục lớn I, II... (H2)</option>
                  <option value="h3">Tiểu mục 1, 2... (H3)</option>
                  <option value="blockquote">Trích dẫn / Ghi chú</option>
                </select>

                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Định dạng chữ */}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('bold');
                  }}
                  className="word-tb-btn font-bold"
                  title="In đậm (Ctrl+B)"
                >
                  B
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('italic');
                  }}
                  className="word-tb-btn italic font-serif"
                  title="In nghiêng (Ctrl+I)"
                >
                  I
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('underline');
                  }}
                  className="word-tb-btn underline"
                  title="Gạch chân (Ctrl+U)"
                >
                  U
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('strikeThrough');
                  }}
                  className="word-tb-btn line-through"
                  title="Gạch ngang chữ"
                >
                  S
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('hiliteColor', '#fef08a');
                  }}
                  className="word-tb-btn bg-amber-100/80 hover:bg-amber-200"
                  title="Tô sáng vàng đoạn chọn"
                >
                  🖍️
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('removeFormat');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Xóa định dạng chữ"
                >
                  Tx
                </button>

                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Căn lề */}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('justifyLeft');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Căn trái"
                >
                  ⬅
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('justifyCenter');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Căn giữa"
                >
                  ↔
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('justifyRight');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Căn phải"
                >
                  ➡
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('justifyFull');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Canh đều 2 bên"
                >
                  ☰
                </button>

                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Danh sách */}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('insertUnorderedList');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Danh sách gạch đầu dòng"
                >
                  • ≡
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('insertOrderedList');
                  }}
                  className="word-tb-btn text-[11px]"
                  title="Danh sách đánh số 1, 2, 3"
                >
                  1. ≡
                </button>

                <span className="h-5 w-px bg-slate-300 mx-0.5" />

                {/* Chèn bảng, dòng, khung chữ ký */}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleInsertTable();
                  }}
                  className="word-tb-btn px-2 text-[11px] font-medium"
                  title="Chèn bảng mới"
                >
                  + Bảng
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleAddTableRow();
                  }}
                  className="word-tb-btn px-2 text-[11px] font-medium"
                  title="Thêm dòng mới vào bảng đang chọn"
                >
                  + Dòng
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execCmd('insertHorizontalRule');
                  }}
                  className="word-tb-btn px-2 text-[11px]"
                  title="Chèn đường kẻ ngang"
                >
                  ―
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleInsertSignatureBlock();
                  }}
                  className="word-tb-btn px-2 text-[11px] font-medium text-teal-700"
                  title="Chèn khung chữ ký Thư ký & Chủ trì cuối biên bản"
                >
                  ✍️ Khung ký
                </button>
              </>
            )}

            {/* Nút mở rộng toàn màn hình */}
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="ml-auto px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition"
              title={isExpanded ? 'Thu gọn khung soạn thảo (Esc)' : 'Mở rộng toàn màn hình để soạn thảo thoải mái như Word'}
            >
              {isExpanded ? '✕ Thu gọn' : '⛶ Mở rộng'}
            </button>
          </div>
        )}

        {/* Vùng trang giấy A4 soạn thảo */}
        {viewMode === 'word' ? (
          <div
            className={`bg-slate-100/90 p-4 sm:p-6 overflow-y-auto ${
              isExpanded ? 'flex-1' : 'max-h-[640px]'
            }`}
          >
            <div
              ref={editorRef}
              contentEditable={!readOnly}
              suppressContentEditableWarning
              onInput={emitChangeFromDom}
              onBlur={emitChangeFromDom}
              onKeyUp={updateToolbarState}
              onMouseUp={updateToolbarState}
              data-placeholder={placeholder}
              className={`word-doc-canvas mx-auto max-w-[794px] bg-white border border-slate-200 shadow-md rounded-xs px-7 py-8 sm:px-11 sm:py-10 outline-none focus:ring-2 focus:ring-teal-500/40 ${minHeightClass}`}
            />
          </div>
        ) : (
          <div className={isExpanded ? 'flex-1 p-4 bg-slate-50 flex flex-col' : 'p-3 bg-slate-50'}>
            <textarea
              rows={isExpanded ? 28 : 18}
              value={value}
              readOnly={readOnly}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
                if (onChange) onChange(e.target.value);
              }}
              className="w-full flex-1 text-xs font-mono p-3 border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-teal-500 focus:outline-none"
            />
          </div>
        )}

        {/* Thanh trạng thái kiểu Microsoft Word */}
        <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              📄 Khổ giấy: <strong>A4</strong> (Times New Roman)
            </span>
            <span>
              🔤 <strong>{wordCount}</strong> từ · <strong>{value.length}</strong> ký tự
            </span>
          </div>
          <div>
            {missingCount > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                ⚠️ Còn {missingCount} mục [CẦN BỔ SUNG]
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
                ✓ Đã hoàn thiện thông tin
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
