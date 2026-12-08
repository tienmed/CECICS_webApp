import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { mergeAndSaveEofficeProposals } from '@/lib/eoffice-storage';
import type { EofficeProposalThread } from '@/core/eoffice-types';

const pdfSummarySchema = z.object({
  filename: z.string().min(1),
  section: z.string(),
  uploaded_by: z.string().optional(),
  page_count: z.number().int().nonnegative().optional(),
  summary: z.string(),
  summary_source: z.string().optional(),
});

const timelineEventSchema = z.object({
  event_id: z.string().min(1),
  timestamp_iso: z.string().min(1),
  timestamp_vn: z.string().min(1),
  actor_name: z.string().min(1),
  actor_is_cecics: z.boolean(),
  recipients: z.string().optional(),
  action_label: z.string().optional(),
  content: z.string(),
  detail_url: z.string().optional(),
  pdfs: z.array(pdfSummarySchema).optional(),
});

const proposalThreadSchema = z.object({
  proposal_id: z.string().min(1),
  thread_key: z.string().min(1),
  subject: z.string().min(1),
  doc_number: z.string().default(''),
  initiator_name: z.string().min(1),
  initiator_email: z.string().default(''),
  tags: z.array(z.string()).default([]),
  status: z.enum(['Đang theo dõi', 'Đã hoàn tất']).default('Đang theo dõi'),
  detail_url: z.string().default(''),
  created_at: z.string().min(1),
  last_event_at: z.string().min(1),
  events: z.array(timelineEventSchema).default([]),
  updated_at: z.string().min(1),
});

const ingestBodySchema = z.object({
  proposals: z.array(proposalThreadSchema),
});

function verifyBearerToken(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided) return false;

  const providedBuf = Buffer.from(provided, 'utf-8');
  const expectedBuf = Buffer.from(expectedSecret, 'utf-8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export async function POST(req: Request) {
  const secret = (process.env.EOFFICE_INGEST_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'Server chưa cấu hình biến môi trường EOFFICE_INGEST_SECRET' },
      { status: 503 }
    );
  }

  if (!verifyBearerToken(req.headers.get('authorization'), secret)) {
    return NextResponse.json(
      { ok: false, error: 'Token xác thực không hợp lệ' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = ingestBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message || 'Payload proposals không đúng định dạng',
      },
      { status: 400 }
    );
  }

  try {
    const result = await mergeAndSaveEofficeProposals(
      parsed.data.proposals as EofficeProposalThread[]
    );
    return NextResponse.json({
      ok: true,
      total: result.total,
      insertedOrUpdated: result.insertedOrUpdated,
      storageMode: result.storageMode,
    });
  } catch (err) {
    console.error('[POST /api/eoffice/ingest] Lỗi lưu phiếu E-Office:', err);
    const msg = err instanceof Error ? err.message : 'Không thể lưu phiếu E-Office';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
