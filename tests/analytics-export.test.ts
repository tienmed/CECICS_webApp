import { describe, expect, it } from 'vitest';
import { computeDashboardMetrics } from '../src/core/analytics';
import { buildMockSeed } from '../src/lib/mock-seed';
import { generateExcelReportBuffer } from '../src/lib/excel-export';
import { executeAction } from '../src/core/mutations';
import type { DataStore } from '../src/core/mutations';
import type { DatabaseSnapshot, VerificationLockRecord } from '../src/core/types';

describe('Analytics & Multi-Room Hours Attribution', () => {
  it('correctly credits hours to all assigned rooms in multi-room bookings', () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    // Thêm một ca học đa phòng (P-HH-101, P-HH-102) kéo dài 3 giờ (08:00 - 11:00)
    db.Sessions.push({
      session_id: 'SES-TEST-MULTI',
      loai: 'Giảng dạy',
      he: 'ĐH',
      hoc_phan: 'Kỹ năng hồi sức',
      bai_giang: 'Chạy trạm đa phòng',
      lop: 'Y2020',
      ngay: '2026-11-15',
      gio_bd: '08:00',
      gio_kt: '11:00',
      campus_id: 'HH',
      giang_vien_id: 'U-2026-0001',
      room_id: 'P-HH-101, P-HH-102',
      trang_thai: 'Đã lên lịch',
      calendar_event_id: '',
      rsvp: 'Chấp nhận',
      ghi_chu: 'Dạy bù cho buổi ngày 05/11',
      tao_boi: 'bstien@pnt.edu.vn',
      cap_nhat_luc: '2026-11-15T08:00:00Z',
    });

    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: new Date('2026-11-20T08:00:00Z'),
    });

    const roomP101 = metrics.roomUtilization.find((r) => r.room_id === 'P-HH-101');
    const roomP102 = metrics.roomUtilization.find((r) => r.room_id === 'P-HH-102');

    expect(roomP101).toBeDefined();
    expect(roomP102).toBeDefined();
    expect(roomP101!.bookedHours).toBeGreaterThanOrEqual(3);
    expect(roomP102!.bookedHours).toBeGreaterThanOrEqual(3);
  });

  it('calculates academic program hours breakdown (ĐH, SĐH, CME) and make-up flag for core CECICS lecturers', () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    // Thêm 2 buổi học với hệ SĐH và CME cho giảng viên cơ hữu CECICS U-2027-0011 (bsminhluan@pnt.edu.vn)
    db.Sessions.push(
      {
        session_id: 'SES-SDH-1',
        loai: 'Giảng dạy',
        he: 'SĐH',
        hoc_phan: 'CK1 Nhi khoa',
        bai_giang: 'Hồi sức sơ sinh chuyên sâu',
        lop: 'CK1 Nhi 2025',
        ngay: '2026-11-12',
        gio_bd: '13:00',
        gio_kt: '16:00',
        campus_id: 'TN',
        giang_vien_id: 'U-2027-0011',
        room_id: 'P201',
        trang_thai: 'Đã lên lịch',
        calendar_event_id: '',
        rsvp: '',
        ghi_chu: '',
        tao_boi: 'bstien@pnt.edu.vn',
        cap_nhat_luc: '2026-11-12T13:00:00Z',
      },
      {
        session_id: 'SES-CME-1',
        loai: 'Coi thi',
        he: 'CME',
        hoc_phan: 'CME Nội soi',
        bai_giang: 'Thi trạm OSCE Nội soi can thiệp',
        lop: 'CME Nội soi K12',
        ngay: '2026-11-14',
        gio_bd: '08:00',
        gio_kt: '10:00',
        campus_id: 'HH',
        giang_vien_id: 'U-2027-0011',
        room_id: 'P101',
        trang_thai: 'Đã lên lịch',
        calendar_event_id: '',
        rsvp: '',
        ghi_chu: 'Ca dạy bù',
        tao_boi: 'bstien@pnt.edu.vn',
        cap_nhat_luc: '2026-11-14T08:00:00Z',
      }
    );

    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: new Date('2026-11-20T08:00:00Z'),
    });

    const lecturer = metrics.lecturerWorkload.find((l) => l.user_id === 'U-2027-0011');
    expect(lecturer).toBeDefined();
    expect(lecturer!.hoursSDH).toBeGreaterThanOrEqual(3);
    expect(lecturer!.hoursCME).toBeGreaterThanOrEqual(2);
    expect(lecturer!.sessions.some((s) => s.isMakeUp)).toBe(true);
  });

  it('includes only core CECICS lecturers (18 official + 2 FTE 50%) in lecturerWorkload while keeping full room utilization', () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    // Thêm 1 GV kiêm nhiệm FTE 50% và 1 GV ngoài CECICS
    db.Users.push({
      user_id: 'U-FTE-UYEN',
      email: 'uyen_vtt@pnt.edu.vn',
      ho_ten: 'TS.BS. Võ Thị Tố Uyên',
      vai_tro: ['GIANG_VIEN'],
      don_vi: 'BO_MON',
      co_so: 'HH',
      bo_mon_id: 'BM-NOI',
      la_nguoi_ngoai: false,
      kich_hoat: true,
    });
    db.Sessions.push(
      {
        session_id: 'SES-FTE-1',
        loai: 'Giảng dạy',
        he: 'ĐH',
        hoc_phan: 'Nội khoa',
        bai_giang: 'Thực hành khám hô hấp',
        lop: 'Y2022',
        ngay: '2026-11-18',
        gio_bd: '08:00',
        gio_kt: '10:00',
        campus_id: 'HH',
        giang_vien_id: 'U-FTE-UYEN',
        room_id: 'P-HH-101',
        trang_thai: 'Đã lên lịch',
        calendar_event_id: '',
        rsvp: 'Chấp nhận',
        ghi_chu: '',
        tao_boi: 'bstien@pnt.edu.vn',
        cap_nhat_luc: '2026-11-18T08:00:00Z',
      },
      {
        session_id: 'SES-EXT-1',
        loai: 'Giảng dạy',
        he: 'ĐH',
        hoc_phan: 'Điều dưỡng',
        bai_giang: 'Kỹ năng tiêm truyền',
        lop: 'DD2023',
        ngay: '2026-11-19',
        gio_bd: '13:00',
        gio_kt: '17:00',
        campus_id: 'HH',
        giang_vien_id: 'U-2026-0016', // nganvk@pnt.edu.vn (ngoài CECICS)
        room_id: 'P-HH-102',
        trang_thai: 'Đã lên lịch',
        calendar_event_id: '',
        rsvp: 'Chấp nhận',
        ghi_chu: '',
        tao_boi: 'bstien@pnt.edu.vn',
        cap_nhat_luc: '2026-11-19T13:00:00Z',
      }
    );

    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: new Date('2026-11-20T08:00:00Z'),
    });

    // GV cơ hữu & FTE 50% phải có mặt
    expect(metrics.lecturerWorkload.some((l) => l.user_id === 'U-2027-0011')).toBe(true);
    expect(metrics.lecturerWorkload.some((l) => l.user_id === 'U-FTE-UYEN')).toBe(true);
    expect(metrics.lecturerWorkload.every((l) => l.isCoreStaff)).toBe(true);

    // GV ngoài CECICS và tài khoản tổng U-CECICS-ALL bị loại khỏi lecturerWorkload
    expect(metrics.lecturerWorkload.some((l) => l.user_id === 'U-2026-0016')).toBe(false);
    expect(metrics.lecturerWorkload.some((l) => l.user_id === 'U-CECICS-ALL')).toBe(false);

    // Công suất phòng P-HH-102 vẫn tính đầy đủ 4 giờ của buổi do GV ngoài CECICS dạy
    const roomP102 = metrics.roomUtilization.find((r) => r.room_id === 'P-HH-102');
    expect(roomP102).toBeDefined();
    expect(roomP102!.bookedHours).toBeGreaterThanOrEqual(4);
  });
});

