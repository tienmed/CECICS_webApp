import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { buildMeetingMinutesDocxBuffer } from '@/lib/vietnamese-docx-builder';

const exportSchema = z.object({
  markdown: z.string().min(1, 'Nội dung biên bản không được rỗng'),
  title: z.string().default('Biên bản cuộc họp CECICS'),
  ngayHop: z.string().optional(),
  chuTri: z.string().optional(),
  thuKy: z.string().optional(),
  soBienBan: z.string().optional(),
  diaDanh: z.string().optional(),
  profile: z.enum(['nd30', 'internal']).default('nd30'),
});

function buildSafeFilename(title: string, ngayHop?: string): string {
  const slug = (title || 'Bien_ban_CECICS')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const dateClean = (ngayHop || '').replace(/[^0-9-]/g, '');
  return `Bien_ban_${slug || 'CECICS'}${dateClean ? '_' + dateClean : ''}.docx`;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Chưa đăng nhập.' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = exportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Dữ liệu xuất .docx không hợp lệ', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const buffer = await buildMeetingMinutesDocxBuffer(parsed.data);
    const filename = buildSafeFilename(parsed.data.title, parsed.data.ngayHop);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Lỗi xuất tệp .docx';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
