import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import {
  EOFFICE_SESSION_COOKIE,
  eoInsertOutgoingDraft,
  eoVerifySession,
} from '@/lib/eoffice-api-client';
import {
  MAX_OUTBOX_ATTACHMENT_BYTES,
  recordSyncedEofficeDocument,
  sanitizeAttachmentFilename,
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

const pushDirectSchema = z.object({
  title: z.string().trim().min(3, 'Trích yếu tối thiểu 3 ký tự').max(500),
  book_id: z.string().trim().min(1, 'Cần chọn Sổ văn bản'),
  book_name: z.string().trim().min(1, 'Cần chọn Sổ văn bản').max(200),
  doc_type_id: z.string().trim().min(1, 'Cần chọn Loại văn bản'),
  doc_type_name: z.string().trim().min(1, 'Cần chọn Loại văn bản').max(120),
  doc_number: z.string().trim().max(80).optional(),
  sign_date: z
    .string()
    .trim()
    .regex(/^\d{2}\/\d{2}\/\d{4}$/, 'Ngày ký phải theo định dạng dd/mm/yyyy')
    .optional(),
  don_vi_id: z.string().trim().max(120).optional(),
  don_vi_soan: z.string().trim().max(240).optional(),
  recipients_note: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
  secret_code: z.string().trim().max(40).optional(),
  urgency_code: z.string().trim().max(40).optional(),
});

function getCurrentVnYear(): number {
  const y = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
  }).format(new Date());
  return Number(y) || new Date().getFullYear();
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền tạo văn bản đi E-Office' },
      { status: 403 }
    );
  }

  const cookieStore = await cookies();
  const eoToken = cookieStore.get(EOFFICE_SESSION_COOKIE)?.value?.trim() || '';
  if (!eoToken) {
    return NextResponse.json(
      {
        ok: false,
        code: 'EO_SESSION_REQUIRED',
        error: 'Chưa có phiên đăng nhập E-Office trên trình duyệt này. Vui lòng đăng nhập E-Office trước.',
      },
      { status: 401 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu biểu mẫu không hợp lệ.' }, { status: 400 });
  }

  const getStr = (key: string) => {
    const v = formData.get(key);
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  };

  const parsed = pushDirectSchema.safeParse({
    title: getStr('title') ?? '',
    book_id: getStr('book_id') ?? '',
    book_name: getStr('book_name') ?? '',
    doc_type_id: getStr('doc_type_id') ?? '',
    doc_type_name: getStr('doc_type_name') ?? '',
    doc_number: getStr('doc_number'),
    sign_date: getStr('sign_date'),
    don_vi_id: getStr('don_vi_id'),
    don_vi_soan: getStr('don_vi_soan'),
    recipients_note: getStr('recipients_note'),
    notes: getStr('notes'),
    secret_code: getStr('secret_code'),
    urgency_code: getStr('urgency_code'),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Thông tin phiếu chưa đầy đủ hoặc sai định dạng.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let uploadFile: { filename: string; mimeType: string; buffer: Buffer } | undefined;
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
    const buf = Buffer.from(await fileEntry.arrayBuffer());
    uploadFile = {
      filename: sanitizeAttachmentFilename(fileEntry.name || 'van-ban.pdf'),
      mimeType: fileEntry.type || 'application/octet-stream',
      buffer: buf,
    };
  }

  try {
    // 1. Xác minh phiên EO lấy đúng thông tin đơn vị nếu chưa truyền
    const verified = await eoVerifySession(eoToken);
    if (!verified.ok) {
      const expiredRes = NextResponse.json(
        {
          ok: false,
          code: 'EO_SESSION_REQUIRED',
          error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng đăng nhập lại E-Office.',
        },
        { status: 401 }
      );
      expiredRes.cookies.set(EOFFICE_SESSION_COOKIE, '', { path: '/', maxAge: 0 });
      return expiredRes;
    }

    // 2. Đẩy thẳng Lưu Nháp (Draft-Only) kèm tệp đính kèm lên E-Office PNT
    const eoRes = await eoInsertOutgoingDraft(eoToken, {
      year: getCurrentVnYear(),
      bookId: parsed.data.book_id,
      bookName: parsed.data.book_name,
      docTypeId: parsed.data.doc_type_id,
      docTypeName: parsed.data.doc_type_name,
      docNumber: parsed.data.doc_number,
      title: parsed.data.title,
      signDateVn: parsed.data.sign_date,
      donViId: parsed.data.don_vi_id || verified.user.donViId,
      donViSoan: parsed.data.don_vi_soan || verified.user.tenDonVi,
      recipientsNote: parsed.data.recipients_note,
      notes: parsed.data.notes,
      secretCode: parsed.data.secret_code,
      urgencyCode: parsed.data.urgency_code,
      file: uploadFile,
    });

    if (!eoRes.ok) {
      if (eoRes.status === 401 || eoRes.status === 403) {
        const expiredRes = NextResponse.json(
          { ok: false, code: 'EO_SESSION_REQUIRED', error: eoRes.error },
          { status: 401 }
        );
        expiredRes.cookies.set(EOFFICE_SESSION_COOKIE, '', { path: '/', maxAge: 0 });
        return expiredRes;
      }
      return NextResponse.json({ ok: false, error: eoRes.error }, { status: 502 });
    }

    // 3. CHỈ KHI E-Office xác nhận có vbId thật -> App mới ghi nhận bản ghi này vào danh sách
    const { item, storageMode } = await recordSyncedEofficeDocument({
      title: parsed.data.title,
      book_name: parsed.data.book_name,
      doc_type: parsed.data.doc_type_name,
      sign_date: parsed.data.sign_date,
      recipients_note: parsed.data.recipients_note,
      notes: parsed.data.notes,
      attachment_filename: uploadFile?.filename,
      attachment_mime: uploadFile?.mimeType,
      attachment_size: uploadFile?.buffer.length,
      created_by_name: user.ho_ten || verified.user.fullName || 'Cán bộ CECICS',
      created_by_email: user.email || verified.user.email || 'cecics@pnt.edu.vn',
      eo_doc_number: eoRes.data.soKyHieu,
      eo_response_id: eoRes.data.vbId,
      eo_detail_url: eoRes.data.detailUrl,
      eo_message: eoRes.data.rawMessage,
    });

    return NextResponse.json({ ok: true, item, storageMode }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/eoffice/push-direct] Lỗi đẩy trực tiếp lên E-Office:', err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Không thể kết nối tới E-Office PNT để lưu Nháp văn bản đi.',
      },
      { status: 502 }
    );
  }
}
