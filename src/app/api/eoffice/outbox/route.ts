import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import { EOFFICE_OUTBOX_STATUSES } from '@/core/eoffice-types';
import {
  enqueueEofficeOutboxItem,
  MAX_OUTBOX_ATTACHMENT_BYTES,
  readEofficeOutbox,
  updateEofficeOutboxItem,
  type OutboxAttachmentPayload,
} from '@/lib/eoffice-outbox';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.png',
  '.jpg',
  '.jpeg',
]);

const createOutboxSchema = z.object({
  title: z.string().trim().min(3, 'Trích yếu tối thiểu 3 ký tự').max(500),
  book_name: z.string().trim().min(1, 'Cần chọn Sổ văn bản').max(200),
  doc_type: z.string().trim().min(1, 'Cần chọn Loại văn bản').max(120),
  doc_number: z.string().trim().max(80).optional(),
  sign_date: z
    .string()
    .trim()
    .regex(/^\d{2}\/\d{2}\/\d{4}$/, 'Ngày ký phải theo định dạng dd/mm/yyyy')
    .optional(),
  signer_name: z.string().trim().max(120).optional(),
  recipients_note: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
  attachment_path: z.string().trim().max(500).optional(),
  extra_attachment_paths: z.array(z.string().trim().max(500)).max(5).optional(),
  created_by_name: z.string().trim().max(120).optional(),
  created_by_email: z.string().trim().max(160).optional(),
});

const patchOutboxSchema = z.object({
  outbox_id: z.string().trim().min(1),
  status: z.enum(EOFFICE_OUTBOX_STATUSES).optional(),
  eo_doc_number: z.string().trim().max(120).optional(),
  eo_response_id: z.string().trim().max(120).optional(),
  eo_detail_url: z.string().trim().max(500).optional(),
  eo_message: z.string().trim().max(500).optional(),
  last_error: z.string().trim().max(1000).optional(),
  pushed_at: z.string().trim().max(64).optional(),
});

function verifyBearerSecret(authHeader: string | null): boolean {
  const secret = (process.env.EOFFICE_INGEST_SECRET || '').trim();
  if (!secret || !authHeader || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(secret, 'utf-8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function authorizeRequest(req: Request): Promise<
  | { ok: true; actorName: string; actorEmail: string }
  | { ok: false; response: NextResponse }
> {
  if (verifyBearerSecret(req.headers.get('authorization'))) {
    return {
      ok: true,
      actorName: 'E-Office Local Bridge',
      actorEmail: 'cecics@pnt.edu.vn',
    };
  }
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 }),
    };
  }
  if (!canAccessAdminEoffice(user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Bạn không có quyền thao tác hàng đợi văn bản đi E-Office' },
        { status: 403 }
      ),
    };
  }
  return {
    ok: true,
    actorName: user.ho_ten || 'Cán bộ CECICS',
    actorEmail: user.email || 'cecics@pnt.edu.vn',
  };
}

export async function GET(req: Request) {
  const auth = await authorizeRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const statusFilter = (searchParams.get('status') || '').trim();
    const { items: allItems, storageMode } = await readEofficeOutbox();
    const items = statusFilter ? allItems.filter((i) => i.status === statusFilter) : allItems;

    return NextResponse.json({ ok: true, items, total: items.length, storageMode });
  } catch (err) {
    console.error('[GET /api/eoffice/outbox] Lỗi đọc hàng đợi văn bản đi:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể tải hàng đợi văn bản đi E-Office.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await authorizeRequest(req);
  if (!auth.ok) return auth.response;

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  let rawFields: Record<string, unknown> = {};
  let attachmentFile: OutboxAttachmentPayload | undefined;

  try {
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const getStr = (key: string) => {
        const v = formData.get(key);
        return typeof v === 'string' && v.trim() ? v.trim() : undefined;
      };
      rawFields = {
        title: getStr('title') ?? '',
        book_name: getStr('book_name') ?? '',
        doc_type: getStr('doc_type') ?? '',
        doc_number: getStr('doc_number'),
        sign_date: getStr('sign_date'),
        signer_name: getStr('signer_name'),
        recipients_note: getStr('recipients_note'),
        notes: getStr('notes'),
        attachment_path: getStr('attachment_path'),
        created_by_name: getStr('created_by_name'),
        created_by_email: getStr('created_by_email'),
      };

      const fileEntry = formData.get('file');
      if (fileEntry && typeof fileEntry !== 'string' && fileEntry.size > 0) {
        if (fileEntry.size > MAX_OUTBOX_ATTACHMENT_BYTES) {
          return NextResponse.json(
            { ok: false, error: 'Tệp đính kèm vượt quá dung lượng tối đa 3 MB.' },
            { status: 400 }
          );
        }
        const ext = (fileEntry.name.match(/(\.[A-Za-z0-9]+)$/)?.[1] || '').toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) {
          return NextResponse.json(
            {
              ok: false,
              error: 'Chỉ hỗ trợ đính kèm tệp .pdf, .doc, .docx, .xls, .xlsx, .png, .jpg.',
            },
            { status: 400 }
          );
        }
        const arrayBuf = await fileEntry.arrayBuffer();
        attachmentFile = {
          filename: fileEntry.name || 'van-ban.pdf',
          mimeType: fileEntry.type || 'application/octet-stream',
          buffer: Buffer.from(arrayBuf),
        };
      }
    } else {
      rawFields = (await req.json()) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu gửi lên không hợp lệ' }, { status: 400 });
  }

  const parsed = createOutboxSchema.safeParse(rawFields);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Dữ liệu phiếu không hợp lệ', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { item, storageMode } = await enqueueEofficeOutboxItem({
      ...parsed.data,
      attachment_file: attachmentFile,
      created_by_name: parsed.data.created_by_name || auth.actorName,
      created_by_email: parsed.data.created_by_email || auth.actorEmail,
    });

    return NextResponse.json({ ok: true, item, storageMode }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/eoffice/outbox] Lỗi tạo phiếu văn bản đi:', err);
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể lưu phiếu vào hàng đợi văn bản đi.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const auth = await authorizeRequest(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = patchOutboxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Dữ liệu cập nhật không hợp lệ', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const { outbox_id, ...patch } = parsed.data;
    const result = await updateEofficeOutboxItem(outbox_id, patch);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Không tìm thấy phiếu trong hàng đợi' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, item: result.item, storageMode: result.storageMode });
  } catch (err) {
    console.error('[PATCH /api/eoffice/outbox] Lỗi cập nhật phiếu văn bản đi:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể cập nhật trạng thái phiếu văn bản đi.' },
      { status: 500 }
    );
  }
}
