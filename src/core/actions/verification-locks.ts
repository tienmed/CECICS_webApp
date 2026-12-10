import { ROLES } from '../types';
import { recordAudit } from './helpers';
import { DomainError, type ActionContext, type ActionHandler, type ActionResult } from './types';

function upsertLock(
  ctx: ActionContext,
  payload: Record<string, unknown>
): ActionResult {
  const { store, db, actor, now } = ctx;
  const lock_id = String(payload.lock_id || '');
  const period_key = String(payload.period_key || '');
  const entity_type = String(payload.entity_type || 'BO_MON');
  const entity_id = String(payload.entity_id || '');
  if (!lock_id || !period_key || !entity_id) {
    throw new DomainError('VALIDATION', 'Thiếu thông tin khóa đối soát.');
  }
  const existing = db.VerificationLocks?.find((l) => l.lock_id === lock_id);
  const patch = {
    period_key,
    entity_type,
    entity_id,
    layer1_locked: payload.layer1_locked !== undefined ? Boolean(payload.layer1_locked) : existing?.layer1_locked || false,
    layer1_by: payload.layer1_by !== undefined ? String(payload.layer1_by) : existing?.layer1_by || '',
    layer1_at: payload.layer1_at !== undefined ? String(payload.layer1_at) : existing?.layer1_at || '',
    layer2_locked: payload.layer2_locked !== undefined ? Boolean(payload.layer2_locked) : existing?.layer2_locked || false,
    layer2_by: payload.layer2_by !== undefined ? String(payload.layer2_by) : existing?.layer2_by || '',
    layer2_at: payload.layer2_at !== undefined ? String(payload.layer2_at) : existing?.layer2_at || '',
    unlock_requested: payload.unlock_requested !== undefined ? Boolean(payload.unlock_requested) : existing?.unlock_requested || false,
    unlock_reason: payload.unlock_reason !== undefined ? String(payload.unlock_reason) : existing?.unlock_reason || '',
    email_sent_at: payload.email_sent_at !== undefined ? String(payload.email_sent_at) : existing?.email_sent_at || '',
  };
  if (existing) {
    const updated = store.update('VerificationLocks', lock_id, patch);
    recordAudit(store, actor, 'UPDATE_VERIFICATION_LOCK', 'VerificationLocks', lock_id, existing, updated, now);
    return { data: updated };
  }
  const created = { lock_id, ...patch };
  store.append('VerificationLocks', created);
  recordAudit(store, actor, 'CREATE_VERIFICATION_LOCK', 'VerificationLocks', lock_id, null, created, now);
  return { data: created };
}

/**
 * Domain-enforced 2-layer verification lock state transitions:
 * - lock_layer1: Đầu mối Bộ môn (BO_MON) or Giảng viên cá nhân (USER_CECICS) or Admin
 * - lock_layer2: Lãnh đạo / Trưởng đơn vị / Admin
 * - request_unlock: Đầu mối Bộ môn / Giảng viên cá nhân / Admin
 * - unlock_layer2: Lãnh đạo / Trưởng đơn vị / Admin
 */
function transitionLock(
  ctx: ActionContext,
  payload: Record<string, unknown>
): ActionResult {
  const { actor, now } = ctx;
  const transition = String(payload.transition || payload.action || '');
  const period_key = String(payload.period_key || '');
  const entity_type = String(payload.entity_type || 'BO_MON');
  const entity_id = String(payload.entity_id || '');
  const reason = String(payload.reason || '');

  if (!transition || !period_key || !entity_id) {
    throw new DomainError('VALIDATION', 'Thiếu thông số bắt buộc (action, period_key, entity_id).');
  }

  const lock_id = `vl_${period_key}_${entity_id}`;
  const nowUtcIso = now.toISOString();

  const isAdmin = actor.vai_tro.includes(ROLES.ADMIN);
  const isLeader = isAdmin || actor.vai_tro.includes(ROLES.LANH_DAO) || actor.vai_tro.includes(ROLES.TRUONG_DON_VI);
  const isDeptLiaison =
    isAdmin || (actor.vai_tro.includes(ROLES.DAU_MOI_BO_MON) && actor.bo_mon_id === entity_id);
  const isSelfLecturer = isAdmin || actor.user_id === entity_id;

  if (transition === 'lock_layer1') {
    if (entity_type === 'BO_MON' && !isDeptLiaison) {
      throw new DomainError('FORBIDDEN', 'Chỉ Đầu mối Bộ môn hoặc Quản trị viên mới có quyền xác nhận Lớp 1.');
    }
    if (entity_type === 'USER_CECICS' && !isSelfLecturer) {
      throw new DomainError('FORBIDDEN', 'Chỉ giảng viên hoặc Quản trị viên mới có quyền xác nhận giờ cá nhân.');
    }
    return upsertLock(ctx, {
      lock_id,
      period_key,
      entity_type,
      entity_id,
      layer1_locked: true,
      layer1_by: actor.ho_ten,
      layer1_at: nowUtcIso,
      unlock_requested: false,
      unlock_reason: '',
    });
  }

  if (transition === 'lock_layer2') {
    if (!isLeader) {
      throw new DomainError('FORBIDDEN', 'Chỉ Lãnh đạo hoặc Quản trị viên CECICS mới có quyền duyệt Lớp 2.');
    }
    return upsertLock(ctx, {
      lock_id,
      period_key,
      entity_type,
      entity_id,
      layer2_locked: true,
      layer2_by: actor.ho_ten,
      layer2_at: nowUtcIso,
    });
  }

  if (transition === 'request_unlock') {
    if (entity_type === 'BO_MON' && !isDeptLiaison) {
      throw new DomainError('FORBIDDEN', 'Chỉ Đầu mối Bộ môn hoặc Quản trị viên mới có quyền yêu cầu mở khóa.');
    }
    if (entity_type === 'USER_CECICS' && !isSelfLecturer) {
      throw new DomainError('FORBIDDEN', 'Chỉ giảng viên mới có quyền yêu cầu mở khóa cá nhân.');
    }
    return upsertLock(ctx, {
      lock_id,
      period_key,
      entity_type,
      entity_id,
      layer1_locked: false,
      unlock_requested: true,
      unlock_reason: reason || 'Bộ môn yêu cầu cập nhật điều chỉnh giờ học',
    });
  }

  if (transition === 'unlock_layer2') {
    if (!isLeader) {
      throw new DomainError('FORBIDDEN', 'Chỉ Lãnh đạo hoặc Quản trị viên CECICS mới có quyền mở khóa Lớp 2.');
    }
    return upsertLock(ctx, {
      lock_id,
      period_key,
      entity_type,
      entity_id,
      layer2_locked: false,
      unlock_requested: false,
      unlock_reason: '',
    });
  }

  throw new DomainError('VALIDATION', `Hành động không hỗ trợ: ${transition}`);
}

export const verificationLockActionHandlers: Record<'updateVerificationLock' | 'transitionVerificationLock', ActionHandler> = {
  updateVerificationLock: upsertLock,
  transitionVerificationLock: transitionLock,
};
