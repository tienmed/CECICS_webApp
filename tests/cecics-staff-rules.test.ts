import { describe, it, expect } from 'vitest';
import {
  isCecicsInternalStaff,
  validateInternalRecipient,
  filterInternalRecipients,
  isGroupAccount,
  isDedicatedTechnician,
  getAssignableTechnicians,
} from '../src/core/cecics-staff';
import type { UserRecord } from '../src/core/types';

describe('Quy tắc bảo mật Email ngoài nhân sự CECICS', () => {
  it('xác định đúng 18 nhân sự chính thức của CECICS là nội bộ', () => {
    expect(isCecicsInternalStaff('bstien@pnt.edu.vn')).toBe(true);
    expect(isCecicsInternalStaff('nguyenngocphuongthu@pnt.edu.vn')).toBe(true);
    expect(isCecicsInternalStaff('thunnp@pnt.edu.vn')).toBe(true);
    expect(isCecicsInternalStaff('cuongnt.ttmpls@pnt.edu.vn')).toBe(true);
  });

  it('xác định giảng viên có FTE 50% tại CECICS (Võ Thị Tố Uyên, Đặng Công Duy) là thành viên nhận thông tin nội bộ', () => {
    expect(isCecicsInternalStaff('uyen_vtt@pnt.edu.vn')).toBe(true);
    expect(isCecicsInternalStaff('uyenvtt@pnt.edu.vn')).toBe(true);
    expect(isCecicsInternalStaff('duydc@pnt.edu.vn')).toBe(true);
    const resUyên = validateInternalRecipient('uyen_vtt@pnt.edu.vn');
    expect(resUyên.allowed).toBe(true);
    expect(resUyên.isInternal).toBe(true);
    const resDuy = validateInternalRecipient('duydc@pnt.edu.vn');
    expect(resDuy.allowed).toBe(true);
    expect(resDuy.isInternal).toBe(true);
  });

  it('xác định thanhdtn@pnt.edu.vn là email ngoài nhân sự CECICS', () => {
    expect(isCecicsInternalStaff('thanhdtn@pnt.edu.vn')).toBe(false);
  });

  it('chặn gửi thông tin nội bộ tự động cho thanhdtn@pnt.edu.vn khi không chỉ định đích danh', () => {
    const res = validateInternalRecipient('thanhdtn@pnt.edu.vn');
    expect(res.allowed).toBe(false);
    expect(res.isInternal).toBe(false);
    expect(res.reason).toContain('là email ngoài nhân sự Trung tâm CECICS');
  });

  it('cho phép gửi cho thanhdtn@pnt.edu.vn khi có chỉ định đích danh cụ thể', () => {
    const res = validateInternalRecipient('thanhdtn@pnt.edu.vn', {
      isExplicitSingleTarget: true,
    });
    expect(res.allowed).toBe(true);
    expect(res.isInternal).toBe(false);
  });

  it('cho phép gửi cho thanhdtn@pnt.edu.vn theo dạng gửi cho danh sách ngoài', () => {
    const res = validateInternalRecipient('thanhdtn@pnt.edu.vn', {
      isExternalDispatchList: true,
    });
    expect(res.allowed).toBe(true);
    expect(res.isInternal).toBe(false);
  });

  it('lọc danh sách tự động nội bộ và loại bỏ thanhdtn@pnt.edu.vn khỏi danh sách nội bộ', () => {
    const mixedList = [
      'bstien@pnt.edu.vn',
      'thanhdtn@pnt.edu.vn',
      'linhntm@pnt.edu.vn',
      'ngoainhanluc@gmail.com',
    ];
    const { validInternalEmails, blockedExternalEmails } = filterInternalRecipients(mixedList);

    expect(validInternalEmails).toEqual(['bstien@pnt.edu.vn', 'linhntm@pnt.edu.vn']);
    expect(blockedExternalEmails).toEqual(['thanhdtn@pnt.edu.vn', 'ngoainhanluc@gmail.com']);
  });
});

function makeUser(partial: Partial<UserRecord> & { user_id: string; email: string; ho_ten: string }): UserRecord {
  return {
    vai_tro: ['HANH_CHINH'],
    don_vi: 'HANH_CHINH',
    co_so: 'HH',
    bo_mon_id: '',
    la_nguoi_ngoai: false,
    kich_hoat: true,
    ...partial,
  };
}

