// Small pictures of the sheets. Each one is drawn once and kept on this computer.
import { api, type FileInfo } from './api';
import { Engine, paint } from './pdf';
import { $$ } from './ui';

// Its own engine, so a slow or broken sheet never holds back the viewer.
const engine = new Engine();
const ready = new Map<string, string>();
const failed = new Set<string>();
let queue: { project: string; file: FileInfo; key: string; element: HTMLElement }[] = [];
let working = false;

const keyOf = (project: string, f: FileInfo) => `${project}|${f.rel}|${f.size}|${f.modified}`;

function show(element: HTMLElement, url: string) {
  if (element.querySelector('img')) return;
  const image = new Image();
  image.alt = '';
  image.src = url;
  element.prepend(image);
}

async function make(project: string, file: FileInfo): Promise<Blob | null> {
  const kept = await api.readPreview(project, file);
  if (kept.byteLength) return new Blob([kept]);
  if (file.size > 80 * 1024 ** 2) return null;
  const bytes = await api.readFile(project, file.rel);
  const doc = await engine.call('open', [bytes], [bytes]);
  try {
    const { width, height } = doc.pages[0];
    const canvas = document.createElement('canvas');
    paint(canvas, await engine.call('render', [doc.id, 0, 520 / Math.max(width, height)]));
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85));
    if (blob) await api.writePreview(project, file, new Uint8Array(await blob.arrayBuffer()));
    return blob;
  } finally {
    engine.call('close', [doc.id]).catch(() => {});
  }
}

async function work() {
  if (working) return;
  working = true;
  while (queue.length) {
    const job = queue.shift()!;
    if (!job.element.isConnected) continue;
    try {
      const blob = ready.has(job.key) ? null : await make(job.project, job.file);
      if (blob) ready.set(job.key, URL.createObjectURL(blob));
      const url = ready.get(job.key);
      if (url) show(job.element, url);
      else failed.add(job.key);
    } catch {
      failed.add(job.key); // the sheet keeps its code; opening it explains what is wrong
    }
  }
  working = false;
}

let watcher: IntersectionObserver | undefined;
/** Fills the sheets on screen. Files that are only in the cloud are left alone: reading them would download them. */
export function fillPreviews(project: string, files: FileInfo[]) {
  watcher?.disconnect();
  queue = [];
  const byRel = new Map(files.map((f) => [f.rel, f]));
  watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher!.unobserve(target);
      const element = target as HTMLElement;
      const file = byRel.get(element.dataset.preview!);
      if (!file || file.cloudOnly) continue;
      const key = keyOf(project, file);
      if (ready.has(key)) show(element, ready.get(key)!);
      else if (!failed.has(key)) queue.push({ project, file, key, element });
    }
    void work();
  });
  for (const element of $$('[data-preview]')) {
    const file = byRel.get(element.dataset.preview!);
    const url = file && ready.get(keyOf(project, file));
    if (url) show(element, url);
    else watcher.observe(element);
  }
}
