// The PDF viewer: look, compare, mark up, measure and organize pages. The file on disk
// only changes when someone presses Save.
import { api, type FileInfo, type ProjectView, type Version } from './api';
import type { Comparison } from './compare';
import { LOGO } from './home';
import { isPoint, measure, toSvg, type Mark, type Scale, type Tool } from './marks';
import { growFrom, still, EYES } from './motion';
import { Engine, explain, paint } from './pdf';
import type { Comment, PagePlan, PageSize } from './pdf.worker';
import { refresh, state, versionsOf, view } from './state';
import { invoke } from '@tauri-apps/api/core';
import { nameOf as basename, type Item } from './tracking';
let linked:Item|undefined
let reference:Mark|null=null
let settingScale=false
const calibrated=new Map<number,Scale>()
const versionsForFile=():Version[]=>linked?linked.versions.map((v,i)=>({id:String(i),rel:linked!.path,file:v.copy,note:v.note||'V'+(i+1),size:v.stamp.size,modified:v.stamp.modified,at:v.at,by:'Scout'})).reverse():versionsOf(view()!,file().rel)
const read=(path:string)=>invoke<ArrayBuffer>('document_bytes',{path})
export function openLinked(item:Item,mode:Mode='markup',versionId=''){
  linked=item
  return open(item.path,mode,null,versionId)
}
export function exitLinked(){close();linked=undefined;state.screen='project'}
export function removeMark(i:number){marks.splice(i,1);update()}

import { $, $$, actions, area, ask, button, esc, fail, field, icon, plural, toast, when, type Icon } from './ui';

export type Mode = 'view' | 'compare' | 'markup' | 'measure' | 'pages';
const MODES: [Mode, string][] = [['view', 'View'], ['compare', 'Compare'], ['markup', 'Mark up'], ['measure', 'Measure'], ['pages', 'Pages']];
const TOOLS: Record<'markup' | 'measure', [Tool, Icon, string, string][]> = {
  markup: [
    ['note', 'note', 'Note', 'Click a point on the sheet and write.'],
    ['text', 'text', 'Text', 'Click where the text should go.'],
    ['cloud', 'cloud', 'Cloud', 'Drag around what changed.'],
    ['arrow', 'arrow', 'Arrow', 'Drag towards the point you mean.'],
    ['line','length','Line','Drag to draw a line. Hold Shift to snap.'],
    ['ellipse','count','Ellipse','Drag across the bounds of the ellipse.'],
    ['strike','text','Strikeout','Drag a box around the words.'],
    ['underline','text','Underline','Drag a box around the words.'],
    ['shape', 'shape', 'Rectangle', 'Drag to draw a rectangle.'],
    ['highlight', 'highlight', 'Highlight', 'Drag over what should stand out.'],
    ['pen', 'pen', 'Pen', 'Draw freely.'],
    ['symbol','count','Symbol','Click where the symbol belongs.'],
    ['stamp', 'stamp', 'Stamp', 'Click where the stamp goes.'],
  ],
  measure: [
    ['length', 'length', 'Length', 'Drag from one end to the other. Hold Shift for a straight line.'],
    ['area', 'area', 'Area', 'Drag from corner to corner.'],
    ['count', 'count', 'Count', 'Click each symbol to count it.'],
  ],
};
const SCALES: [string, Scale][] = [
  ...[20, 25, 50, 75, 100, 125, 200, 500].map((n): [string, Scale] => [`1:${n}`, { ratio: n, unit: 'm' }]),
  ['1/2" = 1\'-0"', { ratio: 24, unit: 'ft' }],
  ['1/4" = 1\'-0"', { ratio: 48, unit: 'ft' }],
  ['3/16" = 1\'-0"', { ratio: 64, unit: 'ft' }],
  ['1/8" = 1\'-0"', { ratio: 96, unit: 'ft' }],
  ['1/16" = 1\'-0"', { ratio: 192, unit: 'ft' }],
];

interface Open {
  project: string;
  file: FileInfo;
  bytes: ArrayBuffer;
  password: string;
  id: number;
  pages: PageSize[];
  comments: Comment[];
}

const engine = new Engine();
let doc: Open | null = null;
let mode: Mode = 'view';
let page = 0;
let tool: Tool | null = null;
let marks: Mark[] = [];
let plan: PagePlan[] | null = null;
let merged: { bytes: ArrayBuffer; id: number; pages: PageSize[] }[] = [];
let picked = 0;
let scale = 6;
let custom: Scale | null = null;
let problem = '';
/** The file on screen, also when it could not be opened. */
let asked = '';
let busy = '';
let compareWith: { name: string; at: number; id: string } | null = null;
let result: Comparison | null = null;
let resultPage = 0;
let zone = -1;
/** Zoom over the fitted page, and how far it was moved. */
let zoom = 1;
let shift = { x: 0, y: 0 };
/** Grows with each document or view, so a late answer from the engine is ignored. */
let turn = 0;

const size = (): PageSize => doc!.pages[page];
export const unsaved = () => marks.length > 0 || plan !== null;
const file = () => doc!.file;
const currentScale = (): Scale => custom ?? SCALES[scale][1];

