export interface CalendarColorSpec {
  /** Google Calendar EventColor ID ('1'..'11') */
  googleColorId: string;
  /** Vietnamese label for legend/reference */
  label: string;
  /** High-contrast background hex for FullCalendar (white text) */
  bg: string;
  /** Darker border hex for FullCalendar */
  border: string;
}

/**
 * 11 màu chuẩn tương ứng với Google Calendar EventColor ('1'..'11').
 * Các mã hex được tinh chỉnh độ tương phản cao cho chữ trắng trên FullCalendar WebApp.
 */
export const CLASS_CALENDAR_PALETTE: readonly CalendarColorSpec[] = [
  { googleColorId: '7', label: 'Xanh ngọc lam', bg: '#0284c7', border: '#0369a1' },
  { googleColorId: '2', label: 'Xanh bạc hà', bg: '#059669', border: '#047857' },
  { googleColorId: '3', label: 'Tím nho', bg: '#9333ea', border: '#7e22ce' },
  { googleColorId: '6', label: 'Cam đậm', bg: '#ea580c', border: '#c2410c' },
  { googleColorId: '9', label: 'Xanh dương', bg: '#2563eb', border: '#1d4ed8' },
  { googleColorId: '4', label: 'Hồng san hô', bg: '#e11d48', border: '#be123c' },
  { googleColorId: '10', label: 'Xanh lá đậm', bg: '#15803d', border: '#166534' },
  { googleColorId: '1', label: 'Tím chàm', bg: '#4f46e5', border: '#4338ca' },
  { googleColorId: '5', label: 'Vàng nghệ', bg: '#ca8a04', border: '#a16207' },
  { googleColorId: '11', label: 'Đỏ cà chua', bg: '#dc2626', border: '#b91c1c' },
  { googleColorId: '8', label: 'Xám đá', bg: '#475569', border: '#334155' },
] as const;

export const TYPE_FALLBACK_COLORS: Record<'exam' | 'meeting' | 'missingRoom' | 'teaching', CalendarColorSpec> = {
  exam: { googleColorId: '3', label: 'Coi thi', bg: '#7c3aed', border: '#6d28d9' },
  meeting: { googleColorId: '9', label: 'Họp CECICS', bg: '#2563eb', border: '#1d4ed8' },
  missingRoom: { googleColorId: '6', label: 'Chưa gán phòng', bg: '#d97706', border: '#b45309' },
  teaching: { googleColorId: '2', label: 'Giảng dạy', bg: '#0f766e', border: '#115e59' },
};

/**
 * Chuẩn hóa tên lớp để hash ổn định (không phân biệt hoa thường, gộp khoảng trắng).
 */
export function normalizeClassKey(lop?: string | null): string {
  return String(lop || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

/**
 * FNV-1a 32-bit hash ổn định (chạy giống hệt nhau trên Node, Browser và Apps Script V8).
 */
export function hashClassKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Lấy màu ổn định theo tên lớp. Trả về null nếu tên lớp rỗng.
 */
export function getClassCalendarColor(lop?: string | null): CalendarColorSpec | null {
  const key = normalizeClassKey(lop);
  if (!key) return null;
  const idx = hashClassKey(key) % CLASS_CALENDAR_PALETTE.length;
  return CLASS_CALENDAR_PALETTE[idx];
}

/**
 * Trả về màu đầy đủ cho 1 buổi học theo chế độ 'class' (theo lớp) hoặc 'type' (theo loại buổi).
 */
export function getSessionCalendarColor(
  session: { lop?: string | null; loai?: string | null; room_id?: string | null },
  mode: 'class' | 'type' = 'class'
): CalendarColorSpec {
  const isExam = session.loai === 'Coi thi';
  const isMeeting = session.loai === 'Họp';
  const missingRoom = !String(session.room_id || '').trim();

  if (mode === 'class') {
    const classColor = getClassCalendarColor(session.lop);
    if (classColor) return classColor;
  }

  if (isExam) return TYPE_FALLBACK_COLORS.exam;
  if (isMeeting) return TYPE_FALLBACK_COLORS.meeting;
  if (missingRoom) return TYPE_FALLBACK_COLORS.missingRoom;
  return TYPE_FALLBACK_COLORS.teaching;
}

/**
 * Trả về Google Calendar EventColor ID ('1'..'11') cho 1 buổi học (dùng chung cho Apps Script).
 */
export function getSessionGoogleColorId(session: {
  lop?: string | null;
  loai?: string | null;
  room_id?: string | null;
}): string {
  return getSessionCalendarColor(session, 'class').googleColorId;
}
