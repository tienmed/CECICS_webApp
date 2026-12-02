import fs from 'fs';
import path from 'path';
import type { DatabaseSnapshot, SessionRecord } from '@/core/types';
import { formatVnDate } from '@/core/time';
import type {
  IncomingScheduleEmailMeta,
  ParsedScheduleItem,
  ScheduleDiffResult,
} from './email-schedule-sync';

export const VAN_RECIPIENT_EMAIL = 'vanpnt@pnt.edu.vn';
export const VAN_RECIPIENT_NAME = 'CN. Phạm Nguyễn Tường Vân';
export const CRAWL_CACHE_PATH = path.resolve(process.cwd(), 'data/email_schedule_crawl_cache.json');

export interface CrawlCacheEntry {
  uid: number;
  email: IncomingScheduleEmailMeta;
  scannedAt: string;
  scannedFiles: ScheduleDiffResult['scannedFiles'];
  items: ParsedScheduleItem[];
}

export interface EmailScheduleCrawlCache {
  updatedAt: string;
  weekKey: string; // YYYY-MM-DD (Thứ 2 tuần kế tiếp đang chốt)
  runHistory: Array<{ ranAt: string; mode: string; emailsFound: number; itemsExtracted: number }>;
  entries: Record<string, CrawlCacheEntry>;
}

/**
 * Tính khung Tuần kế tiếp (Thứ 2 -> Chủ Nhật) tính từ ngày `now` (theo giờ VN UTC+7).
 * - Khi chạy T5, T6, T7 hoặc CN tuần hiện tại: trả về Thứ 2 -> CN tuần ngay sau đó.
 */
export function getNextWeekRangeVn(now = new Date()): {
  mondayYmd: string;
  sundayYmd: string;
  label: string;
} {
  const vnNow = new Date(now.getTime() + 7 * 3600_000);
  const y = vnNow.getUTCFullYear();
  const m = vnNow.getUTCMonth();
  const d = vnNow.getUTCDate();
  const dow = vnNow.getUTCDay(); // 0=CN, 1=T2, ..., 6=T7

  // Số ngày tới Thứ 2 kế tiếp (CN -> +1, T2 -> +7, T3 -> +6, ..., T7 -> +2)
  const daysToNextMonday = dow === 0 ? 1 : 8 - dow;
  const monday = new Date(Date.UTC(y, m, d + daysToNextMonday));
  const sunday = new Date(Date.UTC(y, m, d + daysToNextMonday + 6));

  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;

  const mondayYmd = fmt(monday);
  const sundayYmd = fmt(sunday);
  return {
    mondayYmd,
    sundayYmd,
    label: `${formatVnDate(mondayYmd)} – ${formatVnDate(sundayYmd)}`,
  };
}

export function loadCrawlCache(weekKey: string, cachePath = CRAWL_CACHE_PATH): EmailScheduleCrawlCache {
  try {
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as EmailScheduleCrawlCache;
      if (parsed && parsed.weekKey === weekKey && parsed.entries) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt cache and rebuild
  }
  return {
    updatedAt: new Date().toISOString(),
    weekKey,
    runHistory: [],
    entries: {},
  };
}

export function saveCrawlCache(cache: EmailScheduleCrawlCache, cachePath = CRAWL_CACHE_PATH): void {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  cache.updatedAt = new Date().toISOString();
  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2), 'utf8');
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface VanSundayPreviewParams {
  nextWeek: { mondayYmd: string; sundayYmd: string; label: string };
  cache: EmailScheduleCrawlCache;
  diffResults: ScheduleDiffResult[];
  snapshot: DatabaseSnapshot;
  webAppUrl?: string;
}

/**
 * Tạo nội dung Email HTML gửi trước cho CN. Phạm Nguyễn Tường Vân (vanpnt@pnt.edu.vn)
 * vào sáng Chủ Nhật để kiểm tra, đối soát phòng/giảng đường và chốt Lịch Tuần kế tiếp.
 */
