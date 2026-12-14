import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_ASR_PROXY_URL,
  DEFAULT_AUDIO_CHUNK_BYTES,
  PNT_ASR_TRANSCRIBE_URL,
  VERCEL_SAFE_PAYLOAD_BYTES,
  isAudioFile,
  formatFileSize,
  findMp3FrameSyncOffset,
  sliceMp3IntoChunks,
  sliceWavIntoChunks,
  encodeMonoFloat32ToWavChunks,
  transcribeAudioFileInBrowser,
  parseApiResponseSafely,
} from '../src/lib/audio-transcriber';

function createFakeMp3Bytes(totalBytes: number, frameEvery = 417): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(totalBytes));
  // Điền byte giả định khác 0xFF
  buf.fill(0x22);
  // Chèn MP3 frame sync hợp lệ (MPEG1 Layer III 128kbps 44.1kHz: FF FB 90 00)
  for (let i = 0; i + 4 < totalBytes; i += frameEvery) {
    buf[i] = 0xff;
    buf[i + 1] = 0xfb;
    buf[i + 2] = 0x90;
    buf[i + 3] = 0x00;
  }
  return buf;
}

function createFakeWavBlob(pcmBytes: number): Blob {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const write = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  write(0, 'RIFF');
  v.setUint32(4, 36 + pcmBytes, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true); // blockAlign
  v.setUint16(34, 16, true);
  write(36, 'data');
  v.setUint32(40, pcmBytes, true);
  const pcm = new Uint8Array(pcmBytes);
  return new Blob([header, pcm], { type: 'audio/wav' });
}

