import type { DatabaseSnapshot } from '@/core/types';
import { buildCleanDb } from '../mock-seed';

/**
 * Single canonical snapshot hydration/migration seam.
 * Replaces 5 duplicated CME hydration blocks across repository.ts, sheets.ts, and local-store.ts,
 * and normalizes consumable inventory defaults.
 */
export function hydrateSnapshot(
  snap: DatabaseSnapshot,
  clean: DatabaseSnapshot = buildCleanDb()
): DatabaseSnapshot {
  if (!snap.CmeCourses || snap.CmeCourses.length < clean.CmeCourses.length) {
    snap.CmeCourses = clean.CmeCourses || [];
  }
  if (!snap.CmeStudents || snap.CmeStudents.length < clean.CmeStudents.length) {
    snap.CmeStudents = clean.CmeStudents || [];
    snap.CmeRegistrations = clean.CmeRegistrations || [];
    snap.CmeAttendance = clean.CmeAttendance || [];
    snap.CmeAssessments = clean.CmeAssessments || [];
  }
  if (!snap.SimClassConsumables) {
    snap.SimClassConsumables = [];
  }
  if (!snap.ConsumableTransactions) {
    snap.ConsumableTransactions = [];
  }
  if (Array.isArray(snap.Consumables)) {
    snap.Consumables = snap.Consumables.map((c) => ({
      ...c,
      tong_nhap_dau_vao: Number(c.tong_nhap_dau_vao) > 0 ? Number(c.tong_nhap_dau_vao) : Number(c.ton_kho) || 0,
      nguong_canh_bao:
        Number(c.nguong_canh_bao) > 0
          ? Number(c.nguong_canh_bao)
          : Math.max((Number(c.dinh_muc_mac_dinh) || 1) * 3, Math.ceil((Number(c.ton_kho) || 0) * 0.2)),
    }));
  }
  return snap;
}