export function buildVanWeeklyPreviewEmailHtml(params: VanSundayPreviewParams): {
  subject: string;
  html: string;
} {
  const { nextWeek, cache, diffResults, snapshot, webAppUrl = 'http://localhost:3000/lich-giang' } = params;
  const userById = new Map((snapshot.Users || []).map((u) => [u.user_id, u]));
  const roomById = new Map((snapshot.Rooms || []).map((r) => [r.room_id, r]));

  const nextWeekSessions: SessionRecord[] = (snapshot.Sessions || [])
    .filter((s) => s.trang_thai !== 'Đã hủy' && s.ngay >= nextWeek.mondayYmd && s.ngay <= nextWeek.sundayYmd)
    .sort((a, b) => `${a.ngay} ${a.gio_bd}`.localeCompare(`${b.ngay} ${b.gio_bd}`));

  const missingRoomSessions = nextWeekSessions.filter((s) => !s.room_id);

  // Tổng hợp tất cả các mục khớp lệch & mục mới từ các email đã cào
  const allMatchedWithDiffs = diffResults.flatMap((d) =>
    d.matched.filter((m) => m.timeDiff || m.roomDiff).map((m) => ({ ...m, emailSubject: d.email.subject }))
  );

  const allNewItems = diffResults.flatMap((d) =>
    d.onlyInEmail.map((item) => ({ ...item, emailSubject: d.email.subject, emailFrom: d.email.from }))
  );

  // Ưu tiên hiển thị các dòng mới rơi vào tuần kế tiếp trước, sau đó đến các dòng mới khác
  const newItemsNextWeek = allNewItems.filter(
    (i) => i.ngay >= nextWeek.mondayYmd && i.ngay <= nextWeek.sundayYmd
  );
  const newItemsOther = allNewItems.filter(
    (i) => !(i.ngay >= nextWeek.mondayYmd && i.ngay <= nextWeek.sundayYmd)
  );

  const entries = Object.values(cache.entries).sort((a, b) => b.uid - a.uid);

  const subject = `[CECICS - Xem trước chốt lịch] Đối soát Email Lịch giảng & Phòng giảng đường Tuần (${nextWeek.label})`;

  const html = `
<div style="font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.55; color: #1e293b; max-width: 780px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden;">
  <div style="background: linear-gradient(135deg, #0f766e, #1d4ed8); color: #ffffff; padding: 20px 24px;">
    <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; opacity: 0.9;">TRUNG TÂM KỸ NĂNG & SÁNG TẠO MÔ PHỎNG LÂM SÀNG (CECICS)</div>
    <h2 style="margin: 6px 0 4px 0; font-size: 19px;">📋 BÁO CÁO XEM TRƯỚC CHỐT LỊCH & PHÒNG GIẢNG ĐƯỜNG</h2>
    <div style="font-size: 13px; opacity: 0.95;">Tuần kế tiếp: <strong>${escapeHtml(nextWeek.label)}</strong> · Tổng hợp tự động từ các đợt cào T5, T6, T7</div>
  </div>

  <div style="padding: 22px 24px;">
    <p style="margin-top: 0;">Kính gửi <strong>${VAN_RECIPIENT_NAME}</strong>,</p>
    <p>Hệ thống CECICS đã tự động quét hộp thư đến <code>cecics@pnt.edu.vn</code> vào các ngày <strong>Thứ 5, Thứ 6, Thứ 7</strong> (chỉ lấy thư gửi đến từ Phòng QLĐT, SĐH, Khoa/Bộ môn; đã loại trừ hoàn toàn thư lịch tuần do CECICS gửi đi) và đối soát với lịch giảng tuần kế tiếp. Kính gửi chị xem trước để rà soát và chốt lịch:</p>

    <!-- 4 Ô thống kê nhanh -->
    <table style="width: 100%; border-collapse: separate; border-spacing: 8px 0; margin: 16px -8px;">
      <tr>
        <td style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 12px; text-align: center; width: 25%;">
          <div style="font-size: 22px; font-weight: bold; color: #0369a1;">${entries.length}</div>
          <div style="font-size: 11px; color: #475569;">Email lịch gửi đến</div>
        </td>
        <td style="background: #fefce8; border: 1px solid #fde047; border-radius: 8px; padding: 12px; text-align: center; width: 25%;">
          <div style="font-size: 22px; font-weight: bold; color: #a16207;">${allMatchedWithDiffs.length}</div>
          <div style="font-size: 11px; color: #475569;">Buổi lệch giờ/phòng</div>
        </td>
        <td style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 12px; text-align: center; width: 25%;">
          <div style="font-size: 22px; font-weight: bold; color: #047857;">${newItemsNextWeek.length}</div>
          <div style="font-size: 11px; color: #475569;">Lịch mới tuần tới</div>
        </td>
        <td style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px; text-align: center; width: 25%;">
          <div style="font-size: 22px; font-weight: bold; color: #b91c1c;">${missingRoomSessions.length}</div>
          <div style="font-size: 11px; color: #475569;">Buổi chưa gán phòng</div>
        </td>
      </tr>
    </table>

    <!-- PHẦN 1: CÁC EMAIL GỬI ĐẾN ĐÃ CÀO -->
    <h3 style="margin: 20px 0 8px 0; font-size: 15px; color: #0f172a; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px;">
      1. Các email lịch giảng / phân phòng / giảng đường mới nhận (${entries.length})
    </h3>
    ${
      entries.length === 0
        ? `<p style="color: #64748b; font-style: italic;">Không phát hiện email mới có đính kèm lịch giảng/giảng đường từ các đơn vị trong đợt cào T5–T7 tuần này.</p>`
        : `<ul style="margin: 6px 0; padding-left: 18px; font-size: 13px;">
            ${entries
              .slice(0, 12)
              .map(
                (e) =>
                  `<li style="margin-bottom: 6px;">
                    <strong>${escapeHtml(e.email.subject)}</strong><br/>
                    <span style="color: #64748b;">Từ: ${escapeHtml(e.email.from)} · Ngày: ${escapeHtml(
                      e.email.isoDate ? formatVnDate(e.email.isoDate.slice(0, 10)) : e.email.date.slice(0, 16)
                    )} · Tệp: ${escapeHtml([...e.email.excelFiles, ...e.email.pdfFiles].join(', '))} (${e.items.length} dòng lịch)</span>
                  </li>`
              )
              .join('')}
          </ul>`
    }

    <!-- PHẦN 2: CẢNH BÁO LỆCH GIỜ / PHÒNG -->
    ${
      allMatchedWithDiffs.length > 0
        ? `
    <h3 style="margin: 20px 0 8px 0; font-size: 15px; color: #9a3412; border-bottom: 2px solid #fed7aa; padding-bottom: 4px;">
      2. Cảnh báo buổi bị lệch giờ hoặc lệch phòng so với Email (${allMatchedWithDiffs.length})
    </h3>
    <table style="width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 12px;">
      <thead>
        <tr style="background: #fff7ed; text-align: left;">
          <th style="border: 1px solid #fed7aa; padding: 6px 8px;">Ngày</th>
          <th style="border: 1px solid #fed7aa; padding: 6px 8px;">Buổi trên CECICS</th>
          <th style="border: 1px solid #fed7aa; padding: 6px 8px;">Chi tiết chênh lệch</th>
        </tr>
      </thead>
      <tbody>
        ${allMatchedWithDiffs
          .map(
            (m) => `
          <tr>
            <td style="border: 1px solid #fed7aa; padding: 6px 8px; white-space: nowrap;">${formatVnDate(m.session.ngay)}</td>
            <td style="border: 1px solid #fed7aa; padding: 6px 8px;"><strong>${escapeHtml(m.session.bai_giang || m.session.hoc_phan)}</strong><br/><span style="color:#64748b;">${escapeHtml(m.session.lop)} · ${escapeHtml(m.lecturerName)}</span></td>
            <td style="border: 1px solid #fed7aa; padding: 6px 8px; color: #b45309;">${escapeHtml(m.diffReasons.join(' | '))}</td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>`
        : ''
    }

    <!-- PHẦN 3: LỊCH MỚI PHÁT SINH TỪ EMAIL -->
    ${
      newItemsNextWeek.length > 0 || newItemsOther.length > 0
        ? `
    <h3 style="margin: 20px 0 8px 0; font-size: 15px; color: #065f46; border-bottom: 2px solid #a7f3d0; padding-bottom: 4px;">
      3. Lịch/Phòng mới trích xuất từ Email chưa có trên WebApp (${newItemsNextWeek.length} buổi tuần tới${newItemsOther.length > 0 ? `, ${newItemsOther.length} buổi khác` : ''})
    </h3>
    <table style="width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 12px;">
      <thead>
        <tr style="background: #ecfdf5; text-align: left;">
          <th style="border: 1px solid #a7f3d0; padding: 6px 8px;">Ngày & Giờ</th>
          <th style="border: 1px solid #a7f3d0; padding: 6px 8px;">Lớp & Nội dung</th>
          <th style="border: 1px solid #a7f3d0; padding: 6px 8px;">Phòng / Giảng đường</th>
          <th style="border: 1px solid #a7f3d0; padding: 6px 8px;">Nguồn file</th>
        </tr>
      </thead>
      <tbody>
        ${[...newItemsNextWeek, ...newItemsOther.slice(0, 10)]
          .map(
            (i) => `
          <tr>
            <td style="border: 1px solid #a7f3d0; padding: 6px 8px; white-space: nowrap;"><strong>${i.ngay ? formatVnDate(i.ngay) : '?'}</strong><br/>${escapeHtml(i.gio_bd)}–${escapeHtml(i.gio_kt)}</td>
            <td style="border: 1px solid #a7f3d0; padding: 6px 8px;"><strong>${escapeHtml(i.nhom_lop || 'Chưa rõ lớp')}</strong>: ${escapeHtml(i.noi_dung)}${i.giang_vien ? `<br/><span style="color:#64748b;">GV/BM: ${escapeHtml(i.giang_vien)}</span>` : ''}</td>
            <td style="border: 1px solid #a7f3d0; padding: 6px 8px;">${escapeHtml(i.phong || '(chưa ghi)')}</td>
            <td style="border: 1px solid #a7f3d0; padding: 6px 8px; font-size: 11px; color: #475569;">${escapeHtml(i.sourceFile)}</td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>`
        : ''
    }

    <!-- PHẦN 4: LỊCH TUẦN KẾ TIẾP HIỆN CÓ TRÊN HỆ THỐNG -->
    <h3 style="margin: 20px 0 8px 0; font-size: 15px; color: #0f172a; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px;">
      4. Lịch tuần kế tiếp hiện có trên hệ thống CECICS (${nextWeekSessions.length} buổi)
    </h3>
    ${
      nextWeekSessions.length === 0
        ? `<p style="color: #64748b; font-style: italic;">Hiện chưa có buổi nào trên Google Sheets cho tuần ${escapeHtml(nextWeek.label)}.</p>`
        : `<table style="width: 100%; border-collapse: collapse; font-size: 12.5px;">
            <thead>
              <tr style="background: #f1f5f9; text-align: left;">
                <th style="border: 1px solid #cbd5e1; padding: 6px 8px;">Ngày & Giờ</th>
                <th style="border: 1px solid #cbd5e1; padding: 6px 8px;">Lớp & Bài giảng</th>
                <th style="border: 1px solid #cbd5e1; padding: 6px 8px;">Giảng viên</th>
                <th style="border: 1px solid #cbd5e1; padding: 6px 8px;">Phòng</th>
              </tr>
            </thead>
            <tbody>
              ${nextWeekSessions
                .map((s) => {
                  const gv = userById.get(s.giang_vien_id)?.ho_ten || s.giang_vien_id;
                  const room = roomById.get(s.room_id)?.ten || '';
                  return `
                <tr>
                  <td style="border: 1px solid #cbd5e1; padding: 6px 8px; white-space: nowrap;"><strong>${formatVnDate(s.ngay)}</strong><br/>${escapeHtml(s.gio_bd)}–${escapeHtml(s.gio_kt)}</td>
                  <td style="border: 1px solid #cbd5e1; padding: 6px 8px;"><strong>${escapeHtml(s.lop)}</strong><br/>${escapeHtml(s.bai_giang || s.hoc_phan)}</td>
                  <td style="border: 1px solid #cbd5e1; padding: 6px 8px;">${escapeHtml(gv)}</td>
                  <td style="border: 1px solid #cbd5e1; padding: 6px 8px; ${!room ? 'color:#dc2626;font-weight:bold;' : ''}">${escapeHtml(room || '⚠️ Chưa gán phòng')}</td>
                </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
    }

    <div style="text-align: center; margin: 24px 0 12px 0;">
      <a href="${webAppUrl}" style="background-color: #1d4ed8; color: #ffffff; padding: 11px 22px; text-decoration: none; font-weight: bold; border-radius: 6px; display: inline-block;">
        📥 Mở WebApp CECICS & Chốt lịch 1-Click
      </a>
    </div>

    <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 18px 0;" />
    <p style="font-size: 11.5px; color: #64748b; margin: 0;">
      Email tự động gửi lúc sáng Chủ Nhật từ <strong>cecics@pnt.edu.vn</strong> (Hệ thống Vận hành Số hóa CECICS — ĐH Y khoa Phạm Ngọc Thạch).
      Lịch sử cào tuần này: ${cache.runHistory.length} lần chạy.
    </p>
  </div>
</div>
`;

  return { subject, html };
}
