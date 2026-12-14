import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  CURRENT_RELEASE,
  RELEASE_NOTES,
  getSeenVersionStorageKey,
  shouldShowReleaseNotes,
} from '../src/core/release-notes';

describe('release-notes', () => {
  it('khớp phiên bản hiện tại với package.json', () => {
    const pkgPath = join(process.cwd(), 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version: string };

    expect(APP_VERSION).toBe(pkg.version);
    expect(CURRENT_RELEASE.version).toBe(pkg.version);
    expect(RELEASE_NOTES.length).toBeGreaterThan(0);
    expect(CURRENT_RELEASE.highlights.length).toBeGreaterThan(0);
  });

  it('định dạng ngày phát hành theo chuẩn Việt Nam dd/mm/yyyy', () => {
    expect(CURRENT_RELEASE.releasedAt).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    const [dd, mm, yyyy] = CURRENT_RELEASE.releasedAt.split('/').map(Number);
    expect(dd).toBeGreaterThanOrEqual(1);
    expect(dd).toBeLessThanOrEqual(31);
    expect(mm).toBeGreaterThanOrEqual(1);
    expect(mm).toBeLessThanOrEqual(12);
    expect(yyyy).toBeGreaterThanOrEqual(2024);
  });

  it('shouldShowReleaseNotes trả về đúng cho từng trạng thái đã xem', () => {
    expect(shouldShowReleaseNotes('U-001', null)).toBe(true);
    expect(shouldShowReleaseNotes('U-001', undefined)).toBe(true);
    expect(shouldShowReleaseNotes('U-001', '0.8.0')).toBe(true);
    expect(shouldShowReleaseNotes('U-001', CURRENT_RELEASE.version)).toBe(false);
    expect(shouldShowReleaseNotes('', null)).toBe(false);
    expect(shouldShowReleaseNotes('   ', null)).toBe(false);
    expect(shouldShowReleaseNotes(null, null)).toBe(false);
    expect(shouldShowReleaseNotes(undefined, '0.8.0')).toBe(false);
  });

  it('getSeenVersionStorageKey phân tách độc lập giữa các tài khoản và chuẩn hóa lowercase/trim', () => {
    const keyUserA = getSeenVersionStorageKey('  BSTien@PNT.EDU.VN ');
    const keyUserANormalized = getSeenVersionStorageKey('bstien@pnt.edu.vn');
    const keyUserB = getSeenVersionStorageKey('quynhnn@pnt.edu.vn');

    expect(keyUserA).toBe('cecics_seen_release_version:bstien@pnt.edu.vn');
    expect(keyUserA).toBe(keyUserANormalized);
    expect(keyUserA).not.toBe(keyUserB);
  });
});
