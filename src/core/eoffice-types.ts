export const EOFFICE_STANDARD_TAGS = [
  'Đề xuất & Mua sắm',
  'CSVC & Thiết bị',
  'Đào tạo & CME',
  'Nhân sự & Nghỉ phép',
  'NCKH & Hội nghị',
  'Hành chính khác',
] as const;

export type EofficeStandardTag = (typeof EOFFICE_STANDARD_TAGS)[number];

export type EofficeProposalStatus = 'Đang theo dõi' | 'Đã hoàn tất';

export const EOFFICE_PROPOSAL_STATUSES: readonly EofficeProposalStatus[] = [
  'Đang theo dõi',
  'Đã hoàn tất',
] as const;

export interface EofficePdfSummary {
  filename: string;
  section: string;
  uploaded_by?: string;
  page_count?: number;
  summary: string;
  summary_source?: string;
}

export interface EofficeTimelineEvent {
  event_id: string;
  timestamp_iso: string;
  timestamp_vn: string;
  actor_name: string;
  actor_is_cecics: boolean;
  recipients?: string;
  action_label?: string;
  content: string;
  detail_url?: string;
  pdfs?: EofficePdfSummary[];
}

export interface EofficeProposalThread {
  proposal_id: string;
  thread_key: string;
  subject: string;
  doc_number: string;
  initiator_name: string;
  initiator_email: string;
  tags: string[];
  status: EofficeProposalStatus;
  detail_url: string;
  created_at: string;
  last_event_at: string;
  events: EofficeTimelineEvent[];
  updated_at: string;
}

export interface EofficeListResponse {
  ok: boolean;
  proposals: EofficeProposalThread[];
  availableTags: string[];
  initiators: string[];
  lastSyncedAt: string | null;
  storageMode: 'local' | 'sheets';
  error?: string;
}

export type EofficeOutboxStatus =
  | 'draft_pending'
  | 'pushing'
  | 'draft_saved_on_eo'
  | 'published_on_eo'
  | 'failed';

export const EOFFICE_OUTBOX_STATUSES: readonly EofficeOutboxStatus[] = [
  'draft_pending',
  'pushing',
  'draft_saved_on_eo',
  'published_on_eo',
  'failed',
] as const;

export interface EofficeOutboxItem {
  outbox_id: string;
  /** Trích yếu nội dung văn bản đi (bắt buộc trên E-Office) */
  title: string;
  /** Tên Sổ văn bản trên E-Office (vd: "Test Demo - CV đi 2026") */
  book_name: string;
  /** Loại văn bản trên E-Office (vd: "Văn bản hành chính") */
  doc_type: string;
  /** Số / ký hiệu tùy chọn (để trống để E-Office tự sinh theo sổ) */
  doc_number?: string;
  /** Ngày ký định dạng dd/MM/yyyy */
  sign_date?: string;
  /** Người ký (tùy chọn khi Lưu nháp) */
  signer_name?: string;
  /** Nơi nhận bản lưu */
  recipients_note?: string;
  /** Ghi chú */
  notes?: string;
  /** Đường dẫn file chính (PDF/DOCX) trên máy local để Local Bridge tải lên mục "File vb đi" */
  attachment_path?: string;
  /** Tên tệp đã tải lên trực tiếp từ trình duyệt (lưu trên App/Sheets để Bridge tải về đẩy lên EO) */
  attachment_filename?: string;
  /** MIME type của tệp đính kèm tải lên từ trình duyệt */
  attachment_mime?: string;
  /** Dung lượng (bytes) của tệp đính kèm tải lên từ trình duyệt */
  attachment_size?: number;
  /** Danh sách đường dẫn file phụ lục đính kèm (tùy chọn) */
  extra_attachment_paths?: string[];
  created_by_name: string;
  created_by_email: string;
  status: EofficeOutboxStatus;
  /** Số / ký hiệu thực tế trên E-Office sau khi bấm Lưu nháp */
  eo_doc_number?: string;
  /** ID hoặc mã phản hồi trả về từ E-Office API */
  eo_response_id?: string;
  /** URL kiểm tra lại trên E-Office */
  eo_detail_url?: string;
  /** Thông báo phản hồi từ E-Office */
  eo_message?: string;
  last_error?: string;
  created_at: string;
  updated_at: string;
  pushed_at?: string;
}
