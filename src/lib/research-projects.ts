import { readJsonArrayFile, resolveLocalDataPath, writeJsonFileAtomic } from './storage';

export interface ResearchProject {
  id: string;
  ten_de_tai: string;
  chu_nhiem: string;
  email_chu_nhiem: string;
  bo_mon_phoi_hop: string;
  trang_thai: 'Ý tưởng' | 'Đang thực hiện' | 'Đã nghiệm thu' | 'Đã công bố (Bài báo/Hội nghị)';
  thoi_gian_bat_dau: string;
  thoi_gian_du_kien_hoan_thanh: string;
  tom_tat_muc_tieu: string;
  file_bao_cao_url?: string;
  linh_vuc: string;
}

const DATA_FILE = resolveLocalDataPath(['data', 'research_projects.json']);

export function getResearchProjects(): ResearchProject[] {
  return readJsonArrayFile<ResearchProject>(DATA_FILE, 'ResearchProjects');
}

export function saveResearchProjects(projects: ResearchProject[]): boolean {
  return writeJsonFileAtomic(DATA_FILE, projects, { softFail: true, logTag: 'ResearchProjects' });
}

export function upsertResearchProject(project: ResearchProject): ResearchProject[] {
  const current = getResearchProjects();
  const idx = current.findIndex((p) => p.id === project.id);
  if (idx >= 0) {
    current[idx] = project;
  } else {
    current.unshift(project);
  }
  saveResearchProjects(current);
  return current;
}
