import { describe, expect, it } from 'vitest';
import {
  detectPendingEscalations,
  isEscalationActive,
  isEscalationCurrent,
  isEscalationExpired,
} from '../src/core/escalations';
import { buildHoursReportContext } from '../src/core/hours-report';
import { buildMockSeed } from '../src/lib/mock-seed';

describe('Escalation Lifecycle Module (src/core/escalations)', () => {
  const fixedNow = new Date('2026-11-20T08:00:00Z'); // 15:00 VN

  it('expires past-event alerts across all states and skips past sessions in detectPendingEscalations', () => {
    const db = buildMockSeed(fixedNow);
    db.Sessions = [
      {
        ...db.Sessions[0],
        session_id: 'SES-PAST-NO-ROOM',
        ngay: '2026-11-19',
        gio_bd: '08:00',
        gio_kt: '10:00',
        room_id: '',
        trang_thai: 'Đã lên lịch',
      },
      {
        ...db.Sessions[0],
        session_id: 'SES-FUTURE-NO-ROOM',
        ngay: '2026-11-21',
        gio_bd: '08:00',
        gio_kt: '10:00',
        room_id: '',
        trang_thai: 'Đã lên lịch',
      },
    ];
    db.Escalations = [];
    db.SimClasses = [];
    db.Equipment = [];

    const pastEsc = {
      esc_id: 'ESC-PAST',
      loai: 'CHUA_GAN_PHONG' as const,
      doi_tuong_id: 'SES-PAST-NO-ROOM',
      don_vi: 'HANH_CHINH' as const,
      ly_do: 'Buổi học quá khứ chưa gán phòng',
      tao_luc: '2026-11-18T08:00:00+07:00',
      trang_thai: 'Đã chỉ đạo' as const,
      hanh_dong_ld: '',
      y_kien: '',
      boi: '',
      luc: '',
    };

    expect(isEscalationExpired(pastEsc, db, fixedNow)).toBe(true);
    expect(isEscalationActive(pastEsc, db, fixedNow)).toBe(false);
    expect(isEscalationCurrent(pastEsc, db, fixedNow)).toBe(false);

    const pending = detectPendingEscalations(db, fixedNow);
    expect(pending.map((p) => p.doi_tuong_id)).toEqual(['SES-FUTURE-NO-ROOM']);
  });
});

describe('Hours-Report Read-Model Module (src/core/hours-report)', () => {
  const fixedNow = new Date('2026-11-20T08:00:00Z');

  it('assembles campus/department labels, 2-layer verification locks, and liaison recipient email', () => {
    const db = buildMockSeed(fixedNow);
    const dept = db.Departments[0];
    const liaison = db.Users.find((u) => u.user_id === dept.dau_moi_user_id) || db.Users[0];
    dept.dau_moi_user_id = liaison.user_id;

    db.VerificationLocks = [
      {
        lock_id: `vl_2026-11_${dept.bo_mon_id}`,
        period_key: '2026-11',
        entity_type: 'BO_MON',
        entity_id: dept.bo_mon_id,
        layer1_locked: true,
        layer1_by: liaison.ho_ten,
        layer1_at: '2026-11-20T07:00:00Z',
        layer2_locked: false,
        layer2_by: '',
        layer2_at: '',
        unlock_requested: false,
        unlock_reason: '',
        email_sent_at: '',
      },
    ];

    const ctx = buildHoursReportContext(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      departmentId: dept.bo_mon_id,
      now: fixedNow,
    });

    expect(ctx.periodKey).toBe('2026-11');
    expect(ctx.departmentName).toBe(dept.ten);
    expect(ctx.recipientEmail).toBe(liaison.email);
    expect(ctx.layer1Lock?.locked).toBe(true);
    expect(ctx.layer2Lock?.locked).toBe(false);

    // Reuses precomputedMetrics without recomputing
    const cecicsCtx = buildHoursReportContext(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      departmentId: 'CECICS',
      now: fixedNow,
      precomputedMetrics: ctx.metrics,
    });
    expect(cecicsCtx.metrics).toBe(ctx.metrics);
    expect(cecicsCtx.departmentName).toContain('Trung tâm CECICS');
  });
});