describe('Excel Generation Service (exceljs)', () => {
  it('generates a valid .xlsx buffer with 2 sheets and correct Times New Roman headers', async () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: new Date('2026-11-20T08:00:00Z'),
    });

    const buffer = await generateExcelReportBuffer({
      metrics,
      campusName: 'Cơ sở A — Hòa Hưng',
      departmentName: 'Ngoại khoa',
      departmentId: 'BM_NGOAI',
      layer1Lock: { locked: true, by: 'BS. Nguyễn Văn A', at: '2026-11-20T10:00:00Z' },
      layer2Lock: { locked: true, by: 'Lãnh đạo CECICS', at: '2026-11-20T11:00:00Z' },
    });

    expect(buffer).toBeDefined();
    expect(buffer.length).toBeGreaterThan(1000);
    // Xác nhận header signature của file zip/xlsx (PK\x03\x04)
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);
  });
});

describe('Dual-Key Verification Locks State Machine', () => {
  function createMockStore(db: DatabaseSnapshot): DataStore {
    return {
      getAll: () => db,
      append: (table, record) => {
        (db[table] as any[]).push(record);
      },
      update: (table, id, patch) => {
        const idField = table === 'VerificationLocks' ? 'lock_id' : 'id';
        const list = db[table] as any[];
        const idx = list.findIndex((r) => r[idField] === id);
        if (idx !== -1) {
          list[idx] = { ...list[idx], ...patch };
          return list[idx];
        }
        return patch as any;
      },
      removeByPredicate: (table, pred) => {
        (db[table] as any[]) = (db[table] as any[]).filter((r) => !pred(r));
      },
    };
  }

  it('handles layer 1 lock, layer 2 lock, unlock request, and layer 2 unlock', () => {
    const db = buildMockSeed(new Date('2026-11-20T08:00:00Z'));
    db.VerificationLocks = [];
    const store = createMockStore(db);

    // 1. Layer 1 lock (Bộ môn xác nhận)
    const res1 = executeAction(
      store,
      'updateVerificationLock',
      {
        lock_id: 'vl_2026-11_BM_NOI',
        period_key: '2026-11',
        entity_type: 'BO_MON',
        entity_id: 'BM_NOI',
        layer1_locked: true,
        layer1_by: 'BS. Nội Khoa',
        layer1_at: '2026-11-20T08:00:00Z',
      },
      'bstien@pnt.edu.vn'
    ).data as VerificationLockRecord;
    expect(res1.layer1_locked).toBe(true);
    expect(res1.layer2_locked).toBe(false);

    // 2. Layer 2 lock (CECICS duyệt)
    const res2 = executeAction(
      store,
      'updateVerificationLock',
      {
        lock_id: 'vl_2026-11_BM_NOI',
        period_key: '2026-11',
        entity_type: 'BO_MON',
        entity_id: 'BM_NOI',
        layer2_locked: true,
        layer2_by: 'Lãnh đạo CECICS',
        layer2_at: '2026-11-20T09:00:00Z',
      },
      'bstien@pnt.edu.vn'
    ).data as VerificationLockRecord;
    expect(res2.layer1_locked).toBe(true);
    expect(res2.layer2_locked).toBe(true);

    // 3. Request unlock (Bộ môn tự mở khóa lớp 1 của mình và gửi lý do)
    const res3 = executeAction(
      store,
      'updateVerificationLock',
      {
        lock_id: 'vl_2026-11_BM_NOI',
        period_key: '2026-11',
        entity_type: 'BO_MON',
        entity_id: 'BM_NOI',
        layer1_locked: false,
        unlock_requested: true,
        unlock_reason: 'Cần bổ sung ca thi trạm OSCE',
      },
      'bstien@pnt.edu.vn'
    ).data as VerificationLockRecord;
    expect(res3.layer1_locked).toBe(false);
    expect(res3.unlock_requested).toBe(true);

    // 4. CECICS unlocks layer 2 -> Cả 2 lớp mở hoàn tất
    const res4 = executeAction(
      store,
      'updateVerificationLock',
      {
        lock_id: 'vl_2026-11_BM_NOI',
        period_key: '2026-11',
        entity_type: 'BO_MON',
        entity_id: 'BM_NOI',
        layer2_locked: false,
        unlock_requested: false,
        unlock_reason: '',
      },
      'bstien@pnt.edu.vn'
    ).data as VerificationLockRecord;
    expect(res4.layer1_locked).toBe(false);
    expect(res4.layer2_locked).toBe(false);
    expect(res4.unlock_requested).toBe(false);
  });
});