describe('audio-transcriber', () => {
  it('nhận diện chính xác tệp âm thanh và định dạng dung lượng MB/KB', () => {
    expect(isAudioFile({ name: 'HOP GIAO BAN 8.12.2026.mp3', type: 'audio/mpeg' })).toBe(true);
    expect(isAudioFile({ name: 'ghiam.M4A' })).toBe(true);
    expect(isAudioFile({ name: 'bien_ban.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })).toBe(false);

    expect(formatFileSize(67704 * 1024)).toBe('66.1 MB');
    expect(formatFileSize(512 * 1024)).toBe('512 KB');
  });

  it('tìm đúng điểm đồng bộ MP3 frame sync và chia nhỏ không mất dữ liệu', async () => {
    const bytes = createFakeMp3Bytes(300 * 1024, 1024);
    expect(findMp3FrameSyncOffset(bytes, 10)).toBe(1024);

    const blob = new Blob([bytes], { type: 'audio/mpeg' });
    const chunks = await sliceMp3IntoChunks(blob, 100 * 1024);
    expect(chunks.length).toBeGreaterThanOrEqual(2);

    const totalSize = chunks.reduce((s, c) => s + c.size, 0);
    expect(totalSize).toBe(blob.size);

    // Đoạn thứ 2 trở đi phải bắt đầu bằng sync header 0xFF 0xFB
    const secondBuf = new Uint8Array(await chunks[1].arrayBuffer());
    expect(secondBuf[0]).toBe(0xff);
    expect(secondBuf[1] & 0xe0).toBe(0xe0);
  });

  it('chia tệp WAV PCM thành nhiều đoạn kèm header RIFF/WAVE hợp lệ', async () => {
    const wav = createFakeWavBlob(240 * 1024);
    const chunks = await sliceWavIntoChunks(wav, 100 * 1024);
    expect(chunks.length).toBe(3);

    for (const c of chunks) {
      const buf = await c.arrayBuffer();
      const head = String.fromCharCode(...new Uint8Array(buf, 0, 4));
      const wave = String.fromCharCode(...new Uint8Array(buf, 8, 4));
      const v = new DataView(buf);
      expect(head).toBe('RIFF');
      expect(wave).toBe('WAVE');
      expect(v.getUint32(40, true)).toBe(buf.byteLength - 44);
    }
  });

  it('bóc băng tệp MP3 lớn nhiều đoạn qua Qwen3-ASR với use_gemini=false và báo tiến độ', async () => {
    const bytes = createFakeMp3Bytes(260 * 1024, 1024);
    const file = new File([bytes], 'HOP GIAO BAN 8.12.2026.mp3', { type: 'audio/mpeg' });
    const progressEvents: number[] = [];
    const seenUseGemini: string[] = [];

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const fd = init?.body as FormData;
      seenUseGemini.push(String(fd.get('use_gemini')));
      const idx = seenUseGemini.length;
      return new Response(
        JSON.stringify({
          success: true,
          text: `Nội dung đoạn ${idx} về lịch giao ban tuần CECICS.`,
          duration_seconds: 120,
          model: 'Qwen/Qwen3-ASR-1.7B',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const result = await transcribeAudioFileInBrowser(file, {
      chunkSizeBytes: 100 * 1024,
      fetchImpl: mockFetch,
      onProgress: (p) => progressEvents.push(p.percent),
    });

    expect(result.chunksProcessed).toBeGreaterThanOrEqual(2);
    expect(result.failedChunks).toBe(0);
    expect(result.transcript).toContain('Nội dung đoạn 1');
    expect(result.transcript).toContain('Nội dung đoạn 2');
    expect(seenUseGemini.every((v) => v === 'false')).toBe(true);
    expect(progressEvents[progressEvents.length - 1]).toBe(100);
  });

  it('parseApiResponseSafely xử lý mượt lỗi 413 Request Entity Too Large không văng lỗi JSON', async () => {
    const res413 = new Response('Request Entity Too Large', {
      status: 413,
      headers: { 'Content-Type': 'text/plain' },
    });
    const parsed = await parseApiResponseSafely(res413);
    expect(parsed.ok).toBe(false);
    expect(parsed.status).toBe(413);
    expect(parsed.error).toContain('4.5 MB');
    expect(parsed.error).not.toContain('Unexpected token');
  });

  it('mặc định đi qua same-origin proxy và kích thước đoạn 3 MB an toàn dưới ngưỡng Vercel', () => {
    expect(DEFAULT_ASR_PROXY_URL).toBe('/api/meeting-minutes/transcribe');
    expect(PNT_ASR_TRANSCRIBE_URL).toBe('/api/meeting-minutes/transcribe');
    expect(DEFAULT_AUDIO_CHUNK_BYTES).toBe(3 * 1024 * 1024);
    expect(DEFAULT_AUDIO_CHUNK_BYTES).toBeLessThan(VERCEL_SAFE_PAYLOAD_BYTES);
  });

  it('xử lý song song 2 luồng vẫn giữ đúng thứ tự đoạn khi đoạn sau hoàn thành trước', async () => {
    const bytes = createFakeMp3Bytes(320 * 1024, 1024);
    const file = new File([bytes], 'HOP_GIAO_BAN.mp3', { type: 'audio/mpeg' });
    const seenUrls: string[] = [];

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrls.push(String(url));
      const fd = init?.body as FormData;
      const uploaded = fd.get('file') as File;
      const partMatch = uploaded.name.match(/_part(\d+)\./);
      const partNo = partMatch ? Number(partMatch[1]) : 1;
      // Đoạn 1 chậm hơn đoạn 2 để kiểm tra thứ tự ghép kết quả
      await new Promise((r) => setTimeout(r, partNo === 1 ? 60 : 10));
      return new Response(
        JSON.stringify({
          ok: true,
          text: `Đoạn số ${partNo}`,
          duration_seconds: 60,
          model: 'Qwen/Qwen3-ASR-1.7B',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const result = await transcribeAudioFileInBrowser(file, {
      chunkSizeBytes: 100 * 1024,
      concurrency: 2,
      fetchImpl: mockFetch,
    });

    expect(seenUrls.every((u) => u === '/api/meeting-minutes/transcribe')).toBe(true);
    expect(result.totalChunks).toBeGreaterThanOrEqual(3);
    expect(result.chunksProcessed).toBe(result.totalChunks);
    expect(result.failedChunks).toBe(0);
    const idx1 = result.transcript.indexOf(`[Đoạn 1/${result.totalChunks}] Đoạn số 1`);
    const idx2 = result.transcript.indexOf(`[Đoạn 2/${result.totalChunks}] Đoạn số 2`);
    const idx3 = result.transcript.indexOf(`[Đoạn 3/${result.totalChunks}] Đoạn số 3`);
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx2).toBeGreaterThan(idx1);
    expect(idx3).toBeGreaterThan(idx2);
  });

  it('bảo toàn các đoạn nhận dạng thành công khi có 1 đoạn lỗi (partial failure)', async () => {
    const bytes = createFakeMp3Bytes(320 * 1024, 1024);
    const file = new File([bytes], 'HOP_PARTIAL.mp3', { type: 'audio/mpeg' });

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const fd = init?.body as FormData;
      const uploaded = fd.get('file') as File;
      const partMatch = uploaded.name.match(/_part(\d+)\./);
      const partNo = partMatch ? Number(partMatch[1]) : 1;
      if (partNo === 2) {
        return new Response(JSON.stringify({ ok: false, error: 'Đoạn 2 không hợp lệ' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ ok: true, text: `Nội dung đoạn ${partNo}`, duration_seconds: 50 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const result = await transcribeAudioFileInBrowser(file, {
      chunkSizeBytes: 100 * 1024,
      concurrency: 2,
      fetchImpl: mockFetch,
    });

    expect(result.totalChunks).toBeGreaterThanOrEqual(3);
    expect(result.chunksProcessed).toBe(result.totalChunks - 1);
    expect(result.failedChunks).toBe(1);
    expect(result.failedChunkIndices).toEqual([2]);
    expect(result.transcript).toContain('Nội dung đoạn 1');
    expect(result.transcript).toContain('Nội dung đoạn 3');
    expect(result.warnings.length).toBe(1);
  });

  it('encodeMonoFloat32ToWavChunks đóng gói PCM 16-bit thành nhiều đoạn WAV chuẩn RIFF/WAVE', async () => {
    const samples = new Float32Array(16000 * 3); // 3 giây 16kHz -> 96000 bytes PCM
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 16000) * 0.5;
    }
    const chunks = encodeMonoFloat32ToWavChunks(samples, 16000, 40000);
    expect(chunks.length).toBe(3);

    for (const c of chunks) {
      expect(c.size).toBeLessThanOrEqual(40000);
      const buf = await c.arrayBuffer();
      const head = String.fromCharCode(...new Uint8Array(buf, 0, 4));
      const wave = String.fromCharCode(...new Uint8Array(buf, 8, 4));
      const view = new DataView(buf);
      expect(head).toBe('RIFF');
      expect(wave).toBe('WAVE');
      expect(view.getUint32(24, true)).toBe(16000);
      expect(view.getUint16(22, true)).toBe(1);
      expect(view.getUint32(40, true)).toBe(buf.byteLength - 44);
    }
  });
});
