import * as viewer from './viewer';
import { notebook } from './notebook';
import { drawing } from './drawing';
import { invoke } from '@tauri-apps/api/core';
import { api } from './api';
import { esc, toast } from './ui';
import { EYES, look, setAnimations } from './motion';
import logo from './assets/logo.svg?raw';
import { Engine, paint, explain } from './pdf';
import {
  type Project,
  type Group,
  type Item,
  type Stamp,
  type Report,
  nameOf,
  changed,
  latest,
  members,
  applyReport,
} from './tracking';
import './coordinator.css';

const app = document.querySelector<HTMLElement>('#app')!;
const dlg = document.querySelector<HTMLDialogElement>('#dialog')!;
const date = (ms: number) =>
  ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : '—';
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const button = (action: string, label: string, style = '') =>
  `<button class="${style}" data-act="${action}">${label}</button>`;
let projects: Project[] = [],
  project: Project | undefined,
  group: Group | undefined;
let desk = localStorage.layout === 'desk',
  order = 'new',
  animations = localStorage.motion !== 'off';
setAnimations(animations);
const checks = new Map<Project, Map<string, number>>();
const busy = new Set<Project>();
let writes = Promise.resolve();
let dirty = false;
let stored = '';
function save() {
  const json = JSON.stringify(projects);
  if (!dirty && stored === json) return Promise.resolve();
  dirty = true;
  writes = writes.catch(() => {}).then(() => invoke<void>('persist', { json }));
  const current = writes;
  return current
    .then(() => {
      if (writes === current) {
        dirty = false;
        stored = json;
      }
    })
    .catch((e) => {
      throw Error('Changes not saved. ' + e);
    });
}
function fail(e: unknown) {
  toast(explain(e), true);
}
const inspect = (root: string, paths: string[] | null) => invoke<Report>('inspect', { root, paths });
async function refresh(p: Project) {
  if (busy.has(p)) return;
  busy.add(p);
  const times = checks.get(p) ?? new Map<string, number>();
  checks.set(p, times);
  const files = members(p);
  await Promise.all(
    p.roots.map(async (root) => {
      const list = files.filter((f) => f.root === root);
      try {
        const report = await inspect(
          root,
          list.map((f) => f.path),
        );
        applyReport(list, report);
        times.set(root, Date.now());
      } catch {
        applyReport(list);
        times.set(root, 0);
      }
    }),
  );
  busy.delete(p);
  if (projects.includes(p)) await save();
  if (!project || project === p) render(false);
}
function status(p: Project, files: Item[]) {
  const pending = files.filter(changed).length,
    issues = files.filter((f) => f.issue).length;
  const unverified = p.roots.filter(
    (root) => (!files.length || files.some((f) => f.root === root)) && !checks.get(p)?.get(root),
  );
  const summary = [
    pending ? count(pending, 'change') : '',
    issues ? issues + ' unavailable' : '',
    unverified.length
      ? unverified.some((root) => checks.get(p)?.get(root) === 0)
        ? 'Folder offline'
        : 'Checking…'
      : '',
  ].filter(Boolean);
  return summary.join(' · ') || (files.length ? 'No pending changes' : 'No files yet');
}
const selected = () => members(project!, group);
function stack(p: Project, g: Group | undefined, i: number) {
  const files = members(p, g);
  const name = g ? g.name : p.name;
  return `<article class="pile" style="--delay:${Math.min(i, 8) * 45}ms">
    <button data-act="${g ? 'set' : 'project'}:${i}">
      <small>${g ? 'SET' : count(p.sets.length, 'set').toUpperCase()} / ${count(files.length, 'file').toUpperCase()}</small>
      <strong>${esc(name)}</strong>
      <span>${status(p, files)}</span><b>↗ ${files.filter((f) => f.revit).length} Revit links</b>
      <small>Last modified${files.some((f) => f.issue) ? ' (last known)' : ''}<br>${date(latest(files))}</small>
    </button>${button((g ? 'setMenu' : 'projectMenu') + ':' + i, '•••', 'dots')}
  </article>`;
}
let visible: Item[] = [];
function render(enter = true) {
  if (editing) return;
  const scroll = window.scrollY;
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.act : undefined;
  const p = project,
    g = group;
  const active = projects.filter((p) => !p.hidden);
  const name = g?.name ?? p?.name ?? (active.length ? 'Your projects' : 'Add your first project');
  const files = p ? selected() : [];
  const times =
    p?.roots
      .filter((root) => !g || files.some((f) => f.root === root))
      .map((root) => checks.get(p)?.get(root) ?? 0) ?? [];
  visible = files.sort((a, b) =>
    order === 'name'
      ? a.path.localeCompare(b.path)
      : order === 'status'
        ? Number(!!b.issue || changed(b)) - Number(!!a.issue || changed(a))
        : b.last.modified - a.last.modified,
  );
  app.className = 'coord ' + (p ? 'blue ' : '') + (enter ? 'enter' : '');
  app.innerHTML = `<header>${button('home', logo, 'brand')}${p ? button('home', 'Projects', 'link') + ' / ' + (g ? button('back', esc(p.name), 'link') + ' / Sets' : 'Sets') : ''}
    <div class="spacer"></div><button title="Check GitHub for updates" aria-label="Update Scout" data-act="upgrade">↻ Update</button>${p ? button('refresh', busy.has(p) ? 'Checking…' : 'Refresh') + button('options', '•••') : button('settings', 'Settings')}</header>
    <main><section class="heading"><h1>${esc(name)}</h1>${button(p ? (g ? 'editSet' : 'newSet') : 'add', p ? (g ? '+ Add or remove files' : '+ Create set') : '+ Add project', 'primary')}</section>
    ${
      p
        ? `<section class="facts">${count(files.length, 'file')}　 /　 ${status(p, files)}　 /　 Last modified${files.some((f) => f.issue) ? ' (last known)' : ''}　 ${date(latest(files))}</section>
    <p class="trustline">${times.every(Boolean) ? 'Checked ' + date(Math.min(...times)) : 'Some locations have not been verified'} · ${count(times.length, 'folder')}</p>`
        : ''
    }
    ${g ? table() : `<section class="piles">${p ? p.sets.map((s, i) => stack(p, s, i)).join('') : projects.map((item, i) => (item.hidden ? '' : stack(item, undefined, i))).join('')}</section>`}
    ${(!p && !active.length) || (p && !g && !p.sets.length) ? `<div class="intro">${EYES}<div>${p ? 'Create a set to track the files you choose.' : 'Choose your project folders. Scout keeps your files where they are.'}</div></div>` : ''}
    </main>`;
  if (!enter) {
    Array.from(app.querySelectorAll<HTMLElement>('[data-act]'))
      .find((x) => x.dataset.act === focus)
      ?.focus({ preventScroll: true });
    window.scrollTo(0, scroll);
  } else window.scrollTo(0, 0);
}
function table() {
  return `<div class="switch"><label>Sort by <select id="sort">${[
    ['new', 'Last modified'],
    ['name', 'File name'],
    ['status', 'Status'],
  ]
    .map(([id, label]) => `<option value="${id}" ${id === order ? 'selected' : ''}>${label}</option>`)
    .join('')}</select></label>${button('layout', desk ? 'List view' : 'Desk view')}</div>
  <div class="records ${desk ? 'tiles' : ''}">
  ${desk ? '' : '<div class="record titles"><b>File / Location</b><b>Last modified</b><b>Versions</b><b>Status</b></div>'}
  ${visible.map((f, i) => button('file:' + i, `<span><b>${esc(nameOf(f.path))}</b><small title="${esc(f.path)}">${esc(f.path)}</small><small class="linkflag" title="${esc(revitStatus(f))}">↗ ${esc(revitStatus(f) || 'File linked')}</small></span><span>${date(f.last.modified)}${f.issue ? '<small>Last known</small>' : ''}</span><span>${f.versions.length ? 'V' + f.versions.length : '—'}</span><b class="${f.issue ? 'error' : changed(f) ? 'marked' : ''}">${f.issue || (changed(f) ? 'Changed' : 'Tracked')}</b>`, 'record')).join('')}</div>`;
}
function modal(title: string, body: string, wide = false) {
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<div class="heading"><h2>${esc(title)}</h2>${button('close', 'Close')}</div>${body}`;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('input')?.focus();
}
function form(title: string, name: string, body: string, action: string, commit: (name: string) => Promise<void>) {
  modal(
    title,
    `<form><label>Name<input id="name" maxlength="160" required value="${esc(name)}"></label>${body}<button class="main">${action}</button></form>`,
  );
  const form = dlg.querySelector('form')!;
  form.onsubmit = (e) => {
    e.preventDefault();
    const value = dlg.querySelector<HTMLInputElement>('#name')!.value.trim();
    if (!value) return toast('Enter a name.', true);
    form.querySelectorAll('button').forEach((b) => (b.disabled = true));
    commit(value)
      .catch(fail)
      .finally(() => form.querySelectorAll('button').forEach((b) => (b.disabled = false)));
  };
}
async function projectForm(p?: Project) {
  const roots = p ? [...p.roots] : [];
  if (!p) {
    const root = await api.pickFolder('Choose your first project folder');
    if (!root) return;
    const existing = projects.find((x) => x.hidden && x.roots[0] === root);
    if (existing) return restore(existing);
    roots.push(root);
  }
  form(
    p ? 'Edit project' : 'Add project',
    p?.name ?? nameOf(roots[0]),
    '<div id="roots"></div><button type="button" id="more">+ Add another folder</button>',
    p ? 'Save' : 'Add project',
    async (name) => {
      if (!roots.length) return toast('Choose a folder.', true);
      const item = p ?? { id: crypto.randomUUID(), name, roots, sets: [], files: [] };
      if (!p) projects.push(item);
      item.name = name;
      item.roots = roots;
      await save();
      go(item);
      void refresh(item).catch(fail);
    },
  );
  const list = dlg.querySelector<HTMLElement>('#roots')!;
  function draw() {
    list.innerHTML = roots
      .map(
        (r, i) =>
          `<div class="folder"><span>${esc(r)}</span>${p?.files.some((f) => f.root === r) ? '' : `<button type="button" data-remove="${i}">Remove</button>`}</div>`,
      )
      .join('');
    list.querySelectorAll<HTMLButtonElement>('button').forEach(
      (b) =>
        (b.onclick = () => {
          roots.splice(Number(b.dataset.remove), 1);
          draw();
        }),
    );
  }
  draw();
  dlg.querySelector<HTMLButtonElement>('#more')!.onclick = async () => {
    const root = await api.pickFolder('Add another folder');
    if (root && !roots.some((r) => r.toLowerCase() === root.toLowerCase())) roots.push(root);
    draw();
  };
}
async function restore(p: Project) {
  p.hidden = false;
  await save();
  go(p);
  void refresh(p).catch(fail);
}
function setForm(g?: Group) {
  const p = project!,
    chosen = new Set(g?.paths);
  const catalog = new Map<string, { root: string; stamp: Stamp }>();
  for (const f of members(p, g)) if (chosen.has(f.path)) catalog.set(f.path, { root: f.root, stamp: f.last });
  form(
    g ? 'Edit set' : 'Create set',
    g?.name ?? '',
    `<div style="display:flex;gap:12px"><button type="button" id="browse">Browse files…</button><button type="button" id="scope">Show project files</button></div><input type="search" placeholder="Filter files" id="find"><small id="summary"></small><div id="choices"></div>`,
    g ? 'Save set' : 'Create set',
    async (name) => {
      if (!chosen.size) return toast('Select at least one file.', true);
      const paths = [...chosen];
      const existing = new Map(p.files.map((f) => [f.path, f]));
      for (const path of paths) {
        const { root, stamp } = catalog.get(path)!;
        if (!p.roots.includes(root)) p.roots.push(root);
        if (!existing.has(path)) p.files.push({ path, root, last: stamp, reviewed: stamp, versions: [] });
      }
      const s = g ?? { name, paths };
      if (!g) p.sets.push(s);
      s.name = name;
      s.paths = paths;
      await save();
      go(p, s);
      void refresh(p).catch(fail);
    },
  );
  dlg.className = 'picker';
  const find = dlg.querySelector<HTMLInputElement>('#find')!,
    choices = dlg.querySelector<HTMLElement>('#choices')!;
  const summary = dlg.querySelector<HTMLElement>('#summary')!;
  let all = false,
    loaded = false,
    start = p.roots[0];
  const browse = dlg.querySelector<HTMLButtonElement>('#browse')!;
  const scope = dlg.querySelector<HTMLButtonElement>('#scope')!;
  let pending = 0,
    limit = 150;
  const problems: string[] = [];
  function info() {
    summary.textContent =
      chosen.size +
      ' selected' +
      (all ? ' · ' + catalog.size + ' files' : '') +
      ([...chosen].some((path) => !p.roots.includes(catalog.get(path)!.root))
        ? ' · New source folders will be linked when saved.'
        : '') +
      (pending ? ' · Reading folders…' : '') +
      (problems.length ? ' · Incomplete scan: ' + problems.join(', ') : '');
  }
  function draw() {
    info();
    const query = find.value.toLowerCase();
    scope.textContent = all ? 'Show selected only' : 'Show project files';
    const rows = [...(all ? catalog.keys() : chosen)].filter((path) => path.toLowerCase().includes(query));
    choices.innerHTML =
      rows
        .slice(0, limit)
        .map(
          (path, i) =>
            `<label><input type="checkbox" value="${i}" ${chosen.has(path) ? 'checked' : ''}><span>${esc(nameOf(path))}<small>${esc(path)}</small></span></label>`,
        )
        .join('') +
      (rows.length > limit
        ? '<button type="button">Show more</button>'
        : rows.length
          ? ''
          : !all && !chosen.size
            ? '<p>Use Browse files to select files in Windows. Hold Ctrl or Shift to select several.</p>'
            : '<p>No matching files</p>');
    choices.onchange = (e) => {
      const box = e.target as HTMLInputElement;
      const path = rows[Number(box.value)];
      if (box.checked) chosen.add(path);
      else chosen.delete(path);
      if (all) info();
      else draw();
    };
    const more = choices.querySelector('button');
    if (more)
      more.onclick = () => {
        limit += 150;
        draw();
      };
  }
  draw();
  find.oninput = () => {
    limit = 150;
    draw();
  };
  const key = (path: string) => path.replaceAll('/', '\\').toLowerCase();
  browse.onclick = async () => {
    try {
      const picked = await invoke<[string, string, Stamp][]>('browse_files', { start });
      if (!picked.length) return;
      const aliases = new Map([...catalog.keys(), ...p.files.map((f) => f.path)].map((path) => [key(path), path]));
      for (const [path, folder, stamp] of picked) {
        const canonical = aliases.get(key(path)) ?? path;
        aliases.set(key(path), canonical);
        const root =
          p.files.find((f) => f.path === canonical)?.root ??
          p.roots.find((r) => key(canonical).startsWith(key(r).replace(/\\$/, '') + '\\')) ??
          folder;
        catalog.set(canonical, { root, stamp });
        chosen.add(canonical);
        start = folder;
      }
      all = false;
      find.value = '';
      draw();
    } catch (e) {
      fail(e);
    }
  };
  scope.onclick = () => {
    all = !all;
    find.value = '';
    draw();
    if (loaded || !all) return;
    loaded = true;
    pending = p.roots.length;
    info();
    for (const root of p.roots)
      inspect(root, null)
        .then((report) => {
          if (report.partial) problems.push(root);
          for (const row of report.files) if (row.stamp) catalog.set(row.path, { root, stamp: row.stamp });
        })
        .catch(() => problems.push(root))
        .finally(() => {
          pending--;
          draw();
        });
  };
}
function go(p?: Project, s?: Group) {
  dlg.close();
  project = p;
  group = s;
  render();
}
let current: Item, target: Project, targetSet: Group;
type RevitModel = {
  project: string;
  id: string;
  name: string;
  kind: string;
  at: number | null;
  indexed: number;
  sheets: { id: string; number: string; name: string }[];
};
let models: RevitModel[] = [];
function revitStatus(f: Item) {
  if (!f.revit) return '';
  const model = models.find((m) => m.project === project?.id && m.id === f.revit?.model);
  const sheet = model?.sheets.find((s) => s.id === f.revit?.sheet);
  if (!model || !sheet) return 'Check Revit link · Re-index sheets in Revit';
  return (
    model.name +
    ' / ' +
    sheet.number +
    ' — ' +
    sheet.name +
    ' · ' +
    (!model.at ? 'No save recorded' : model.at > f.last.modified ? 'Verify export' : 'File dated after save')
  );
}
async function linkRevit(f: Item) {
  models = await invoke<RevitModel[]>('revit_models');
  const options = models
    .filter((m) => m.project === project?.id)
    .flatMap((m) =>
      m.sheets.map((s) => ({ model: m.id, sheet: s.id, label: m.name + ' / ' + s.number + ' — ' + s.name })),
    );
  modal(
    'Link to Revit',
    options.length
      ? '<input id="filter" placeholder="Find a model or sheet"><div id="sheets"></div>'
      : '<p>In Revit, choose Scout → Link to Scout. Reopen this dialog to select a sheet.</p>',
  );
  const filter = dlg.querySelector<HTMLInputElement>('#filter');
  function show() {
    const box = dlg.querySelector<HTMLElement>('#sheets')!;
    box.replaceChildren();
    for (const o of options
      .filter((o) => o.label.toLowerCase().includes(filter!.value.toLowerCase()))
      .slice(0, 100)) {
      const b = document.createElement('button');
      b.textContent = o.label;
      b.onclick = () => {
        f.revit = { model: o.model, sheet: o.sheet };
        toast('Linked · ' + o.label);
        save()
          .then(() => {
            details(f);
            render(false);
          })
          .catch(fail);
      };
      box.append(b);
    }
  }
  if (filter) {
    filter.oninput = show;
    show();
  }
}
let editing = false;
async function reviewPdf(mode: viewer.Mode = 'markup') {
  dlg.close();
  dlg.className = '';
  app.className = '';
  editing = true;
  await viewer.openLinked(current, mode);
}
function leavePdf() {
  viewer.exitLinked();
  editing = false;
  dlg.close();
  render();
  void refresh(project!).catch(fail);
}
async function pdfCommand(action: string) {
  const cut = action.indexOf(':'),
    cmd = cut < 0 ? action : action.slice(0, cut),
    value = action.slice(cut + 1),
    i = Number(value);
  switch (cmd) {
    case 'close-dialog':
      return dlg.close();
    case 'leave-viewer':
      return viewer.leave(leavePdf);
    case 'discard':
      return leavePdf();
    case 'mode':
      return viewer.setMode(value as viewer.Mode);
    case 'zoom':
      return viewer.zoomTo(value);
    case 'zone':
      return viewer.goToZone(i);
    case 'tool':
      return viewer.useTool(value);
    case 'undo':
      return viewer.undo();
    case 'calibrate':
      return viewer.calibrate();
    case 'turn-page':
      return viewer.turnPage(i);
    case 'pick-page':
      return viewer.pickPage(i);
    case 'page':
      return viewer.pageTool(value);
    case 'compare-version':
      return viewer.compare(value);
    case 'compare-file':
      return viewer.compareFile();
    case 'write-mark':
      return viewer.writeMark(i);
    case 'remove-mark':
      return viewer.removeMark(i);
    case 'go-comment':
      return viewer.goToComment(value);
    case 'reply':
      return viewer.reply(value);
    case 'resolve':
      return viewer.resolve(value);
    case 'save-pdf':
      return viewer.save(false);
    case 'save-pdf-as':
      return viewer.save(true);
    case 'open':
      return act('open');
    case 'local-version':
      return act('version');
  }
}
addEventListener('resize', () => {
  if (editing) viewer.resized();
});
window.addEventListener('keydown', (e) => {
  if (editing && !dlg.open) viewer.key(e);
});
document.addEventListener('click', (e) => {
  if (!editing) return;
  const code = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
  if (code) pdfCommand(code).catch(fail);
});
function details(f: Item) {
  current = f;
  modal(
    nameOf(f.path),
    `<p class="location">${esc(f.path)}</p>
    <p>Last modified · ${date(f.last.modified)} ${esc(f.issue)}</p>
    <div class="tools">${/\.pdf$/i.test(f.path) ? button('markup', 'Mark up PDF', 'main') + button('measure', 'Measure') : /\.dwg$/i.test(f.path) ? button('dwg', 'View layouts', 'main') : ''}
    ${/\.(pdf|dwg)$/i.test(f.path) ? button('revit', 'Link to Revit') : ''}${f.revit ? button('unrevit', 'Unlink sheet') + '<p>' + esc(revitStatus(f)) + ' · Last recorded save or sync ' + date(models.find((m) => m.project === project?.id && m.id === f.revit?.model)?.at ?? 0) + '</p>' : ''}
    ${button('reload', 'Reload')}${button('replace-link', 'Reload From…')}${button('show', 'Show in folder')}${/\.(pdf|dwg)$/i.test(f.path) ? button('open', 'Open') : ''}
    ${button('version', 'Save version', 'main')}${changed(f) && !f.issue ? button('review', 'Mark as reviewed') : ''}${button('detach', 'Remove from set')}</div>
    <h3>Saved versions</h3>${
      f.versions
        .map(
          (v, i) =>
            `<div class="folder"><span>V${i + 1} · ${date(v.at)}<small>${esc(v.note)}</small></span>${button('saved:' + i, 'Show copy')}${/\.(pdf|dwg)$/i.test(f.path) ? button('compare:' + i, 'Compare') : ''}</div>`,
        )
        .reverse()
        .join('') || '<p>Save a copy before the original changes.</p>'
    }`,
  );
}
async function compare(f: Item, index: number) {
  const engine = new Engine();
  modal('Compare · ' + nameOf(f.path), '<div id="comparison">Opening PDFs…</div>', true);
  const panel = dlg.querySelector<HTMLElement>('#comparison')!;
  dlg.addEventListener('close', () => engine.stop(), { once: true });
  async function open(path: string) {
    const bytes = await invoke<ArrayBuffer>('document_bytes', { path });
    if (!panel.isConnected || !dlg.open) throw Error('closed');
    return engine.call('open', [bytes], [bytes]);
  }
  const [a, b] = await Promise.all([open(f.versions[index].copy), open(f.path)]);
  let page = 0;
  const total = Math.min(a.pages.length, b.pages.length);
  async function draw() {
    panel.textContent = 'Comparing…';
    const diff = await engine.call('compare', [a.id, page, b.id, page, 2100]);
    panel.innerHTML = `<p>V${index + 1} · ${a.pages.length} pages (removed in red)　 /　 Current · ${b.pages.length} pages (added in blue)</p>
      <div class="tools"><button id="prev">Previous</button>Page ${page + 1} of ${total} shared pages<button id="next">Next</button>${diff.sameSize ? '' : 'Different page sizes'}</div>
      <div class="canvases"><canvas></canvas><canvas></canvas></div>`;
    const [left, right] = panel.querySelectorAll('canvas');
    paint(left, diff.before);
    paint(right, diff.after);
    panel.querySelector<HTMLButtonElement>('#prev')!.onclick = () => {
      if (page > 0) {
        page--;
        draw().catch(fail);
      }
    };
    panel.querySelector<HTMLButtonElement>('#next')!.onclick = () => {
      if (page + 1 < total) {
        page++;
        draw().catch(fail);
      }
    };
  }
  await draw();
}
function confirmAction(title: string, message: string, action: string) {
  modal(
    title,
    `<p>${message}</p><div class="tools">${button('close', 'Cancel')}${button(action, 'Confirm', 'main')}</div>`,
  );
}
async function act(code: string) {
  const [op, arg] = code.split(':'),
    i = Number(arg);
  const p = project!,
    g = group!;
  switch (op) {
    case 'upgrade':
      modal(
        'Update Scout',
        '<p>Install the newest compatible GitHub release and restart Scout? Installed Revit add-ins update on the next Revit start.</p>' +
          button('upgrade-now', 'Update & restart', 'main'),
      );
      return;
    case 'upgrade-now': {
      dlg.innerHTML='<h2>Checking GitHub…</h2><p>Scout will restart if an update is installed.</p>';
      dlg.oncancel=e=>e.preventDefault();
      try {
        await save();
        toast(await invoke<string>('install_latest'));
      } finally {
        dlg.oncancel=null;
        dlg.close();
      }
      return;
    }
    case 'reload':
      await refresh(p);
      return details(current);
    case 'replace-link': {
      const f = current;
      const picked = await invoke<[string, string, Stamp][]>('browse_files', { start: f.root });
      if (!picked.length) return;
      if (picked.length !== 1) return toast('Select one file.', true);
      const [path, root, stamp] = picked[0];
      if (path.split('.').pop()?.toLowerCase() !== f.path.split('.').pop()?.toLowerCase())
        return toast('Choose the same file format.', true);
      if (p.files.some((x) => x !== f && x.path.toLowerCase() === path.toLowerCase()))
        return toast('This file is already tracked.', true);
      modal(
        'Replace link?',
        '<p class="location">' +
          esc(path) +
          '</p><p>Applies to all sets in this project. Versions and the Revit sheet link stay attached.</p><button id="relink" class="main">Replace link</button>',
      );
      dlg.querySelector<HTMLButtonElement>('#relink')!.onclick = () => {
        for (const set of p.sets) set.paths = set.paths.map((x) => (x === f.path ? path : x));
        f.path = path;
        f.root = root;
        f.last = stamp;
        delete f.issue;
        if (!p.roots.includes(root)) p.roots.push(root);
        save()
          .then(() => {
            dlg.close();
            render(false);
            toast('Linked · ' + nameOf(path));
            return refresh(p);
          })
          .catch(fail);
      };
      return;
    }
    case 'close':
      return dlg.close();
    case 'home':
      return go();
    case 'back':
      return go(p);
    case 'project':
      go(projects[i]);
      return refresh(projects[i]);
    case 'set':
      return go(p, p.sets[i]);
    case 'add':
      return projectForm();
    case 'edit':
      return projectForm(target);
    case 'newSet':
      return setForm();
    case 'editSet':
      return setForm(g);
    case 'manage':
      return setForm(targetSet);
    case 'refresh':
      toast('Checking folders…');
      return refresh(p);
    case 'options':
      return act(g ? 'setMenu:' + p.sets.indexOf(g) : 'projectMenu:' + projects.indexOf(p));
    case 'projectMenu':
      target = projects[i];
      return modal(
        target.name,
        `<div class="tools">${button('project:' + i, 'Open')}${button('project-notes', 'Notes')}${button('check', 'Refresh')}${button('edit', 'Edit project & folders')}${button('remove', 'Remove from Scout')}</div>`,
      );
    case 'check':
      dlg.close();
      return refresh(target);
    case 'remove':
      return confirmAction(
        'Remove from Scout?',
        'Your files stay where they are. Restore this project in Settings.',
        'hide',
      );
    case 'hide':
      target.hidden = true;
      await save();
      return go();
    case 'restore':
      return restore(projects[i]);
    case 'setMenu':
      targetSet = p.sets[i];
      return modal(
        targetSet.name,
        `<div class="tools">${button('set:' + i, 'Open')}${button('set-notes', 'Notes')}${button('manage', 'Edit set')}${button('removeSet', 'Remove set')}</div>`,
      );
    case 'removeSet':
      return confirmAction('Remove set?', 'Original files and saved versions will stay on disk.', 'deleteSet');
    case 'deleteSet':
      p.sets = p.sets.filter((s) => s !== targetSet);
      await save();
      return go(p);
    case 'settings':
      return modal(
        'Settings',
        `<div class="tools">${button('motion', 'Animations · ' + (animations ? 'On' : 'Off'))}</div><p>Project data and versions are stored on this computer in %LOCALAPPDATA%\\Scout\\Coordinator.</p>${projects.map((item, j) => (item.hidden ? button('restore:' + j, 'Restore ' + esc(item.name)) : '')).join('')}`,
      );
    case 'motion':
      animations = !animations;
      localStorage.motion = animations ? 'on' : 'off';
      setAnimations(animations);
      return act('settings');
    case 'layout':
      desk = !desk;
      localStorage.layout = desk ? 'desk' : 'list';
      return render();
    case 'file':
      return details(visible[i]);
    case 'project-notes':
    case 'set-notes': {
      const pr = op === 'project-notes' ? target : p;
      return notebook(dlg, pr, op === 'set-notes' ? targetSet : undefined, save, (s, f) => {
        go(pr, s);
        if (f) details(f);
      });
    }
    case 'markup':
      return reviewPdf();
    case 'measure':
      return reviewPdf('measure');
    case 'dwg':
      return drawing(dlg, current);
    case 'revit':
      return linkRevit(current);
    case 'unrevit':
      delete current.revit;
      await save();
      render(false);
      return details(current);
    case 'open':
    case 'show':
    case 'saved':
      return invoke('show_document', {
        path: op === 'saved' ? current.versions[i].copy : current.path,
        reveal: op !== 'open',
      });
    case 'detach':
      if (g.paths.length === 1) return toast('Keep one file or remove the set.', true);
      return confirmAction('Remove from set?', 'The original file stays where it is.', 'unlink');
    case 'unlink':
      g.paths = g.paths.filter((path) => path !== current.path);
      await save();
      return go(p, g);
    case 'review':
      current.reviewed = current.last;
      await save();
      dlg.close();
      return render(false);
    case 'version':
      modal(
        'Save version',
        '<label>Note (optional)<input id="note"></label>' + button('copy', 'Save local copy', 'main'),
      );
      return;
    case 'copy': {
      const f = current,
        note = dlg.querySelector<HTMLInputElement>('#note')!.value;
      dlg.close();
      toast('Saving a local copy…');
      const [copy, stamp] = await invoke<[string, Stamp]>('snapshot', { path: f.path });
      f.versions.push({ copy, at: Date.now(), stamp, note });
      f.last = stamp;
      await save();
      render(false);
      toast('Version saved');
      return;
    }
    case 'compare':
      return /\.dwg$/i.test(current.path) ? drawing(dlg, current, i) : compare(current, i);
  }
}
document.addEventListener('click', (e) => {
  const action = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
  if (action) act(action).catch(fail);
});
// Cancel browser fallback everywhere, including the background and open dialogs.
document.addEventListener(
  'contextmenu',
  (e) => {
    e.preventDefault();
    const input = (e.target as Element).closest<HTMLElement>(
      'input:not([type=checkbox]):not([type=range]), textarea, [contenteditable=true]',
    );
    if (input) {
      input.focus();
      void invoke('text_menu').catch(fail);
      return;
    }
    const code = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (code && /^(project|set|file|projectMenu|setMenu):/.test(code)) {
      act(code.replace(/^(project|set):/, '$1Menu:')).catch(fail);
    }
  },
  true,
);
window.addEventListener(
  'keydown',
  (e) => {
    const key = e.key.toLowerCase();
    if (
      key === 'f5' ||
      key === 'f12' ||
      (e.altKey && ['arrowleft', 'arrowright'].includes(key)) ||
      (e.ctrlKey &&
        (['p', 's', 'r', 'u', 'o', 'l', 'f', 'g', 'h', 'j', 'd'].includes(key) ||
          (e.shiftKey && ['i', 'c', 'j'].includes(key))))
    )
      e.preventDefault();
    if (key === 'f5' && !editing && !dlg.open) poll();
  },
  true,
);
app.onchange = (e) => {
  const select = e.target as HTMLSelectElement;
  if (select.id === 'sort') {
    order = select.value;
    render(false);
    document.querySelector<HTMLSelectElement>('#sort')?.focus();
  }
};
dlg.onkeydown = (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const options = Array.from(dlg.querySelectorAll<HTMLButtonElement>('.tools button'));
  if (!options.length || dlg.querySelector('input,textarea')) return;
  const pos = options.findIndex((b) => b === document.activeElement);
  e.preventDefault();
  options[(pos + (e.key === 'ArrowDown' ? 1 : pos === -1 ? 0 : -1) + options.length) % options.length].focus();
};
app.onmouseover = (e) => look(app.querySelector('.eyes'), (e.target as Element).closest('button'));
function poll() {
  void invoke<RevitModel[]>('revit_models')
    .then((items) => {
      models = items;
      if (project) render(false);
    })
    .catch(() => {});
  for (const p of projects) if (!p.hidden) void refresh(p).catch(fail);
}
invoke<string>('workspace')
  .then((json) => {
    projects = JSON.parse(json);
    stored = JSON.stringify(projects);
    for (const p of projects) p.id ??= crypto.randomUUID();
    void save().catch(fail);
    render();
    poll();
    setInterval(poll, 45000);
  })
  .catch(fail);
