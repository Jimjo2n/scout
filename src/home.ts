// First screen: one stack of sheets for each project. What needs attention sticks out in red.
import { shownFields, valueOf } from './card';
import { EYES } from './motion';
import logo from './assets/logo.svg?raw';
import { api, type Found, type Project } from './api';
import { counts, state } from './state';
import { $, ago, ask, button, esc, icon, plural, when } from './ui';

export const LOGO = logo;

/** Says how far what is on screen can be trusted. */
export function trust(at: number): string {
  const { cloud } = state.status!;
  const checked = at ? `Checked ${ago(at)}` : 'Reading folders';
  if (cloud?.running === false) return `<span class="trust bad"><i></i>${esc(cloud.name)} is closed, so this may be out of date</span>`;
  return `<span class="trust"><i></i>${cloud?.running ? `${esc(cloud.name)} is running. ` : ''}${checked}</span>`;
}

function headline(projects: Project[]): string {
  const read = projects.map((p) => state.views.get(p.id)).filter((v) => v !== undefined);
  if (!projects.length) return 'Add your first project';
  if (read.length < projects.length) return 'Reading your projects';
  const waiting = read.filter((v) => {
    const c = counts(v);
    return v.scan.error || c.missing + c.behind + c.other > 0;
  }).length;
  if (!waiting) return 'Everything is up to date';
  return waiting === 1 ? 'One project needs a look' : `${waiting} projects need a look`;
}

function stack(project: Project, order: number): string {
  const v = state.views.get(project.id);
  const c = v ? counts(v) : { sheets: 0, missing: 0, behind: 0, other: 0, good: 0 };
  const most = 9;
  const red = Math.min(c.behind, 4);
  const empty = Math.min(c.missing, 3);
  const sheets = [
    ...Array<string>(Math.max(v ? Math.min(c.good, most - red - empty) : 3, 0)).fill('good'),
    ...Array<string>(red).fill('behind'),
    ...Array<string>(empty).fill('missing'),
  ];
  const lift = most * 11;
  const drawn = sheets
    .map((kind, i) => `<g class="layer" style="--n:${i};--k:${sheets.length - i + order * 3}"><rect class="${kind}" x="${(i + 1) * 8}" y="${lift - (i + 1) * 11}" width="232" height="160"/></g>`)
    .reverse()
    .join('');
  const waiting = c.missing + c.behind + c.other;
  const big = !v ? '…' : v.scan.error ? '!' : waiting || (c.sheets ? 'Up to date' : 'No sheets');
  const size = String(big).length > 3 ? 36 : 88;
  const parts = [
    c.behind && `${c.behind} behind`,
    c.missing && `${c.missing} not exported`,
    c.other && plural(c.other, 'file to check', 'files to check'),
  ].filter(Boolean);
  const news = v?.changes.length ? `${plural(v.changes.length, 'change')} since your last visit` : '';
  return `<button class="stack" data-do="project:${project.id}">
    <svg viewBox="-2 -4 318 ${lift + 166}" aria-hidden="true">${drawn}<rect class="cover" x="0" y="${lift}" width="232" height="160"/><text x="18" y="${lift + 136}" font-size="${size}">${esc(big)}</text></svg>
    <b>${esc(project.name)}</b><span>${esc(shownFields(project).filter((f) => f.id === 'number' || f.id === 'client').map((f) => valueOf(project, f.id)).filter(Boolean).join(', '))}</span>
    <span class="alert">${esc(v?.scan.error || parts.join(', '))}</span><span>${news}</span></button>`;
}

let found: Found[] = [];
function results(): string {
  if (!found.length) return `<p>No file matches “${esc(state.query)}”.</p>`;
  return found
    .map((f) => `<button class="line" data-do="found:${f.project}:${esc(f.file.rel)}"><span class="ext">${esc(f.file.name.split('.').pop()?.toUpperCase())}</span><span><b>${esc(f.file.name)}</b><small>${esc(f.projectName)}. ${when(f.file.exported)}</small></span></button>`)
    .join('');
}

export async function search(query: string) {
  state.query = query;
  found = query.trim() ? await api.search(query) : [];
  if (state.query !== query) return;
  const place = $('#results');
  if (place) place.innerHTML = query.trim() ? results() : '';
  $('.stacks')?.toggleAttribute('hidden', !!query.trim());
}