export async function open(rel: string, wanted: Mode = 'view', from: DOMRect | null = null, versionId = '') {
  const v = view()!;
  const found = linked?{name:basename(rel),rel,...linked.last,exported:0,dated:false,cloudOnly:false}:v.scan.files.find((f) => f.rel === rel);
  if (!found) return toast('The file is no longer in the folder.', true);
  close();
  state.screen = 'viewer';
  asked = rel;
  mode = wanted;
  busy = found.cloudOnly ? 'Downloading from the cloud' : 'Opening';
  const ticket = ++turn;
  draw();
  try {
    const bytes = linked?await read(rel):await api.readFile(v.project.id, rel);
    if (ticket !== turn) return;
    await load(linked?'local':v.project.id, found, bytes, '', ticket);
    growFrom($('#sheet'), from);
    if (mode === 'compare') await compare(versionId);
    if(mode==='measure')calibrate()
  } catch (error) {
    if (ticket !== turn) return;
    busy = '';
    problem = explain(error);
    draw();
  }
}

async function load(project: string, info: FileInfo, bytes: ArrayBuffer, password: string, ticket: number): Promise<void> {
  const keep = bytes.slice(0);
  let opened;
  try {
    opened = await engine.call('open', [bytes, password], [bytes]);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'password') throw error;
    const answer = await askPassword(password !== '');
    if (ticket !== turn) return;
    return load(project, info, keep, answer, ticket);
  }
  const comments = await engine.call('comments', [opened.id]).catch(() => []);
  if (ticket !== turn) return;
  doc = { project, file: info, bytes: keep, password, id: opened.id, pages: opened.pages, comments };
  page = Math.min(page, opened.pages.length - 1);
  busy = '';
  draw();
}

function askPassword(again: boolean): Promise<string> {
  return new Promise((done, stop) => {
    let sent = false;
    ask(
      `<h2>This PDF asks for a password</h2>${again ? '<p class="alert">That password did not work.</p>' : ''}${field('password', 'Password', '', 'type="password" required')}${actions('Open')}`,
      (data) => { sent = true; done(String(data.get('password'))); },
    );
    $<HTMLDialogElement>('#dialog')!.addEventListener('close', () => { if (!sent) stop(new Error('password')); }, { once: true });
  });
}

/** Forgets the open PDF. Everything it used goes with the worker. */
export function close() {
  custom=null;calibrated.clear();settingScale=false;reference=null;
  turn++;
  engine.stop();
  doc = null;
  marks = [];
  plan = null;
  merged = [];
  tool = null;
  page = picked = 0;
  problem = busy = '';
  compareWith = result = null;
  zone = -1;
  zoom = 1;
  shift = { x: 0, y: 0 };
}

// ---------------------------------------------------------------- What is on screen

const overlay = () => `<svg id="marks" viewBox="0 0 ${size().width} ${size().height}" aria-hidden="true"></svg>`;

function stage(): string {
  if (busy) return `<div class="waiting"><i class="finder">${EYES}</i><p>${esc(busy)}</p></div>`;
  if (problem || !doc) {
    return `<div class="nothing"><h2>Scout cannot show this PDF</h2><p>${esc(problem)}</p>${button(`open:${asked}`, 'open', 'Open in your PDF program', 'main')}</div>`;
  }
  if (mode === 'pages') return pagesGrid();
  if (mode === 'compare') {
    if (!result) {
      return `<div class="nothing"><h2>${versionsForFile().length ? 'Comparing' : 'There is no saved version yet'}</h2><p>${versionsForFile().length ? '' : 'Save a version now, or compare with another PDF.'}</p></div>`;
    }
    return `<div class="sheet-view reveal" id="sheet"><canvas id="before"></canvas><canvas id="after"></canvas><i class="finder" id="zone"></i><i class="split" id="split"></i></div><span class="tag old" id="tag-old">${esc(compareWith!.name)}</span><span class="tag now" id="tag-now">Current</span>
      <input type="range" id="slider" min="0" max="100" value="50" aria-label="Move between the earlier version and the current one">`;
  }
  return `<div class="sheet-view" id="sheet"><canvas id="base"></canvas><canvas id="detail"></canvas>${overlay()}</div>`;
}

const pageName = (p: PagePlan) => (p.source ? `Added page ${p.page + 1}` : `Page ${p.page + 1}`);
const currentPlan = (): PagePlan[] => plan ?? doc!.pages.map((_, i) => ({ source: 0, page: i, turns: 0 }));

function pagesGrid(): string {
  return `<div class="pages">${currentPlan().map((p, i) => `<button data-do="pick-page:${i}" aria-pressed="${i === picked}"><span><canvas data-thumb="${p.source}:${p.page}" style="transform:rotate(${p.turns * 90}deg)"></canvas></span>${pageName(p)}</button>`).join('')}</div>`;
}

function dock(): string {
  if (!doc) return '';
  const tools = (list: [Tool, Icon, string, string][]) =>
    list.map(([t, i, name]) => `<button data-do="tool:${t}" aria-pressed="${t === tool}">${icon(i)}<span>${name}</span></button>`).join('')
    + `<button data-do="undo" ${marks.length ? '' : 'disabled'}>${icon('undo')}<span>Undo</span></button>`;
  const one = (action: string, i: Icon, name: string, off = false) => `<button data-do="${action}" ${off ? 'disabled' : ''}>${icon(i)}<span>${name}</span></button>`;
  switch (mode) {
    case 'view':
      return one('mode:compare', 'compare', 'Compare versions') + one('mode:markup', 'note', 'Mark up') + one('mode:measure', 'length', 'Measure') + one('mode:pages', 'merge', 'Organize pages') + one(`open:${esc(file().rel)}`, 'open', 'Open in your program');
    case 'markup':
    case 'measure':
      return tools(TOOLS[mode]);
    case 'pages': {
      const all = currentPlan();
      return one('page:turn', 'turn', 'Rotate') + one('page:back', 'back', 'Move back', picked === 0) + one('page:next', 'next', 'Move forward', picked === all.length - 1)
        + one('page:merge', 'merge', 'Merge a PDF') + one('page:extract', 'extract', 'Extract') + one('page:remove', 'remove', 'Remove', all.length < 2) + one('page:reset', 'undo', 'Undo all', !plan);
    }
    case 'compare':
      return result?.zones.slice(0, 8).map((_, i) => `<button data-do="zone:${i}" aria-pressed="${i === zone}">${icon('frame')}<span>Change ${i + 1}</span></button>`).join('') || one('mode:markup', 'note', 'Mark up') + one('compare-file', 'open', 'Compare with another PDF');
  }
}

