import type { Rec, TableName } from '../schema';
import type { DatabaseSnapshot, SessionRecord, UserRecord } from '../types';

/**
 * Giao diện lưu trữ trừu tượng:
 * - Ở Apps Script: đọc/ghi trực tiếp Google Sheets trong LockService.
 * - Ở chế độ Local/Demo & Tests: dùng createMemoryDataStore(db).
 */
export interface DataStore {
  getAll(): DatabaseSnapshot;
  append<T extends TableName>(table: T, record: Rec<T>): void;
  update<T extends TableName>(table: T, id: string, patch: Partial<Rec<T>>): Rec<T>;
  removeByPredicate<T extends TableName>(table: T, predicate: (rec: Rec<T>) => boolean): void;
}

export class DomainError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export interface ActionSideEffects {
  calendarSync?: { op: 'upsert' | 'delete'; session: SessionRecord; lecturerEmail?: string; roomName?: string }[];
  emailsQueued?: number;
}

export interface ActionResult<T = unknown> {
  data: T;
  effects?: ActionSideEffects;
}

export interface ConsumableAllocationInput {
  consumable_id: string;
  so_luong: number;
  ghi_chu?: string;
}

/**
 * Single source of truth for all supported domain actions across Next.js routes,
 * Apps Script gateway, and client callers.
 */
export const ALL_ACTION_NAMES = [
  'createSession',
  'updateSession',
  'cancelSession',
  'assignRoom',
  'createSwapRequest',
  'respondSwapRequest',
  'createSimClass',
  'reviewSimClass',
  'reviewSimClassAdmin',
  'reviewSimClassTech',
  'assignSimSessionRoomKtv',
  'sendSimClassReminder',
  'respondSimClassConfirmation',
  'approveLateSimClass',
  'updateEquipment',
  'createEquipment',
  'upsertEquipmentCatalog',
  'upsertConsumable',
  'recordConsumableStockIn',
  'deductConsumablesForClass',
  'refundConsumableTransaction',
  'autoDispatchEquipment',
  'recordEquipmentMaintenance',
  'updateEquipmentLocation',
  'reportIncident',
  'assessIncident',
  'confirmIncidentImpact',
  'closeIncident',
  'resolveEscalation',
  'runDailyChecks',
  'markNotificationsRead',
  'upsertUser',
  'deleteUser',
  'upsertRoom',
  'upsertDepartment',
  'upsertTarget',
  'updateSetting',
  'updateVerificationLock',
  'transitionVerificationLock',
  'generateRecurringMeetings',
  'upsertCmeCourse',
  'reviewCmeRegistration',
  'recordCmeAttendance',
  'submitCmeAssessment',
  'submitCmeSurvey',
  'upsertCmeSettlement',
  'importLegacyCme',
] as const;

export type ActionName = (typeof ALL_ACTION_NAMES)[number];

export interface ActionContext {
  store: DataStore;
  db: DatabaseSnapshot;
  actor: UserRecord;
  year: number;
  now: Date;
  nowIso: string;
}

export type ActionHandler = (ctx: ActionContext, payload: Record<string, unknown>) => ActionResult;

/**
 * Maps DomainError codes to consistent HTTP status codes across all route adapters.
 */
export function domainErrorToHttpStatus(code: string): number {
  if (code === 'UNAUTHORIZED') return 401;
  if (code === 'FORBIDDEN') return 403;
  if (code === 'NOT_FOUND') return 404;
  if (code.includes('CONFLICT') || code === 'DUPLICATE' || code === 'CLASS_LOCKED') return 409;
  return 400;
}
