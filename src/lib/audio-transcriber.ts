/**
 * audio-transcriber.ts
 * Chuyển đổi giọng nói thành văn bản (ASR) trực tiếp từ trình duyệt sang cụm GPU nội viện Tầng 1
 * (https://pnt.badt.vn/medical_transcribe/transcribe — Qwen/Qwen3-ASR-1.7B, 0đ, CORS enabled).
 *
 * Mục đích:
 * 1. Tránh lỗi HTTP 413 "Request Entity Too Large" của Vercel Serverless (giới hạn 4.5 MB/request)
 *    khi người dùng tải lên file ghi âm cuộc họp dung lượng lớn (ví dụ 30–100 MB .mp3/.wav).
 * 2. Tự động chia nhỏ tệp .mp3 (căn lề theo MP3 frame sync header) và .wav (tái tạo header RIFF/WAVE)
 *    thành từng đoạn ~6 MB để không ngốn RAM trình duyệt và không bị timeout trên server ASR.
 * 3. Tuân thủ nghiêm ngặt AI Tầng 1 Local (use_gemini = false, không gọi Cloud API).
 */

export const PNT_ASR_TRANSCRIBE_URL =
  process.env.NEXT_PUBLIC_PNT_ASR_URL || 'https://pnt.badt.vn/medical_transcribe/transcribe';

/** Kích thước mỗi đoạn audio khi chia nhỏ (6 MB ~ 5-7 phút MP3 128kbps) */
export const DEFAULT_AUDIO_CHUNK_BYTES = 6 * 1024 * 1024;

/** Ngưỡng an toàn gửi trực tiếp lên API Vercel Serverless (Vercel giới hạn cứng 4.5 MB) */
export const VERCEL_SAFE_PAYLOAD_BYTES = 4 * 1024 * 1024;

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'webm', 'flac']);

export interface AudioTranscribeProgress {
  fileName: string;
  chunkIndex: number; // 1-based
  totalChunks: number;
  percent: number;
  message: string;
}

export interface AudioTranscribeResult {
  fileName: string;
  size: number;
  transcript: string;
  chunksProcessed: number;
  totalChunks: number;
  failedChunks: number;
  durationSeconds: number;
  model: string;
}

export function isAudioFile(file: { name: string; type?: string }): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (AUDIO_EXTENSIONS.has(ext)) return true;
  if (file.type && file.type.toLowerCase().startsWith('audio/')) return true;
  return false;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Tìm vị trí bắt đầu của một MP3 frame hợp lệ trong mảng byte.
 * Kiểm tra sync word 11-bit (0xFF + 0xE0), loại trừ MPEG version reserved (01),
 * layer reserved (00), và bitrate index 0xF (bad).
 */
export function findMp3FrameSyncOffset(bytes: Uint8Array, startFrom = 0): number {
  const limit = bytes.length - 4;
  for (let i = Math.max(0, startFrom); i <= limit; i++) {
    if (bytes[i] !== 0xff) continue;
    const b1 = bytes[i + 1];
    if ((b1 & 0xe0) !== 0xe0) continue; // 11-bit sync
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const b2 = bytes[i + 2];
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleRateIdx = (b2 >> 2) & 0x03;
    if (versionBits === 0x01 || layerBits === 0x00 || bitrateIdx === 0x0f || sampleRateIdx === 0x03) {
      continue;
    }
    return i;
  }
  return -1;
}

/**
 * Chia tệp MP3 thành nhiều đoạn nhỏ (~chunkSize bytes) có căn lề theo MP3 frame sync,
 * sử dụng Blob.slice() để chỉ đọc một cửa sổ nhỏ 64 KB tại điểm cắt (không load toàn bộ file vào RAM).
 */
export async function sliceMp3IntoChunks(
  file: Blob,
  chunkSize = DEFAULT_AUDIO_CHUNK_BYTES
): Promise<Blob[]> {
  if (file.size <= chunkSize) {
    return [file];
  }

  const chunks: Blob[] = [];
  let offset = 0;
  const searchWindow = 64 * 1024; // 64 KB quanh điểm cắt

  while (offset < file.size) {
    const remaining = file.size - offset;
    if (remaining <= chunkSize * 1.15) {
      // Phần cuối đủ nhỏ -> gom luôn vào đoạn cuối để tránh đoạn dư vài chục KB
      chunks.push(file.slice(offset, file.size, 'audio/mpeg'));
      break;
    }

    const targetEnd = offset + chunkSize;
    const winStart = Math.max(offset + 1024, targetEnd - searchWindow / 2);
    const winEnd = Math.min(file.size, targetEnd + searchWindow / 2);
    let cutPoint = targetEnd;

    try {
      const windowBuf = await file.slice(winStart, winEnd).arrayBuffer();
      const syncRel = findMp3FrameSyncOffset(new Uint8Array(windowBuf), 0);
      if (syncRel >= 0) {
        cutPoint = winStart + syncRel;
      }
    } catch {
      cutPoint = targetEnd;
    }

    chunks.push(file.slice(offset, cutPoint, 'audio/mpeg'));
    offset = cutPoint;
  }

  return chunks;
}

