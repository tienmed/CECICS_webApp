import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mockRequireAuth = vi.fn();

vi.mock('@/lib/auth', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

import { POST } from '../src/app/api/meeting-minutes/transcribe/route';

describe('POST /api/meeting-minutes/transcribe', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockRequireAuth.mockReset();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: {
        user_id: 'U-TEST',
        ho_ten: 'Phạm Nguyễn Tường Vân',
        email: 'vanpnt@pnt.edu.vn',
        vai_tro: 'Hành chính / Thư ký',
      },
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('trả về 401 khi người dùng chưa đăng nhập', async () => {
    mockRequireAuth.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ ok: false, error: 'Vui lòng đăng nhập.' }, { status: 401 }),
    });

    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }), 'test.mp3');
    const req = new NextRequest('http://localhost/api/meeting-minutes/transcribe', {
      method: 'POST',
      body: fd,
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('từ chối đoạn ghi âm vượt quá 4.2 MB bằng HTTP 413', async () => {
    const huge = new Uint8Array(Math.floor(4.3 * 1024 * 1024));
    const fd = new FormData();
    fd.append('file', new Blob([huge], { type: 'audio/mpeg' }), 'huge.mp3');
    const req = new NextRequest('http://localhost/api/meeting-minutes/transcribe', {
      method: 'POST',
      body: fd,
    });

    const res = await POST(req);
    const body = await res.json();
    expect(res.status).toBe(413);
    expect(body.ok).toBe(false);
    expect(body.error).toContain('4.2 MB');
  });

  it('chuyển tiếp sang cụm GPU nội viện với use_gemini=false và trả JSON sạch', async () => {
    let capturedUseGemini = '';
    let capturedLanguage = '';
    let capturedUrl = '';

    global.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      const sentForm = init?.body as FormData;
      capturedUseGemini = String(sentForm.get('use_gemini'));
      capturedLanguage = String(sentForm.get('language'));
      return new Response(
        JSON.stringify({
          success: true,
          transcription: 'Nội dung họp giao ban tuần CECICS.',
          text: 'Nội dung họp giao ban tuần CECICS.',
          duration_seconds: 42.5,
          model: 'Qwen/Qwen3-ASR-1.7B',
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*, *',
          },
        }
      );
    }) as unknown as typeof fetch;

    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x00])], { type: 'audio/mpeg' }), 'part1.mp3');
    fd.append('language', 'vi');
    fd.append('use_gemini', 'true'); // Thử gửi true từ client -> server vẫn phải ép về false

    const req = new NextRequest('http://localhost/api/meeting-minutes/transcribe', {
      method: 'POST',
      body: fd,
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(capturedUrl).toContain('pnt.badt.vn/medical_transcribe/transcribe');
    expect(capturedUseGemini).toBe('false');
    expect(capturedLanguage).toBe('vi');
    expect(body.ok).toBe(true);
    expect(body.text).toBe('Nội dung họp giao ban tuần CECICS.');
    expect(body.duration_seconds).toBe(42.5);
    expect(body.model).toBe('Qwen/Qwen3-ASR-1.7B');
  });

  it('chuyển lỗi upstream 500/HTML thành JSON 502 dễ hiểu', async () => {
    global.fetch = vi.fn(async () => {
      return new Response('<html>502 Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mpeg' }), 'part1.mp3');
    const req = new NextRequest('http://localhost/api/meeting-minutes/transcribe', {
      method: 'POST',
      body: fd,
    });

    const res = await POST(req);
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.ok).toBe(false);
    expect(body.error).toContain('HTTP 502');
  });
});
