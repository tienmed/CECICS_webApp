import { describe, expect, it, vi } from 'vitest';
import {
  ALL_ACTION_NAMES,
  DomainError,
  createMemoryDataStore,
  domainErrorToHttpStatus,
  executeAction,
} from '../src/core/mutations';
import { ROLES, type VerificationLockRecord } from '../src/core/types';
import { buildMockSeed } from '../src/lib/mock-seed';
import { dispatchLocalActionEffects, type ActionEffectAdapter } from '../src/lib/action-effects';

describe('Unified Action Registry, Verification Lock Transitions & Side-Effect Adapter', () => {
  const fixedNow = new Date('2026-11-20T08:00:00Z');

  it('includes all 7 CME actions and transitionVerificationLock in ALL_ACTION_NAMES', () => {
    const expected = [
      'transitionVerificationLock',
      'upsertCmeCourse',
      'reviewCmeRegistration',
      'recordCmeAttendance',
      'submitCmeAssessment',
      'submitCmeSurvey',
      'upsertCmeSettlement',
      'importLegacyCme',
    ] as const;

    for (const action of expected) {
      expect(ALL_ACTION_NAMES).toContain(action);
    }
    expect(new Set(ALL_ACTION_NAMES).size).toBe(ALL_ACTION_NAMES.length);
  });

  it('maps DomainError codes consistently to HTTP status codes', () => {
    expect(domainErrorToHttpStatus('UNAUTHORIZED')).toBe(401);
    expect(domainErrorToHttpStatus('FORBIDDEN')).toBe(403);
    expect(domainErrorToHttpStatus('NOT_FOUND')).toBe(404);
    expect(domainErrorToHttpStatus('ROOM_CONFLICT')).toBe(409);
    expect(domainErrorToHttpStatus('CLASS_LOCKED')).toBe(409);
    expect(domainErrorToHttpStatus('VALIDATION')).toBe(400);
  });

  it('enforces RBAC on transitionVerificationLock through executeAction', () => {
    const db = buildMockSeed(fixedNow);
    db.VerificationLocks = [];
    const store = createMemoryDataStore(db);

    const admin = db.Users.find((u) => u.vai_tro.includes(ROLES.ADMIN))!;
    const plainLecturer = db.Users.find(
      (u) =>
        !u.vai_tro.includes(ROLES.ADMIN) &&
        !u.vai_tro.includes(ROLES.LANH_DAO) &&
        !u.vai_tro.includes(ROLES.TRUONG_DON_VI) &&
        !u.vai_tro.includes(ROLES.DAU_MOI_BO_MON)
    )!;

    // 1. Plain lecturer cannot lock a department (BO_MON) at layer 1
    expect(() =>
      executeAction(
        store,
        'transitionVerificationLock',
        { transition: 'lock_layer1', period_key: '2026-11', entity_type: 'BO_MON', entity_id: 'BM_NOI' },
        plainLecturer.email,
        fixedNow
      )
    ).toThrow(DomainError);

    // 2. Plain lecturer CAN lock their own USER_CECICS record at layer 1
    const selfLock = executeAction(
      store,
      'transitionVerificationLock',
      {
        transition: 'lock_layer1',
        period_key: '2026-11',
        entity_type: 'USER_CECICS',
        entity_id: plainLecturer.user_id,
      },
      plainLecturer.email,
      fixedNow
    ).data as VerificationLockRecord;
    expect(selfLock.layer1_locked).toBe(true);
    expect(selfLock.layer1_by).toBe(plainLecturer.ho_ten);

    // 3. Plain lecturer CANNOT approve layer 2
    expect(() =>
      executeAction(
        store,
        'transitionVerificationLock',
        {
          transition: 'lock_layer2',
          period_key: '2026-11',
          entity_type: 'USER_CECICS',
          entity_id: plainLecturer.user_id,
        },
        plainLecturer.email,
        fixedNow
      )
    ).toThrow(DomainError);

    // 4. Admin approves layer 2, lecturer requests unlock, admin unlocks layer 2
    const l2 = executeAction(
      store,
      'transitionVerificationLock',
      {
        transition: 'lock_layer2',
        period_key: '2026-11',
        entity_type: 'USER_CECICS',
        entity_id: plainLecturer.user_id,
      },
      admin.email,
      fixedNow
    ).data as VerificationLockRecord;
    expect(l2.layer2_locked).toBe(true);

    const reqUnlock = executeAction(
      store,
      'transitionVerificationLock',
      {
        transition: 'request_unlock',
        period_key: '2026-11',
        entity_type: 'USER_CECICS',
        entity_id: plainLecturer.user_id,
        reason: 'Bổ sung ca giảng',
      },
      plainLecturer.email,
      fixedNow
    ).data as VerificationLockRecord;
    expect(reqUnlock.layer1_locked).toBe(false);
    expect(reqUnlock.unlock_requested).toBe(true);
    expect(reqUnlock.unlock_reason).toBe('Bổ sung ca giảng');

    const unlocked = executeAction(
      store,
      'transitionVerificationLock',
      {
        transition: 'unlock_layer2',
        period_key: '2026-11',
        entity_type: 'USER_CECICS',
        entity_id: plainLecturer.user_id,
      },
      admin.email,
      fixedNow
    ).data as VerificationLockRecord;
    expect(unlocked.layer2_locked).toBe(false);
    expect(unlocked.unlock_requested).toBe(false);
  });

  it('executes importLegacyCme through executeAction and records AuditLog', () => {
    const db = buildMockSeed(fixedNow);
    const store = createMemoryDataStore(db);
    const admin = db.Users.find((u) => u.vai_tro.includes(ROLES.ADMIN))!;
    const beforeAuditCount = db.AuditLog.length;

    const res = executeAction(
      store,
      'importLegacyCme',
      {
        courses: [
          {
            course_id: 'CME-TEST-LEGACY-01',
            ma_khoa: 'TEST-LEGACY-01',
            ten_khoa: 'Khóa kiểm thử Legacy Import',
          },
        ],
        students: [],
        registrations: [],
        assessments: [],
      },
      admin.email,
      fixedNow
    );

    expect(res.data).toBeTruthy();
    expect(db.AuditLog.length).toBeGreaterThan(beforeAuditCount);
    expect(db.AuditLog[db.AuditLog.length - 1].hanh_dong).toBe('IMPORT_LEGACY_CME');
  });

  it('dispatches calendar sync and swap emails through injectable ActionEffectAdapter with configured baseUrl', async () => {
    const db = buildMockSeed(fixedNow);
    const syncCalendarSessions = vi.fn().mockResolvedValue(undefined);
    const sendEmail = vi.fn().mockResolvedValue({ ok: true });
    const spyAdapter: ActionEffectAdapter = { syncCalendarSessions, sendEmail };

    const sessionA = db.Sessions[0];
    const sessionB = db.Sessions[1] || db.Sessions[0];
    const requester = db.Users[0];
    const recipient = db.Users[1] || db.Users[0];

    await dispatchLocalActionEffects(
      'createSwapRequest',
      {
        data: {
          swap_id: 'SWP-2026-9999',
          session_id: sessionA.session_id,
          target_session_id: sessionB.session_id,
          tu_gv: requester.user_id,
          den_gv: recipient.user_id,
          loi_nhan: 'Nhờ đổi lịch',
          trang_thai: 'Chờ đồng nghiệp',
          tao_luc: fixedNow.toISOString(),
        },
        effects: {
          calendarSync: [
            { op: 'upsert', session: sessionA },
            { op: 'upsert', session: sessionA }, // duplicate should be deduplicated
          ],
        },
      },
      db,
      spyAdapter,
      'https://cecics.pnt.edu.vn'
    );

    expect(syncCalendarSessions).toHaveBeenCalledTimes(1);
    expect(syncCalendarSessions).toHaveBeenCalledWith([sessionA.session_id]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const emailCall = sendEmail.mock.calls[0][0];
    expect(emailCall.to).toBe(recipient.email);
    expect(emailCall.htmlBody).toContain('https://cecics.pnt.edu.vn/doi-lich');
  });
});
