import {
  type DatabaseSnapshot,
  type EscalationRecord,
  parseSettings,
  UNITS,
} from './types';
import {
  diffDaysYmd,
  formatVnDate,
  formatVnTime,
  todayVnYmd,
  toVnDateTimeMs,
} from './time';

function isReasonDateInPast(ly_do: string, now: Date): boolean {
  const m = ly_do.match(/ngày\s+(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*\((\d{1,2}:\d{2}))?/i);
  if (!m) return false;
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  const time = m[4] || '23:59';
  const ms = toVnDateTimeMs(`${yyyy}-${mm}-${dd}`, time);
  return !Number.isNaN(ms) && ms <= now.getTime();
}

/**
 * [P0-PAST-EVENTS-NO-ALERT-VALUE] / [P0-CECICS-PAST-ALERTS-AUTO-EXPIRE]
 * Kiểm tra mục cảnh báo/leo thang đã hết hiệu lực cảnh báo chưa (sự kiện đã qua giờ bắt đầu,
 * đã bị hủy, đã được giải quyết hoặc không còn tồn tại).
 */
export function isEscalationExpired(
  esc: EscalationRecord,
  db: DatabaseSnapshot,
  now: Date = new Date()
): boolean {
  const nowMs = now.getTime();

  if (esc.loai === 'CHUA_GAN_PHONG') {
    const s = db.Sessions.find((x) => x.session_id === esc.doi_tuong_id);
    if (!s) return true;
    if (s.trang_thai === 'Đã hủy' || Boolean(s.room_id)) return true;
    const startMs = toVnDateTimeMs(s.ngay, s.gio_bd);
    if (!Number.isNaN(startMs) && startMs <= nowMs) return true;
    return false;
  }

  if (esc.loai === 'LOP_TRE_TON_DONG') {
    const sc = db.SimClasses.find((x) => x.sim_id === esc.doi_tuong_id);
    if (!sc) return true;
    if (sc.trang_thai !== 'Cần xét đặc biệt') return true;
    const startMs = toVnDateTimeMs(sc.ngay, sc.gio_bd);
    if (!Number.isNaN(startMs) && startMs <= nowMs) return true;
    return false;
  }

  if (esc.loai === 'THIET_BI_HONG') {
    const eq = db.Equipment.find((x) => x.equipment_id === esc.doi_tuong_id);
    if (!eq || eq.trang_thai !== 'Hỏng') return true;
    return false;
  }

  return isReasonDateInPast(esc.ly_do || '', now);
}

/** Cảnh báo đang ở trạng thái "Đang mở" và sự kiện vẫn còn hiệu lực cảnh báo. */
export function isEscalationActive(
  esc: EscalationRecord,
  db: DatabaseSnapshot,
  now: Date = new Date()
): boolean {
  if (esc.trang_thai !== 'Đang mở') return false;
  return !isEscalationExpired(esc, db, now);
}

/** Cảnh báo còn nằm trong danh sách theo dõi hiện hành (chưa đóng/xử lý và chưa hết hạn). */
export function isEscalationCurrent(
  esc: EscalationRecord,
  db: DatabaseSnapshot,
  now: Date = new Date()
): boolean {
  if (esc.trang_thai === 'Đã đóng' || esc.trang_thai === 'Đã xử lý') return false;
  return !isEscalationExpired(esc, db, now);
}

/**
 * Quét các điều kiện cần tự động tạo mục Leo thang lên Ban Lãnh đạo:
 * 1. Thiết bị hỏng quá N ngày (mặc định 7 ngày)
 * 2. Buổi học còn ≤ 2 ngày chưa được gán phòng
 * 3. Lớp mô phỏng "Cần xét đặc biệt" chưa xử lý quá 3 ngày
 */
export function detectPendingEscalations(
  db: DatabaseSnapshot,
  now: Date = new Date()
): Omit<EscalationRecord, 'esc_id' | 'tao_luc' | 'trang_thai' | 'hanh_dong_ld' | 'y_kien' | 'boi' | 'luc'>[] {
  const settings = parseSettings(db.Settings);
  const today = todayVnYmd(now);
  const existingOpenKeys = new Set(
    db.Escalations.filter((e) => e.trang_thai === 'Đang mở').map((e) => `${e.loai}:${e.doi_tuong_id}`)
  );

  const toCreate: Omit<
    EscalationRecord,
    'esc_id' | 'tao_luc' | 'trang_thai' | 'hanh_dong_ld' | 'y_kien' | 'boi' | 'luc'
  >[] = [];

  for (const eq of db.Equipment) {
    if (eq.trang_thai !== 'Hỏng' || !eq.tu_ngay) continue;
    const days = diffDaysYmd(eq.tu_ngay, today);
    if (days >= settings.THIET_BI_HONG_LEO_THANG_NGAY && !existingOpenKeys.has(`THIET_BI_HONG:${eq.equipment_id}`)) {
      toCreate.push({
        loai: 'THIET_BI_HONG',
        doi_tuong_id: eq.equipment_id,
        don_vi: UNITS.KY_THUAT,
        ly_do: `Thiết bị "${eq.ten}" (${eq.equipment_id}) hỏng đã ${days} ngày (từ ${formatVnDate(eq.tu_ngay)}) chưa khắc phục.`,
      });
    }
  }

  const nowMs = now.getTime();

  for (const s of db.Sessions) {
    if (s.trang_thai === 'Đã hủy' || s.room_id) continue;
    const sessionStartMs = toVnDateTimeMs(s.ngay, s.gio_bd);
    if (!Number.isNaN(sessionStartMs) && sessionStartMs <= nowMs) {
      continue;
    }
    const daysLeft = diffDaysYmd(today, s.ngay);
    if (
      daysLeft >= 0 &&
      daysLeft <= settings.CANH_BAO_CHUA_GAN_PHONG_NGAY &&
      !existingOpenKeys.has(`CHUA_GAN_PHONG:${s.session_id}`)
    ) {
      const dateFormatted = formatVnDate(s.ngay);
      const startTime = formatVnTime(s.gio_bd);
      const endTime = formatVnTime(s.gio_kt);
      toCreate.push({
        loai: 'CHUA_GAN_PHONG',
        doi_tuong_id: s.session_id,
        don_vi: UNITS.HANH_CHINH,
        ly_do: `Buổi "${s.hoc_phan} - ${s.bai_giang}" ngày ${dateFormatted} (${startTime}–${endTime}) còn ${daysLeft} ngày nhưng chưa gán phòng.`,
      });
    }
  }

  for (const sc of db.SimClasses) {
    if (sc.trang_thai !== 'Cần xét đặc biệt') continue;
    const simStartMs = toVnDateTimeMs(sc.ngay, sc.gio_bd);
    if (!Number.isNaN(simStartMs) && simStartMs <= nowMs) continue;
    const createdDay = sc.tao_luc.slice(0, 10);
    const waitingDays = diffDaysYmd(createdDay, today);
    if (
      waitingDays >= settings.LOP_TRE_LEO_THANG_NGAY &&
      !existingOpenKeys.has(`LOP_TRE_TON_DONG:${sc.sim_id}`)
    ) {
      toCreate.push({
        loai: 'LOP_TRE_TON_DONG',
        doi_tuong_id: sc.sim_id,
        don_vi: UNITS.KY_THUAT,
        ly_do: `Lớp mô phỏng đăng ký trễ "${sc.noi_dung}" (${sc.sim_id}, ngày ${formatVnDate(sc.ngay)}) chờ xét đặc biệt đã ${waitingDays} ngày.`,
      });
    }
  }

  return toCreate;
}
