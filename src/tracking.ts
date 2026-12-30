export type Stamp = { modified: number; size: number };
export type Version = { copy: string; at: number; note: string; stamp: Stamp };
export type Item = {
  id?: string;
  revit?: { model: string; sheet: string };
  path: string;
  root: string;
  last: Stamp;
  reviewed: Stamp;
  versions: Version[];
  issue?: string;
};
export type Group = { id?: string; notes?: string; name: string; paths: string[] };
export type Project = {
  id?: string;
  notes?: string;
  name: string;
  roots: string[];
  sets: Group[];
  files: Item[];
  hidden?: boolean;
};
export type Report = { files: { path: string; stamp: Stamp | null; missing: boolean }[]; partial: boolean };
export const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) || path;
export const changed = (f: Item) => f.last.modified !== f.reviewed.modified || f.last.size !== f.reviewed.size;
export function members(p: Project, group?: Group) {
  const paths = new Set((group ? [group] : p.sets).flatMap((s) => s.paths));
  return p.files.filter((f) => paths.has(f.path));
}
export function latest(files: Item[]) {
  return files.reduce((t, f) => Math.max(t, f.last.modified), 0);
}
export function applyReport(files: Item[], report?: Report) {
  const entries = new Map(report?.files.map((x) => [x.path, x]));
  for (const f of files) {
    const row = entries.get(f.path);
    if (row?.stamp) {
      f.last = row.stamp;
      delete f.issue;
    } else f.issue = !report ? 'Offline' : row?.missing ? 'Missing' : 'Unavailable';
  }
}