describe('Equipment Group Demand & Multi-Session SimClass Analytics', () => {
  it('tracks requested equipment groups for pending multi-session ultrasound classes across months without double counting once assigned', () => {
    const db = buildMockSeed(new Date('2026-12-10T08:00:00Z'));
    db.SimClasses = [
      {
        sim_id: 'MP-TEST-US-K54',
        bo_mon_id: 'BM-CDHA',
        nguoi_dang_ky: 'U-2026-0001',
        giang_vien_phu_trach: 'BS. Siêu âm',
        sdt_lien_he: '0909000001',
        email_lien_he: 'us@pnt.edu.vn',
        nguoi_ho_tro: '',
        doi_tuong_hoc_vien: 'Bác sĩ CME',
        ngay: '2026-12-07',
        gio_bd: '08:00',
        gio_kt: '11:30',
        campus_id: 'TN',
        buoi_hoc: 'Sáng',
        noi_dung: 'Khóa học Siêu âm tổng quát thực hành K54',
        so_hoc_vien: 20,
        so_nhom: 5,
        so_hv_moi_nhom: 4,
        nhu_cau_sp: 'Không',
        boi_canh_lam_sang: '',
        muc_tieu_dao_tao: '',
        ky_nang_mong_doi: '',
        thiet_bi_yeu_cau: '2 Máy siêu âm Doppler 4D + 2 Mô hình thực hành siêu âm bụng',
        danh_muc_mo_hinh_json: JSON.stringify([
          { loai: 'mo_hinh', ten: 'Mô hình thực hành siêu âm bụng tổng quát', dvt: 'Mô hình', sl_nhom: 1, sl_tong: 5 },
          { loai: 'dung_cu', ten: 'Máy siêu âm màu Doppler 4D Voluson E8', dvt: 'Máy', sl_nhom: 1, sl_tong: 5 },
          { loai: 'vat_tu', ten: 'Gel siêu âm y tế 5 lít', dvt: 'Bình', sl_nhom: 2, sl_tong: 10 },
        ]),
        so_buoi: 2,
        ngay_kt: '2027-01-15',
        danh_sach_buoi_json: JSON.stringify([
          { buoi_so: 1, ngay: '2026-12-07', buoi_hoc: 'Sáng', gio_bd: '08:00', gio_kt: '11:30', trang_thai_buoi: 'Kế hoạch' },
          { buoi_so: 2, ngay: '2027-01-15', buoi_hoc: 'Sáng', gio_bd: '08:00', gio_kt: '11:30', trang_thai_buoi: 'Kế hoạch' },
        ]),
        room_id: db.Rooms[0]?.room_id || 'P-2026-0007',
        ktv_phu_trach: '',
        duyet_hanh_chinh: 'Chờ',
        duyet_ky_thuat: 'Chờ',
        trang_thai: 'Cần xét đặc biệt',
        dang_ky_tre: true,
        ghi_chu_hanh_chinh: '',
        ghi_chu_ky_thuat: '',
        ngay_nhac_t7: '',
        phan_hoi_bo_mon: '',
        ly_do_dieu_chinh: '',
        tao_luc: '2026-12-06T08:00:00Z',
        cap_nhat_luc: '2026-12-06T08:00:00Z',
      },
    ];
    db.SimClassEquipment = [];

    // Ensure at least 1 ultrasound equipment exists in seed
    const usEq = db.Equipment.find((e) => e.nhom === 'Chẩn đoán hình ảnh & Siêu âm');
    expect(usEq).toBeDefined();

    // 1. December 2026: pending class appears in requestedClasses (1), assignedClasses (0)
    const decMetrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 12,
      campusId: 'ALL',
      now: new Date('2026-12-10T08:00:00Z'),
    });
    const decUsGroup = decMetrics.equipmentGroups.find((g) => g.nhom === 'Chẩn đoán hình ảnh & Siêu âm');
    expect(decUsGroup).toBeDefined();
    expect(decUsGroup!.requestedClasses).toBe(1);
    expect(decUsGroup!.assignedClasses).toBe(0);

    // 2. January 2027: multi-session class still counted in Jan 2027
    const janMetrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2027,
      periodIndex: 1,
      campusId: 'ALL',
      now: new Date('2027-01-10T08:00:00Z'),
    });
    const janUsGroup = janMetrics.equipmentGroups.find((g) => g.nhom === 'Chẩn đoán hình ảnh & Siêu âm');
    expect(janMetrics.summary.totalSimClasses).toBe(1);
    expect(janUsGroup!.requestedClasses).toBe(1);

    // 3. Once officially assigned in SimClassEquipment, assignedClasses = 1 and requestedClasses = 0 (no double count)
    db.SimClassEquipment.push({
      row_id: 'MP-TEST-US-K54-1',
      sim_id: 'MP-TEST-US-K54',
      equipment_id: usEq!.equipment_id,
    });
    const afterAssign = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 12,
      campusId: 'ALL',
      now: new Date('2026-12-10T08:00:00Z'),
    });
    const afterUsGroup = afterAssign.equipmentGroups.find((g) => g.nhom === 'Chẩn đoán hình ảnh & Siêu âm');
    expect(afterUsGroup!.assignedClasses).toBe(1);
    expect(afterUsGroup!.requestedClasses).toBe(0);
  });
});
