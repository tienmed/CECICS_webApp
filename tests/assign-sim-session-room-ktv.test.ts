import { describe, expect, it } from 'vitest';
import { buildMockSeed } from '../src/lib/mock-seed';
import { executeAction, DomainError, type DataStore } from '../src/core/mutations';
import { parseSimSessions, resolveSessionKtv, resolveSessionRoom } from '../src/core/sim-sessions';
import { addDaysYmd } from '../src/core/time';
import { ROLES, UNITS, type DatabaseSnapshot, type SimClassRecord } from '../src/core/types';

function createInMemoryStore(seed?: DatabaseSnapshot): DataStore {
  const db: DatabaseSnapshot = seed
    ? JSON.parse(JSON.stringify(seed))
    : buildMockSeed(new Date('2026-11-20T08:00:00.000Z'));
  return {
    getAll: () => db,
    append: (table, record) => {
      (db[table] as unknown[]).push(record);
    },
    update: (table, id, patch) => {
      const rows = db[table] as Record<string, unknown>[];
      const idKey =
        table === 'Users'
          ? 'user_id'
          : table === 'Sessions'
            ? 'session_id'
            : table === 'Rooms'
              ? 'room_id'
              : table === 'SwapRequests'
                ? 'swap_id'
                : table === 'SimClasses'
                  ? 'sim_id'
                  : table === 'Equipment'
                    ? 'equipment_id'
                    : table === 'Incidents'
                      ? 'incident_id'
                      : table === 'Escalations'
                        ? 'esc_id'
                        : table === 'Targets'
                          ? 'target_id'
                          : table === 'Notifications'
                            ? 'id'
                            : table === 'Settings'
                              ? 'khoa'
                              : 'row_id';
      const idx = rows.findIndex((r) => r[idKey] === id);
      if (idx === -1) throw new Error(`Record ${id} not found in ${table}`);
      rows[idx] = { ...rows[idx], ...patch };
      return rows[idx] as any;
    },
    removeByPredicate: (table, predicate) => {
      const rows = db[table] as Record<string, unknown>[];
      const filtered = rows.filter((r) => !predicate(r as any));
      (db as any)[table] = filtered;
    },
  };
}

