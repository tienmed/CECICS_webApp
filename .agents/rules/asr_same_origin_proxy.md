# PNT Local ASR Same-Origin Proxy Invariant (`[P0-PNT-ASR-SAME-ORIGIN-PROXY]`)

- **Nguyên nhân gốc rễ đã xác minh**: Máy chủ cụm GPU nội viện `https://pnt.badt.vn/medical_transcribe/transcribe` hiện trả về hai header `Access-Control-Allow-Origin: *` trùng lặp (`*, *`) do cả Nginx và FastAPI cùng chèn, khiến trình duyệt chặn tuyệt đối mọi request cross-origin bằng `TypeError: Failed to fetch` (và mất hẳn header CORS khi Apache phía sau trả 422/502).
- **Quy tắc bắt buộc**:
  1. Mọi luồng nhận dạng giọng nói từ trình duyệt (như `/thu-ky` qua `src/lib/audio-transcriber.ts`) **phải gọi same-origin proxy** `POST /api/meeting-minutes/transcribe` (không gọi thẳng `https://pnt.badt.vn/...` từ client).
  2. Kích thước mỗi đoạn cắt audio mặc định **3 MB** (`DEFAULT_AUDIO_CHUNK_BYTES = 3 * 1024 * 1024`) để luôn nằm gọn dưới giới hạn 4.5 MB của Vercel Serverless; các định dạng không phải `.mp3`/`.wav` vượt 3 MB phải được giải mã sang WAV 16 kHz mono 16-bit trên trình duyệt trước khi cắt đoạn.
  3. Route `/api/meeting-minutes/transcribe` bắt buộc xác thực qua `requireAuth(...)` và **luôn ép `use_gemini = 'false'`** ở server side (tuân thủ AI Tầng 1 Local, 0đ).
