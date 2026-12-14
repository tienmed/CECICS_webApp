'use client';

import React, { useState, useMemo, useEffect, ChangeEvent, DragEvent } from 'react';
import { useApp } from '@/components/AppProvider';
import { PageHeader, Card, Badge, Modal } from '@/components/ui';
import { WordMinutesEditor } from '@/components/WordMinutesEditor';
import {
  markdownToWordHtml,
  buildWordDocHtml,
  createBlankMinutesTemplate,
} from '@/lib/markdown-word';
import type { MinutesDocxProfile } from '@/lib/vietnamese-docx-builder';
import type { MeetingMinutesRecord, MeetingTaskRecord } from '@/core/types';
import {
  isAudioFile,
  formatFileSize,
  transcribeAudioFileInBrowser,
  parseApiResponseSafely,
  VERCEL_SAFE_PAYLOAD_BYTES,
} from '@/lib/audio-transcriber';
import officialStaffList from '../../../../data/cecics_official_staff.json';

interface ActionItem {
  tieu_de: string;
  nguoi_phu_trach: string;
  assignee_user_id?: string;
  deadline: string;
  muc_do_uu_tien: 'Cao' | 'Trung bình' | 'Thấp';
  trang_thai?: 'Chưa bắt đầu' | 'Đang làm' | 'Hoàn thành' | 'Quá hạn';
  ghi_chu?: string;
}

const STORAGE_KEY_MINUTES = 'cecics_local_meeting_minutes';
const STORAGE_KEY_TASKS = 'cecics_local_meeting_tasks';

