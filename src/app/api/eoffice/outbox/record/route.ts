import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import { recordSyncedEofficeDocument } from '@/lib/eoffice-outbox';

const recordSchema = z.object({
  title: z.string().trim().min(3).max(500),
  book_name: z.string().trim().min(1).max(200),
  doc_type: z.string().trim().min(1).max(120),
  sign_date: z.string().trim().max(30).optional(),
  recipients_note: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
  attachment_filename: z.string().trim().max(200).optional(),
  attachment_mime: z.string().trim().max(120).optional(),
  attachment_size: z.number().int().nonnegative().optional(),
  eo_doc_number: z.string().trim().max(120).default(''),
  eo_response_id: z.string().trim().min(1, 'Thiếu mã vbId từ E-Office').max(120),
  eo_detail_url: z.string().trim().min(1).max(500),
  eo_message: z.string().trim().max(500).default('Đã lưu Nháp trực tiếp trên E-Office'),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền ghi nhận văn bản đi E-Office' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = recordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Thiếu thông tin văn bản đã tạo trên E-Office', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { item, storageMode } = await recordSyncedEofficeDocument({
      ...parsed.data,
      created_by_name: user.ho_ten || 'Cán bộ CECICS',
      created_by_email: user.email || 'cecics@pnt.edu.vn',
    });

    return NextResponse.json({ ok: true, item, storageMode }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/eoffice/outbox/record] Lỗi ghi nhận phiếu EO:', err);
    return NextResponse.json(
      { ok: false, error: 'Phiếu đã lưu trên E-Office nhưng không ghi được lịch sử về Google Sheets.' },
      { status: 500 }
    );
  }
}
