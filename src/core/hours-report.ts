import { computeDashboardMetrics, type DashboardMetrics } from './analytics';
import type { PeriodKind } from './time';
import type { DatabaseSnapshot, VerificationLockRecord } from './types';

export interface HoursReportQuery {
  periodKind: PeriodKind;
  year: number;
  periodIndex: number;
  campusId?: string;
  departmentId?: string;
  now?: Date;
  precomputedMetrics?: DashboardMetrics;
}

export interface HoursReportLockView {
  locked: boolean;
  by: string;
  at: string;
}

export interface HoursReportContext {
  metrics: DashboardMetrics;
  periodKey: string;
  campusId: string;
  campusName: string;
  departmentId: string;
  departmentName: string;
  recipientEmail: string;
  lock?: VerificationLockRecord;
  layer1Lock?: HoursReportLockView;
  layer2Lock?: HoursReportLockView;
}

/**
 * Pure in-process read-model seam for hours reports shared by Excel export
 * and batch department email dispatch.
 */
export function buildHoursReportContext(
  db: DatabaseSnapshot,
  query: HoursReportQuery
): HoursReportContext {
  const campusId = query.campusId || 'ALL';
  const departmentId = query.departmentId || 'CECICS';
  const periodKey = `${query.year}-${String(query.periodIndex).padStart(2, '0')}`;

  const metrics =
    query.precomputedMetrics ||
    computeDashboardMetrics(db, {
      periodKind: query.periodKind,
      year: query.year,
      periodIndex: query.periodIndex,
      campusId,
      now: query.now || new Date(),
    });

  const campusRecord = (db.Campuses || []).find((c) => c.campus_id === campusId);
  const campusName = campusRecord ? campusRecord.ten : 'Cả 2 cơ sở (Hòa Hưng & Tân Nhựt)';

  const deptRecord = (db.Departments || []).find((d) => d.bo_mon_id === departmentId);
  const departmentName =
    departmentId === 'CECICS'
      ? 'Trung tâm CECICS (GV cơ hữu & FTE 50%)'
      : deptRecord
        ? deptRecord.ten
        : departmentId !== 'ALL'
          ? departmentId
          : 'Trung tâm CECICS (GV cơ hữu & FTE 50%)';

  let recipientEmail = '';
  if (deptRecord?.dau_moi_user_id) {
    const liaison = (db.Users || []).find((u) => u.user_id === deptRecord.dau_moi_user_id);
    if (liaison?.email) recipientEmail = liaison.email;
  }
  if (!recipientEmail) {
    const anyLec = (db.Users || []).find((u) => u.bo_mon_id === departmentId && u.email);
    recipientEmail = anyLec?.email || 'cecics@pnt.edu.vn';
  }

  const lock = (db.VerificationLocks || []).find(
    (l) => l.period_key === periodKey && l.entity_id === departmentId
  );

  return {
    metrics,
    periodKey,
    campusId,
    campusName,
    departmentId,
    departmentName,
    recipientEmail,
    lock,
    layer1Lock: lock
      ? { locked: lock.layer1_locked, by: lock.layer1_by, at: lock.layer1_at }
      : undefined,
    layer2Lock: lock
      ? { locked: lock.layer2_locked, by: lock.layer2_by, at: lock.layer2_at }
      : undefined,
  };
}