function saveButtons(): string {
  if (!unsaved()) return '';
  return `<div class="foot"><p><b>Not saved yet.</b> The original stays as it is until you save.</p><div class="tools">${button('save-pdf', 'save', 'Save', 'main')}${button('save-pdf-as', 'open', 'Save as')}</div></div>`;
}

function side(): string {
  const title = doc ? `<p class="top">${esc(basename(file().rel))}</p>` : '';
  if (!doc) return title;
  if (mode === 'compare') {
    const versions = versionsForFile();
    const list = versions.length ? `<div class="versions">${versions.map((x) => `<button data-do="compare-version:${x.id}" aria-pressed="${compareWith?.id === x.id}"><b>${esc(x.note || 'No note')}</b><small>${when(x.at)}, ${esc(x.by)}</small></button>`).join('')}</div>` : '';
    const n = result?.zones.length ?? 0;
    const summary = result
      ? `<div class="big">${n}</div><p class="say">${n ? `${n === 1 ? 'place' : 'places'} changed since “${esc(compareWith!.name)}”` : 'Nothing changed on this page.'}</p>${result.sameSize ? '' : '<p class="say alert">The sheets have different sizes, so they may not line up.</p>'}<p>Drag the yellow line. Red was removed, blue was added.</p>`
      : '';
    return `${title}${summary}${list}<div class="tools">${button('compare-file', 'open', 'Compare with another PDF', 'wide')}${n ? button('mode:markup', 'note', 'Mark up a change', 'main wide') : ''}</div>${versionForm()}`;
  }
  if (mode === 'pages') {
    const all = currentPlan();
    return `${title}<div class="big">${all.length}</div><p class="say">${all.length === 1 ? 'page' : 'pages'}. ${pageName(all[picked])} is selected.</p><p>Rotate it, move it or take it out with the tools below.</p>${saveButtons()}`;
  }
  if (mode === 'measure') {
    const last = [...marks].reverse().find((m) => m.page===page&&m.tool === tool);
    if(settingScale)return title+'<h2>Set scale</h2><p class="say" id="value">'+(reference?'Pick the second point.':'Click the two ends of a known distance.')+'</p>'+button('calibrate','length','Restart')+saveButtons();
    const info = TOOLS.measure.find(([t]) => t === tool);
    const options = SCALES.map(([name], i) => `<option value="${i}" ${!custom && i === scale ? 'selected' : ''}>${esc(name)}</option>`).join('');
    return `${title}<div class="big medium" id="value">${esc(last?.text ?? '0')}</div><p class="say">${info ? info[3] : 'Pick what to measure below.'}</p>
      <label>Drawing scale<select id="scale">${options}${custom ? `<option value="custom" selected>Calibrated · 1:${custom.ratio.toFixed(2)}</option>` : ''}</select></label>
      ${button('calibrate','length','Set scale from two points')}
      <p>Scale applies to this page only.</p>${saveButtons()}`;
  }
  if (mode === 'markup') {
    const info = TOOLS.markup.find(([t]) => t === tool);
    const total = threads().length + marks.filter((m) => m.tool !== 'reply').length;
    return `${title}${info ? `<p class="big medium">${info[2]}</p><p class="say">${info[3]}</p>` : `<div class="big">${total}</div><p class="say">${total === 1 ? 'comment' : 'comments'}. Pick a tool below to add one.</p>`}${commentList()}${saveButtons()}`;
  }
  const versions = versionsForFile();
  return `${title}<div class="tools">${button('mode:markup', 'note', 'Mark up', 'main')}${button('mode:compare', 'compare', 'Compare')}</div>${versionForm()}
    ${versions.length ? `<div class="versions" id="versions"><p><b>Saved versions</b></p>${versions.map((x) => `<button data-do="compare-version:${x.id}"><b>${esc(x.note || 'No note')}</b><small>${when(x.at)}, ${esc(x.by)}</small></button>`).join('')}</div>` : '<div id="versions"></div>'}
    ${doc.comments.length ? `<p><b>${plural(threads().length, 'comment')}</b> in this PDF.</p>${commentList()}` : ''}${saveButtons()}`;
}

const versionForm = () => linked ? '<button data-do="local-version">Save version of file on disk</button>' : `<form data-form="version" data-rel="${esc(file().rel)}">${field('note', 'What changed?', '', 'placeholder="E.g. Moved the panel"')}<button class="main">Save version</button></form>`;

const threads = () => doc!.comments.filter((c) => !c.replyTo && c.subject!=='Scout measurement label');
const resolved = (id: string) =>
  doc!.comments.some((c) => c.replyTo === id && c.state === 'Completed') || marks.some((m) => m.replyTo === id && m.state);

