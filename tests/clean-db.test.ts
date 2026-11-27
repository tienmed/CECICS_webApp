import { describe, expect, it } from 'vitest';
import { buildCleanDb } from '../src/lib/mock-seed';

describe('buildCleanDb', () => {
  const db = buildCleanDb();

  it('giữ nguyên 78 Sessions thật (lịch giảng + họp giao ban)', () => {
    expect(db.Sessions).toHaveLength(78);
    const ids = db.Sessions.map((s) => s.session_id);
    expect(ids).toContain('B-2026-MEET01');
    expect(ids).toContain('B-2027-HA01');
  });

  it('không có Session nào trỏ tới lớp mô phỏng giả lập', () => {
    expect(JSON.stringify(db.Sessions)).not.toMatch(/MP-2026-000\d/);
  });

  it('triệt tiêu dữ liệu nghiệp vụ giả lập', () => {
    expect(db.SimClasses).toHaveLength(0);
    expect(db.SwapRequests).toHaveLength(0);
    expect(db.Incidents).toHaveLength(0);
    expect(db.Escalations).toHaveLength(0);
    expect(db.Notifications).toHaveLength(0);
  });
});
