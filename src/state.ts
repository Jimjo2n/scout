// What the window knows. Everything here can be read again from the folders.
import { api, type FileInfo, type FileSet, type ProjectView, type Sheet, type Status } from './api';

export type Tab = 'check' | 'gather' | 'compare' | 'redline' | 'deliver' | 'resume';

export const state = {
  screen: 'home' as 'setup' | 'home' | 'project' | 'viewer',
  status: null as Status | null,
  views: new Map<string, ProjectView>(),
  project: '',
  tab: 'check' as Tab,
  /** Key of the chosen group and code of the chosen sheet. */
  group: '',
  sheet: '',
  /** Files chosen for a new set. */
  chosen: new Set<string>(),
  folder: '',
  filter: '',
  query: '',
  showArchived: false,
  /** Sheet code a new to-do starts with. */
  about: '',
  /** Set a new delivery starts with. */
  set: '',
};

export const view = () => state.views.get(state.project);

export async function refreshStatus() {
  state.status = await api.status();
  return state.status;
}

const reading = new Map<string, Promise<ProjectView>>();
export function refresh(id: string): Promise<ProjectView> {
  let task = reading.get(id);
  if (!task) {
    task = api
      .view(id)
      .then((v) => {
        state.views.set(id, v);
        return v;
      })
      .finally(() => reading.delete(id));
    reading.set(id, task);
  }
  return task;
}

export const fileOf = (v: ProjectView, rel: string): FileInfo | undefined => v.scan.files.find((f) => f.rel === rel);
export const versionsOf = (v: ProjectView, rel: string) => v.versions.filter((x) => x.rel === rel);
export const changed = (v: ProjectView, sheet: Sheet) =>
  [sheet.pdf, sheet.dwg].some((f) => f && v.differs.includes(f.rel));

/** Files of a set that exist now, and the chosen ones that are gone. */
export function resolveSet(v: ProjectView, set: FileSet) {
  const inside = (rel: string) => set.folders.some((f) => f === '.' || rel.startsWith(`${f}/`));
  const files = v.scan.files.filter((f) => set.files.includes(f.rel) || inside(f.rel));
  const present = new Set(files.map((f) => f.rel));
  return { files, missing: set.files.filter((rel) => !present.has(rel)) };
}

export function counts(v: ProjectView) {
  const sheets = v.scan.groups.flatMap((g) => g.sheets);
  const missing = sheets.filter((s) => s.warnings.some((w) => w.kind === 'missing')).length;
  const behind = sheets.filter((s) => s.warnings.length && !s.warnings.some((w) => w.kind === 'missing')).length;
  const other = v.scan.groups.reduce((n, g) => n + g.warnings.length, 0);
  return { sheets: sheets.length, missing, behind, other, good: sheets.length - missing - behind };
}