describe('assignSimSessionRoomKtv — Gán phòng & KTV cho buổi mô phỏng trên /lich-giang', () => {
  const fixedNow = new Date('2026-11-20T08:00:00.000Z');
  const today = '2026-11-20';

  function setupMultiSessionSimClass(store: DataStore) {
    const db = store.getAll();
    const admin = db.Users.find((u) => u.kich_hoat && u.vai_tro.includes(ROLES.ADMIN))!;
    const ktvUsers = db.Users.filter(
      (u) => u.kich_hoat && (u.vai_tro.includes(ROLES.KY_THUAT) || u.don_vi === UNITS.KY_THUAT)
    );
    const adminStaff = db.Users.find(
      (u) => u.kich_hoat && u.vai_tro.includes(ROLES.HANH_CHINH) && !u.vai_tro.includes(ROLES.ADMIN)
    );
    const lecturerOnly = db.Users.find(
      (u) =>
        u.kich_hoat &&
        u.vai_tro.includes(ROLES.GIANG_VIEN) &&
        !u.vai_tro.includes(ROLES.ADMIN) &&
        !u.vai_tro.includes(ROLES.HANH_CHINH) &&
        !u.vai_tro.includes(ROLES.KY_THUAT)
    );
    const hhRooms = db.Rooms.filter((r) => r.kich_hoat && r.campus_id === 'HH');
    const day1 = addDaysYmd(today, 20);
    const day2 = addDaysYmd(today, 22);

    const created = executeAction(
      store,
      'createSimClass',
      {
        bo_mon_id: 'BM-NOI',
        giang_vien_phu_trach: 'BS. Nguyễn Văn A',
        doi_tuong_hoc_vien: 'Y4 Đa khoa',
        ngay: day1,
        gio_bd: '08:00',
        gio_kt: '11:30',
        campus_id: 'HH',
        buoi_hoc: 'Sáng',
        noi_dung: 'Thực hành Hồi sức tim phổi nâng cao (ACLS)',
        so_hoc_vien: 20,
        so_nhom: 2,
        danh_sach_buoi: [
          { buoi_so: 1, ngay: day1, buoi_hoc: 'Sáng', gio_bd: '08:00', gio_kt: '11:30' },
          { buoi_so: 2, ngay: day2, buoi_hoc: 'Chiều', gio_bd: '13:30', gio_kt: '16:30' },
        ],
      },
      admin.email,
      fixedNow
    );

    return {
      sim: created.data as SimClassRecord,
      admin,
      ktvUsers,
      adminStaff,
      lecturerOnly,
      hhRooms,
      day1,
      day2,
    };
  }

  it('1. Gán phòng & KTV riêng cho Buổi 1 trong khóa nhiều buổi mà không ảnh hưởng Buổi 2 và giữ nguyên thiết bị đã gán', () => {
    const store = createInMemoryStore();
    const { sim, ktvUsers, hhRooms } = setupMultiSessionSimClass(store);
    const ktv1 = ktvUsers[0];
    const room1 = hhRooms[0];

    // Giả lập đã có thiết bị gán sẵn cho lớp
    store.append('SimClassEquipment', {
      row_id: `${sim.sim_id}-eq-1`,
      sim_id: sim.sim_id,
      equipment_id: store.getAll().Equipment[0].equipment_id,
    });

    const res = executeAction(
      store,
      'assignSimSessionRoomKtv',
      {
        sim_id: sim.sim_id,
        buoi_so: 1,
        room_ids: [room1.room_id],
        ktv_phu_trach: ktv1.user_id,
        apply_to_all: false,
      },
      ktv1.email,
      fixedNow
    );

    const updated = res.data as SimClassRecord;
    const sessions = parseSimSessions(updated);
    expect(sessions).toHaveLength(2);
    expect(resolveSessionRoom(updated, sessions[0])).toBe(room1.room_id);
    expect(resolveSessionKtv(updated, sessions[0])).toBe(ktv1.user_id);
    expect(resolveSessionRoom(updated, sessions[1])).toBe('');
    expect(resolveSessionKtv(updated, sessions[1])).toBe('');

    // Đảm bảo không làm mất thiết bị đã gán trước đó
    const eqRows = store.getAll().SimClassEquipment.filter((e) => e.sim_id === sim.sim_id);
    expect(eqRows).toHaveLength(1);
  });

  it('2. Hành chính (assign_room) có thể gán phòng & KTV cho toàn khóa (apply_to_all = true)', () => {
    const store = createInMemoryStore();
    const { sim, adminStaff, admin, ktvUsers, hhRooms } = setupMultiSessionSimClass(store);
    const actor = adminStaff || admin;
    const ktv1 = ktvUsers[0];
    const roomIds = [hhRooms[0].room_id, hhRooms[1].room_id];

    const res = executeAction(
      store,
      'assignSimSessionRoomKtv',
      {
        sim_id: sim.sim_id,
        buoi_so: 1,
        room_ids: roomIds,
        ktv_phu_trach: ktv1.user_id,
        apply_to_all: true,
      },
      actor.email,
      fixedNow
    );

    const updated = res.data as SimClassRecord;
    const sessions = parseSimSessions(updated);
    expect(updated.room_id).toBe(roomIds.join(','));
    expect(updated.ktv_phu_trach).toBe(ktv1.user_id);
    for (const s of sessions) {
      expect(resolveSessionRoom(updated, s)).toBe(roomIds.join(','));
      expect(resolveSessionKtv(updated, s)).toBe(ktv1.user_id);
    }
  });

  it('3. Chặn giảng viên không có quyền Hành chính/Kỹ thuật gán phòng & KTV (FORBIDDEN)', () => {
    const store = createInMemoryStore();
    const { sim, lecturerOnly, ktvUsers, hhRooms } = setupMultiSessionSimClass(store);
    if (!lecturerOnly) return;

    expect(() =>
      executeAction(
        store,
        'assignSimSessionRoomKtv',
        {
          sim_id: sim.sim_id,
          buoi_so: 1,
          room_ids: [hhRooms[0].room_id],
          ktv_phu_trach: ktvUsers[0].user_id,
        },
        lecturerOnly.email,
        fixedNow
      )
    ).toThrow(DomainError);
  });

  it('4. Phát hiện xung đột phòng (ROOM_CONFLICT) với buổi giảng đã đặt cùng khung giờ', () => {
    const store = createInMemoryStore();
    const { sim, admin, ktvUsers, hhRooms, day1 } = setupMultiSessionSimClass(store);
    const room1 = hhRooms[0];

    // Tạo một buổi giảng chiếm sẵn room1 vào đúng khung giờ day1 08:00-10:30
    store.append('Sessions', {
      session_id: 'S-CONFLICT-TEST',
      loai: 'Giảng dạy',
      he: 'ĐH',
      hoc_phan: 'Nội khoa',
      bai_giang: 'Khám tim mạch',
      lop: 'Y4A',
      ngay: day1,
      gio_bd: '08:00',
      gio_kt: '10:30',
      campus_id: 'HH',
      giang_vien_id: admin.user_id,
      room_id: room1.room_id,
      rsvp: 'Đã đồng ý',
      trang_thai: 'Kế hoạch',
      calendar_event_id: '',
      ghi_chu: '',
      tao_boi: admin.user_id,
      cap_nhat_luc: fixedNow.toISOString(),
    });

    try {
      executeAction(
        store,
        'assignSimSessionRoomKtv',
        {
          sim_id: sim.sim_id,
          buoi_so: 1,
          room_ids: [room1.room_id],
          ktv_phu_trach: ktvUsers[0].user_id,
          apply_to_all: false,
        },
        admin.email,
        fixedNow
      );
      expect.unreachable('Phải ném lỗi ROOM_CONFLICT');
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe('ROOM_CONFLICT');
    }
  });

  it('5. Khóa không cho đổi phòng/KTV của buổi mô phỏng đã diễn ra (CLASS_LOCKED)', () => {
    const store = createInMemoryStore();
    const { sim, admin, ktvUsers, hhRooms, day2 } = setupMultiSessionSimClass(store);
    const afterDay2 = new Date(`${day2}T18:00:00+07:00`);

    try {
      executeAction(
        store,
        'assignSimSessionRoomKtv',
        {
          sim_id: sim.sim_id,
          buoi_so: 1,
          room_ids: [hhRooms[0].room_id],
          ktv_phu_trach: ktvUsers[0].user_id,
          apply_to_all: false,
        },
        admin.email,
        afterDay2
      );
      expect.unreachable('Phải ném lỗi CLASS_LOCKED');
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe('CLASS_LOCKED');
    }
  });
});
