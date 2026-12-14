/**
 * audio-transcriber.ts
 * Chuyển đổi giọng nói thành văn bản (ASR) từ trình duyệt thông qua API proxy cùng nguồn
 * (`/api/meeting-minutes/transcribe`) chuyển tiếp sang cụm GPU nội viện Tầng 1
 * (`https://pnt.badt.vn/medical_transcribe/transcribe` — Qwen/Qwen3-ASR-1.7B, 0đ).
 *
 * Mục đích:
 * 1. Tránh 100% lỗi CORS trình duyệt (`Access-Control-Allow-Origin: *, *` từ máy chủ nội viện)
 *    bằng cách đi qua same-origin proxy `/api/meeting-minutes/transcribe`.
 * 2. Tự động chia nhỏ tệp .mp3 (căn lề theo MP3 frame sync header), .wav (tái tạo header RIFF/WAVE)
 *    và giải mã các định dạng điện thoại (.m4a, .ogg, .webm, .aac, .flac > 3 MB) bằng Web Audio API
 *    thành các đoạn WAV 16kHz mono ~3 MB để luôn nằm gọn dưới giới hạn 4.5 MB của Vercel Serverless.
 * 3. Xử lý song song nhẹ (mặc định 2 luồng) giữ nguyên thứ tự đoạn, tự retry khi gặp lỗi tạm thời
 *    và bảo toàn các đoạn đã nhận dạng thành công nếu một vài đoạn bị lỗi.
 * 4. Tuân thủ nghiêm ngặt AI Tầng 1 Local (use_gemini = false, không gọi Cloud API).
 */

export const DEFAULT_ASR_PROXY_URL = '/api/meeting-minutes/transcribe';

export const PNT_ASR_TRANSCRIBE_URL =
  process.env.NEXT_PUBLIC_PNT_ASR_URL || DEFAULT_ASR_PROXY_URL;

/** Kích thước mỗi đoạn audio khi chia nhỏ (3 MB — luôn an toàn dưới giới hạn 4.5 MB của Vercel Serverless) */
export const DEFAULT_AUDIO_CHUNK_BYTES = 3 * 1024 * 1024;

/** Số luồng bóc băng song song mặc định (vừa nhanh gấp đôi, vừa không gây quá tải cụm GPU nội viện) */
export const DEFAULT_TRANSCRIBE_CONCURRENCY = 2;

/** Ngưỡng an toàn gửi trực tiếp lên API Vercel Serverless (Vercel giới hạn cứng 4.5 MB) */
export const VERCEL_SAFE_PAYLOAD_BYTES = 4 * 1024 * 1024;

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'webm', 'flac']);

export interface AudioTranscribeProgress {
  fileName: string;
  chunkIndex: number; // 1-based (số đoạn đã hoàn tất hoặc đang xử lý)
  totalChunks: number;
  percent: number;
  message: string;
  failedChunks?: number;
}

export interface AudioTranscribeResult {
  fileName: string;
  size: number;
  transcript: string;
  chunksProcessed: number;
  totalChunks: number;
  failedChunks: number;
  failedChunkIndices: number[]; // 1-based indices của các đoạn lỗi
  durationSeconds: number;
  model: string;
  warnings: string[];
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
 * Tạo WAV header 44 byte chuẩn PCM cho dữ liệu âm thanh.
 */
function buildWavHeader(
  dataByteLength: number,
  sampleRate: number,
  numChannels: number,
  bitsPerSample: number
): ArrayBuffer {
  const blockAlign = Math.max(1, (numChannels * bitsPerSample) / 8);
  const byteRate = sampleRate * blockAlign;
  const header = new ArrayBuffer(44);
  const hv = new DataView(header);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) hv.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  hv.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  hv.setUint32(16, 16, true);
  hv.setUint16(20, 1, true); // PCM
  hv.setUint16(22, numChannels, true);
  hv.setUint32(24, sampleRate, true);
  hv.setUint32(28, byteRate, true);
  hv.setUint16(32, blockAlign, true);
  hv.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  hv.setUint32(40, dataByteLength, true);
  return header;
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