export function home(): string {
  const all = state.status!.projects;
  const shown = all.filter((p) => state.showArchived || p.status !== 'Archived');
  const at = Math.min(...shown.map((p) => state.views.get(p.id)?.scan.at ?? 0));
  const open = [...state.views.values()].flatMap((v) => v.todos.filter((t) => !t.done).map((t) => ({ t, v })));
  const mine = open.filter(({ t }) => t.owner.toLowerCase() === state.status!.user.toLowerCase());
  const last = [...state.views.values()].flatMap((v) => v.deliveries.map((d) => ({ d, v }))).sort((a, b) => b.d.at - a.d.at)[0];
  const next = (mine[0] ?? open[0])?.v.project.id;
  const archived = all.length - all.filter((p) => p.status !== 'Archived').length;
  return `<div class="home"><header>${LOGO}${trust(Number.isFinite(at) ? at : 0)}<div class="row"><button class="plain" data-do="settings">${icon('settings')}<span>Settings</span></button>${button('add-project', 'add', 'Add project', 'main')}</div></header>
    <h1>${headline(shown)}</h1>
    ${all.length ? `<label class="find">${icon('search')}<input id="query" type="search" placeholder="Find a sheet or file in any project" value="${esc(state.query)}" aria-label="Find a sheet or file"></label>` : ''}
    <div id="results">${state.query ? results() : ''}</div>
    <main class="stacks" ${state.query ? 'hidden' : ''}>${shown.map(stack).join('')}${all.length ? '' : `<p class="lead">Scout reads the folders you already share. It shows which sheets are ready, which fell behind and which are missing.</p>`}</main>
    ${archived ? `<p class="aside"><button class="plain" data-do="archived">${state.showArchived ? 'Hide' : 'Show'} ${plural(archived, 'archived project')}</button></p>` : ''}
    <footer>${EYES}${
      open.length
        ? `<button class="plain" data-do="project-tab:${next}:redline"><b>${plural(open.length, 'open to-do')}</b>${mine.length ? `${mine.length} for you` : 'None is assigned to you'}</button>`
        : `<div><b>No open to-dos</b>Every mark is resolved</div>`
    }${
      last
        ? `<button class="plain" data-do="project-tab:${last.v.project.id}:deliver"><b>Last delivery: ${esc(last.d.name)}</b>${esc(last.v.project.name)}, ${when(last.d.at)}</button>`
        : `<div><b>No deliveries yet</b>They will be kept here</div>`
    }${state.status!.updatedTo ? `<div><b>Scout ${esc(state.status!.updatedTo)} is ready</b>You will use it the next time you open Scout</div>` : ''}</footer></div>`;
}

export async function setup(): Promise<string> {
  const { status } = state;
  const options = await api.suggestRoots();
  return `<div class="home setup"><header>${LOGO}</header><h1>Choose the shared folder</h1>
    <p class="lead">Everyone on the team must choose the same one. It can be in any cloud that adds a folder or a drive to this computer, or on a server. Scout keeps the team's list there and does not move or change your files.</p>
    ${status!.settings.root ? `<p class="alert">${esc(status!.problem)}</p>` : ''}
    <main class="choices">${options.map((o) => `<button class="line" data-do="root:${esc(o.path)}">${icon('folder')}<span><b>${esc(o.path)}</b><small>${[o.hasList && "Has the team's list", o.cloud ? `In ${esc(o.cloud)}` : 'Another drive'].filter(Boolean).join('. ')}</small></span></button>`).join('')}
    ${button('pick-root', 'folder', 'Choose another folder', options.length ? '' : 'main')}</main></div>`;
}

export function settingsDialog() {
  const { settings, version } = state.status!;
  ask(
    `<h2>Settings</h2>
     <label class="switch"><input type="checkbox" id="animations" ${settings.animations ? 'checked' : ''}><i></i><span><b>Animations</b><small>Turn them off for a still interface. Nothing else changes.</small></span></label>
     <div><b>Shared folder</b><p class="path">${esc(settings.root)}</p>${button('change-root', 'folder', 'Change folder')}</div>
     <div><b>Project cards</b><p>Choose what information each project has.</p>${button('card', 'pen', 'Choose fields')}</div>
     <p><small>Scout ${esc(version)}. Free software under GPL v3. PDF engine: PDFium and EmbedPDF.</small></p>
     <div class="row end"><button type="submit" class="main">Done</button></div>`,
  );
}
