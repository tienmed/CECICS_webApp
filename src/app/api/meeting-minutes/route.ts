import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { parseMeetingFile } from '@/lib/meeting-parser';
import officialStaffList from '../../../../data/cecics_official_staff.json';
import {
  getStoredMeetingMinutes,
  saveStoredMeetingMinutes,
  getStoredMeetingTasks,
  saveStoredMeetingTasks,
} from '@/lib/meeting-storage';

export const maxDuration = 60;

interface ClientAudioTranscript {
  name: string;
  size?: number;
  transcript: string;
  chunksProcessed?: number;
  totalChunks?: number;
  failedChunks?: number;
  durationSeconds?: number;
  model?: string;
}

const MAX_AI_INPUT_CHARS = 24000;

function trimSourceForAi(source: string): string {
  if (source.length <= MAX_AI_INPUT_CHARS) return source;
  const headLen = 15000;
  const tailLen = MAX_AI_INPUT_CHARS - headLen;
  const omitted = source.length - MAX_AI_INPUT_CHARS;
  return (
    source.slice(0, headLen) +
    `\n\n[... ĐÃ RÚT GỌN ${omitted} KÝ TỰ GIỮA BẢN GHI ĐỂ ĐẢM BẢO NGỮ CẢNH AI ...]\n\n` +
    source.slice(source.length - tailLen)
  );
}