function commentList(): string {
  const mine = marks.map((m, i) => ({ m, i })).filter(({ m }) => m.tool !== 'reply');
  const fresh = mine.map(({ m, i }) => `<article class="comment"><b>${esc(m.text || nameOf(m.tool))}</b><small>You, not saved yet${doc!.pages.length > 1 ? `, page ${m.page + 1}` : ''}</small><span class="row"><button class="plain" data-do="write-mark:${i}"><u>${m.text ? 'Edit' : 'Add text'}</u></button><button class="plain" data-do="remove-mark:${i}"><u>Delete</u></button></span></article>`);
  const known = threads().map((c) => {
    const answers = [...doc!.comments.filter((r) => r.replyTo === c.id && r.text), ...marks.filter((m) => m.replyTo === c.id && m.text).map((m) => ({ text: m.text, author: 'You' }))];
    const closed = resolved(c.id);
    return `<article class="comment ${closed ? 'closed' : ''}"><button class="plain" data-do="go-comment:${esc(c.id)}"><b>${esc(c.text || c.subject || 'Mark without text')}</b></button><small>${esc(c.author || 'Unknown')}${c.at ? `, ${when(c.at)}` : ''}${doc!.pages.length > 1 ? `, page ${c.page + 1}` : ''}${closed ? '. Resolved' : ''}</small>${answers.map((a) => `<small class="answer">${esc(a.author)}: ${esc(a.text)}</small>`).join('')}<span class="row"><button class="plain" data-do="reply:${esc(c.id)}"><u>Reply</u></button>${closed ? '' : `<button class="plain" data-do="resolve:${esc(c.id)}"><u>Resolve</u></button>`}</span></article>`;
  });
  return `<div class="comments">${[...fresh, ...known].join('')}</div>`;
}
const nameOf = (t: Tool) => [...TOOLS.markup, ...TOOLS.measure].find(([x]) => x === t)?.[2] ?? 'Mark';

function draw() {
  if (state.screen !== 'viewer') return;
  const many = doc && doc.pages.length > 1 && mode !== 'pages';
  $('#app')!.innerHTML = `<div class="project viewer"><section class="table"><div class="bar"><button class="plain" data-do="leave-viewer" aria-label="Back to the project">${LOGO}</button><button class="plain" data-do="leave-viewer">Back</button>
    ${many ? `<div class="pager"><button data-do="turn-page:-1" aria-label="Previous page" ${page ? '' : 'disabled'}>${icon('back')}</button><span>${page + 1} of ${doc!.pages.length}</span><button data-do="turn-page:1" aria-label="Next page" ${page < doc!.pages.length - 1 ? '' : 'disabled'}>${icon('next')}</button></div>` : ''}
    <div class="modes">${MODES.map(([m, name]) => `<button data-do="mode:${m}" aria-pressed="${m === mode}">${name}</button>`).join('')}</div></div>
    <div class="stage" id="stage">${stage()}${doc && !busy && mode !== 'pages' && (mode !== 'compare' || result) ? `<div class="zoom"><button data-do="zoom:out" aria-label="Zoom out">−</button><button data-do="zoom:fit"><span id="zoom">100%</span></button><button data-do="zoom:in" aria-label="Zoom in">+</button></div>` : ''}</div>
    <div class="dock">${dock()}</div></section><aside class="panel change">${side()}</aside></div>`;
  if (doc && !busy && !problem) void show();
}

/** Redraws the panel and the tools without touching the drawing. */
function update() {
  if (!doc || state.screen !== 'viewer') return;
  const panel = $('.panel')!;
  panel.classList.remove('change');
  panel.innerHTML = side();
  $('.dock')!.innerHTML = dock();
  $('#sheet')?.classList.toggle('drawing', !!tool);
  bindScale();
  paintMarks();
}

function bindScale() {
  const pick = $<HTMLSelectElement>('#scale');
  if (!pick) return;
  pick.onchange = () => {
    if (pick.value === 'custom') return;
    custom = null;
    scale = Number(pick.value); calibrated.set(page,currentScale());
    remeasure();
  };
}

async function show() {
  const ticket = turn;
  if (mode === 'pages') {
    for (const canvas of $$<HTMLCanvasElement>('[data-thumb]')) {
      const [source, index] = canvas.dataset.thumb!.split(':').map(Number);
      const from = source ? merged[source - 1] : doc!;
      const s = from.pages[index];
      const picture = await engine.call('render', [from.id, index, 260 / Math.max(s.width, s.height)]).catch(() => null);
      if (ticket !== turn || !canvas.isConnected) return;
      if (picture) paint(canvas, picture);
    }
    return;
  }
  if (mode === 'compare') {
    if (!result) return;
    paint($<HTMLCanvasElement>('#before')!, result.before);
    paint($<HTMLCanvasElement>('#after')!, result.after);
    listen();
    place();
    split(50);
    return;
  }
  listen();
  place();
  paintMarks();
  const base = $<HTMLCanvasElement>('#base')!;
  try {
    const fit = fitted() * devicePixelRatio;
    const picture = await engine.call('render', [doc!.id, page, Math.min(fit, 4000 / Math.max(size().width, size().height))]);
    if (ticket === turn && base.isConnected) paint(base, picture);
    void sharpen();
  } catch (error) {
    if (ticket !== turn) return;
    problem = explain(error);
    draw();
  }
}