/**
 * Chia tệp WAV PCM thành các đoạn nhỏ hơn chunkSize kèm header RIFF/WAVE chuẩn cho từng đoạn.
 * Nếu header không phải WAV chuẩn PCM thì trả về nguyên tệp.
 */
export async function sliceWavIntoChunks(
  file: Blob,
  chunkSize = DEFAULT_AUDIO_CHUNK_BYTES
): Promise<Blob[]> {
  if (file.size <= chunkSize) {
    return [file];
  }

  try {
    // Đọc 4 KB đầu để tìm fmt & data chunk
    const probeLen = Math.min(file.size, 4096);
    const probeBuf = await file.slice(0, probeLen).arrayBuffer();
    const view = new DataView(probeBuf);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...new Uint8Array(probeBuf, start, len));

    if (probeLen < 44 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') {
      return [file];
    }

    let pos = 12;
    let audioFormat = 1;
    let numChannels = 1;
    let sampleRate = 16000;
    let byteRate = 32000;
    let blockAlign = 2;
    let bitsPerSample = 16;
    let dataOffset = -1;
    let dataSize = 0;

    while (pos + 8 <= probeLen) {
      const id = ascii(pos, 4);
      const size = view.getUint32(pos + 4, true);
      if (id === 'fmt ' && pos + 24 <= probeLen) {
        audioFormat = view.getUint16(pos + 8, true);
        numChannels = view.getUint16(pos + 10, true);
        sampleRate = view.getUint32(pos + 12, true);
        byteRate = view.getUint32(pos + 16, true);
        blockAlign = Math.max(1, view.getUint16(pos + 20, true));
        bitsPerSample = view.getUint16(pos + 22, true);
      } else if (id === 'data') {
        dataOffset = pos + 8;
        dataSize = Math.min(size, file.size - dataOffset);
        break;
      }
      pos += 8 + size + (size % 2);
    }

    if (audioFormat !== 1 || dataOffset < 0 || dataSize <= 0) {
      return [file];
    }

    const payloadPerChunk = Math.max(blockAlign, Math.floor((chunkSize - 44) / blockAlign) * blockAlign);
    const chunks: Blob[] = [];
    let cursor = 0;

    while (cursor < dataSize) {
      const len = Math.min(payloadPerChunk, dataSize - cursor);
      const alignedLen = Math.floor(len / blockAlign) * blockAlign;
      if (alignedLen <= 0) break;

      const header = new ArrayBuffer(44);
      const hv = new DataView(header);
      const writeStr = (off: number, s: string) => {
        for (let i = 0; i < s.length; i++) hv.setUint8(off + i, s.charCodeAt(i));
      };
      writeStr(0, 'RIFF');
      hv.setUint32(4, 36 + alignedLen, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      hv.setUint32(16, 16, true);
      hv.setUint16(20, audioFormat, true);
      hv.setUint16(22, numChannels, true);
      hv.setUint32(24, sampleRate, true);
      hv.setUint32(28, byteRate, true);
      hv.setUint16(32, blockAlign, true);
      hv.setUint16(34, bitsPerSample, true);
      writeStr(36, 'data');
      hv.setUint32(40, alignedLen, true);

      const pcmSlice = file.slice(dataOffset + cursor, dataOffset + cursor + alignedLen);
      chunks.push(new Blob([header, pcmSlice], { type: 'audio/wav' }));
      cursor += alignedLen;
    }

    return chunks.length > 0 ? chunks : [file];
  } catch {
    return [file];
  }
}

async function transcribeSingleChunk(
  chunkBlob: Blob,
  chunkFileName: string,
  asrUrl: string,
  fetchImpl: typeof fetch
): Promise<{ text: string; duration: number; model: string }> {
  const form = new FormData();
  form.append('file', chunkBlob, chunkFileName);
  form.append('language', 'vi');
  form.append('use_gemini', 'false');

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetchImpl(asrUrl, {
        method: 'POST',
        body: form,
      });

      const raw = await res.text();
      if (!res.ok) {
        if (res.status === 413) {
          throw new Error('Đoạn ghi âm vượt quá giới hạn dung lượng của máy chủ ASR.');
        }
        throw new Error(`Máy chủ nhận dạng giọng nói trả về lỗi HTTP ${res.status}: ${raw.slice(0, 140)}`);
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`Phản hồi từ máy chủ ASR không phải JSON hợp lệ: ${raw.slice(0, 120)}`);
      }

      const text = String(parsed.text || parsed.transcription || parsed.transcript || '').trim();
      const duration = Number(parsed.duration_seconds ?? parsed.duration ?? 0) || 0;
      const model = String(parsed.model || 'Qwen/Qwen3-ASR-1.7B');
      return { text, duration, model };
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Không thể kết nối máy chủ nhận dạng giọng nói.');
}

/**
 * Chuyển đổi tệp ghi âm (.mp3, .wav, .m4a, ...) thành văn bản ngay trên trình duyệt
 * bằng cụm GPU nội viện Tầng 1 (Qwen3-ASR-1.7B) — hỗ trợ tự động cắt đoạn cho file lớn.
 */
