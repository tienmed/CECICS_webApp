import { describe, it, expect } from 'vitest';
import realCmeCourses from '../data/cme_courses.json';
import { buildMockSeed, buildCleanDb } from '../src/lib/mock-seed';

describe('Real CME Courses & Workshops Verification', () => {
  it('should load all 19 real courses and workshops from data/cme_courses.json', () => {
    expect(realCmeCourses).toBeDefined();
    expect(realCmeCourses.length).toBe(19);
  });

  it('should include the 2 real workshops with correct dates', () => {
    const anaphylaxis = realCmeCourses.find((c) => c.course_id === 'HT-2026-CCPV');
    expect(anaphylaxis).toBeDefined();
    expect(anaphylaxis?.ten_khoa).toContain('Cấp cứu phản vệ');
    expect(anaphylaxis?.ngay_khai_giang).toBe('2026-09-07');
    expect(anaphylaxis?.trang_thai).toBe('COMPLETED');

    const corticoid = realCmeCourses.find((c) => c.course_id === 'HT-2026-CORTICOID');
    expect(corticoid).toBeDefined();
    expect(corticoid?.ten_khoa).toContain('Corticoid');
    expect(corticoid?.ngay_khai_giang).toBe('2026-10-27');
    expect(corticoid?.trang_thai).toBe('COMPLETED');
  });

  it('should include 5 classes of SPV&NĐTT with correct dates', () => {
    const spvClasses = realCmeCourses.filter((c) => c.course_id.startsWith('CME-SPV-'));
    expect(spvClasses.length).toBe(5);
    expect(spvClasses.map((c) => c.ngay_khai_giang)).toEqual([
      '2025-03-23',
      '2025-09-21',
      '2025-10-19',
      '2025-12-21',
      '2026-10-11',
    ]);
  });

  it('should include 2 classes of COPD with correct dates', () => {
    const copdClasses = realCmeCourses.filter((c) => c.course_id.startsWith('CME-COPD-'));
    expect(copdClasses.length).toBe(2);
    expect(copdClasses.map((c) => c.ngay_khai_giang)).toEqual([
      '2024-10-13',
      '2025-05-18',
    ]);
  });

  it('should include 7 classes of CPR with correct dates and CPR 7 as OPEN', () => {
    const cprClasses = realCmeCourses.filter((c) => c.course_id.startsWith('CME-CPR-'));
    expect(cprClasses.length).toBe(7);
    expect(cprClasses.map((c) => c.ngay_khai_giang)).toEqual([
      '2024-08-11',
      '2024-09-22',
      '2025-01-19',
      '2025-04-20',
      '2025-06-29',
      '2026-04-12',
      '2026-12-20',
    ]);

    const cpr7 = cprClasses.find((c) => c.ma_khoa === 'CPR 7');
    expect(cpr7?.trang_thai).toBe('OPEN');
  });

  it('should include 3 classes of HEN NHI with correct dates', () => {
    const henClasses = realCmeCourses.filter((c) => c.course_id.startsWith('CME-HEN-'));
    expect(henClasses.length).toBe(3);
    expect(henClasses.map((c) => c.ngay_khai_giang)).toEqual([
      '2024-06-08',
      '2024-08-18',
      '2025-11-30',
    ]);
  });

  it('should be integrated into buildMockSeed and buildCleanDb', () => {
    const seed = buildMockSeed();
    const cleanDb = buildCleanDb();

    expect(seed.CmeCourses.length).toBeGreaterThanOrEqual(19);
    expect(cleanDb.CmeCourses.length).toBe(19);

    const hasAnaphylaxisInClean = cleanDb.CmeCourses.some((c) => c.course_id === 'HT-2026-CCPV');
    expect(hasAnaphylaxisInClean).toBe(true);
  });
});