// ---------------------------------------------------------------- Zoom and position

/** Screen pixels for each page unit when the whole page fits. */
function fitted(): number {
  const box = $('#stage')!.getBoundingClientRect();
  return Math.max(0.05, Math.min((box.width - 56) / size().width, (box.height - 56) / size().height));
}

function place() {
  const sheet = $('#sheet');
  if (!sheet) return;
  const box = $('#stage')!.getBoundingClientRect();
  const k = fitted() * zoom;
  const [w, h] = [size().width * k, size().height * k];
  // The sheet can be moved, but never out of sight.
  const roomX = Math.max(0, (w - box.width) / 2 + 60);
  const roomY = Math.max(0, (h - box.height) / 2 + 60);
  shift = { x: Math.max(-roomX, Math.min(roomX, shift.x)), y: Math.max(-roomY, Math.min(roomY, shift.y)) };
  if (zoom <= 1) shift = { x: 0, y: 0 };
  Object.assign(sheet.style, {
    width: `${w}px`, height: `${h}px`,
    left: `${(box.width - w) / 2 + shift.x}px`, top: `${(box.height - h) / 2 + shift.y}px`,
  });
  const label = $('#zoom');
  if (label) label.textContent = `${Math.round(zoom * 100)}%`;
  placeZone(true);
}

let sharpenTimer = 0;
/** Draws again, at full resolution, only the part that is on screen. */
function sharpen() {
  clearTimeout(sharpenTimer);
  const detail = $<HTMLCanvasElement>('#detail');
  if (!detail || !doc) return;
  if (zoom <= 1.05) {
    detail.hidden = true;
    return;
  }
  sharpenTimer = window.setTimeout(async () => {
    const ticket = turn;
    const [box, sheet] = [$('#stage')!.getBoundingClientRect(), $('#sheet')!.getBoundingClientRect()];
    const k = fitted() * zoom;
    const area = {
      x: Math.max(0, (box.left - sheet.left) / k), y: Math.max(0, (box.top - sheet.top) / k),
      width: 0, height: 0,
    };
    area.width = Math.min(size().width, (box.right - sheet.left) / k) - area.x;
    area.height = Math.min(size().height, (box.bottom - sheet.top) / k) - area.y;
    if (area.width <= 0 || area.height <= 0) return;
    const at = [zoom, shift.x, shift.y, page].join();
    const picture = await engine.call('render', [doc!.id, page, k * devicePixelRatio, area]).catch(() => null);
    if (!picture || ticket !== turn || !detail.isConnected || at !== [zoom, shift.x, shift.y, page].join()) return;
    paint(detail, picture);
    const share = (n: number, of: number) => `${(n / of) * 100}%`;
    Object.assign(detail.style, {
      left: share(area.x, size().width), top: share(area.y, size().height),
      width: share(area.width, size().width), height: share(area.height, size().height),
    });
    detail.hidden = false;
  }, 140);
}

export function zoomBy(factor: number, at?: { x: number; y: number }) {
  if (!doc || !$('#sheet')) return;
  const box = $('#stage')!.getBoundingClientRect();
  const before = zoom;
  zoom = Math.max(1, Math.min(24, zoom * factor));
  const real = zoom / before;
  const point = at ? { x: at.x - box.left - box.width / 2, y: at.y - box.top - box.height / 2 } : { x: 0, y: 0 };
  // What is under the pointer stays under the pointer.
  shift = { x: point.x - (point.x - shift.x) * real, y: point.y - (point.y - shift.y) * real };
  const detail = $('#detail');
  if (detail) detail.hidden = true;
  place();
  sharpen();
}
export function zoomTo(what: string) {
  if (what === 'fit') {
    zoom = 1;
    place();
    sharpen();
  } else zoomBy(what === 'in' ? 1.5 : 1 / 1.5);
}

/** Brings a part of the page to the middle of the screen. */
function goTo(area: { x: number; y: number; width: number; height: number }) {
  const box = $('#stage')!.getBoundingClientRect();
  const k = fitted();
  zoom = Math.max(1, Math.min(6, Math.min((box.width * 0.5) / (area.width * k), (box.height * 0.5) / (area.height * k))));
  shift = {
    x: (size().width / 2 - area.x - area.width / 2) * k * zoom,
    y: (size().height / 2 - area.y - area.height / 2) * k * zoom,
  };
  const sheet = $('#sheet')!;
  sheet.classList.add('gliding');
  place();
  sheet.addEventListener('transitionend', () => sheet.classList.remove('gliding'), { once: true });
  if (still()) sheet.classList.remove('gliding');
  sharpen();
}

// ---------------------------------------------------------------- Comparing

export async function compare(versionId = '') {
  const versions = versionsForFile();
  const version: Version | undefined = versions.find((x) => x.id === versionId) ?? versions[0];
  mode = 'compare';
  if (!version) {
    result = null;
    return draw();
  }
  await compareTo({ name: version.note || when(version.at), at: version.at, id: version.id }, () => linked?read(version.file):api.readVersion(doc!.project, version.id));
}

export async function compareFile() {
  const bytes = await api.pickPdf();
  if (bytes.byteLength) await compareTo({ name: 'The other PDF', at: 0, id: '' }, async () => bytes);
}

