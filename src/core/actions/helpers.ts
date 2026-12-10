import type { TableName } from '../schema';
import type { UserRecord } from '../types';
import { nowVnIso } from '../time';
import type { DataStore } from './types';

export function nextId(prefix: string, existingIds: string[], year: number): string {
  const stem = `${prefix}-${year}-`;
  let max = 0;
  for (const id of existingIds) {
    if (!id.startsWith(stem)) continue;
    const n = Number(id.slice(stem.length));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${stem}${String(max + 1).padStart(4, '0')}`;
}

export function recordAudit(
  store: DataStore,
  actor: UserRecord,
  hanh_dong: string,
  bang: TableName,
  doi_tuong_id: string,
  truoc_json: unknown,
  sau_json: unknown,
  now: Date
) {
  store.append('AuditLog', {
    log_id: `LOG-${now.getTime()}-${Math.floor(Math.random() * 10000)}`,
    luc: nowVnIso(now),
    user: actor.email,
    hanh_dong,
    bang,
    doi_tuong_id,
    truoc_json,
    sau_json,
  });
}

export function notifyUser(
  store: DataStore,
  user_id: string,
  tieu_de: string,
  noi_dung: string,
  link: string,
  now: Date,
  emailRecipient?: string
) {
  const ts = nowVnIso(now);
  store.append('Notifications', {
    id: `NTF-${now.getTime()}-${Math.floor(Math.random() * 100000)}`,
    user_id,
    tieu_de,
    noi_dung,
    link,
    da_doc: false,
    tao_luc: ts,
  });
  if (emailRecipient) {
    const cleanTitle = tieu_de.replace(/^\[(AppCECICS|CECICS)\]\s*/i, '');
    store.append('Outbox', {
      id: `EML-${now.getTime()}-${Math.floor(Math.random() * 100000)}`,
      luc: ts,
      loai: 'EMAIL',
      nguoi_nhan: emailRecipient,
      tieu_de: `[AppCECICS] ${cleanTitle}`,
      noi_dung,
    });
  }
}
