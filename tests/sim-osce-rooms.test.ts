import { describe, expect, it } from 'vitest';
import { createMemoryDataStore } from '../src/core/memory-store';
import { executeAction } from '../src/core/mutations';
import { parseOsceRoomConfigs, syncOsceRoomConfigs, validateOsceRoomConfigs } from '../src/core/sim-sessions';
import { ROLES, UNITS, type DatabaseSnapshot, type UserRecord } from '../src/core/types';
import { generateSimClassEOfficeHtml } from '../src/lib/sim-pdf';

function makeDb(): { db: DatabaseSnapshot; lecturer: UserRecord; tech: UserRecord } {
  const lecturer: UserRecord = {
    user_id: 'U-GV1',
    email: 'gv1@pnt.edu.vn',
    ho_ten: 'BS. Nguyễn Văn A',
    vai_tro: [ROLES.GIANG_VIEN, ROLES.DAU_MOI_BO_MON],
    don_vi: UNITS.BO_MON,
    co_so: 'HH',
    bo_mon_id: 'BM-NOI',
    la_nguoi_ngoai: false,
    kich_hoat: true,
  };
  const tech: UserRecord = {
    user_id: 'U-KTV1',
    email: 'ktv1@pnt.edu.vn',
    ho_ten: 'CN. Kỹ Thuật',
    vai_tro: [ROLES.KY_THUAT],
    don_vi: UNITS.KY_THUAT,
    co_so: 'HH',
    bo_mon_id: '',
    la_nguoi_ngoai: false,
    kich_hoat: true,
  };
  const db = {
    Users: [lecturer, tech],
    Campuses: [{ campus_id: 'HH', ten: 'Hòa Hưng', dia_chi: '02 Dương Quang Trung' }],
    Rooms: [
      { room_id: 'R-OSCE-1', campus_id: 'HH', ten: 'Phòng OSCE 01', loai: 'OSCE', suc_chua: 12, kich_hoat: true },
      { room_id: 'R-OSCE-2', campus_id: 'HH', ten: 'Phòng OSCE 02', loai: 'OSCE', suc_chua: 12, kich_hoat: true },
      { room_id: 'R-OSCE-3', campus_id: 'HH', ten: 'Phòng OSCE 03', loai: 'OSCE', suc_chua: 12, kich_hoat: true },
    ],
    Departments: [{ bo_mon_id: 'BM-NOI', ten: 'Bộ môn Nội', dau_moi_user_id: 'U-GV1' }],
    Sessions: [],
    SwapRequests: [],
    SimClasses: [],
    SimClassEquipment: [],
    EquipmentCatalogs: [],
    Consumables: [],
    SimClassConsumables: [],
    ConsumableTransactions: [],
    Equipment: [],
    EquipmentMaintenance: [],
    Incidents: [],
    IncidentImpacts: [],
    Escalations: [],
    Targets: [],
    Notifications: [],
    AuditLog: [],
    Settings: [{ khoa: 'HAN_DANG_KY_MO_PHONG_NGAY', gia_tri: '14', mo_ta: '' }],
    Outbox: [],
  } as unknown as DatabaseSnapshot;
  return { db, lecturer, tech };
}