      const header = buildWavHeader(alignedLen, sampleRate, numChannels, bitsPerSample);
      const pcmSlice = file.slice(dataOffset + cursor, dataOffset + cursor + alignedLen);
      chunks.push(new Blob([header, pcmSlice], { type: 'audio/wav' }));
      cursor += alignedLen;
    }

    return chunks.length > 0 ? chunks : [file];
  } catch {
    return [file];
  }
}

/**
 * Đóng gói mảng Float32Array mono thành các đoạn WAV PCM 16-bit (mặc định 16 kHz)
 * có dung lượng <= chunkSize bytes mỗi đoạn.
 */
export function encodeMonoFloat32ToWavChunks(
  samples: Float32Array,
  sampleRate: number,
  chunkSize = DEFAULT_AUDIO_CHUNK_BYTES
): Blob[] {
  const bytesPerSample = 2; // 16-bit PCM
  const maxSamplesPerChunk = Math.max(1, Math.floor((chunkSize - 44) / bytesPerSample));
  const chunks: Blob[] = [];

  for (let offset = 0; offset < samples.length; offset += maxSamplesPerChunk) {
    const end = Math.min(samples.length, offset + maxSamplesPerChunk);
    const count = end - offset;
    const pcmBuffer = new ArrayBuffer(count * bytesPerSample);
    const pcmView = new DataView(pcmBuffer);

    for (let i = 0; i < count; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[offset + i]));
      pcmView.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    }

    const header = buildWavHeader(count * bytesPerSample, sampleRate, 1, 16);
    chunks.push(new Blob([header, pcmBuffer], { type: 'audio/wav' }));
  }

  return chunks;
}

/**
 * Downsample AudioBuffer về 16 kHz mono rồi cắt thành từng đoạn WAV 16-bit <= chunkSize.
 * Dùng cho các định dạng ghi âm điện thoại (.m4a, .ogg, .webm, .aac, .flac) vượt quá ngưỡng 3 MB.
 */
export async function transcodeAudioBlobToWavChunks(
  file: Blob,
  chunkSize = DEFAULT_AUDIO_CHUNK_BYTES,
  targetSampleRate = 16000
): Promise<Blob[]> {
  const globalObj = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtxCtor = globalObj.AudioContext || globalObj.webkitAudioContext;
  if (!AudioCtxCtor) {
    throw new Error(
      'Trình duyệt không hỗ trợ giải mã định dạng ghi âm này. Vui lòng chuyển tệp sang .mp3 hoặc .wav trước khi tải lên.'
    );
  }

  const audioCtx = new AudioCtxCtor();
  try {
    const rawBuf = await file.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(rawBuf.slice(0));
    const numChannels = decoded.numberOfChannels;
    const srcLength = decoded.length;
    const srcRate = decoded.sampleRate;

    // Gộp nhiều kênh thành mono
    const mono = new Float32Array(srcLength);
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < srcLength; i++) {
        mono[i] += chData[i] / numChannels;
      }
    }

    // Downsample tuyến tính về 16 kHz để tối ưu dung lượng (~1.9 MB/phút) và chuẩn đầu vào Qwen3-ASR
    let finalSamples = mono;
    let finalRate = srcRate;
    if (srcRate > targetSampleRate) {
      const ratio = srcRate / targetSampleRate;
      const outLen = Math.max(1, Math.floor(srcLength / ratio));
      const resampled = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const srcIdx = i * ratio;
        const idx0 = Math.floor(srcIdx);
        const idx1 = Math.min(srcLength - 1, idx0 + 1);
        const frac = srcIdx - idx0;
        resampled[i] = mono[idx0] * (1 - frac) + mono[idx1] * frac;
      }
      finalSamples = resampled;
      finalRate = targetSampleRate;
    }

    return encodeMonoFloat32ToWavChunks(finalSamples, finalRate, chunkSize);
  } finally {
    try {
      await audioCtx.close();
    } catch {
      // Bỏ qua lỗi đóng AudioContext
    }
  }
}