export default function ThuKyPage() {
  const { user } = useApp();
  const [activeTab, setActiveTab] = useState<'tao_moi' | 'danh_sach' | 'dau_viec'>('tao_moi');

  // State cho Form tạo mới
  const [tieuDe, setTieuDe] = useState('Cuộc họp giao ban tuần CECICS');
  const [files, setFiles] = useState<File[]>([]);
  const [ghiChuTay, setGhiChuTay] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState('');
  const [processingProgress, setProcessingProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [warningMessage, setWarningMessage] = useState('');

  // State kết quả biên bản đang soạn
  const [generatedMd, setGeneratedMd] = useState('');
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [meetingMeta, setMeetingMeta] = useState<{
    ngay_hop: string;
    chu_tri: string;
    thu_ky: string;
    thanh_phan: string[];
  }>({
    ngay_hop: new Date().toISOString().slice(0, 10),
    chu_tri: 'Ban Giám đốc CECICS',
    thu_ky: user.ho_ten,
    thanh_phan: [user.ho_ten],
  });

  // State lưu trữ cục bộ danh sách biên bản và tasks
  const [savedMinutes, setSavedMinutes] = useState<MeetingMinutesRecord[]>([]);
  const [savedTasks, setSavedTasks] = useState<MeetingTaskRecord[]>([]);

  // State bộ lọc và modal
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [selectedMeeting, setSelectedMeeting] = useState<MeetingMinutesRecord | null>(null);
  // Thể thức xuất Word .docx chuẩn /vietnamese-docx (mặc định NĐ30, tùy chọn họp nội bộ)
  const [docxProfile, setDocxProfile] = useState<MinutesDocxProfile>('nd30');
  const [isExportingDocx, setIsExportingDocx] = useState(false);

  // Load local data khi mount
  useEffect(() => {
    async function loadData() {
      try {
        const res = await fetch('/api/meeting-minutes');
        if (res.ok) {
          const json = await res.json();
          if (json.ok && Array.isArray(json.minutes) && Array.isArray(json.tasks)) {
            const storedMin = localStorage.getItem(STORAGE_KEY_MINUTES);
            const localMin: MeetingMinutesRecord[] = storedMin ? JSON.parse(storedMin) : [];
            const mergedMin = [...localMin];
            for (const m of json.minutes as MeetingMinutesRecord[]) {
              if (!mergedMin.some((item) => item.meeting_id === m.meeting_id)) {
                mergedMin.push(m);
              }
            }
            setSavedMinutes(mergedMin);

            const storedTasks = localStorage.getItem(STORAGE_KEY_TASKS);
            const localTasks: MeetingTaskRecord[] = storedTasks ? JSON.parse(storedTasks) : [];
            const mergedTasks = [...localTasks];
            for (const t of json.tasks as MeetingTaskRecord[]) {
              if (!mergedTasks.some((item) => item.task_id === t.task_id)) {
                mergedTasks.push(t);
              }
            }
            setSavedTasks(mergedTasks);
            return;
          }
        }
      } catch {
        // Fallback đọc từ localStorage
      }

      try {
        const storedMin = localStorage.getItem(STORAGE_KEY_MINUTES);
        if (storedMin) setSavedMinutes(JSON.parse(storedMin));

        const storedTasks = localStorage.getItem(STORAGE_KEY_TASKS);
        if (storedTasks) setSavedTasks(JSON.parse(storedTasks));
      } catch {
        // Bỏ qua lỗi parse storage
      }
    }
    loadData();
  }, []);

  // Lưu danh sách biên bản
  const persistMinutes = (newList: MeetingMinutesRecord[]) => {
    setSavedMinutes(newList);
    try {
      localStorage.setItem(STORAGE_KEY_MINUTES, JSON.stringify(newList));
    } catch {}
  };

  // Lưu danh sách tasks
  const persistTasks = (newList: MeetingTaskRecord[]) => {
    setSavedTasks(newList);
    try {
      localStorage.setItem(STORAGE_KEY_TASKS, JSON.stringify(newList));
    } catch {}
  };

  // Xử lý nạp file
  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setFiles(Array.from(e.target.files));
    }
  };

  // Kéo thả file
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)]);
    }
  };

  // Xóa 1 tệp khỏi danh sách đã chọn
  const handleRemoveFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Gửi tạo biên bản
  const handleGenerateMinutes = async () => {
    if (files.length === 0 && !ghiChuTay.trim()) {
      setErrorMessage('Vui lòng chọn ít nhất 1 tệp tài liệu (Word, Excel, Ghi âm, Ảnh) hoặc nhập nội dung ghi chú.');
      return;
    }

    setErrorMessage('');
    setWarningMessage('');
    setIsProcessing(true);
    setProcessingStage('Đang chuẩn bị dữ liệu cuộc họp...');
    setProcessingProgress(null);

    try {
      const audioFiles = files.filter((f) => isAudioFile(f));
      const nonAudioFiles = files.filter((f) => !isAudioFile(f));

      // Kiểm tra giới hạn payload Vercel (4.5 MB) cho các tệp tài liệu không phải ghi âm
      const nonAudioTotalBytes = nonAudioFiles.reduce((sum, f) => sum + f.size, 0);
      if (nonAudioTotalBytes > VERCEL_SAFE_PAYLOAD_BYTES) {
        throw new Error(
          `Tổng dung lượng tệp tài liệu (Word/Excel/Ảnh) là ${formatFileSize(nonAudioTotalBytes)}, vượt giới hạn tải lên của máy chủ (4.0 MB). Vui lòng nén ảnh hoặc tách bớt tệp.`
        );
      }

      // 1. Với tệp ghi âm (.mp3, .wav, .m4a...): tách đoạn và nhận dạng giọng nói trực tiếp qua cụm GPU nội viện Tầng 1 (Qwen3-ASR)
      //    để không bị lỗi 413 Request Entity Too Large trên Vercel.
      const audioTranscripts: Array<{
        name: string;
        size: number;
        transcript: string;
        chunksProcessed: number;
        totalChunks: number;
        failedChunks: number;
        durationSeconds: number;
        model: string;
      }> = [];

      const partialWarnings: string[] = [];

      for (let i = 0; i < audioFiles.length; i++) {
        const audioFile = audioFiles[i];
        setProcessingStage(
          `Đang xử lý tệp ghi âm ${i + 1}/${audioFiles.length}: ${audioFile.name} (${formatFileSize(audioFile.size)})...`
        );
        setProcessingProgress(0);

        const asrResult = await transcribeAudioFileInBrowser(audioFile, {
          onProgress: (p) => {
            setProcessingStage(p.message);
            setProcessingProgress(p.percent);
          },
        });

        if (asrResult.failedChunks > 0) {
          partialWarnings.push(
            `Tệp "${asrResult.fileName}": đã nhận dạng ${asrResult.chunksProcessed}/${asrResult.totalChunks} đoạn (bỏ qua đoạn ${asrResult.failedChunkIndices.join(', ')} do lỗi tạm thời).`
          );
        }

        audioTranscripts.push({
          name: asrResult.fileName,
          size: asrResult.size,
          transcript: asrResult.transcript,
          chunksProcessed: asrResult.chunksProcessed,
          totalChunks: asrResult.totalChunks,
          failedChunks: asrResult.failedChunks,
          durationSeconds: asrResult.durationSeconds,
          model: asrResult.model,
        });
      }

      if (partialWarnings.length > 0) {
        setWarningMessage(partialWarnings.join(' '));
      }

      // 2. Gửi nội dung đã bóc băng + các tệp văn bản nhỏ sang API tạo biên bản chuẩn hành chính
      setProcessingStage('Đang tổng hợp biên bản hành chính 4 phần bằng AI nội viện PNT Gemma 4...');
      setProcessingProgress(null);

      const formData = new FormData();
      formData.append('tieu_de', tieuDe);
      formData.append('ghi_chu_tay', ghiChuTay);
      nonAudioFiles.forEach((f) => formData.append('files', f));
      if (audioTranscripts.length > 0) {
        formData.append('audio_transcripts', JSON.stringify(audioTranscripts));
      }

      const res = await fetch('/api/meeting-minutes', {
        method: 'POST',
        body: formData,
      });

      const parsed = await parseApiResponseSafely<{
        ok?: boolean;
        error?: string;
        data?: {
          noi_dung_md?: string;
          action_items?: ActionItem[];
          ngay_hop: string;
          chu_tri: string;
          thu_ky: string;
          thanh_phan: string[];
        };
      }>(res);

      if (!parsed.ok || !parsed.data?.ok || !parsed.data.data) {
        throw new Error(parsed.error || parsed.data?.error || 'Xảy ra sự cố khi gọi AI xử lý biên bản.');
      }

      const d = parsed.data.data;
      setGeneratedMd(d.noi_dung_md || '');
      setActionItems(d.action_items || []);
      setMeetingMeta({
        ngay_hop: d.ngay_hop,
        chu_tri: d.chu_tri,
        thu_ky: d.thu_ky,
        thanh_phan: d.thanh_phan,
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Có lỗi xảy ra khi tạo biên bản.');
    } finally {
      setIsProcessing(false);
      setProcessingStage('');
      setProcessingProgress(null);
    }
  };

  // Lưu biên bản vào kho lưu trữ
  const handleSaveMinutes = () => {
    if (!generatedMd) return;
    const meetingId = `MEET-${Date.now()}`;
    const newRecord: MeetingMinutesRecord = {
      meeting_id: meetingId,
      tieu_de: tieuDe,
      ngay_hop: meetingMeta.ngay_hop,
      gio_bd: '08:30',
      gio_kt: '11:00',
      dia_diem: 'Phòng họp CECICS',
      chu_tri: meetingMeta.chu_tri,
      thu_ky: meetingMeta.thu_ky,
      thanh_phan: meetingMeta.thanh_phan,
      noi_dung_md: generatedMd,
      file_dinh_kem: files.map((f) => f.name),
      nguoi_tao: user.user_id,
      tao_luc: new Date().toISOString(),
    };

    // Tạo các task tương ứng
    const newTasks: MeetingTaskRecord[] = actionItems.map((item, idx) => ({
      task_id: `TASK-${Date.now()}-${idx}`,
      meeting_id: meetingId,
      tieu_de: item.tieu_de,
      nguoi_phu_trach: item.nguoi_phu_trach,
      assignee_user_id: item.assignee_user_id || '',
      deadline: item.deadline || '',
      muc_do_uu_tien: item.muc_do_uu_tien,
      trang_thai: item.trang_thai || 'Chưa bắt đầu',
      ghi_chu: item.ghi_chu || '',
      tao_luc: new Date().toISOString(),
    }));

    persistMinutes([newRecord, ...savedMinutes]);
    persistTasks([...newTasks, ...savedTasks]);

    alert('Đã lưu biên bản họp và đồng bộ bảng đầu việc thành công!');
    setActiveTab('dau_viec');
  };

  // Chuẩn hóa ngày YYYY-MM-DD -> dd/mm/yyyy theo /vietnamese-docx
  const formatDateVN = (dateStr?: string): string => {
    if (!dateStr) return '[CẦN BỔ SUNG: ngày]';
    const trimmed = dateStr.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    return trimmed;
  };

  // Xuất file Markdown (.md)
  const handleExportMd = () => {
    if (!generatedMd) return;
    const normalizedMd = generatedMd.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
    const safeDate = formatDateVN(meetingMeta.ngay_hop).replace(/\//g, '-');
    const blob = new Blob([normalizedMd], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Bien_ban_${tieuDe.replace(/\s+/g, '_')}_${safeDate}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Xuất file Word thật (.docx - OOXML) chuẩn /vietnamese-docx qua API server
  const handleExportWord = async (
    contentMd?: string,
    docTitle?: string,
    docDate?: string,
    docChuTri?: string,
    docThuKy?: string
  ) => {
    const mdSource = contentMd ?? generatedMd;
    if (!mdSource || isExportingDocx) return;
    setIsExportingDocx(true);
    setErrorMessage('');
    try {
      const titleUse = docTitle ?? tieuDe;
      const dateUse = docDate ?? meetingMeta.ngay_hop;
      const res = await fetch('/api/meeting-minutes/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markdown: mdSource,
          title: titleUse,
          ngayHop: dateUse,
          chuTri: docChuTri ?? meetingMeta.chu_tri,
          thuKy: docThuKy ?? meetingMeta.thu_ky,
          profile: docxProfile,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Lỗi xuất .docx (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const safeDate = formatDateVN(dateUse).replace(/\//g, '-');
      const profileSuffix = docxProfile === 'nd30' ? 'ND30' : 'NoiBo';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Bien_ban_${titleUse.replace(/\s+/g, '_')}_${safeDate}_${profileSuffix}.docx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi khi xuất tệp Word (.docx).');
    } finally {
      setIsExportingDocx(false);
    }
  };

  // In trực tiếp hoặc lưu PDF theo khổ A4 (tôn trọng thể thức NĐ30 / Họp nội bộ)
  const handlePrintMinutes = (contentMd?: string, docTitle?: string, docDate?: string) => {
    const mdSource = contentMd ?? generatedMd;
    if (!mdSource) return;
    const normalizedMd = mdSource.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
    const fullDocHtml = buildWordDocHtml(docTitle ?? tieuDe, markdownToWordHtml(normalizedMd), {
      profile: docxProfile,
      ngayHopVn: formatDateVN(docDate ?? meetingMeta.ngay_hop),
    });
    const printWin = window.open('', '_blank', 'width=900,height=750');
    if (!printWin) return;
    printWin.document.open();
    printWin.document.write(fullDocHtml);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 250);
  };

  // Mở mẫu biên bản trống 4 phần để Thư ký soạn trực tiếp như Word
  const handleStartBlankTemplate = () => {
    setErrorMessage('');
    const template = createBlankMinutesTemplate({
      tieuDe,
      ngayHopVn: formatDateVN(meetingMeta.ngay_hop),
      chuTri: meetingMeta.chu_tri,
      thuKy: meetingMeta.thu_ky,
    });
    setGeneratedMd(template);
  };

  // Mở biên bản từ Kho sang trình soạn thảo Word để chỉnh sửa
  const handleOpenSavedInEditor = (meeting: MeetingMinutesRecord) => {
    setTieuDe(meeting.tieu_de);
    setGeneratedMd(meeting.noi_dung_md);
    setMeetingMeta({
      ngay_hop: meeting.ngay_hop,
      chu_tri: meeting.chu_tri,
      thu_ky: meeting.thu_ky,
      thanh_phan: meeting.thanh_phan || [],
    });
    setSelectedMeeting(null);
    setActiveTab('tao_moi');
  };

  // Sao chép Markdown vào clipboard
  const handleCopyMd = () => {
    if (!generatedMd) return;
    navigator.clipboard.writeText(generatedMd);
    alert('Đã sao chép toàn bộ nội dung biên bản vào bộ nhớ tạm (Clipboard)!');
  };

  // Chuyển trạng thái công việc
  const handleToggleTaskStatus = (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'Hoàn thành' ? 'Đang làm' : 'Hoàn thành';
    const updated = savedTasks.map((t) => (t.task_id === taskId ? { ...t, trang_thai: nextStatus } : t));
    persistTasks(updated);
  };

  // Lọc danh sách đầu việc
  const filteredTasks = useMemo(() => {
    return savedTasks.filter((t) => {
      if (filterPriority !== 'all' && t.muc_do_uu_tien !== filterPriority) return false;
      if (filterStatus !== 'all' && t.trang_thai !== filterStatus) return false;
      if (searchKeyword.trim()) {
        const kw = searchKeyword.toLowerCase();
        const matchTitle = t.tieu_de.toLowerCase().includes(kw);
        const matchAssignee = t.nguoi_phu_trach.toLowerCase().includes(kw);
        if (!matchTitle && !matchAssignee) return false;
      }
      return true;
    });
  }, [savedTasks, filterPriority, filterStatus, searchKeyword]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <PageHeader
        title="Thư Ký & Biên Bản Họp Tự Động"
        subtitle="Nạp tệp cuộc họp (Ghi âm, Ảnh, Word, Excel), soạn thảo biên bản trực quan như Word chuẩn hành chính và quản lý tiến độ đầu việc."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                activeTab === 'tao_moi'
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              onClick={() => setActiveTab('tao_moi')}
            >
              ➕ Soạn Biên Bản Mới
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                activeTab === 'danh_sach'
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              onClick={() => setActiveTab('danh_sach')}
            >
              📁 Kho Biên Bản ({savedMinutes.length})
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                activeTab === 'dau_viec'
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              onClick={() => setActiveTab('dau_viec')}
            >
              📋 Quản Lý Đầu Việc ({savedTasks.length})
            </button>
          </div>
        }
      />

      {/* TAB 1: SOẠN BIÊN BẢN MỚI */}
      {activeTab === 'tao_moi' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Cột trái: Form nạp tài liệu */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="p-5 space-y-4 shadow-sm border border-slate-200">
              <h3 className="font-semibold text-slate-800 text-base flex items-center gap-2">
                <span>📂</span> Nạp Tài Liệu & Ghi Chú Cuộc Họp
              </h3>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tên / Tiêu đề cuộc họp</label>
                <input
                  type="text"
                  value={tieuDe}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setTieuDe(e.target.value)}
                  placeholder="Ví dụ: Giao ban tuần CECICS - Tuần 48"
                  className="w-full text-xs p-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                />
              </div>

              {/* Vùng kéo thả file */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Đính kèm tệp (Audio, Ảnh chụp bảng/slide, Word .docx, Excel .xlsx, .txt)
                </label>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  className="border-2 border-dashed border-teal-300 hover:border-teal-500 rounded-xl p-5 text-center bg-teal-50/50 hover:bg-teal-50 transition cursor-pointer"
                  onClick={() => document.getElementById('file-upload-input')?.click()}
                >
                  <input
                    id="file-upload-input"
                    type="file"
                    multiple
                    accept=".docx,.xlsx,.xls,.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac,.jpg,.jpeg,.png,.txt,.md"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <div className="text-3xl mb-2">📥</div>
                  <p className="text-sm font-medium text-slate-700">Kéo thả tệp vào đây hoặc bấm để chọn tệp</p>
                  <p className="text-xs text-slate-500 mt-1">Hỗ trợ Audio ghi âm, Hình ảnh bảng, Word, Excel, Text</p>
                </div>

                {/* Danh sách file đã chọn */}
                {files.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-600">Đã chọn ({files.length} tệp):</p>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                      {files.map((f, i) => (
                        <div
                          key={`${f.name}-${i}`}
                          className="flex items-center justify-between gap-2 text-xs bg-slate-100 px-2.5 py-1.5 rounded text-slate-700"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate max-w-[180px] font-mono" title={f.name}>
                              {f.name}
                            </span>
                            {isAudioFile(f) && (
                              <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-medium">
                                Audio ASR
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-slate-500 text-[11px]">{formatFileSize(f.size)}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveFile(i)}
                              disabled={isProcessing}
                              title="Gỡ tệp này"
                              className="text-slate-400 hover:text-rose-600 font-bold leading-none px-1 disabled:opacity-40"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Ghi chú tay của thư ký */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Ghi chú nhanh / Ý kiến bổ sung của Thư ký
                </label>
                <textarea
                  rows={4}
                  value={ghiChuTay}
                  onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setGhiChuTay(e.target.value)}
                  placeholder="Nhập nhanh các ý chính, kết luận của chủ trì hoặc danh sách đại biểu có mặt..."
                  className="w-full text-xs p-2.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                />
              </div>

              {warningMessage && !isProcessing && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs space-y-1">
                  <p className="font-semibold">⚠️ Lưu ý bóc băng một phần:</p>
                  <p>{warningMessage}</p>
                </div>
              )}

              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs space-y-2">
                  <p>{errorMessage}</p>
                  <button
                    type="button"
                    onClick={handleGenerateMinutes}
                    disabled={isProcessing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] transition disabled:opacity-50"
                  >
                    🔄 Thử lại ngay
                  </button>
                </div>
              )}

              {isProcessing && processingStage && (
                <div className="p-2.5 bg-teal-50 border border-teal-200 rounded-lg space-y-1.5">
                  <p className="text-[11px] font-medium text-teal-800">{processingStage}</p>
                  {processingProgress !== null && (
                    <div className="w-full bg-teal-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-teal-600 h-1.5 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(5, processingProgress))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleGenerateMinutes}
                disabled={isProcessing}
                className="w-full justify-center text-xs py-2.5 font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-lg shadow transition disabled:opacity-50"
              >
                {isProcessing ? '⏳ AI đang bóc tách và tạo biên bản...' : '✨ Bắt đầu Tạo Biên Bản Chuẩn Hành Chính'}
              </button>
            </Card>
          </div>

          {/* Cột phải: Trình soạn thảo biên bản dạng Word */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="p-5 space-y-4 shadow-sm border border-slate-200 min-h-[500px]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 border-slate-100">
                <h3 className="font-semibold text-slate-800 text-base flex items-center gap-2">
                  <span>📝</span> Bản Thảo Biên Bản Họp
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                    Soạn thảo như Word
                  </span>
                </h3>
                {generatedMd && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div
                      className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[11px]"
                      title="Chọn thể thức xuất Word (.docx) chuẩn /vietnamese-docx"
                    >
                      <button
                        type="button"
                        onClick={() => setDocxProfile('nd30')}
                        className={`px-2 py-0.5 rounded font-medium transition ${
                          docxProfile === 'nd30'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Chuẩn NĐ30
                      </button>
                      <button
                        type="button"
                        onClick={() => setDocxProfile('internal')}
                        className={`px-2 py-0.5 rounded font-medium transition ${
                          docxProfile === 'internal'
                            ? 'bg-slate-700 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Họp nội bộ
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={isExportingDocx}
                      className="px-2.5 py-1 text-xs border border-blue-200 bg-blue-50 rounded hover:bg-blue-100 text-blue-700 font-medium disabled:opacity-50"
                      onClick={() => handleExportWord()}
                      title="Tải về tệp Word thật (.docx) chuẩn /vietnamese-docx (A4, Times New Roman 13pt)"
                    >
                      {isExportingDocx ? '⏳ Đang xuất .docx...' : '📄 Tải Word (.docx)'}
                    </button>
                    <button
                      type="button"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
                      onClick={() => handlePrintMinutes()}
                      title="In trực tiếp hoặc xuất PDF khổ A4"
                    >
                      🖨️ In / PDF
                    </button>
                    <button
                      type="button"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
                      onClick={handleCopyMd}
                    >
                      📋 Sao chép
                    </button>
                    <button
                      type="button"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
                      onClick={handleExportMd}
                    >
                      💾 Tải .md
                    </button>
                    <button
                      type="button"
                      className="px-2.5 py-1 text-xs bg-teal-600 text-white rounded hover:bg-teal-700 font-medium"
                      onClick={handleSaveMinutes}
                    >
                      ✅ Lưu & Đồng bộ Task
                    </button>
                  </div>
                )}
              </div>

              {isProcessing && (
                <div className="py-16 text-center space-y-3 max-w-md mx-auto">
                  <div className="animate-spin text-4xl">⚙️</div>
                  <p className="text-sm font-medium text-slate-700">
                    {processingStage || 'Đang đọc dữ liệu tệp và tổng hợp biên bản...'}
                  </p>
                  {processingProgress !== null && (
                    <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-teal-600 h-2 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(5, processingProgress))}%` }}
                      />
                    </div>
                  )}
                  <p className="text-xs text-slate-500">
                    Ghi âm dung lượng lớn được tự động tách đoạn và bóc băng trực tiếp trên cụm GPU nội viện (Qwen3-ASR), sau đó AI PNT Gemma 4 tổng hợp thành biên bản chuẩn hành chính.
                  </p>
                </div>
              )}

              {!isProcessing && !generatedMd && (
                <div className="py-20 text-center text-slate-400 space-y-3">
                  <div className="text-4xl">📄</div>
                  <p className="text-sm text-slate-600 font-medium">Chưa có nội dung biên bản.</p>
                  <p className="text-xs max-w-md mx-auto">
                    Vui lòng nạp file hoặc nhập ghi chú ở cột bên trái rồi bấm &quot;Bắt đầu Tạo Biên Bản&quot;, hoặc mở ngay trang soạn thảo mẫu chuẩn như Word.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleStartBlankTemplate}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 transition"
                    >
                      📝 Mở trang soạn thảo mẫu chuẩn (như Word)
                    </button>
                  </div>
                </div>
              )}

              {!isProcessing && generatedMd && (
                <div className="space-y-4">
                  <WordMinutesEditor
                    value={generatedMd}
                    onChange={setGeneratedMd}
                    chuTri={meetingMeta.chu_tri}
                    thuKy={meetingMeta.thu_ky}
                  />

                  {/* Bảng Action Items trích xuất được */}
                  {actionItems.length > 0 && (
                    <div className="mt-4 border-t pt-4 border-slate-100">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide mb-2 flex items-center justify-between">
                        <span>🎯 Các đầu việc AI nhận diện ({actionItems.length})</span>
                        <span className="text-[11px] font-normal text-slate-500">
                          Thư ký có thể chỉnh sửa người phụ trách hoặc hạn chót trước khi Lưu
                        </span>
                      </h4>

                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="min-w-full text-left text-xs divide-y divide-slate-200">
                          <thead className="bg-slate-100 text-slate-700 font-semibold">
                            <tr>
                              <th className="px-3 py-2">Đầu việc</th>
                              <th className="px-3 py-2 w-44">Người phụ trách</th>
                              <th className="px-3 py-2 w-32">Deadline</th>
                              <th className="px-3 py-2 w-24">Ưu tiên</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {actionItems.map((item, idx) => (
                              <tr key={idx} className="hover:bg-slate-50">
                                <td className="px-3 py-2">
                                  <input
                                    type="text"
                                    value={item.tieu_de}
                                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                      const next = [...actionItems];
                                      next[idx].tieu_de = e.target.value;
                                      setActionItems(next);
                                    }}
                                    className="w-full bg-transparent border-b border-transparent focus:border-teal-500 text-slate-800 focus:outline-none"
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <input
                                    type="text"
                                    list="staff-list"
                                    value={item.nguoi_phu_trach}
                                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                      const next = [...actionItems];
                                      next[idx].nguoi_phu_trach = e.target.value;
                                      setActionItems(next);
                                    }}
                                    placeholder="Chọn hoặc nhập tên"
                                    className="w-full text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1"
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <input
                                    type="date"
                                    value={item.deadline}
                                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                      const next = [...actionItems];
                                      next[idx].deadline = e.target.value;
                                      setActionItems(next);
                                    }}
                                    className="w-full text-xs bg-slate-50 border border-slate-200 rounded px-1.5 py-1"
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <select
                                    value={item.muc_do_uu_tien}
                                    onChange={(e: ChangeEvent<HTMLSelectElement>) => {
                                      const next = [...actionItems];
                                      next[idx].muc_do_uu_tien = e.target.value as 'Cao' | 'Trung bình' | 'Thấp';
                                      setActionItems(next);
                                    }}
                                    className="text-xs bg-slate-50 border border-slate-200 rounded px-1.5 py-1"
                                  >
                                    <option value="Cao">Cao</option>
                                    <option value="Trung bình">Trung bình</option>
                                    <option value="Thấp">Thấp</option>
                                  </select>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: KHO LƯU TRỮ BIÊN BẢN */}
      {activeTab === 'danh_sach' && (
        <Card className="p-5 space-y-4 shadow-sm border border-slate-200">
          <div className="flex items-center justify-between border-b pb-3 border-slate-100">
            <h3 className="font-semibold text-slate-800 text-base">Sổ Lưu Trữ Biên Bản Cuộc Họp ({savedMinutes.length})</h3>
            <button
              type="button"
              className="px-3 py-1.5 text-xs font-semibold bg-teal-600 text-white rounded-lg hover:bg-teal-700"
              onClick={() => setActiveTab('tao_moi')}
            >
              ➕ Soạn Biên Bản Mới
            </button>
          </div>

          {savedMinutes.length === 0 ? (
            <div className="py-16 text-center text-slate-400">
              <div className="text-4xl mb-2">📂</div>
              <p className="text-sm">Chưa có biên bản nào được lưu trữ.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedMinutes.map((m) => (
                <div key={m.meeting_id} className="py-3 flex items-center justify-between hover:bg-slate-50 px-2 rounded">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-800">{m.tieu_de}</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      📅 Ngày họp: {formatDateVN(m.ngay_hop)} | 👤 Chủ trì: {m.chu_tri} | ✍️ Thư ký: {m.thu_ky}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50 text-slate-700"
                      onClick={() => setSelectedMeeting(m)}
                    >
                      👁️ Xem Chi Tiết
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: QUẢN LÝ ĐẦU VIỆC (TASK BOARD) */}
      {activeTab === 'dau_viec' && (
        <div className="space-y-4">
          <Card className="p-4 shadow-sm border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[280px]">
                <input
                  type="text"
                  placeholder="Tìm kiếm công việc, người phụ trách..."
                  value={searchKeyword}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchKeyword(e.target.value)}
                  className="w-full text-xs p-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                />
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Ưu tiên:</span>
                <select
                  value={filterPriority}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) => setFilterPriority(e.target.value)}
                  className="border border-slate-200 rounded px-2 py-1 text-xs"
                >
                  <option value="all">Tất cả</option>
                  <option value="Cao">Cao</option>
                  <option value="Trung bình">Trung bình</option>
                  <option value="Thấp">Thấp</option>
                </select>

                <span className="text-slate-500 ml-2">Trạng thái:</span>
                <select
                  value={filterStatus}
                  onChange={(e: ChangeEvent<HTMLSelectElement>) => setFilterStatus(e.target.value)}
                  className="border border-slate-200 rounded px-2 py-1 text-xs"
                >
                  <option value="all">Tất cả</option>
                  <option value="Chưa bắt đầu">Chưa bắt đầu</option>
                  <option value="Đang làm">Đang làm</option>
                  <option value="Hoàn thành">Hoàn thành</option>
                </select>
              </div>
            </div>
          </Card>

          <Card className="p-5 shadow-sm border border-slate-200">
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs divide-y divide-slate-200">
                <thead className="bg-slate-100 text-slate-700 font-semibold">
                  <tr>
                    <th className="px-3 py-2.5 w-12 text-center">Xong</th>
                    <th className="px-3 py-2.5">Nhiệm vụ / Đầu việc</th>
                    <th className="px-3 py-2.5 w-44">Người phụ trách</th>
                    <th className="px-3 py-2.5 w-32">Hạn chót (Deadline)</th>
                    <th className="px-3 py-2.5 w-24">Mức độ</th>
                    <th className="px-3 py-2.5 w-28">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-10 text-slate-400">
                        Không tìm thấy đầu việc nào phù hợp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.map((t) => (
                      <tr key={t.task_id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={t.trang_thai === 'Hoàn thành'}
                            onChange={() => handleToggleTaskStatus(t.task_id, t.trang_thai)}
                            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-800">
                          <span className={t.trang_thai === 'Hoàn thành' ? 'line-through text-slate-400' : ''}>
                            {t.tieu_de}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          <div className="flex items-center gap-1.5">
                            <span>👤</span>
                            <span>{t.nguoi_phu_trach}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {t.deadline ? (
                            <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                              {formatDateVN(t.deadline)}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">Chưa đặt</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            tone={
                              t.muc_do_uu_tien === 'Cao'
                                ? 'red'
                                : t.muc_do_uu_tien === 'Trung bình'
                                ? 'amber'
                                : 'slate'
                            }
                          >
                            {t.muc_do_uu_tien}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone={t.trang_thai === 'Hoàn thành' ? 'emerald' : 'blue'}>
                            {t.trang_thai}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Datalist gợi ý nhanh 18 nhân sự chính thức của CECICS */}
      <datalist id="staff-list">
        {officialStaffList.map((s, idx) => (
          <option key={idx} value={s.ho_ten}>
            {s.ho_ten} ({s.role})
          </option>
        ))}
      </datalist>

      {/* Modal xem chi tiết biên bản */}
      {selectedMeeting && (
        <Modal
          open={!!selectedMeeting}
          title={selectedMeeting.tieu_de}
          onClose={() => setSelectedMeeting(null)}
        >
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
            <div className="text-xs text-slate-500 border-b pb-2 flex flex-wrap justify-between items-center gap-2">
              <div>
                <p>📅 Ngày: {formatDateVN(selectedMeeting.ngay_hop)} | 👤 Chủ trì: {selectedMeeting.chu_tri}</p>
                <p>✍️ Thư ký: {selectedMeeting.thu_ky}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDocxProfile('nd30')}
                    className={`px-2 py-0.5 rounded font-medium transition ${
                      docxProfile === 'nd30'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Chuẩn NĐ30
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocxProfile('internal')}
                    className={`px-2 py-0.5 rounded font-medium transition ${
                      docxProfile === 'internal'
                        ? 'bg-slate-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Họp nội bộ
                  </button>
                </div>
                <button
                  type="button"
                  className="px-2.5 py-1 text-xs bg-teal-600 text-white rounded hover:bg-teal-700 font-medium"
                  onClick={() => handleOpenSavedInEditor(selectedMeeting)}
                >
                  ✏️ Sửa trên trình Word
                </button>
                <button
                  type="button"
                  disabled={isExportingDocx}
                  className="px-2.5 py-1 text-xs border border-blue-200 bg-blue-50 text-blue-700 rounded hover:bg-blue-100 font-medium disabled:opacity-50"
                  onClick={() =>
                    handleExportWord(
                      selectedMeeting.noi_dung_md,
                      selectedMeeting.tieu_de,
                      selectedMeeting.ngay_hop,
                      selectedMeeting.chu_tri,
                      selectedMeeting.thu_ky
                    )
                  }
                >
                  {isExportingDocx ? '⏳ Đang xuất...' : '📄 Tải Word (.docx)'}
                </button>
                <button
                  type="button"
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-100"
                  onClick={() => setSelectedMeeting(null)}
                >
                  Đóng
                </button>
              </div>
            </div>
            <WordMinutesEditor
              value={selectedMeeting.noi_dung_md}
              readOnly
              minHeightClass="min-h-[340px]"
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