describe('Đăng ký nhiều phòng OSCE & gắn nội dung từng phòng', () => {
  it('syncOsceRoomConfigs giữ nguyên nội dung phòng cũ và thêm/bỏ phòng đúng thứ tự', () => {
    const existing = [
      { room_id: 'R-OSCE-1', kich_ban: 'Trạm 1', benh_nhan_chuan: 'BNC Nam', thiet_bi_mo_hinh: 'SimMan' },
      { room_id: 'R-OSCE-2', kich_ban: 'Trạm 2', benh_nhan_chuan: 'BNC Nữ', thiet_bi_mo_hinh: 'ECG' },
    ];
    const synced = syncOsceRoomConfigs(['R-OSCE-2', 'R-OSCE-3'], existing);
    expect(synced).toEqual([
      { room_id: 'R-OSCE-2', kich_ban: 'Trạm 2', benh_nhan_chuan: 'BNC Nữ', thiet_bi_mo_hinh: 'ECG' },
      { room_id: 'R-OSCE-3', kich_ban: '', benh_nhan_chuan: '', thiet_bi_mo_hinh: '' },
    ]);
  });

  it('validateOsceRoomConfigs không bắt buộc khi chọn <= 1 phòng, bắt buộc đủ 3 mục khi chọn >= 2 phòng', () => {
    expect(validateOsceRoomConfigs(['R-OSCE-1'], [])).toBeNull();
    const err = validateOsceRoomConfigs(
      ['R-OSCE-1', 'R-OSCE-2'],
      [{ room_id: 'R-OSCE-1', kich_ban: 'Trạm 1', benh_nhan_chuan: 'BNC 1', thiet_bi_mo_hinh: 'Mô hình 1' }],
      new Map([['R-OSCE-2', 'Phòng OSCE 02']])
    );
    expect(err).toContain('Phòng OSCE 02');
    expect(err).toContain('Kịch bản');
    expect(err).toContain('Bệnh nhân chuẩn');
    expect(err).toContain('Thiết bị/Mô hình');
  });

  it('createSimClass cho đăng ký nhiều phòng OSCE và lưu đầy đủ cấu hình từng phòng', () => {
    const { db, lecturer } = makeDb();
    const store = createMemoryDataStore(db);
    const res = executeAction(
      store,
      'createSimClass',
      {
        campus_id: 'HH',
        ngay: '2026-12-20',
        gio_bd: '08:00',
        gio_kt: '11:30',
        noi_dung: 'Thi chạy trạm OSCE Nội khoa Y5',
        so_hoc_vien: 24,
        room_ids: ['R-OSCE-1', 'R-OSCE-2'],
        osce_room_configs: [
          {
            room_id: 'R-OSCE-1',
            kich_ban: 'Trạm 1: Khai thác bệnh sử đau ngực cấp',
            benh_nhan_chuan: '1 BNC nam 55 tuổi',
            thiet_bi_mo_hinh: 'Máy đo ECG + Ống nghe',
          },
          {
            room_id: 'R-OSCE-2',
            kich_ban: 'Trạm 2: Xử trí suy hô hấp cấp (SpO2 < 90%)',
            benh_nhan_chuan: 'Không dùng BNC',
            thiet_bi_mo_hinh: 'SimMan 3G + Bộ đặt nội khí quản',
          },
        ],
      },
      lecturer.email,
      new Date('2026-12-01T08:00:00+07:00')
    );

    const created = res.data as { sim_id: string; room_id: string; cau_hinh_phong_osce_json?: string };
    expect(created.room_id).toBe('R-OSCE-1,R-OSCE-2');
    const parsed = parseOsceRoomConfigs(created.cau_hinh_phong_osce_json);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].kich_ban).toContain('đau ngực cấp');
    expect(parsed[1].thiet_bi_mo_hinh).toContain('SimMan 3G');

    // Xuất PDF E-Office phải hiển thị bảng phân bổ từng phòng OSCE
    const html = generateSimClassEOfficeHtml({
      simClass: db.SimClasses[0],
      department: db.Departments[0],
      rooms: db.Rooms,
    });
    expect(html).toContain('PHÂN BỔ NỘI DUNG TỪNG PHÒNG OSCE (2 PHÒNG)');
    expect(html).toContain('Phòng OSCE 01');
    expect(html).toContain('SimMan 3G');
    expect(html).toContain('SpO2 &lt; 90%');
  });

  it('createSimClass từ chối khi chọn >= 2 phòng OSCE nhưng thiếu nội dung của một phòng', () => {
    const { db, lecturer } = makeDb();
    const store = createMemoryDataStore(db);
    expect(() =>
      executeAction(
        store,
        'createSimClass',
        {
          campus_id: 'HH',
          ngay: '2026-12-20',
          gio_bd: '08:00',
          gio_kt: '11:30',
          noi_dung: 'Thi chạy trạm OSCE thiếu cấu hình',
          so_hoc_vien: 24,
          room_ids: ['R-OSCE-1', 'R-OSCE-2'],
          osce_room_configs: [
            {
              room_id: 'R-OSCE-1',
              kich_ban: 'Trạm 1',
              benh_nhan_chuan: 'BNC 1',
              thiet_bi_mo_hinh: 'Mô hình 1',
            },
            {
              room_id: 'R-OSCE-2',
              kich_ban: 'Trạm 2',
              benh_nhan_chuan: '',
              thiet_bi_mo_hinh: 'Mô hình 2',
            },
          ],
        },
        lecturer.email,
        new Date('2026-12-01T08:00:00+07:00')
      )
    ).toThrow(/Bệnh nhân chuẩn/);
  });

  it('reviewSimClassTech cập nhật danh sách phòng OSCE và cấu hình tương ứng', () => {
    const { db, lecturer, tech } = makeDb();
    const store = createMemoryDataStore(db);
    const created = executeAction(
      store,
      'createSimClass',
      {
        campus_id: 'HH',
        ngay: '2026-12-20',
        gio_bd: '08:00',
        gio_kt: '11:30',
        noi_dung: 'Thực hành OSCE 2 phòng',
        so_hoc_vien: 20,
      },
      lecturer.email,
      new Date('2026-12-01T08:00:00+07:00')
    ).data as { sim_id: string };

    const reviewed = executeAction(
      store,
      'reviewSimClassTech',
      {
        sim_id: created.sim_id,
        decision: 'Đã duyệt',
        room_ids: ['R-OSCE-1', 'R-OSCE-3'],
        osce_room_configs: [
          { room_id: 'R-OSCE-1', kich_ban: 'Trạm A', benh_nhan_chuan: 'BNC A', thiet_bi_mo_hinh: 'TB A' },
          { room_id: 'R-OSCE-3', kich_ban: 'Trạm C', benh_nhan_chuan: 'BNC C', thiet_bi_mo_hinh: 'TB C' },
        ],
      },
      tech.email,
      new Date('2026-12-02T09:00:00+07:00')
    ).data as { room_id: string; cau_hinh_phong_osce_json?: string };

    expect(reviewed.room_id).toBe('R-OSCE-1,R-OSCE-3');
    expect(parseOsceRoomConfigs(reviewed.cau_hinh_phong_osce_json)).toHaveLength(2);
  });
});