export async function transcribeAudioFileInBrowser(
  file: File,
  options?: {
    asrUrl?: string;
    chunkSizeBytes?: number;
    onProgress?: (progress: AudioTranscribeProgress) => void;
    fetchImpl?: typeof fetch;
  }
): Promise<AudioTranscribeResult> {
  const asrUrl = options?.asrUrl || PNT_ASR_TRANSCRIBE_URL;
  const chunkSize = options?.chunkSizeBytes || DEFAULT_AUDIO_CHUNK_BYTES;
  const fetchImpl = options?.fetchImpl || fetch;

  const ext = file.name.split('.').pop()?.toLowerCase() || 'mp3';
  const baseName = file.name.replace(/\.[^.]+$/, '');

  let chunks: Blob[];
  if (ext === 'mp3' || file.type === 'audio/mpeg') {
    chunks = await sliceMp3IntoChunks(file, chunkSize);
  } else if (ext === 'wav' || file.type === 'audio/wav' || file.type === 'audio/x-wav') {
    chunks = await sliceWavIntoChunks(file, chunkSize);
  } else {
    chunks = [file];
  }

  const totalChunks = chunks.length;
  const transcriptParts: string[] = [];
  let chunksProcessed = 0;
  let failedChunks = 0;
  let totalDuration = 0;
  let modelUsed = 'Qwen/Qwen3-ASR-1.7B';
  let lastErrorMsg = '';

  for (let i = 0; i < totalChunks; i++) {
    const partNo = i + 1;
    const percent = Math.round(((i) / totalChunks) * 100);
    options?.onProgress?.({
      fileName: file.name,
      chunkIndex: partNo,
      totalChunks,
      percent,
      message:
        totalChunks > 1
          ? `Đang chuyển giọng nói thành văn bản (${file.name}): đoạn ${partNo}/${totalChunks} (${percent}%)...`
          : `Đang chuyển giọng nói thành văn bản (${file.name}) bằng AI nội viện Qwen3-ASR...`,
    });

    const chunkName = totalChunks > 1 ? `${baseName}_part${partNo}.${ext}` : file.name;
    try {
      const result = await transcribeSingleChunk(chunks[i], chunkName, asrUrl, fetchImpl);
      chunksProcessed++;
      totalDuration += result.duration;
      if (result.model) modelUsed = result.model;
      if (result.text) {
        transcriptParts.push(
          totalChunks > 1 ? `[Đoạn ${partNo}/${totalChunks}] ${result.text}` : result.text
        );
      }
    } catch (err) {
      failedChunks++;
      lastErrorMsg = err instanceof Error ? err.message : String(err);
    }
  }

  options?.onProgress?.({
    fileName: file.name,
    chunkIndex: totalChunks,
    totalChunks,
    percent: 100,
    message: `Đã nhận dạng xong tệp ${file.name} (${chunksProcessed}/${totalChunks} đoạn).`,
  });

  if (chunksProcessed === 0) {
    throw new Error(
      `Không thể nhận dạng giọng nói tệp "${file.name}" qua cụm AI nội viện (${lastErrorMsg || 'lỗi kết nối'}). Vui lòng kiểm tra kết nối mạng hoặc thử lại.`
    );
  }

  return {
    fileName: file.name,
    size: file.size,
    transcript: transcriptParts.join('\n\n'),
    chunksProcessed,
    totalChunks,
    failedChunks,
    durationSeconds: totalDuration,
    model: modelUsed,
  };
}

/**
 * Đọc phản hồi HTTP an toàn, tránh lỗi `Unexpected token 'R', "Request En"... is not valid JSON`
 * khi Vercel hoặc reverse proxy trả về text/plain (ví dụ HTTP 413 Request Entity Too Large, 502, 504).
 */
export async function parseApiResponseSafely<T = Record<string, unknown>>(
  res: Response
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const rawText = await res.text();
  let parsed: T | undefined;
  try {
    parsed = rawText ? (JSON.parse(rawText) as T) : undefined;
  } catch {
    parsed = undefined;
  }

  if (res.status === 413 || /request entity too large|payload too large/i.test(rawText)) {
    return {
      ok: false,
      status: 413,
      error:
        'Dung lượng dữ liệu gửi lên vượt quá giới hạn máy chủ (4.5 MB). Tệp ghi âm nên ở định dạng .mp3/.wav để hệ thống tự động tách đoạn nhận dạng trước khi tạo biên bản.',
    };
  }

  if (!res.ok) {
    const serverErr =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error?: unknown }).error || '')
        : '';
    return {
      ok: false,
      status: res.status,
      data: parsed,
      error: serverErr || `Máy chủ trả về lỗi HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 160)}` : ''}`,
    };
  }

  if (!parsed) {
    return {
      ok: false,
      status: res.status,
      error: 'Phản hồi từ máy chủ không đúng định dạng JSON.',
    };
  }

  return { ok: true, status: res.status, data: parsed };
}
