// Typed access to the Rust side. See src-tauri/src/commands.rs.
import { invoke } from '@tauri-apps/api/core';

export interface FileInfo {
  name: string;
  rel: string;
  size: number;
  modified: number;
  exported: number;
  dated: boolean;
  cloudOnly: boolean;
}
export interface Warning {
  kind: 'missing' | 'behind' | 'misplaced' | 'repeated';
  text: string;
}
export interface Sheet {
  code: string;
  name: string;
  pdf: FileInfo | null;
  dwg: FileInfo | null;
  warnings: Warning[];
}
export interface Group {
  key: string;
  name: string;
  location: string;
  sheets: Sheet[];
  others: FileInfo[];
  warnings: Warning[];
  expected: string[];
  modelChanged: number | null;
  modelChangedBy: string;
}
export interface Scan {
  error: string;
  at: number;
  groups: Group[];
  files: FileInfo[];
  unreadable: number;
  truncated: boolean;
}
export interface Expectation {
  name: string;
  expected: string[];
  modelChanged: number | null;
  modelChangedBy: string;
}
export const ELSEWHERE = '@elsewhere';
export interface CardField {
  id: string;
  label: string;
  kind: 'line' | 'long' | 'date' | 'status';
  /** Whether new projects start with it. */
  shown: boolean;
}
export interface Project {
  id: string;
  number: string;
  name: string;
  client: string;
  status: string;
  owner: string;
  about: string;
  contacts: string;
  nextStep: string;
  notes: string;
  /** What the card shows. Null follows what the team chose in Settings. */
  fields: string[] | null;
  extra: Record<string, string>;
  /** `ELSEWHERE` when it is outside the shared folder. */
  folder: string;
  groups: Record<string, Expectation>;
  edited: number;
  editedBy: string;
  version?: string;
}
export interface Todo {
  id: string;
  text: string;
  owner: string;
  due: string;
  about: string;
  done: boolean;
  doneAt: number;
  doneBy: string;
  answer: string;
  at: number;
  by: string;
}
export interface FileSet {
  id: string;
  name: string;
  files: string[];
  folders: string[];
  at: number;
  by: string;
}
export interface Version {
  id: string;
  rel: string;
  file: string;
  note: string;
  size: number;
  modified: number;
  at: number;
  by: string;
}
export interface Delivery {
  id: string;
  name: string;
  set: string;
  note: string;
  zip: string;
  size: number;
  files: { rel: string; size: number }[];
  at: number;
  by: string;
}
/** Written by the Revit extension. */
export interface Export {
  id: string;
  setName: string;
  complete: boolean;
  files: { rel: string; number: string; error: string | null }[];
  at: number;
  by: string;
}
export interface Change {
  rel: string;
  kind: 'added' | 'changed' | 'removed';
  at: number;
}
export interface ProjectView {
  project: Project;
  /** The folder of the project on this computer. */
  path: string;
  scan: Scan;
  todos: Todo[];
  sets: FileSet[];
  versions: Version[];
  deliveries: Delivery[];
  exports: Export[];
  differs: string[];
  changes: Change[];
  seenAt: number;
}
export interface Status {
  version: string;
  updatedTo: string;
  user: string;
  settings: { root: string; animations: boolean };
  card: CardField[];
  problem: string;
  /** Null when the shared folder is local or on a server. */
  cloud: { name: string; running: boolean | null } | null;
  projects: Project[];
}
export interface Found {
  project: string;
  projectName: string;
  file: FileInfo;
}
export interface SavedPdf {
  path: string;
  size: number;
  modified: number;
}

type Stored = 'versions' | 'deliveries';
const raw = <T>(command: string, bytes: Uint8Array, details: object) =>
  invoke<T>(command, bytes, { headers: { details: encodeURIComponent(JSON.stringify(details)) } });

export const api = {
  status: () => invoke<Status>('status'),
  suggestRoots: () => invoke<{ path: string; cloud: string; hasList: boolean }[]>('suggest_roots'),
  setRoot: (path: string) => invoke<void>('set_root', { path }),
  setAnimations: (on: boolean) => invoke<void>('set_animations', { on }),
  pickFolder: (title: string, start?: string) => invoke<string | null>('pick_folder', { title, start }),
  relativeFolder: (path: string) => invoke<string | null>('relative_folder', { path }),
  folderInProject: (project: string, path: string) => invoke<string | null>('folder_in_project', { project, path }),
  saveCard: (card: CardField[]) => invoke<void>('save_card', { card }),
  saveProject: (project: Partial<Project>, path = '') => invoke<Project>('save_project', { project, path }),
  parseExpected: (list: string) => invoke<string[]>('parse_expected', { list }),
  view: (id: string) => invoke<ProjectView>('view_project', { id }),
  markSeen: (id: string) => invoke<void>('mark_seen', { id }),
  saveTodo: (project: string, todo: Partial<Todo>) => invoke<Todo>('save_todo', { project, todo }),
  saveSet: (project: string, set: Partial<FileSet>) => invoke<FileSet>('save_set', { project, set }),
  removeSet: (project: string, id: string) => invoke<void>('remove_set', { project, id }),
  saveVersion: (project: string, rel: string, note: string) =>
    invoke<Version>('save_version', { project, rel, note }),
  deliver: (project: string, set: string, name: string, note: string, files: string[]) =>
    invoke<Delivery>('deliver', { project, set, name, note, files }),
  openStored: (kind: Stored, project: string, id: string, reveal = false) =>
    invoke<void>('open_stored', { kind, project, id, reveal }),
  copyStored: (kind: Stored, project: string, id: string) =>
    invoke<string | null>('copy_stored', { kind, project, id }),
  openFile: (project: string, rel: string, reveal = false) => invoke<void>('open_file', { project, rel, reveal }),
  readFile: (project: string, rel: string) => invoke<ArrayBuffer>('read_file', { project, rel }),
  readVersion: (project: string, id: string) => invoke<ArrayBuffer>('read_version', { project, id }),
  pickPdf: () => invoke<ArrayBuffer>('pick_pdf'),
  savePdf: (
    bytes: Uint8Array,
    details: { project: string; rel: string; copy: boolean; name: string; size: number; modified: number },
  ) => raw<SavedPdf | null>('save_pdf', bytes, details),
  readPreview: (project: string, f: FileInfo) =>
    invoke<ArrayBuffer>('read_preview', { project, rel: f.rel, size: f.size, modified: f.modified }),
  writePreview: (project: string, f: FileInfo, bytes: Uint8Array) =>
    raw<void>('write_preview', bytes, { project, rel: f.rel, size: f.size, modified: f.modified }),
  search: (query: string) => invoke<Found[]>('search', { query }),
};
