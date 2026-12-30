// Starts the window and answers every click. Buttons say what they do in `data-do`,
// as "action:argument:argument".
import { api, type Group, type ProjectView } from './api';
import { addProjects, home, projectDialog, search, settingsDialog, setup } from './home';
import { curtain, fly, frame, setAnimations, look } from './motion';
import { fillPreviews } from './preview';
import { currentGroup, currentSheet, fileLines, panel, project } from './project';
import { refresh, refreshStatus, resolveSet, state, view, type Tab } from './state';
import { $, $$, actions, area, ask, baseName, closeDialog, esc, fail, field, plural, toast } from './ui';
import * as viewer from './viewer';

const app = $('#app')!;

// ---------------------------------------------------------------- Drawing

let first = true;
/** Draws the current screen. `quiet` keeps scroll and skips the entrance. */
function draw(quiet = false) {
  if (state.screen === 'viewer') return;
  const table = $('.table');
  const scroll = quiet ? [document.scrollingElement!.scrollTop, table?.scrollTop ?? 0, $('.panel')?.scrollTop ?? 0] : null;
  const v = view();
  if (state.screen === 'project' && v) {
    app.innerHTML = project(v);
    fillPreviews(v.project.id, v.scan.files);
    placeFinder(true);
  } else {
    state.screen = 'home';
    app.innerHTML = home();
    look($('footer .eyes'), needsLook());
  }
  app.classList.toggle('quiet', quiet && !first);
  first = false;
  if (scroll) {
    document.scrollingElement!.scrollTop = scroll[0];
    if ($('.table')) $('.table')!.scrollTop = scroll[1];
    if ($('.panel')) $('.panel')!.scrollTop = scroll[2];
  }
}

/** On the first screen the eyes point to the project that needs attention. */
const needsLook = () => $$('.stack').find((s) => s.querySelector('.alert')!.textContent) ?? $('h1');
addEventListener('pointerover', (e) => {
  const eyes = $('.home footer .eyes');
  if (eyes) look(eyes, (e.target as Element).closest?.('.stack') ?? needsLook());
});

function placeFinder(instant = false) {
  const target = $('.sheet[aria-pressed=true] .paper');
  const finder = $('#sheets .finder');
  if (target && finder) frame(finder, target, instant);
}

function redrawPanel() {
  const v = view();
  const place = $('.panel');
  if (!v || !place) return;
  place.innerHTML = panel(v);
  // Starting the class again plays the entrance.
  place.classList.remove('change');
  void place.offsetWidth;
  place.classList.add('change');
}