async function compareTo(what: NonNullable<typeof compareWith>, read: () => Promise<ArrayBuffer>) {
  const ticket = ++turn;
  busy = 'Comparing';
  result = null;
  compareWith = what;
  zone = -1;
  draw();
  try {
    const bytes = await read();
    const other = await engine.call('open', [bytes], [bytes]);
    const answer = await engine.call('compare', [other.id, Math.min(page, other.pages.length - 1), doc!.id, page, 3000]);
    await engine.call('close', [other.id]);
    if (ticket !== turn) return;
    result = answer;
    resultPage = page;
  } catch (error) {
    if (ticket !== turn) return;
    compareWith = null;
    toast(explain(error), true);
  }
  busy = '';
  zoom = 1;
  draw();
}

function split(percent: number) {
  const after = $('#after');
  if (!after) return;
  after.style.clipPath = `inset(0 0 0 ${percent}%)`;
  $('#split')!.style.left = `${percent}%`;
  $('#tag-old')!.hidden = percent < 1;
  $('#tag-now')!.hidden = percent > 99;
}

export function goToZone(index: number) {
  zone = index;
  goTo(result!.zones[index]);
  placeZone(false);
  $$('.dock button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
}

function placeZone(instant: boolean) {
  const finder = $('#zone');
  if (!finder || zone < 0 || !result) return;
  const { x, y, width, height } = result.zones[zone];
  const share = (n: number, of: number) => `${(n / of) * 100}%`;
  finder.classList.toggle('instant', instant);
  Object.assign(finder.style, {
    left: share(x, size().width), top: share(y, size().height), width: share(width, size().width), height: share(height, size().height), opacity: '1',
  });
}

// ---------------------------------------------------------------- Marks

/** Marks keep the same look on a letter page and on a large sheet. */
const markSize = () => Math.max(0.8, Math.min(6, Math.max(size().width, size().height) / 1100));

function paintMarks() {
  const layer = $('#marks');
  if (layer) layer.innerHTML = (reference?[...marks,reference]:marks).filter((m) => m.page === page).map(toSvg).join('');
}

function listen() {
  const area = $('#stage')!;
  const sheet = $('#sheet')!;
  area.onwheel = (event) => {
    event.preventDefault();
    zoomBy(Math.exp(-event.deltaY * 0.0016), { x: event.clientX, y: event.clientY });
  };
  const slider = $<HTMLInputElement>('#slider');
  if (slider) slider.oninput = () => split(Number(slider.value));
  bindScale();
  sheet.classList.toggle('drawing', !!tool);

  const point = (event: PointerEvent): [number, number] => {
    const box = sheet.getBoundingClientRect();
    const inside = (n: number, most: number) => Math.max(0, Math.min(most, n));
    return [
      inside(((event.clientX - box.left) / box.width) * size().width, size().width),
      inside(((event.clientY - box.top) / box.height) * size().height, size().height),
    ];
  };
  let mark: Mark | null = null;
  let grab: { x: number; y: number; from: typeof shift } | null = null;
  let splitting = false;
  area.onpointerdown = (event) => {
    if ((event.target as Element).closest('button, input')) return;
    if (mode === 'compare' && event.button === 0) {
      const line = $('#split')!.getBoundingClientRect();
      splitting = Math.abs(event.clientX - line.left - line.width / 2) < 28;
    }
    const drawing = tool && event.button === 0 && !event.ctrlKey && (event.target as Element).closest('#sheet');
    area.setPointerCapture(event.pointerId);
    if (splitting) return;
    if (!drawing) {
      grab = { x: event.clientX, y: event.clientY, from: { ...shift } };
      area.classList.add('grabbing');
      return;
    }
    const [x, y] = point(event);
    mark = { id: crypto.randomUUID(), tool: tool!, page, x, y, x2: x, y2: y, points: [[x, y]], text: '', at: Date.now(), size: markSize() };
    if(settingScale){
      const pickedMark=mark;mark=null;
      if(!reference){reference=pickedMark;update();return}
      const line=reference
      line.x2=x;line.y2=y
      if(Math.hypot(x-line.x,y-line.y)<1)return toast('Choose two different points.',true)
      reference=null;update();askDistance(line);return
    }
    if(mark.tool==='symbol'){
      const pointMark=mark;mark=null
      ask('<h2>Symbol</h2><label>Choose a symbol<select name="symbol"><option>Check</option><option>Cross</option><option>Triangle</option><option>Circle</option></select></label>'+actions('Place'),data=>{
        const shapes:Record<string,number[][]>={Check:[[-1,0],[-.3,.8],[1,-1]],Cross:[[-1,-1],[1,1],[0,0],[1,-1],[-1,1]],Triangle:[[0,-1],[1,1],[-1,1],[0,-1]],Circle:Array.from({length:41},(_,i)=>[Math.sin(i*Math.PI/20),Math.cos(i*Math.PI/20)])}
        const symbol=String(data.get('symbol'))
        add({...pointMark,tool:'pen',text:symbol,points:shapes[symbol].map(([a,b])=>[x+a*12*pointMark.size,y+b*12*pointMark.size])})
      });return
    }
    if (!isPoint(mark.tool)) return;
    const placed = mark;
    mark = null;
    if (placed.tool === 'count') placed.text = String(marks.filter((m) => m.tool === 'count').length + 1);
    if(placed.tool==='stamp'){
      ask('<h2>Stamp</h2>'+field('label','Stamp text','REVIEWED','required maxlength="48"')+actions('Place stamp'),data=>add({...placed,text:String(data.get('label'))}))
      return
    }
    if (placed.text) return add(placed);
    writeText(placed.tool === 'note' ? 'Note' : 'Text', '', (text) => add({ ...placed, text }));
  };
  area.onpointermove = (event) => {
    if (splitting) {
      const box = sheet.getBoundingClientRect();
      const percent = Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100));
      slider!.value = String(percent);
      return split(percent);
    }
    if (grab) {
      shift = { x: grab.from.x + event.clientX - grab.x, y: grab.from.y + event.clientY - grab.y };
      return place();
    }
    if(reference&&settingScale){
      [reference.x2,reference.y2]=point(event)
      paintMarks();return
    }
    if (!mark) return;
    [mark.x2, mark.y2] = point(event);
    if (event.shiftKey && (mark.tool === 'length' || mark.tool === 'arrow' || mark.tool==='line')) {
      if (Math.abs(mark.x2 - mark.x) > Math.abs(mark.y2 - mark.y)) mark.y2 = mark.y;
      else mark.x2 = mark.x;
    }
    if (mark.tool === 'pen') mark.points.push([mark.x2, mark.y2]);
    if (mark.tool === 'length' || mark.tool === 'area') {
      mark.text = measure(mark, currentScale());
      $('#value')!.textContent = mark.text;
    }
    $('#marks')!.innerHTML = [...marks.filter((m) => m.page === page), mark].map(toSvg).join('');
  };
  area.onpointerup = area.onpointercancel = () => {
    area.classList.remove('grabbing');
    if (grab) sharpen();
    grab = null;
    splitting = false;
    const drawn = mark;
    mark = null;
    if (!drawn) return;
    const far = Math.hypot(drawn.x2 - drawn.x, drawn.y2 - drawn.y) * fitted() * zoom;
    if (far > 6 || (drawn.tool === 'pen' && drawn.points.length > 3)) add(drawn);
    else paintMarks();
  };
}

