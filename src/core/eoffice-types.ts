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