/** Someone may be typing or choosing; a background update waits for the next turn. */
let pressed = false;
for (const type of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(type, () => (pressed = type === 'pointerdown'), true);
const occupied = () => {
  if (pressed) return true; // redrawing between press and release would lose the click
  const e = document.activeElement;
  const typing = (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) && e.value !== e.defaultValue;
  return typing || e instanceof HTMLSelectElement || $<HTMLDialogElement>('#dialog')!.open || state.query !== '';
};

const print = (v?: ProjectView) => v && JSON.stringify({ ...v, scan: { ...v.scan, at: 0 } });
async function reload(id = state.project) {
  await refresh(id);
  draw(true);
}

// ---------------------------------------------------------------- Actions

async function openProject(id: string, tab: Tab = 'check', from?: Element | null) {
  if (!state.views.has(id)) await refresh(id);
  Object.assign(state, { project: id, tab, group: '', sheet: '', set: '', filter: '', about: '' });
  state.chosen.clear();
  await curtain(from, () => {
    state.screen = 'project';
    draw();
    scrollTo(0, 0);
  });
}

function goTab(tab: Tab) {
  state.tab = tab;
  if (tab !== 'redline') state.about = '';
  draw();
}

function groupSettings(v: ProjectView, group: Group) {
  ask(
    `<h2>Expected sheets</h2>${field('name', 'Name of this group', group.name, 'required')}
     ${area('expected', 'Sheets this group must have', group.expected.join(', '), 'placeholder="E00-E07, T-E02"')}
     <p>Write codes or ranges. Scout shows the ones that have not been exported.</p>${actions('Save')}`,
    async (data) => {
      const expected = await api.parseExpected(String(data.get('expected')));
      await saveGroup(v, group, { name: String(data.get('name')).trim(), expected });
    },
  );
}
async function saveGroup(v: ProjectView, group: Group, change: object) {
  const { name, expected, modelChanged, modelChangedBy } = group;
  await api.saveProject({ ...v.project, groups: { ...v.project.groups, [group.key]: { name, expected, modelChanged, modelChangedBy, ...change } } });
  await reload();
}

function editTodo(v: ProjectView, id: string) {
  const todo = v.todos.find((t) => t.id === id)!;
  ask(
    `<h2>Edit to-do</h2>${area('text', 'To-do', todo.text, 'required')}<div class="pair">${field('about', 'Sheet', todo.about)}${field('owner', 'Who does it', todo.owner)}</div>
     <label>Due<input type="date" name="due" value="${esc(todo.due)}"></label>${area('answer', 'Answer or decision', todo.answer)}${actions('Save')}`,
    async (data) => {
      await api.saveTodo(v.project.id, { ...todo, ...Object.fromEntries([...data].map(([k, x]) => [k, String(x)])) });
      await reload();
    },
  );
}

type Run = (args: string[], element: HTMLElement) => unknown;
const rect = (e: Element | null) => e?.getBoundingClientRect() ?? null;
const paperOf = () => rect($('.sheet[aria-pressed=true] .paper'));
const openViewer = (mode: viewer.Mode): Run => ([rel, version]) => viewer.open(rel, mode, paperOf(), version);
const id = () => state.project;

const ACTIONS: Record<string, Run> = {
  // First steps and home
  root: ([path]) => chooseRoot(path),
  'pick-root': async () => { const path = await api.pickFolder('Shared folder'); if (path) await chooseRoot(path); },
  'change-root': async () => { const path = await api.pickFolder('Shared folder', state.status!.settings.root); if (path) { closeDialog(); await chooseRoot(path); } },
  settings: () => settingsDialog(),
  archived: () => { state.showArchived = !state.showArchived; draw(true); },
  'add-project': () => addProjects(() => void afterAdding().catch(fail)),
  'add-by-hand': () => projectDialog({}, () => void afterAdding().catch(fail)),
  'pick-project-folder': async () => {
    const path = await api.pickFolder('Project folder', state.status!.settings.root);
    if (path) $<HTMLInputElement>('#f-folder')!.value = await api.relativeFolder(path);
  },
  project: ([p], element) => openProject(p, 'check', $('.cover', element)),
  'project-tab': ([p, tab]) => openProject(p, tab as Tab),
  found: async ([p, rel]) => {
    state.query = '';
    await openProject(p);
    const v = view()!;
    const group = v.scan.groups.find((g) => g.sheets.some((s) => s.pdf?.rel === rel || s.dwg?.rel === rel));
    if (group) {
      state.group = group.key;
      state.sheet = group.sheets.find((s) => s.pdf?.rel === rel || s.dwg?.rel === rel)!.code;
    } else {
      state.tab = 'gather';
      state.filter = baseName(rel);
      state.chosen.add(rel);
    }
    draw();
    $('[aria-pressed=true].sheet, .file[aria-pressed=true]')?.scrollIntoView({ block: 'center' });
  },
  home: () => { state.screen = 'home'; draw(); scrollTo(0, 0); },
  'close-dialog': () => closeDialog(),

  // Project
  tab: ([tab]) => goTab(tab as Tab),
  group: ([key]) => { state.group = key; state.sheet = ''; draw(); },
  sheet: ([code]) => {
    const v = view()!;
    if (currentSheet(v)?.code === code) {
      const pdf = currentSheet(v)!.pdf;
      return pdf && viewer.open(pdf.rel, 'view', paperOf());
    }
    state.sheet = code;
    for (const s of $$('.sheet')) s.setAttribute('aria-pressed', String(s.dataset.code === code));
    placeFinder();
    redrawPanel();
  },
  open: ([rel]) => api.openFile(id(), rel),
  reveal: ([rel]) => api.openFile(id(), rel, true),
  model: async ([key]) => {
    const v = view()!;
    await saveGroup(v, v.scan.groups.find((g) => g.key === key)!, { modelChanged: Date.now(), modelChangedBy: state.status!.user });
    toast('Noted. Sheets exported before now are marked as behind.');
  },
  'group-settings': ([key]) => { const v = view()!; groupSettings(v, v.scan.groups.find((g) => g.key === key) ?? currentGroup(v)!); },
  'todo-about': ([code]) => { state.about = code; goTab('redline'); $('#f-text')?.focus(); },
  'edit-project': () => projectDialog(view()!.project, () => void refreshStatus().then(() => reload()).catch(fail)),
  seen: async () => { await api.markSeen(id()); await reload(); },

  // Gather
  choose: ([rel], element) => {
    const on = !state.chosen.has(rel);
    if (on) state.chosen.add(rel); else state.chosen.delete(rel);
    element.setAttribute('aria-pressed', String(on));
    // The name being written is kept while more files are chosen.
    const name = $<HTMLInputElement>('.panel form[data-form=set] input')?.value;
    redrawPanel();
    const input = $<HTMLInputElement>('.panel form[data-form=set] input');
    if (name && input) input.value = name;
    if (on) void fly($('.ext', element), $('#chosen'));
  },
  unchoose: () => { state.chosen.clear(); draw(true); },
  set: ([s]) => {
    state.set = state.set === s ? '' : s;
    state.chosen.clear();
    draw(true);
    redrawPanel();
  },
  extend: async ([s]) => {
    const set = view()!.sets.find((x) => x.id === s)!;
    await api.saveSet(id(), { ...set, files: [...new Set([...set.files, ...state.chosen])] });
    await sendToSet(s);
  },
  'set-folder': async ([s]) => {
    const v = view()!;
    const set = v.sets.find((x) => x.id === s)!;
    const folder = await api.pickFolder('Folder to include', `${state.status!.settings.root}/${v.project.folder}`);
    if (!folder) return;
    const rel = await api.relativeFolder(folder);
    const base = v.project.folder;
    if (rel !== base && !rel.startsWith(`${base}/`)) throw new Error('Choose a folder inside this project.');
    await api.saveSet(id(), { ...set, folders: [...new Set([...set.folders, rel === base ? '.' : rel.slice(base.length + 1)])] });
    await reload();
  },
  'remove-set': ([s]) => {
    const set = view()!.sets.find((x) => x.id === s)!;
    ask(`<h2>Remove “${esc(set.name)}”?</h2><p>The files stay where they are. Only the set goes away.</p>${actions('Remove set')}`, async () => {
      await api.removeSet(id(), s);
      state.set = '';
      await reload();
    });
  },
  'deliver-set': ([s]) => { state.set = s; goTab('deliver'); },

  // Compare and deliver
  'open-version': ([x]) => api.openStored('versions', id(), x),
  'copy-version': async ([x]) => { const path = await api.copyStored('versions', id(), x); if (path) toast(`Copy saved in ${path}`); },
  'open-delivery': ([x]) => api.openStored('deliveries', id(), x, true),
  'copy-delivery': async ([x]) => { const path = await api.copyStored('deliveries', id(), x); if (path) toast(`Copy saved in ${path}`); },

  // Redline
  toggle: async ([t], element) => {
    const v = view()!;
    const todo = v.todos.find((x) => x.id === t)!;
    element.setAttribute('aria-checked', String(!todo.done));
    element.closest('.todo')!.classList.toggle('done', !todo.done);
    await api.saveTodo(v.project.id, { ...todo, done: !todo.done });
    await reload();
  },
  'edit-todo': ([t]) => editTodo(view()!, t),
  about: ([code]) => {
    const v = view()!;
    const group = v.scan.groups.find((g) => g.sheets.some((s) => s.code === code));
    if (group) { state.group = group.key; state.sheet = code; return goTab('check'); }
    const file = v.scan.files.find((f) => f.name === code);
    if (file) return viewer.open(file.rel, 'markup');
    toast('That sheet is not in the folder.');
  },

  // Viewer
  view: openViewer('view'),
  compare: openViewer('compare'),
  markup: openViewer('markup'),
  measure: openViewer('measure'),
  'leave-viewer': () => viewer.leave(leaveViewer),
  discard: () => { closeDialog(); leaveViewer(); },
  mode: ([m]) => viewer.setMode(m as viewer.Mode),
  zoom: ([z]) => viewer.zoomTo(z),
  zone: ([i]) => viewer.goToZone(Number(i)),
  tool: ([t]) => viewer.useTool(t),
  undo: () => viewer.undo(),
  calibrate: () => viewer.calibrate(),
  'turn-page': ([n]) => viewer.turnPage(Number(n)),
  'pick-page': ([i]) => viewer.pickPage(Number(i)),
  page: ([what]) => viewer.pageTool(what),
  'compare-version': ([x]) => viewer.compare(x),
  'compare-file': () => viewer.compareFile(),
  'write-mark': ([i]) => viewer.writeMark(Number(i)),
  'mark-todo': ([i]) => viewer.markTodo(Number(i)),
  'go-comment': ([c]) => viewer.goToComment(c),
  reply: ([c]) => viewer.reply(c),
  resolve: ([c]) => viewer.resolve(c),
  'comment-todo': ([c]) => viewer.commentTodo(c),
  'save-pdf': () => viewer.save(false),
  'save-pdf-as': () => viewer.save(true),
};

async function chooseRoot(path: string) {
  await api.setRoot(path);
  state.views.clear();
  await start();
}
async function afterAdding() {
  await refreshStatus();
  draw(true);
  await readAll();
}
function leaveViewer() {
  viewer.close();
  state.screen = 'project';
  draw();
}
/** Chosen files travel to their set. */
async function sendToSet(set: string) {
  await refresh(id());
  draw(true);
  const target = $(`#set-${set}`);
  target?.scrollIntoView({ block: 'nearest' });
  const from = $$('.file[aria-pressed=true] .ext').slice(0, 6);
  await Promise.all(from.map((e, i) => fly(e, target, i)));
  state.chosen.clear();
  state.set = set;
  draw(true);
}

const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
const FORMS: Record<string, (data: FormData, form: HTMLFormElement) => Promise<void>> = {
  async version(data, form) {
    const rel = form.dataset.rel!;
    await api.saveVersion(id(), rel, text(data, 'note'));
    const from = $('.sheet[aria-pressed=true] .paper') ?? $('#sheet') ?? $('.file[aria-pressed=true] .ext');
    await fly(from, $('#saved') ?? $('#versions') ?? form);
    const v = await refresh(id());
    toast(`Version of ${baseName(rel)} saved. The whole team can open it.`);
    if (state.screen === 'viewer') viewer.versionSaved(v);
    else { draw(true); redrawPanel(); }
  },
  async set(data) {
    const set = await api.saveSet(id(), { name: text(data, 'name'), files: [...state.chosen], folders: [] });
    await sendToSet(set.id);
    toast(`Set “${set.name}” created.`);
  },
  async todo(data) {
    await api.saveTodo(id(), { text: text(data, 'text'), about: text(data, 'about'), owner: text(data, 'owner'), due: text(data, 'due') });
    state.about = '';
    (document.activeElement as HTMLElement | null)?.blur();
    await reload();
  },
  async deliver(data) {
    const v = view()!;
    const what = text(data, 'what');
    const [kind, key] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
    let files: string[];
    let set = '';
    if (kind === 'set') {
      const found = resolveSet(v, v.sets.find((s) => s.id === key)!);
      set = v.sets.find((s) => s.id === key)!.name;
      files = found.files.map((f) => f.rel);
    } else {
      const group = v.scan.groups.find((g) => g.key === key)!;
      set = group.name;
      files = group.sheets.flatMap((s) => [s.pdf, kind === 'group' ? s.dwg : null]).flatMap((f) => (f ? [f.rel] : []));
    }
    if (!files.length) throw new Error('There are no files to deliver there.');
    const from = $('.panel .big');
    toast(`Packing ${plural(files.length, 'file')}`);
    const made = await api.deliver(id(), set, text(data, 'name'), text(data, 'note'), files);
    await refresh(id());
    draw(true);
    const card = $(`[data-delivery="${made.id}"]`);
    void fly(from, card).then(() => card?.classList.add('stamped'));
    redrawPanel();
    toast(`“${made.name}” is ready with ${plural(files.length, 'file')}.`);
  },
};

// ---------------------------------------------------------------- Listening

/** "action:first:rest of the text". Paths never have ':' except a drive letter, so roots are not split. */
function parse(value: string): [string, string[]] {
  const at = value.indexOf(':');
  if (at < 0) return [value, []];
  const action = value.slice(0, at);
  const rest = value.slice(at + 1);
  return [action, action === 'root' ? [rest] : rest.split(':')];
}

async function run(element: HTMLElement) {
  const [action, args] = parse(element.dataset.do!);
  if (element.classList.contains('busy')) return;
  element.classList.add('busy');
  try {
    await ACTIONS[action]?.(args, element);
  } catch (error) {
    fail(error);
  } finally {
    element.classList.remove('busy');
  }
}

document.addEventListener('click', (event) => {
  const element = (event.target as Element).closest<HTMLElement>('[data-do]');
  if (element && !(element as HTMLButtonElement).disabled) void run(element);
});
document.addEventListener('dblclick', (event) => {
  const file = (event.target as Element).closest<HTMLElement>('.file');
  if (file && !(event.target as Element).closest('button')) api.openFile(id(), file.dataset.do!.slice(7)).catch(fail);
});
document.addEventListener('submit', async (event) => {
  const form = event.target as HTMLFormElement;
  const name = form.dataset.form;
  if (!name) return;
  event.preventDefault();
  const main = $<HTMLButtonElement>('button.main', form);
  if (main) main.disabled = true;
  try {
    await FORMS[name](new FormData(form), form);
  } catch (error) {
    fail(error);
  } finally {
    if (main) main.disabled = false;
  }
});
document.addEventListener('input', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.id === 'query') search(input.value).catch(fail);
  if (input.id === 'filter') {
    state.filter = input.value;
    const wanted = input.value.toLowerCase();
    $('#files')!.innerHTML = fileLines(view()!.scan.files.filter((f) => f.rel.toLowerCase().includes(wanted)));
  }
});
document.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.id !== 'animations') return;
  setAnimations(input.checked);
  state.status!.settings.animations = input.checked;
  api.setAnimations(input.checked).catch(fail);
});
document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  if ((event.key === 'Enter' || event.key === ' ') && target.matches('[role=button][data-do]')) {
    event.preventDefault();
    return void run(target);
  }
  if (target.matches('input, textarea, select') || $<HTMLDialogElement>('#dialog')!.open) return;
  if (state.screen === 'viewer') return viewer.key(event);
  if (event.key === '/' && $('#query, #filter')) {
    event.preventDefault();
    $('#query, #filter')!.focus();
  }
});
addEventListener('resize', () => (state.screen === 'viewer' ? viewer.resized() : placeFinder(true)));
document.addEventListener('contextmenu', (event) => {
  if (!(event.target as Element).closest('input, textarea')) event.preventDefault();
});