export async function GET() {
  try {
    const minutes = getStoredMeetingMinutes();
    const tasks = getStoredMeetingTasks();
    return NextResponse.json({ ok: true, minutes, tasks });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu biên bản họp';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

const PNT_TOKEN = process.env.PNT_AI_TOKEN || '68f67779de494d422cc6fe17f7f20b3974a6fdcb46cb804fbab24b232aaa6013';
const GEMMA_URL = process.env.PNT_GEMMA_URL || 'https://pnt.badt.vn/gemma4/chat';

export interface ActionItemExtract {
  tieu_de: string;
  nguoi_phu_trach: string;
  assignee_user_id?: string;
  deadline: string;
  muc_do_uu_tien: 'Cao' | 'Trung bình' | 'Thấp';
  ghi_chu?: string;
}

/**
 * Tìm kiếm và gán user_id tương ứng nếu họ tên khớp với 18 nhân sự CECICS
 */
function matchCecicsStaff(name: string): { matchedName: string; email?: string } {
  const cleanName = name.trim().toLowerCase();
  for (const staff of officialStaffList) {
    if (staff.ho_ten.toLowerCase().includes(cleanName) || cleanName.includes(staff.ho_ten.toLowerCase())) {
      return { matchedName: staff.ho_ten, email: staff.email };
    }
    // So khớp theo tên riêng (từ cuối)
    const lastName = staff.ho_ten.split(' ').pop()?.toLowerCase();
    if (lastName && cleanName === lastName) {
      return { matchedName: staff.ho_ten, email: staff.email };
    }
  }
  return { matchedName: name };
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Chưa đăng nhập.' }, { status: 401 });
    }

    const contentType = req.headers.get('content-type') || '';
    let meetingTitle = 'Cuộc họp giao ban / chuyên môn CECICS';
    let rawTexts: string[] = [];
    const fileSummaries: { name: string; type: string; size: number }[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const title = formData.get('tieu_de');
      if (title && typeof title === 'string') {
        meetingTitle = title;
      }

      const files = formData.getAll('files');
      for (const item of files) {
        if (typeof item === 'object' && 'arrayBuffer' in item) {
          const file = item as File;
          const arrayBuf = await file.arrayBuffer();
          const buffer = Buffer.from(arrayBuf);
          const parsed = await parseMeetingFile(file.name, buffer, file.type);
          fileSummaries.push({ name: file.name, type: parsed.type, size: file.size });
          if (parsed.content) {
            rawTexts.push(`--- TẬP TIN: ${file.name} (${parsed.type.toUpperCase()}) ---\n${parsed.content}`);
          }
        }
      }

      const manualNotes = formData.get('ghi_chu_tay');
      if (manualNotes && typeof manualNotes === 'string' && manualNotes.trim()) {
        rawTexts.push(`--- GHI CHÚ BỔ SUNG CỦA THƯ KÝ ---\n${manualNotes.trim()}`);
      }

      const audioTranscriptsRaw = formData.get('audio_transcripts');
      if (audioTranscriptsRaw && typeof audioTranscriptsRaw === 'string') {
        try {
          const parsedTranscripts = JSON.parse(audioTranscriptsRaw) as ClientAudioTranscript[];
          if (Array.isArray(parsedTranscripts)) {
            for (const item of parsedTranscripts) {
              if (!item || typeof item.name !== 'string') continue;
              fileSummaries.push({
                name: item.name,
                type: 'audio',
                size: Number(item.size) || 0,
              });
              const cleanText = (item.transcript || '').trim();
              if (cleanText) {
                const metaParts: string[] = [];
                if (item.totalChunks && item.totalChunks > 1) {
                  metaParts.push(`${item.chunksProcessed ?? item.totalChunks}/${item.totalChunks} đoạn`);
                }
                if (item.model) metaParts.push(item.model);
                const metaNote = metaParts.length > 0 ? ` [${metaParts.join(' · ')}]` : '';
                rawTexts.push(
                  `--- TẬP TIN GHI ÂM (BÓC BĂNG AI${metaNote}): ${item.name} ---\n${cleanText}`
                );
              } else {
                rawTexts.push(
                  `--- TẬP TIN GHI ÂM: ${item.name} ---\n[Không nhận dạng được lời nói rõ ràng trong tệp ghi âm]`
                );
              }
            }
          }
        } catch {
          // Bỏ qua nếu JSON audio_transcripts không hợp lệ
        }
      }
    } else {
      const body = await req.json();
      if (body.tieu_de) meetingTitle = body.tieu_de;
      if (body.noi_dung) rawTexts.push(body.noi_dung);
      if (Array.isArray(body.audio_transcripts)) {
        for (const item of body.audio_transcripts as ClientAudioTranscript[]) {
          if (!item || typeof item.name !== 'string') continue;
          fileSummaries.push({ name: item.name, type: 'audio', size: Number(item.size) || 0 });
          if (item.transcript?.trim()) {
            rawTexts.push(`--- TẬP TIN GHI ÂM (BÓC BĂNG AI): ${item.name} ---\n${item.transcript.trim()}`);
          }
        }
      }
      if (body.ghi_chu_tay) rawTexts.push(`--- GHI CHÚ THƯ KÝ ---\n${body.ghi_chu_tay}`);
    }

    const combinedSource = rawTexts.join('\n\n');
    if (!combinedSource.trim()) {
      return NextResponse.json(
        { ok: false, error: 'Không tìm thấy nội dung hoặc tập tin nào để xử lý.' },
        { status: 400 }
      );
    }

    // 1. Soạn Prompt cho AI tạo biên bản chuẩn thể thức /vietnamese-docx & CECICS
    const systemPrompt = `Bạn là Thư ký kiêm Chuyên viên Quản trị Hành chính chuyên nghiệp tại Trung tâm Kỹ năng & Sáng tạo Mô phỏng Lâm sàng (CECICS) - Trường Đại học Y khoa Phạm Ngọc Thạch.
Nhiệm vụ của bạn là tổng hợp toàn bộ các dữ liệu (ghi âm, hình ảnh, word, excel, ghi chú) thành một BIÊN BẢN HỌP CHUẨN THỂ THỨC (Markdown) theo quy chuẩn tiếng Việt (/vietnamese-docx) và trích xuất bảng CÔNG VIỆC CẦN THEO DÕI (Action Items).

NGUYÊN TẮC BẮT BUỘC (KHÔNG ĐƯỢC VI PHẠM):
1. TUYỆT ĐỐI KHÔNG BỊA số liệu, giờ họp, địa điểm, chủ trì, thư ký, thành phần tham dự, căn cứ pháp lý, người ký hay quyết định cuộc họp nếu không có trong dữ liệu đầu vào.
2. Bất kỳ trường thông tin nào còn thiếu trong đầu vào BẮT BUỘC ghi rõ theo mẫu: [CẦN BỔ SUNG: tên trường thiếu] (ví dụ: [CẦN BỔ SUNG: giờ họp], [CẦN BỔ SUNG: địa điểm], [CẦN BỔ SUNG: họ tên chủ trì], [CẦN BỔ SUNG: hạn chót]).
3. Phân biệt rạch ròi 3 trạng thái trong Phần II & Phần III:
   - **Ý kiến thảo luận**: nhận xét, phản ánh của cá nhân/đơn vị.
   - **Đề xuất (chưa chốt)**: kiến nghị chưa được biểu quyết/thống nhất; KHÔNG suy ra đồng thuận từ việc không có phản hồi.
   - **Quyết định / Kết luận đã chốt**: chỉ ghi những nội dung đã được chủ trì chốt hoặc tập thể thống nhất rõ ràng; không tự giao người phụ trách hoặc hạn chót nếu cuộc họp chưa thống nhất.
4. Toàn bộ ngày tháng hiển thị trong nội dung Markdown BẮT BUỘC dùng định dạng Việt Nam dd/mm/yyyy (giờ hh:mm theo 24h).

CẤU TRÚC BIÊN BẢN BẮT BUỘC (4 PHẦN CHÍNH):
# BIÊN BẢN CUỘC HỌP: [TÊN CUỘC HỌP]
## I. THÔNG TIN CHUNG
- **Thời gian**: Ngày dd/mm/yyyy, lúc hh:mm (hoặc [CẦN BỔ SUNG: thời gian họp])
- **Địa điểm**: [Phòng họp / Trực tuyến hoặc [CẦN BỔ SUNG: địa điểm]]
- **Chủ trì**: [Họ và tên người chủ trì hoặc [CẦN BỔ SUNG: chủ trì]]
- **Thư ký**: [Họ và tên thư ký]
- **Thành phần tham dự**: [Liệt kê nhân sự có mặt hoặc [CẦN BỔ SUNG: thành phần tham dự]]

## II. NỘI DUNG THẢO LUẬN & BÁO CÁO
### 1. Báo cáo & Ý kiến thảo luận
[Trình bày mạch lạc các số liệu báo cáo có trong đầu vào và ý kiến trao đổi]
### 2. Đề xuất chưa chốt / Ý kiến còn khác biệt
[Liệt kê các đề xuất chờ xem xét thêm; nếu không có ghi "Không ghi nhận"]

## III. KẾT LUẬN & CHỈ ĐẠO ĐÃ CHỐT CỦA CHỦ TRÌ
[Chỉ liệt kê các quyết sách, kết luận đã được thống nhất rõ trong đầu vào; nếu chưa có ghi [CẦN BỔ SUNG: kết luận đã chốt]]

## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC & TIẾN ĐỘ THỰC HIỆN
| STT | Đầu Việc / Nhiệm Vụ | Người Phụ Trách | Hạn Chót (dd/mm/yyyy) | Mức Độ | Ghi Chú |
| --- | --- | --- | --- | --- | --- |
[Các dòng đầu việc đã thống nhất; hạn chót dùng dd/mm/yyyy hoặc [CẦN BỔ SUNG: hạn chót]]

CUỐI CÙNG, BẮT BUỘC TRẢ VỀ KHỐI JSON NẰM TRONG CẶP THẺ \`\`\`json ... \`\`\` với định dạng:
{
  "tieu_de": "Tên cuộc họp",
  "ngay_hop": "YYYY-MM-DD",
  "chu_tri": "Tên chủ trì hoặc [CẦN BỔ SUNG: chủ trì]",
  "thu_ky": "Tên thư ký",
  "thanh_phan": ["Tên 1", "Tên 2"],
  "action_items": [
    {
      "tieu_de": "Tên đầu việc ngắn gọn",
      "nguoi_phu_trach": "Họ và tên người nhận việc hoặc [CẦN BỔ SUNG: người phụ trách]",
      "deadline": "YYYY-MM-DD hoặc [CẦN BỔ SUNG: hạn chót]",
      "muc_do_uu_tien": "Cao" | "Trung bình" | "Thấp",
      "ghi_chu": "Yêu cầu cần đạt"
    }
  ]
}`;

    const userPrompt = `Tên cuộc họp: ${meetingTitle}\n` +
      `Người ghi nhận: ${user.ho_ten} (${user.email})\n\n` +
      `DỮ LIỆU ĐẦU VÀO TỔNG HỢP TỪ CÁC TẬP TIN & GHI CHÚ:\n${trimSourceForAi(combinedSource)}`;

    let aiMarkdown = '';
    let extractedData: {
      tieu_de?: string;
      ngay_hop?: string;
      chu_tri?: string;
      thu_ky?: string;
      thanh_phan?: string[];
      action_items?: ActionItemExtract[];
    } = {};

    // 2. Gọi AI Local Tầng 1 (PNT Gemma 4)
    try {
      const aiRes = await fetch(GEMMA_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${PNT_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt: userPrompt,
          system_prompt: systemPrompt,
          max_tokens: 2500,
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(50000),
      });

      if (aiRes.ok) {
        const data = await aiRes.json();
        const fullResp = data.response || data.text || '';
        if (fullResp) {
          aiMarkdown = fullResp;
          // Tách JSON khối action items
          const jsonMatch = fullResp.match(/```json\s*([\s\S]*?)\s*```/);
          if (jsonMatch && jsonMatch[1]) {
            try {
              extractedData = JSON.parse(jsonMatch[1]);
              // Dọn sạch khối json khỏi markdown hiển thị để biên bản gọn gàng
              aiMarkdown = fullResp.replace(/```json[\s\S]*?```/, '').trim();
            } catch {
              // Bỏ qua lỗi parse JSON
            }
          }
        }
      }
    } catch (err) {
      console.warn('Cụm AI PNT gặp sự cố, kích hoạt fallback định dạng chuẩn:', err);
    }

    // 3. Fallback chuẩn /vietnamese-docx nếu AI bận hoặc không kết nối được (TUYỆT ĐỐI không bịa dữ kiện)
    if (!aiMarkdown) {
      const now = new Date();
      const todayIso = now.toISOString().slice(0, 10);
      const todayVn = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      aiMarkdown = `> **[BẢN NHÁP – CẦN RÀ SOÁT]**: Hệ thống AI nội bộ tạm gián đoạn; các trường chưa có trong dữ liệu đầu vào được đánh dấu \`[CẦN BỔ SUNG: ...]\` theo chuẩn biên bản họp.

# BIÊN BẢN CUỘC HỌP: ${meetingTitle.toUpperCase()}

## I. THÔNG TIN CHUNG
- **Thời gian**: Ngày ${todayVn}, lúc [CẦN BỔ SUNG: giờ họp hh:mm].
- **Địa điểm**: [CẦN BỔ SUNG: địa điểm họp].
- **Chủ trì**: [CẦN BỔ SUNG: họ và tên người chủ trì].
- **Thư ký**: ${user.ho_ten}.
- **Thành phần tham dự**: [CẦN BỔ SUNG: danh sách nhân sự tham dự].

## II. NỘI DUNG THẢO LUẬN & BÁO CÁO
### 1. Tài liệu & Ghi nhận thảo luận từ đầu vào
${fileSummaries.length > 0 ? fileSummaries.map((f, i) => `${i + 1}. Tệp tài liệu: **${f.name}** (${f.type.toUpperCase()})`).join('\n') : '- Không có tệp đính kèm.'}

Trích nguyên văn nội dung đầu vào (chờ thư ký biên tập):
${combinedSource.slice(0, 12000)}${combinedSource.length > 12000 ? '\n...[CẦN BỔ SUNG: xem phần còn lại trong tài liệu gốc]' : ''}

### 2. Đề xuất chưa chốt / Ý kiến còn khác biệt
- [CẦN BỔ SUNG: các đề xuất chưa thống nhất hoặc ý kiến phản biện]

## III. KẾT LUẬN & CHỈ ĐẠO ĐÃ CHỐT CỦA CHỦ TRÌ
- [CẦN BỔ SUNG: các quyết định đã được chủ trì chốt tại cuộc họp]

## IV. BẢNG PHÂN CÔNG ĐẦU VIỆC & TIẾN ĐỘ THỰC HIỆN
| STT | Đầu Việc / Nhiệm Vụ | Người Phụ Trách | Hạn Chót (dd/mm/yyyy) | Mức Độ | Ghi Chú |
| --- | --- | --- | --- | --- | --- |
| 1 | [CẦN BỔ SUNG: đầu việc đã thống nhất] | [CẦN BỔ SUNG: người phụ trách] | [CẦN BỔ SUNG: dd/mm/yyyy] | [CẦN BỔ SUNG] | Bản nháp chờ xác nhận |
`;
      extractedData = {
        tieu_de: meetingTitle,
        ngay_hop: todayIso,
        chu_tri: '[CẦN BỔ SUNG: chủ trì]',
        thu_ky: user.ho_ten,
        thanh_phan: [user.ho_ten],
        action_items: [],
      };
    }

    // 4. Chuẩn hóa lại danh sách action items & map nhân sự CECICS
    const sanitizedActionItems: ActionItemExtract[] = (extractedData.action_items || []).map((item) => {
      const match = matchCecicsStaff(item.nguoi_phu_trach || '');
      return {
        tieu_de: item.tieu_de || 'Nhiệm vụ chưa đặt tên',
        nguoi_phu_trach: match.matchedName || item.nguoi_phu_trach || 'Chưa gán',
        assignee_user_id: match.email || undefined,
        deadline: item.deadline && item.deadline.match(/^\d{4}-\d{2}-\d{2}$/) ? item.deadline : '',
        muc_do_uu_tien: ['Cao', 'Trung bình', 'Thấp'].includes(item.muc_do_uu_tien) ? item.muc_do_uu_tien : 'Trung bình',
        ghi_chu: item.ghi_chu || '',
      };
    });

    return NextResponse.json({
      ok: true,
      data: {
        tieu_de: extractedData.tieu_de || meetingTitle,
        ngay_hop: extractedData.ngay_hop || new Date().toISOString().slice(0, 10),
        chu_tri: extractedData.chu_tri || 'Ban Giám đốc',
        thu_ky: extractedData.thu_ky || user.ho_ten,
        thanh_phan: extractedData.thanh_phan || [user.ho_ten],
        noi_dung_md: aiMarkdown,
        file_dinh_kem: fileSummaries,
        action_items: sanitizedActionItems,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Lỗi không xác định';
    console.error('Lỗi API meeting-minutes:', err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