function add(mark: Mark) {
  marks.push(mark);
  update();
}

export function useTool(name: string) {
  if(settingScale&&name!=='count')return toast('Set the scale using two points first.')
  if(name==='count'){settingScale=false;reference=null}
  if(mode==='measure' && name!=='count' && !calibrated.has(page))return calibrate()
  tool = tool === name ? null : (name as Tool);
  update();
}

export function undo() {
  marks.pop();
  update();
}

function writeText(title: string, value: string, done: (text: string) => void) {
  ask(`<h2>${title}</h2>${area('text', 'What do you want to say?', value, 'required')}${actions('Add')}`, (data) => done(String(data.get('text')).trim()));
}
export const writeMark = (index: number) =>
  writeText(nameOf(marks[index].tool), marks[index].text, (text) => { marks[index].text = text; update(); });

function remeasure() {
  for (const m of marks) if (m.page===page&&(m.tool === 'length' || m.tool === 'area')) m.text = measure(m, currentScale());
  update();
}

/** The person says how long the last line is, and the scale follows. */
export function calibrate(){
  settingScale=true;reference=null;tool='length';update()
}
function askDistance(line:Mark){
  ask(
    `<h2>Distance between these points</h2><div class="pair">${field('length', 'Real length', '', 'required inputmode="decimal"')}<label>Unit<select name="unit"><option value="m">meters</option><option value="cm">centimeters</option><option value="mm">millimeters</option><option value="ft">feet</option><option value="in">inches</option></select></label></div>${actions('Set scale')}`,
    (data) => {
      const raw=String(data.get('unit'))
      const length=Number(String(data.get('length')).replace(',','.'))/(raw==='mm'?1000:raw==='cm'?100:raw==='in'?12:1)
      const unit=raw==='ft'||raw==='in'?'ft':'m'
      if(!Number.isFinite(length))throw Error('Enter a valid distance.')
      if (!(length > 0)) throw new Error('Write a number, such as 3.5.');
      const drawn = Math.hypot(line.x2 - line.x, line.y2 - line.y) / 72 / 12;
      custom = { ratio: (unit === 'm' ? length / 0.3048 : length) / drawn, unit }; calibrated.set(page,custom);settingScale=false;tool="length";
      remeasure();
    },
  );
}

const comment = (id: string) => doc!.comments.find((c) => c.id === id)!;
function answer(c: Comment, text: string, state?: 'Completed') {
  add({ id: crypto.randomUUID(), tool: 'reply', page: c.page, x: c.x, y: c.y, x2: c.x, y2: c.y, points: [], text, at: Date.now(), size: 1, replyTo: c.id, state });
}
export const reply = (id: string) => writeText('Reply', '', (text) => answer(comment(id), text));
export const resolve = (id: string) => answer(comment(id), '', 'Completed');
export function goToComment(id: string) {
  const c = comment(id);
  if (c.page !== page) turnPage(c.page - page);
  requestAnimationFrame(() => goTo({ x: c.x - 40, y: c.y - 40, width: c.width + 80, height: c.height + 80 }));
}

export async function makeTodo(text: string) {
  const v = view()!;
  const sheet = v.scan.groups.flatMap((g) => g.sheets).find((s) => s.pdf?.rel === file().rel);
  await api.saveTodo(v.project.id, { text: text || `Check a mark in ${basename(file().rel)}`, about: sheet?.code ?? basename(file().rel) });
  toast('It is now in Redline too.');
  void refresh(v.project.id);
}
export const markTodo = (i: number) => makeTodo(marks[i].text);
export const commentTodo = (id: string) => makeTodo(comment(id).text);

// ---------------------------------------------------------------- Pages

