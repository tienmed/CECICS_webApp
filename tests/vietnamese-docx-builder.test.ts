import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildMeetingMinutesDocxBuffer,
  sanitizeVietnameseText,
} from '@/lib/vietnamese-docx-builder';

const mockGetCurrentUser = vi.fn();
vi.mock('@/lib/auth', () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

import { POST as exportDocxPost } from '@/app/api/meeting-minutes/export-docx/route';
import { NextRequest } from 'next/server';

const SAMPLE_MD = `# BIÊN BẢN CUỘC HỌP: GIAO BAN TUẦN CECICS

## I. THÔNG TIN CHUNG

- **Thời gian**: Ngày 2026-12-08, lúc 08:30
- **Địa điểm**: Phòng họp Trung tâm CECICS
- **Chủ trì**: TS. BS. Nguyễn Ngọc Phương Thư
- **Thư ký**: CN. Nguyễn Như Quỳnh

## II. NỘI DUNG THẢO LUẬN & BÁO CÁO

### 1. Báo cáo & Ý kiến thảo luận

- Triển khai lịch giảng dạy mô phỏng tuần mới Ðạt tiến độ 100%.

### 2. Đề xuất chưa chốt / Ý kiến còn khác biệt

- [CẦN BỔ SUNG: dự toán bảo trì mô hình quý I]

## III. KẾT LUẬN & CHỈ ĐẠO ĐÃ CHỐT CỦA CHỦ TRÌ

1. Thống nhất chuẩn hóa toàn bộ biên bản xuất Word theo quy chuẩn /vietnamese-docx.

## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC & TIẾN ĐỘ THỰC HIỆN

| STT | Đầu Việc / Nhiệm Vụ | Người Phụ Trách | Hạn Chót (dd/mm/yyyy) | Mức Độ | Ghi Chú |
| --- | --- | --- | --- | --- | --- |
| 1 | Rà soát vật tư mô phỏng | Cao Tấn Tải | 2026-12-12 | Cao | Chuẩn bị trước ca học |
`;

function readDocumentXmlFromDocx(buf: Buffer): string {
  const tmpFile = path.join(os.tmpdir(), `cecics_test_${Date.now()}_${Math.random().toString(36).slice(2)}.docx`);
  fs.writeFileSync(tmpFile, buf);
  try {
    const out = execFileSync(
      'python',
      [
        '-c',
        `import zipfile, sys; z = zipfile.ZipFile(sys.argv[1]); sys.stdout.buffer.write(z.read('word/document.xml'))`,
        tmpFile,
      ],
      { maxBuffer: 10 * 1024 * 1024 }
    );
    return out.toString('utf8');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

describe('vietnamese-docx-builder (/vietnamese-docx OOXML)', () => {
  it('chuẩn hóa ký tự Ð (U+00D0) sang Đ (U+0110)', () => {
    expect(sanitizeVietnameseText('\u00D0ộc lập')).toBe('\u0110ộc lập');
  });

  it('xuất tệp .docx chuẩn NĐ30 (mặc định): khổ A4, lề NĐ30, Times New Roman, Quốc hiệu, bảng fixed + tblHeader + cantSplit, ẩn số trang trang 1', async () => {
    const buf = await buildMeetingMinutesDocxBuffer({
      markdown: SAMPLE_MD,
      title: 'Cuộc họp giao ban tuần CECICS',
      ngayHop: '2026-12-08',
      chuTri: 'TS. BS. Nguyễn Ngọc Phương Thư',
      thuKy: 'CN. Nguyễn Như Quỳnh',
      profile: 'nd30',
    });

    // ZIP/DOCX magic bytes PK\x03\x04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);

    const xml = readDocumentXmlFromDocx(buf);
    // Khổ A4 + lề NĐ30
    expect(xml).toContain('w:w="11906"');
    expect(xml).toContain('w:h="16838"');
    expect(xml).toContain('w:left="1701"');
    expect(xml).toContain('w:right="851"');
    expect(xml).toContain('w:top="1134"');
    // Font Times New Roman
    expect(xml).toContain('Times New Roman');
    // Quốc hiệu, Tiêu ngữ, Cơ quan ban hành, Số hiệu & khung ký
    expect(xml).toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
    expect(xml).toContain('Độc lập - Tự do - Hạnh phúc');
    expect(xml).toContain('BB-CECICS');
    expect(xml).toContain('THƯ KÝ');
    expect(xml).toContain('CHỦ TỌA');
    // Bảng fixed + lặp header + chống cắt dòng + ẩn số trang trang 1
    expect(xml).toContain('w:type="fixed"');
    expect(xml).toContain('<w:tblHeader/>');
    expect(xml).toContain('<w:cantSplit/>');
    expect(xml).toContain('<w:titlePg/>');
    // Ngày chuẩn VN dd/mm/yyyy & không còn ký tự U+00D0
    expect(xml).toContain('08/12/2026');
    expect(xml).toContain('12/12/2026');
    expect(xml).not.toContain('\u00D0');
  });

  it('xuất tệp .docx chế độ Họp nội bộ (internal): bỏ Quốc hiệu/Tiêu ngữ nhưng giữ chuẩn A4 và bảng', async () => {
    const buf = await buildMeetingMinutesDocxBuffer({
      markdown: SAMPLE_MD,
      title: 'Họp nội bộ tổ kỹ thuật',
      ngayHop: '2026-12-08',
      profile: 'internal',
    });

    const xml = readDocumentXmlFromDocx(buf);
    expect(xml).not.toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
    expect(xml).not.toContain('BB-CECICS');
    expect(xml).toContain('w:w="11906"');
    expect(xml).toContain('Times New Roman');
    expect(xml).toContain('<w:tblHeader/>');
  });

  it('POST /api/meeting-minutes/export-docx trả 401 khi chưa đăng nhập và 200 với MIME .docx khi hợp lệ', async () => {
    mockGetCurrentUser.mockResolvedValueOnce(null);
    const req401 = new NextRequest('http://localhost:3000/api/meeting-minutes/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markdown: SAMPLE_MD, title: 'Test' }),
    });
    const res401 = await exportDocxPost(req401);
    expect(res401.status).toBe(401);

    mockGetCurrentUser.mockResolvedValueOnce({
      user_id: 'U-1',
      ho_ten: 'Nguyễn Như Quỳnh',
      email: 'quynhnn@pnt.edu.vn',
    });
    const req200 = new NextRequest('http://localhost:3000/api/meeting-minutes/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        markdown: SAMPLE_MD,
        title: 'Biên bản giao ban tuần',
        ngayHop: '2026-12-08',
        profile: 'nd30',
      }),
    });
    const res200 = await exportDocxPost(req200);
    expect(res200.status).toBe(200);
    expect(res200.headers.get('content-type')).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(res200.headers.get('content-disposition')).toContain('.docx');
  });
});