describe('Danh sách KTV cụ thể có thể chọn (getAssignableTechnicians)', () => {
  const groupAccount = makeUser({
    user_id: 'U-CECICS-ALL',
    email: 'cecics@pnt.edu.vn',
    ho_ten: 'Toàn thể nhân sự Trung tâm CECICS',
    vai_tro: ['GIANG_VIEN', 'HANH_CHINH', 'LANH_DAO', 'KY_THUAT', 'DAO_TAO'],
  });
  const ktvTai = makeUser({
    user_id: 'U-2026-0030',
    email: 'taict@pnt.edu.vn',
    ho_ten: 'Cao Tấn Tải',
    vai_tro: ['KY_THUAT', 'HANH_CHINH'],
    don_vi: 'KY_THUAT',
  });
  const staffCuongNoRole = makeUser({
    user_id: 'U-2026-0033',
    email: 'cuongnt.ttmpls@pnt.edu.vn',
    ho_ten: 'Nguyễn Thái Cường',
    vai_tro: ['HANH_CHINH'],
    don_vi: 'HANH_CHINH',
  });
  const staffLuan = makeUser({
    user_id: 'U-2027-0011',
    email: 'bsminhluan@pnt.edu.vn',
    ho_ten: 'ThS.BS. Nguyễn Minh Luân',
    vai_tro: ['GIANG_VIEN'],
    don_vi: 'BO_MON',
  });
  const externalUser = makeUser({
    user_id: 'U-2026-0017',
    email: 'thanhdtn@pnt.edu.vn',
    ho_ten: 'TS. Đặng Trần Ngọc Thanh',
    vai_tro: ['LANH_DAO'],
    don_vi: 'BAN_LANH_DAO',
    la_nguoi_ngoai: true,
  });
  const inactiveKtv = makeUser({
    user_id: 'U-INACTIVE',
    email: 'phapmtt@pnt.edu.vn',
    ho_ten: 'Mai Trần Thái Pháp',
    vai_tro: ['KY_THUAT'],
    don_vi: 'KY_THUAT',
    kich_hoat: false,
  });

  it('luôn loại bỏ tài khoản nhóm U-CECICS-ALL khỏi danh sách KTV cá nhân', () => {
    expect(isGroupAccount(groupAccount)).toBe(true);
    expect(isDedicatedTechnician(groupAccount)).toBe(false);
    const res = getAssignableTechnicians([groupAccount, ktvTai, staffCuongNoRole, externalUser, inactiveKtv]);
    expect(res.all.map((u) => u.user_id)).not.toContain('U-CECICS-ALL');
    expect(res.all.map((u) => u.user_id)).not.toContain('U-2026-0017');
    expect(res.all.map((u) => u.user_id)).not.toContain('U-INACTIVE');
  });

  it('tách riêng nhóm KTV chuyên trách (primary) lên đầu và nhân sự CECICS hỗ trợ (fallback) bên dưới', () => {
    const res = getAssignableTechnicians([groupAccount, staffLuan, staffCuongNoRole, ktvTai]);
    expect(res.primary.map((u) => u.user_id)).toEqual(['U-2026-0030']);
    // Khối Hành chính/vận hành (Cường) được xếp trước khối Bộ môn (Luân)
    expect(res.fallback.map((u) => u.user_id)).toEqual(['U-2026-0033', 'U-2027-0011']);
    expect(res.all.map((u) => u.user_id)).toEqual(['U-2026-0030', 'U-2026-0033', 'U-2027-0011']);
  });

  it('loại bỏ người ngoài (la_nguoi_ngoai=true) ngay cả khi có vai trò/đơn vị KY_THUAT', () => {
    const externalKtv = makeUser({
      user_id: 'U-EXT-KTV',
      email: 'ext-ktv@example.com',
      ho_ten: 'KTV Ngoài CECICS',
      vai_tro: ['KY_THUAT'],
      don_vi: 'KY_THUAT',
      la_nguoi_ngoai: true,
    });
    expect(isDedicatedTechnician(externalKtv)).toBe(false);
    const res = getAssignableTechnicians([groupAccount, externalKtv, ktvTai]);
    expect(res.primary.map((u) => u.user_id)).toEqual(['U-2026-0030']);
    expect(res.all.map((u) => u.user_id)).not.toContain('U-EXT-KTV');
  });

  it('vẫn trả về danh sách nhân sự CECICS cụ thể khi chưa có user nào gắn cờ KY_THUAT trên Google Sheets', () => {
    const res = getAssignableTechnicians([groupAccount, staffLuan, staffCuongNoRole, externalUser]);
    expect(res.primary).toEqual([]);
    expect(res.fallback.map((u) => u.user_id)).toEqual(['U-2026-0033', 'U-2027-0011']);
    expect(res.all.length).toBe(2);
  });
});