export async function pageTool(what: string) {
  const all = currentPlan().map((p) => ({ ...p }));
  const move = (to: number) => { all.splice(to, 0, ...all.splice(picked, 1)); picked = to; };
  switch (what) {
    case 'turn': {
      all[picked].turns++;
      plan = all;
      // Turn the sheet in place, so the movement can be seen.
      const canvas = $$('.pages canvas')[picked];
      canvas.style.transform = `rotate(${all[picked].turns * 90}deg)`;
      return update();
    }
    case 'back': move(picked - 1); break;
    case 'next': move(picked + 1); break;
    case 'remove': all.splice(picked, 1); picked = Math.min(picked, all.length - 1); break;
    case 'reset': plan = null; merged = []; picked = 0; return draw();
    case 'extract': {
      const bytes = await engine.call('build', [doc!.bytes.slice(0), { marks: [], pages: [all[picked]], merged: merged.map((m) => m.bytes.slice(0)), password: doc!.password, author: '' }]);
      const saved = await write(bytes, true, `${stem()} - page ${picked + 1}.pdf`);
      if (saved) toast(`Page saved in ${saved.path}`);
      return;
    }
    case 'merge': {
      const bytes = await api.pickPdf();
      if (!bytes.byteLength) return;
      const opened = await engine.call('open', [bytes.slice(0)]).catch((e) => { throw new Error(explain(e)); });
      merged.push({ bytes, id: opened.id, pages: opened.pages });
      all.splice(picked + 1, 0, ...opened.pages.map((_, i) => ({ source: merged.length, page: i, turns: 0 })));
      break;
    }
  }
  plan = all;
  draw();
}
export function pickPage(index: number) {
  picked = index;
  $$('.pages button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
  update();
}
export function turnPage(by: number) {
  page = Math.max(0, Math.min(doc!.pages.length - 1, page + by));
  zoom = 1;
  custom=calibrated.get(page)??null;reference=null;settingScale=mode==='measure'&&!custom;if(settingScale)tool='length'
  if (mode === 'compare' && resultPage !== page) void compare(compareWith?.id);
  else draw();
}

// ---------------------------------------------------------------- Saving

const stem = () => basename(file().rel).replace(/\.pdf$/i, '');
const write = (bytes: Uint8Array, copy: boolean, name: string) =>
  api.savePdf(bytes, { project: doc!.project, rel: file().rel, copy, name, size: file().size, modified: file().modified });

export async function save(copy: boolean): Promise<boolean> {
  if (!doc) return false;
  const bytes = await engine.call('build', [
    doc.bytes.slice(0),
    // Copied, because the engine takes over what it receives.
    { marks: structuredClone(marks), pages: plan, merged: merged.map((m) => m.bytes.slice(0)), password: doc.password, author: state.status?.user??'Scout' },
  ]);
  const saved = await write(bytes, copy, `${stem()} - marked.pdf`);
  if (!saved) return false;
  toast(copy ? `Copy saved in ${saved.path}` : 'Saved in the same PDF.');
  const { project, file: info, password } = doc;
  const [keepMode, keepPage] = [mode, plan ? 0 : page];
  if (copy) {
    // Exporting a copy keeps the working annotations available until explicitly discarded.
    draw();
    if(!linked) void refresh(project);
    return true;
  }
  const scales=plan?new Map<number,Scale>():new Map(calibrated)
  close();scales.forEach((s,i)=>calibrated.set(i,s));custom=calibrated.get(keepPage)??null
  mode = keepMode;
  page = keepPage;
  const ticket = ++turn;
  await load(project, { ...info, size: saved.size, modified: saved.modified }, bytes.slice().buffer, password, ticket);
  if(!linked) void refresh(project);
  return true;
}

export async function setMode(next: Mode) {
  if (!doc || busy) return;
  mode = next;
  reference=null;settingScale=next==='measure'&&!calibrated.has(page)
  tool=settingScale?'length':null;
  zoom = 1;
  if (next === 'compare' && (!result || resultPage !== page)) return compare();
  draw();
}

/** Asks before losing marks. */
export function leave(then: () => void) {
  if (!unsaved()) return then();
  ask(
    `<h2>Save your changes?</h2><p>This PDF has changes that are not saved.</p><p class="problem" role="alert"></p><div class="row end"><button type="button" data-do="close-dialog">Keep editing</button><button type="button" data-do="discard">Discard</button><button type="submit" class="main">Save</button></div>`,
    async () => { if (await save(false)) then(); },
  );
}

export function versionSaved(v: ProjectView) {
  if (doc) doc.file = v.scan.files.find((f) => f.rel === file().rel) ?? doc.file;
  if (mode === 'compare' && !result) void compare();
  else update();
}

export function resized() {
  if (!$('#sheet')) return;
  place();
  sharpen();
}
export function key(event: KeyboardEvent) {
  if (event.key === 'Escape' && tool) useTool(tool);
  else if (event.key === 'z' && event.ctrlKey) undo();
  else if (event.key === 's' && event.ctrlKey) {
    event.preventDefault();
    if (unsaved()) save(false).catch(fail);
  } else if (event.key === '+' || event.key === '=') zoomTo('in');
  else if (event.key === '-') zoomTo('out');
  else if (event.key === '0') zoomTo('fit');
  else if (event.key === 'PageDown' && doc && page < doc.pages.length - 1) turnPage(1);
  else if (event.key === 'PageUp' && doc && page > 0) turnPage(-1);
}



