import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';

export const maxDuration = 60;

/**
 * Same-origin proxy chuyển tiếp từng đoạn ghi âm (<= 4.2 MB) tới cụm GPU nội viện Tầng 1
 * (https://pnt.badt.vn/medical_transcribe/transcribe — Qwen/Qwen3-ASR-1.7B, 0đ).
 *
 * Lý do bắt buộc đi qua same-origin proxy:
 * - Máy chủ pnt.badt.vn hiện trả về header CORS trùng lặp `Access-Control-Allow-Origin: *, *`
 *   (Nginx + FastAPI cùng thêm), khiến trình duyệt chặn tuyệt đối với lỗi `TypeError: Failed to fetch`.
 * - Khi lỗi 422/502 phát sinh từ lớp Apache phía sau, header CORS cũng bị mất.
 * - Proxy server-side không bị ràng buộc CORS trình duyệt, luôn ép `use_gemini = 'false'`
 *   (tuân thủ tuyệt đối AI Tầng 1 Local) và trả JSON sạch về giao diện `/thu-ky`.
 */
const UPSTREAM_PNT_ASR_URL =
  process.env.PNT_ASR_URL || 'https://pnt.badt.vn/medical_transcribe/transcribe';

const MAX_CHUNK_BYTES = Math.floor(4.2 * 1024 * 1024);
const UPSTREAM_TIMEOUT_MS = 50_000;

export async function POST(req: NextRequest) {
  const auth = await requireAuth({
    allowDemoFallback: true,
    unauthorizedMessage: 'Vui lòng đăng nhập để sử dụng tính năng nhận dạng giọng nói.',
  });
  if (!auth.ok) {
    return auth.response;
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Dữ liệu tải lên không đúng định dạng multipart/form-data.' },
      { status: 400 }
    );
  }

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string' || !('arrayBuffer' in fileEntry)) {
    return NextResponse.json(
      { ok: false, error: 'Thiếu tệp âm thanh (trường "file") cần nhận dạng.' },
      { status: 400 }
    );
  }

  const audioFile = fileEntry as File;
  if (audioFile.size <= 0) {
    return NextResponse.json(
      { ok: false, error: 'Tệp âm thanh rỗng (0 byte).' },
      { status: 400 }
    );
  }

  if (audioFile.size > MAX_CHUNK_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: `Đoạn ghi âm (${(audioFile.size / (1024 * 1024)).toFixed(1)} MB) vượt quá giới hạn 4.2 MB mỗi đoạn.`,
      },
      { status: 413 }
    );
  }

  const languageRaw = formData.get('language');
  const language =
    typeof languageRaw === 'string' && languageRaw.trim() ? languageRaw.trim() : 'vi';

  const upstreamForm = new FormData();
  const audioBuffer = await audioFile.arrayBuffer();
  const safeFileName = audioFile.name || 'chunk.mp3';
  const safeMime = audioFile.type || 'application/octet-stream';
  upstreamForm.append('file', new Blob([audioBuffer], { type: safeMime }), safeFileName);
  upstreamForm.append('language', language);
  // [P0-TIER1-ADVICE-REPORT-INVARIANT]: Bắt buộc 100% AI Tầng 1 Local, không gọi Cloud Gemini
  upstreamForm.append('use_gemini', 'false');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(UPSTREAM_PNT_ASR_URL, {
      method: 'POST',
      body: upstreamForm,
      signal: controller.signal,
    });

    const rawText = await upstreamRes.text();
    if (!upstreamRes.ok) {
      const statusOut = upstreamRes.status === 413 ? 413 : upstreamRes.status >= 500 ? 502 : upstreamRes.status;
      return NextResponse.json(
        {
          ok: false,
          error: `Cụm GPU nội viện Qwen3-ASR trả về HTTP ${upstreamRes.status}${rawText ? `: ${rawText.slice(0, 180)}` : ''}`,
        },
        { status: statusOut }
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: `Phản hồi từ cụm GPU nội viện không phải JSON hợp lệ: ${rawText.slice(0, 140)}`,
        },
        { status: 502 }
      );
    }

    const text = String(parsed.text || parsed.transcription || parsed.transcript || '').trim();
    const durationSeconds = Number(parsed.duration_seconds ?? parsed.duration ?? 0) || 0;
    const model = String(parsed.model || 'Qwen/Qwen3-ASR-1.7B');

    return NextResponse.json({
      ok: true,
      success: true,
      text,
      transcription: text,
      duration_seconds: durationSeconds,
      model,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      {
        ok: false,
        error: isAbort
          ? 'Cụm GPU nội viện Qwen3-ASR xử lý quá thời gian chờ (50 giây) cho đoạn ghi âm này.'
          : `Không thể kết nối tới cụm GPU nội viện Qwen3-ASR (${err instanceof Error ? err.message : 'lỗi mạng'}).`,
      },
      { status: isAbort ? 504 : 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
