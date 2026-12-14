export interface ReleaseHighlight {
  icon: string;
  title: string;
  description: string;
  href?: string;
  adminOnly?: boolean;
}

export interface ReleaseNote {
  version: string;
  releasedAt: string;
  title: string;
  summary: string;
  highlights: ReleaseHighlight[];
}

export const APP_VERSION = '0.9.0';

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: APP_VERSION,
    releasedAt: '14/12/2026',
    title: 'Báo cáo tháng tổng hợp Hành chính & Thông báo phiên bản mới',
    summary:
      'Bổ sung phân hệ tổng hợp báo cáo tháng tự động theo 4 khối nghiệp vụ CECICS, xuất văn bản Word chuẩn NĐ 30/2020/NĐ-CP và cơ chế thông báo tính năng mới cho từng tài khoản.',
    highlights: [
      {
        icon: '📊',
        title: 'Báo cáo tháng tổng hợp khối Hành chính',
        description:
          'Tự động tổng hợp 100% số liệu thật từ 4 khối (Hành chính/E-Office, Đào tạo & CME, Kỹ thuật & Thiết bị, NCKH) với tùy chọn tick chọn/bỏ từng khối và chốt sổ Snapshot theo tháng (mm/yyyy).',
        href: '/hanh-chinh?tab=bao-cao-thang',
        adminOnly: true,
      },
      {
        icon: '📄',
        title: 'Xuất Word (.docx) chuẩn NĐ 30/2020/NĐ-CP',
        description:
          'Hỗ trợ chọn nhanh 2 mẫu (Báo cáo gửi Trường / Ban Giám hiệu và Báo cáo giao ban nội bộ Trung tâm), tùy chỉnh Số hiệu, Nơi nhận, Người ký sẵn sàng trình ký số E-Office.',
      },
      {
        icon: '🤖',
        title: 'Gợi ý nhận định bằng AI Tầng 1 Local (0đ)',
        description:
          'Tự động đề xuất Nhận định nổi bật, Khó khăn và Kế hoạch tháng tới dựa trên số liệu thật (fallback an toàn tức thì khi Local bận).',
      },
      {
        icon: '🔔',
        title: 'Thông báo phiên bản mới tự động',
        description:
          'Hiển thị danh sách tính năng mới mỗi khi hệ thống cập nhật phiên bản cho từng tài khoản.',
      },
    ],
  },
];

export const CURRENT_RELEASE: ReleaseNote = RELEASE_NOTES[0];

const SEEN_VERSION_STORAGE_PREFIX = 'cecics_seen_release_version:';

export function getSeenVersionStorageKey(userKey: string): string {
  return SEEN_VERSION_STORAGE_PREFIX + userKey.trim().toLowerCase();
}

export function shouldShowReleaseNotes(
  userKey: string | null | undefined,
  seenVersion: string | null | undefined,
  currentVersion: string = CURRENT_RELEASE.version
): boolean {
  const normalizedUserKey = typeof userKey === 'string' ? userKey.trim() : '';
  if (!normalizedUserKey) return false;
  const normalizedSeen = typeof seenVersion === 'string' ? seenVersion.trim() : '';
  return normalizedSeen !== currentVersion;
}
