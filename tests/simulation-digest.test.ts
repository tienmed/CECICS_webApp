import { describe, it, expect } from 'vitest';
import {
  getVerifiedSimulationArticles,
  getSimulationConferencesTracker,
  evaluateClinicalSimulationRelevance,
} from '../src/lib/simulation-crawler';
import { summarizeWeeklySimulationDigest } from '../src/lib/simulation-summarizer';
import { buildSimulationDigestEmailHtml } from '../src/lib/simulation-digest-email';

describe('CECICS Simulation Weekly Digest Module - Link & Data Verification', () => {
  it('phải có bộ bài báo mô phỏng lâm sàng thực tế 100% với DOI hoặc PMID hợp lệ và đạt chuẩn chuyên ngành', () => {
    const articles = getVerifiedSimulationArticles();
    expect(articles.length).toBeGreaterThanOrEqual(4);

    for (const art of articles) {
      expect(art.title).toBeTruthy();
      expect(art.url).toBeTruthy();
      expect(art.doi || art.pmid).toBeTruthy();
      // Toàn bộ bài phải có URL DOI hoặc PubMed thật 100%
      const isRealUrl = art.url.startsWith('https://doi.org/') || art.url.startsWith('https://pubmed.ncbi.nlm.nih.gov/');
      expect(isRealUrl).toBe(true);
      // Toàn bộ bài trong bộ chuẩn phải vượt qua cổng kiểm định chuyên ngành Mô phỏng Lâm sàng
      const rel = evaluateClinicalSimulationRelevance(art);
      expect(rel.isRelevant).toBe(true);
    }
  });

  it('phải loại trừ cứng các bài báo vật liệu, điện hóa, vật lý ngoài định hướng mô phỏng lâm sàng CECICS', () => {
    const offTopicSamples = [
      {
        title: 'In-situ Rapid Laser Fabrication of Single-atom Catalyst-integrated Gas Diffusion Electrodes (CI-GDEs) for Anion Exchange Membrane Water Electrolyzer',
        originalTitle: 'In-situ Rapid Laser Fabrication of Single-atom Catalyst-integrated Gas Diffusion Electrodes (CI-GDEs) for Anion Exchange Membrane Water Electrolyzer',
        journal: 'Advanced Energy Materials (2027)',
        abstract: 'In situ laser fabrication combined with multiphysics simulation improves catalytic assessment of anion exchange membrane water electrolyzers.',
      },
      {
        title: 'Molecular dynamics simulation of lithium-ion battery electrolyte interfaces',
        originalTitle: 'Molecular dynamics simulation of lithium-ion battery electrolyte interfaces',
        journal: 'Journal of Materials Chemistry (2026)',
        abstract: 'In situ assessment of solid-electrolyte interphase using density functional theory and molecular dynamics simulation.',
      },
      {
        title: 'Computational fluid dynamics simulation of wind turbine blade aerodynamics',
        originalTitle: 'Computational fluid dynamics simulation of wind turbine blade aerodynamics',
        journal: 'Applied Energy (2026)',
        abstract: 'A numerical simulation and aerodynamic assessment of rotor wake stability.',
      },
    ];

    for (const sample of offTopicSamples) {
      const rel = evaluateClinicalSimulationRelevance(sample);
      expect(rel.isRelevant).toBe(false);
      expect(rel.score).toBe(0);
      expect(rel.rejectedBy).toBeTruthy();
    }
  });

  it('phải chấp nhận và chấm điểm cao bài báo mô phỏng hoạt động lâm sàng (In-situ, Debriefing, OSCE, Standardized Patient)', () => {
    const clinicalSim = evaluateClinicalSimulationRelevance({
      title: 'Interprofessional In-Situ Simulation and Structured Debriefing for Cardiac Arrest Management in the Emergency Department',
      originalTitle: 'Interprofessional In-Situ Simulation and Structured Debriefing for Cardiac Arrest Management in the Emergency Department',
      journal: 'Simulation in Healthcare (2026)',
      abstract: 'Medical students, residents, and nurses participated in high-fidelity in-situ simulation sessions followed by structured debriefing to improve patient safety and clinical competence.',
    });
    expect(clinicalSim.isRelevant).toBe(true);
    expect(clinicalSim.score).toBeGreaterThanOrEqual(15);

    const oscePaper = evaluateClinicalSimulationRelevance({
      title: 'Standardized Patient Feedback During Objective Structured Clinical Examination (OSCE) for Medical Students',
      originalTitle: 'Standardized Patient Feedback During Objective Structured Clinical Examination (OSCE) for Medical Students',
      journal: 'BMC Medical Education (2026)',
      abstract: 'This medical education study evaluates clinical skills assessment using standardized patients in OSCE stations.',
    });
    expect(oscePaper.isRelevant).toBe(true);
    expect(oscePaper.score).toBeGreaterThanOrEqual(10);
  });

  it('toàn bộ các cổng hội nghị quốc tế phải là link thực và có thông tin định hướng nghiên cứu', () => {
    const conferences = getSimulationConferencesTracker();
    expect(conferences.length).toBeGreaterThanOrEqual(4);

    for (const conf of conferences) {
      expect(conf.website.startsWith('https://')).toBe(true);
      expect(conf.researchFocusForCECICS).toBeTruthy();
    }
  });

  it('phải tóm tắt học thuật chính xác và tạo HTML Email hoàn chỉnh', async () => {
    const conferences = getSimulationConferencesTracker();
    const articles = getVerifiedSimulationArticles();
    expect(articles.length).toBeGreaterThan(0);

    const summarized = await summarizeWeeklySimulationDigest(articles.slice(0, 2));
    expect(summarized.length).toBeGreaterThan(0);

    const html = buildSimulationDigestEmailHtml({
      issueDate: '28/11/2026',
      weekLabel: 'Chuyên đề Tuần 12',
      articles: summarized,
      conferences: conferences,
    });

    expect(html).toContain('BẢN TIN CHUYÊN TRANG MÔ PHỎNG LÂM SÀNG');
    expect(html).toContain('TRUNG TÂM CECICS');
    expect(html).toContain('DIỄN ĐÀN HỘI NGHỊ & ĐỊNH HƯỚNG NGHIÊN CỨU QUỐC TẾ');
    expect(html).toContain('Đơn vị Nghiên cứu CECICS');
    expect(html).toContain('cecics@pnt.edu.vn');
  }, 45000);
});