// ---------------------------------------------------------------- Staying up to date

async function readAll() {
  for (const p of state.status!.projects) {
    if (p.status === 'Archived' && !state.showArchived) continue;
    const before = print(state.views.get(p.id));
    const v = await refresh(p.id).catch(() => null);
    if (v && state.screen === 'home' && print(v) !== before && !occupied()) draw(true);
  }
}

async function check() {
  if (document.hidden) return;
  const known = JSON.stringify(state.status);
  await refreshStatus();
  if (state.status!.problem) return;
  if (state.screen === 'home' && JSON.stringify(state.status) !== known && !occupied()) draw(true);
  if (state.screen !== 'project') return;
  const before = print(view());
  await refresh(state.project);
  if (state.screen === 'project' && print(view()) !== before && !occupied()) draw(true);
}
function every(ms: number, task: () => Promise<void>) {
  setTimeout(async () => {
    await task().catch(() => {}); // a folder that is busy now is read on the next turn
    every(ms, task);
  }, ms);
}

async function start() {
  const { problem, settings } = await refreshStatus();
  setAnimations(settings.animations);
  if (problem || !settings.root) {
    state.screen = 'setup';
    app.innerHTML = await setup();
    return;
  }
  state.screen = 'home';
  draw();
  // The cloud is looked up apart; by now it is known.
  setTimeout(() => void check().catch(() => {}), 4000);
  await readAll();
}

start().catch((error) => {
  app.innerHTML = `<div class="home setup"><h1>Scout could not start</h1><p class="lead">${esc(error)}</p></div>`;
});
every(15_000, check);
every(180_000, async () => {
  if (!document.hidden && state.status && !state.status.problem) await readAll();
});