class NonRetryableAsrError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableAsrError';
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
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        const serverErr =
          parsed && typeof parsed.error === 'string' && parsed.error.trim()
            ? parsed.error.trim()
            : '';
        if (res.status === 413 || /request entity too large|payload too large/i.test(raw)) {
          throw new NonRetryableAsrError(
            serverErr || 'Đoạn ghi âm vượt quá giới hạn dung lượng (4.5 MB) của máy chủ.'
          );
        }
        if (res.status === 401 || res.status === 403) {
          throw new NonRetryableAsrError(
            serverErr || 'Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang và đăng nhập lại.'
          );
        }
        if (res.status === 400 || res.status === 422) {
          throw new NonRetryableAsrError(
            serverErr || `Định dạng đoạn ghi âm không hợp lệ (HTTP ${res.status}).`
          );
        }
        throw new Error(
          serverErr || `Máy chủ nhận dạng giọng nói trả về lỗi HTTP ${res.status}: ${raw.slice(0, 140)}`
        );
      }

      if (!parsed) {
        throw new Error(`Phản hồi từ máy chủ ASR không phải JSON hợp lệ: ${raw.slice(0, 120)}`);
      }

      const text = String(parsed.text || parsed.transcription || parsed.transcript || '').trim();
      const duration = Number(parsed.duration_seconds ?? parsed.duration ?? 0) || 0;
      const model = String(parsed.model || 'Qwen/Qwen3-ASR-1.7B');
      return { text, duration, model };
    } catch (err) {
      lastErr = err;
      if (err instanceof NonRetryableAsrError || attempt >= 2) {
        break;
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Không thể kết nối máy chủ nhận dạng giọng nói.');
}

/**
 * Chuyển đổi tệp ghi âm (.mp3, .wav, .m4a, .ogg, ...) thành văn bản thông qua API proxy cùng nguồn
 * (`/api/meeting-minutes/transcribe` -> cụm GPU nội viện Tầng 1 Qwen3-ASR-1.7B).
 * Hỗ trợ tự động cắt đoạn 3 MB, giải mã .m4a/.ogg bằng Web Audio API và chạy song song 2 luồng.
 */
export async function transcribeAudioFileInBrowser(
  file: File,
  options?: {
    asrUrl?: string;
    chunkSizeBytes?: number;
    concurrency?: number;
    onProgress?: (progress: AudioTranscribeProgress) => void;
    fetchImpl?: typeof fetch;
  }
): Promise<AudioTranscribeResult> {
  const asrUrl = options?.asrUrl || PNT_ASR_TRANSCRIBE_URL;
  const chunkSize = options?.chunkSizeBytes || DEFAULT_AUDIO_CHUNK_BYTES;
  const concurrency = Math.max(1, Math.min(4, options?.concurrency ?? DEFAULT_TRANSCRIBE_CONCURRENCY));
  const fetchImpl = options?.fetchImpl || fetch;

  const rawExt = file.name.split('.').pop()?.toLowerCase() || 'mp3';
  const baseName = file.name.replace(/\.[^.]+$/, '');
  let chunkExt = rawExt;
  let chunks: Blob[];

  if (rawExt === 'mp3' || file.type === 'audio/mpeg') {
    chunks = await sliceMp3IntoChunks(file, chunkSize);
    chunkExt = 'mp3';
  } else if (rawExt === 'wav' || file.type === 'audio/wav' || file.type === 'audio/x-wav') {
    chunks = await sliceWavIntoChunks(file, chunkSize);
    if (chunks.length === 1 && chunks[0].size > chunkSize) {
      options?.onProgress?.({
        fileName: file.name,
        chunkIndex: 0,
        totalChunks: 1,
        percent: 5,
        message: `Đang chuẩn hóa & chia nhỏ tệp WAV ${file.name} (${formatFileSize(file.size)}) sang 16kHz mono...`,
      });
      chunks = await transcodeAudioBlobToWavChunks(file, chunkSize);
    }
    chunkExt = 'wav';
  } else if (file.size > chunkSize) {
    options?.onProgress?.({
      fileName: file.name,
      chunkIndex: 0,
      totalChunks: 1,
      percent: 5,
      message: `Đang giải mã & chia nhỏ tệp ${file.name} (${formatFileSize(file.size)}) sang chuẩn WAV 16kHz...`,
    });
    chunks = await transcodeAudioBlobToWavChunks(file, chunkSize);
    chunkExt = 'wav';
  } else {
    chunks = [file];
  }

  const totalChunks = chunks.length;
  const orderedTexts: Array<string | null> = new Array(totalChunks).fill(null);
  const failedChunkIndices: number[] = [];
  const warnings: string[] = [];
  let chunksProcessed = 0;
  let failedChunks = 0;
  let completedChunks = 0;
  let totalDuration = 0;
  let modelUsed = 'Qwen/Qwen3-ASR-1.7B';
  let lastErrorMsg = '';
  let nextIndex = 0;

  options?.onProgress?.({
    fileName: file.name,
    chunkIndex: 1,
    totalChunks,
    percent: totalChunks > 1 ? 5 : 10,
    message:
      totalChunks > 1
        ? `Đang chuyển giọng nói thành văn bản (${file.name}): đã tách ${totalChunks} đoạn (~${formatFileSize(chunkSize)}/đoạn)...`
        : `Đang chuyển giọng nói thành văn bản (${file.name}) bằng AI nội viện Qwen3-ASR...`,
    failedChunks: 0,
  });

  const workerCount = Math.min(concurrency, totalChunks);

  const runWorker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= totalChunks) break;

      const partNo = idx + 1;
      const chunkName = totalChunks > 1 ? `${baseName}_part${partNo}.${chunkExt}` : file.name;

      try {
        const result = await transcribeSingleChunk(chunks[idx], chunkName, asrUrl, fetchImpl);
        chunksProcessed++;
        totalDuration += result.duration;
        if (result.model) modelUsed = result.model;
        if (result.text) {
          orderedTexts[idx] =
            totalChunks > 1 ? `[Đoạn ${partNo}/${totalChunks}] ${result.text}` : result.text;
        }
      } catch (err) {
        failedChunks++;
        failedChunkIndices.push(partNo);
        const msg = err instanceof Error ? err.message : String(err);
        lastErrorMsg = msg;
        warnings.push(`Đoạn ${partNo}/${totalChunks}: ${msg}`);
      } finally {
        completedChunks++;
        const percent = Math.round((completedChunks / totalChunks) * 100);
        options?.onProgress?.({
          fileName: file.name,
          chunkIndex: completedChunks,
          totalChunks,
          percent,
          message:
            totalChunks > 1
              ? `Đang nhận dạng giọng nói (${file.name}): xong ${completedChunks}/${totalChunks} đoạn (${percent}%)${failedChunks > 0 ? ` · ${failedChunks} đoạn lỗi` : ''}...`
              : `Đang chuyển giọng nói thành văn bản (${file.name}) bằng AI nội viện Qwen3-ASR...`,
          failedChunks,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  failedChunkIndices.sort((a, b) => a - b);

  options?.onProgress?.({
    fileName: file.name,
    chunkIndex: totalChunks,
    totalChunks,
    percent: 100,
    message: `Đã nhận dạng xong tệp ${file.name} (${chunksProcessed}/${totalChunks} đoạn).`,
    failedChunks,
  });

  if (chunksProcessed === 0) {
    throw new Error(
      `Không thể nhận dạng giọng nói tệp "${file.name}" qua cụm AI nội viện (${lastErrorMsg || 'lỗi kết nối'}). Vui lòng kiểm tra kết nối mạng hoặc thử lại.`
    );
  }

  const transcriptParts = orderedTexts.filter((t): t is string => Boolean(t));

  return {
    fileName: file.name,
    size: file.size,
    transcript: transcriptParts.join('\n\n'),
    chunksProcessed,
    totalChunks,
    failedChunks,
    failedChunkIndices,
    durationSeconds: totalDuration,
    model: modelUsed,
    warnings,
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

  if (parsed === undefined) {
    return {
      ok: false,
      status: res.status,
      error: 'Máy chủ trả về phản hồi không đúng định dạng JSON.',
    };
  }

  return { ok: true, status: res.status, data: parsed };
}
