import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type BncAssignment,
  type StandardizedPatient,
  bncDedupKey,
  computeBncAnalytics,
  findBncScheduleConflicts,
  parseBulkBncText,
} from '@/core/bnc-types';

describe('Standardized Patients (BNC) 2026', () => {
  it('chứa đúng 43 BNC ký hợp đồng 2026 chuẩn hóa NFC và đang hoạt động', () => {
    const file = path.resolve(process.cwd(), 'data', 'standardized_patients.json');
    const items = JSON.parse(fs.readFileSync(file, 'utf8')) as StandardizedPatient[];

    expect(items).toHaveLength(43);
    expect(items.filter((p) => p.gioi_tinh === 'Nam')).toHaveLength(16);
    expect(items.filter((p) => p.gioi_tinh === 'Nữ')).toHaveLength(27);
    expect(items.every((p) => p.trang_thai === 'Đang hoạt động')).toBe(true);
    expect(items.every((p) => p.ho_ten === p.ho_ten.normalize('NFC').trim())).toBe(true);

    const uniqueKeys = new Set(items.map((p) => bncDedupKey(p.ho_ten, p.nam_sinh)));
    expect(uniqueKeys.size).toBe(43);
  });

  it('parseBulkBncText nhận diện chuẩn mẫu Excel 2 cột NAM/NỮ và mẫu 1 cột', () => {
    const sample = [
      'STT\tHỌ VÀ TÊN \tGIỚI TÍNH\t\tNĂM SINH ',
      '\t\tNAM\tNỮ\t',
      '1\tĐỗ Ngọc Hà\tx\t\t1955',
      '17\tThái Thị Mỹ Hoàng\t\tx\t1961',
      'Nguyễn Văn Test\tNam\t1988\t0909123456\tOSCE Nội',
    ].join('\n');

    const { rows, skipped } = parseBulkBncText(sample);
    expect(skipped).toHaveLength(0);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ ho_ten: 'Đỗ Ngọc Hà', gioi_tinh: 'Nam', nam_sinh: 1955 });
    expect(rows[1]).toMatchObject({ ho_ten: 'Thái Thị Mỹ Hoàng', gioi_tinh: 'Nữ', nam_sinh: 1961 });
    expect(rows[2]).toMatchObject({
      ho_ten: 'Nguyễn Văn Test',
      gioi_tinh: 'Nam',
      nam_sinh: 1988,
      so_dien_thoai: '0909123456',
      ghi_chu: 'OSCE Nội',
    });
  });

  it('findBncScheduleConflicts phát hiện đúng trùng giờ và bỏ qua buổi không giao thoa', () => {
    const existing: BncAssignment[] = [
      {
        assignment_id: 'A1',
        target_kind: 'sim_class',
        target_id: 'SIM-1',
        ngay: '2026-12-15',
        gio_bd: '07:30',
        gio_kt: '11:30',
        tieu_de_buoi: 'Khám tim mạch',
        lop: 'Y2023A',
        phong: 'P801',
        bnc_id: 'BNC-2026-001',
        vai_dien: 'Bệnh nhân đau ngực',
        ghi_chu: '',
        trang_thai: 'Đã điều phối',
        tao_boi: 'cecics@pnt.edu.vn',
        tao_luc: '',
        cap_nhat_luc: '',
      },
      {
        assignment_id: 'A2',
        target_kind: 'session',
        target_id: 'SES-2',
        ngay: '2026-12-15',
        gio_bd: '13:30',
        gio_kt: '16:30',
        tieu_de_buoi: 'Coi thi OSCE',
        lop: 'Y2023B',
        phong: 'P802',
        bnc_id: 'BNC-2026-002',
        vai_dien: '',
        ghi_chu: '',
        trang_thai: 'Đã hủy',
        tao_boi: 'cecics@pnt.edu.vn',
        tao_luc: '',
        cap_nhat_luc: '',
      },
    ];

    // Trùng khung giờ 09:00-12:00 với 07:30-11:30
    const c1 = findBncScheduleConflicts(existing, ['BNC-2026-001'], '2026-12-15', '09:00', '12:00');
    expect(c1).toHaveLength(1);
    expect(c1[0].bnc_id).toBe('BNC-2026-001');

    // Tiếp giáp 11:30-13:30 -> không trùng
    const c2 = findBncScheduleConflicts(existing, ['BNC-2026-001'], '2026-12-15', '11:30', '13:30');
    expect(c2).toHaveLength(0);

    // Bỏ qua chính buổi SIM-1 đang chỉnh sửa
    const c3 = findBncScheduleConflicts(existing, ['BNC-2026-001'], '2026-12-15', '08:00', '10:00', {
      target_kind: 'sim_class',
      target_id: 'SIM-1',
    });
    expect(c3).toHaveLength(0);

    // Bỏ qua phân công Đã hủy
    const c4 = findBncScheduleConflicts(existing, ['BNC-2026-002'], '2026-12-15', '14:00', '15:00');
    expect(c4).toHaveLength(0);
  });

  it('computeBncAnalytics tính chính xác cơ cấu giới tính, nhóm tuổi và hoạt động', () => {
    const file = path.resolve(process.cwd(), 'data', 'standardized_patients.json');
    const items = JSON.parse(fs.readFileSync(file, 'utf8')) as StandardizedPatient[];
    const sampleAssigns: BncAssignment[] = [
      {
        assignment_id: 'A-PAST',
        target_kind: 'sim_class',
        target_id: 'SIM-1',
        ngay: '2026-11-20',
        gio_bd: '07:30',
        gio_kt: '11:30',
        tieu_de_buoi: 'OSCE Nội',
        lop: 'Y2023A',
        phong: 'P801',
        bnc_id: 'BNC-2026-001',
        vai_dien: 'Đau ngực',
        ghi_chu: '',
        trang_thai: 'Đã điều phối',
        tao_boi: 'cecics@pnt.edu.vn',
        tao_luc: '',
        cap_nhat_luc: '',
      },
      {
        assignment_id: 'A-FUT',
        target_kind: 'session',
        target_id: 'SES-2',
        ngay: '2026-12-18',
        gio_bd: '13:30',
        gio_kt: '16:00',
        tieu_de_buoi: 'Thực hành Sản',
        lop: 'Y2023B',
        phong: 'P802',
        bnc_id: 'BNC-2026-017',
        vai_dien: '',
        ghi_chu: '',
        trang_thai: 'Đã điều phối',
        tao_boi: 'cecics@pnt.edu.vn',
        tao_luc: '',
        cap_nhat_luc: '',
      },
    ];
    const summary = computeBncAnalytics(items, sampleAssigns, '2026-12-10');
    expect(summary.activePatients).toBe(43);
    expect(summary.gender.male).toBe(16);
    expect(summary.gender.female).toBe(27);
    expect(summary.ageStats.groups.reduce((s, g) => s + g.total, 0)).toBe(43);
    expect(summary.activity.totalAssignments).toBe(2);
    expect(summary.activity.completedAssignments).toBe(1);
    expect(summary.activity.upcomingAssignments).toBe(1);
    expect(summary.activity.totalHours).toBe(6.5);
    expect(summary.activity.activeBncWithAssignments).toBe(2);
    expect(summary.activity.unassignedActiveBnc).toBe(41);
  });
});
