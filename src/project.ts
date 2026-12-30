// A project: six tabs, one for each thing Scout answers. The yellow panel always offers
// the tool that fits the moment.
import { shownFields, valueOf } from './card';
import { ELSEWHERE } from './api';
import { EYES } from './motion';
import type { Export, FileInfo, Group, ProjectView, Sheet } from './api';
import { LOGO, trust } from './home';
import { changed, counts, resolveSet, state, versionsOf, view, type Tab } from './state';
import { baseName, button, esc, extension, field, icon, plural, weight, when, type Icon } from './ui';

const TABS: { tab: Tab; icon: Icon; name: string; count: (v: ProjectView) => number }[] = [
  { tab: 'check', icon: 'frame', name: 'Check', count: (v) => { const c = counts(v); return c.missing + c.behind + c.other; } },
  { tab: 'gather', icon: 'set', name: 'Gather', count: () => 0 },
  { tab: 'compare', icon: 'compare', name: 'Compare', count: (v) => v.differs.length },
  { tab: 'redline', icon: 'note', name: 'Redline', count: (v) => v.todos.filter((t) => !t.done).length },
  { tab: 'deliver', icon: 'box', name: 'Deliver', count: () => 0 },
  { tab: 'resume', icon: 'clock', name: 'Resume', count: (v) => v.changes.length },
];

export const currentGroup = (v: ProjectView): Group | undefined =>
  v.scan.groups.find((g) => g.key === state.group) ??
  v.scan.groups.find((g) => g.sheets.some((s) => s.warnings.length)) ??
  v.scan.groups[0];
export function currentSheet(v: ProjectView): Sheet | undefined {
  const sheets = currentGroup(v)?.sheets ?? [];
  return sheets.find((s) => s.code === state.sheet) ?? sheets.find((s) => changed(v, s)) ?? sheets.find((s) => s.warnings.length) ?? sheets[0];
}
const mainFile = (s: Sheet) => s.pdf ?? s.dwg;
const missing = (s: Sheet) => !s.pdf && !s.dwg;

const tiles = (n: number) => Array.from({ length: Math.max(1, Math.min(n, 5)) }, (_, i) => `<i style="--n:${i}"></i>`).join('');
const nothing = (title: string, text: string) => `<div class="nothing"><h2>${title}</h2><p>${text}</p></div>`;

/** Never says that a set is complete when a sheet did not come out. */
function exported(x: Export): string {
  const failed = x.files.filter((f) => f.error);
  const done = `${x.setName || 'Set'} exported from Revit: ${plural(x.files.length - failed.length, 'file')}`;
  if (failed.length) return `${done}. Not exported: ${failed.map((f) => f.number || 'one sheet').join(', ')}`;
  return x.complete ? done : `${done}. The export did not finish`;
}

const PAGES: Record<Tab, (v: ProjectView) => string> = {
  check(v) {
    const group = currentGroup(v);
    if (!group) {
      return nothing('No sheets found', 'Sheets appear here when the project has folders called PDF and DWG. Every file is in Gather.');
    }
    const selected = currentSheet(v);
    const picker = v.scan.groups.length > 1
      ? `<div class="chips">${v.scan.groups.map((g) => `<button data-do="group:${esc(g.key)}" aria-pressed="${g === group}" title="${esc(g.location)}">${esc(g.name)}${g.sheets.some((s) => s.warnings.length) || g.warnings.length ? '<em></em>' : ''}</button>`).join('')}</div>`
      : '';
    const notes = group.warnings.length ? `<ul class="notes">${group.warnings.map((w) => `<li>${esc(w.text)}</li>`).join('')}</ul>` : '';
    return `${picker}${notes}<div class="sheets enter" id="sheets">${group.sheets
      .map((s, i) => {
        const file = mainFile(s);
        const kind = missing(s) ? 'missing' : s.warnings.length || changed(v, s) ? 'behind' : '';
        const line = s.warnings[0]?.text ?? (changed(v, s) ? 'Changed since you saved it' : file ? when(file.exported) : '');
        return `<button class="sheet ${kind}" style="--k:${Math.min(i, 24)}" data-do="sheet:${esc(s.code)}" data-code="${esc(s.code)}" aria-pressed="${s === selected}"><span class="paper" ${s.pdf ? `data-preview="${esc(s.pdf.rel)}"` : ''}><b>${esc(s.code)}</b></span><span class="name">${esc(s.name || 'Expected sheet')}</span><span class="date">${esc(line)}</span></button>`;
      })
      .join('')}${group.sheets.length ? `<i class="finder">${EYES}</i>` : ''}</div>${plainFiles(group.others)}`;
  },

  gather(v) {
    const filter = state.filter.toLowerCase();
    const files = v.scan.files.filter((f) => f.rel.toLowerCase().includes(filter));
    const news = new Set(v.changes.map((c) => c.rel));
    const sets = v.sets.map((set) => {
      const { files: inside, missing: gone } = resolveSet(v, set);
      const fresh = inside.filter((f) => news.has(f.rel)).length;
      const kinds = [...new Set(inside.map((f) => extension(f.name)))].slice(0, 4).join(', ');
      return `<button class="set" id="set-${set.id}" data-do="set:${set.id}" aria-pressed="${state.set === set.id}">${tiles(inside.length)}<b>${esc(set.name)}</b>${plural(inside.length, 'file')}${kinds ? `: ${esc(kinds)}` : ''}${gone.length ? `<span class="alert">${plural(gone.length, 'file is', 'files are')} missing</span>` : ''}${fresh ? `<span class="alert">${fresh} changed since your last visit</span>` : ''}</button>`;
    });
    return `${sets.length ? `<h2>Sets</h2><div class="sets enter">${sets.join('')}</div>` : ''}
      <div class="row between"><h2>All files</h2><label class="find small">${icon('search')}<input id="filter" type="search" placeholder="Filter" value="${esc(state.filter)}" aria-label="Filter files"></label></div>
      <div id="files">${fileLines(files, news)}</div>`;
  },

  compare(v) {
    const by = new Map<string, typeof v.versions>();
    for (const version of v.versions) by.set(version.rel, [...(by.get(version.rel) ?? []), version]);
    if (!by.size) {
      return nothing('No saved versions yet', 'Save a version of a sheet before a big change. When the file changes, Scout shows you what was added and what was removed.');
    }
    const order = [...by].sort(([a, x], [b, y]) => Number(v.differs.includes(b)) - Number(v.differs.includes(a)) || y[0].at - x[0].at);
    return `<div class="enter">${order
      .map(([rel, list], i) => {
        const now = v.scan.files.find((f) => f.rel === rel);
        const status = !now ? 'The file is no longer in the folder' : v.differs.includes(rel) ? 'Changed since the last version' : 'Same as the last version';
        const pdf = extension(rel) === 'PDF';
        return `<section class="history" style="--k:${i}"><div class="line ${v.differs.includes(rel) || !now ? 'hot' : ''}"><span class="ext ${extension(rel)}">${extension(rel)}</span><span><b>${esc(baseName(rel))}</b><small>${status}</small></span>${pdf && now ? button(`compare:${rel}`, 'compare', 'Compare', 'main') : ''}</div>
          <ol>${list.map((x, n) => `<li><span><b>${esc(x.note || 'No note')}</b><small>${when(x.at)}, ${esc(x.by)}</small></span><span class="row">${pdf && now && n ? button(`compare:${rel}:${x.id}`, 'compare', 'Compare') : ''}${button(`open-version:${x.id}`, 'open', 'Open')}${button(`copy-version:${x.id}`, 'save', 'Save a copy')}</span></li>`).join('')}</ol></section>`;
      })
      .join('')}</div>`;
  },

  redline(v) {
    if (!v.todos.length) return nothing('Nothing to resolve', 'Write what is missing in the panel, or mark up a PDF and turn a comment into a to-do.');
    return `<div class="enter">${v.todos
      .map((t, i) => {
        const late = !t.done && t.due && t.due < new Date().toLocaleDateString('en-CA');
        const facts = [t.owner || 'No owner', t.due && `${late ? 'Was due' : 'Due'} ${when(new Date(`${t.due}T12:00`).getTime()).split(',')[0]}`, t.done && `Closed by ${t.doneBy}, ${when(t.doneAt)}`].filter(Boolean).join('. ');
        return `<div class="line todo ${t.done ? 'done' : ''}" style="--k:${Math.min(i, 20)}"><button class="tick" role="checkbox" aria-checked="${t.done}" aria-label="Resolved: ${esc(t.text)}" data-do="toggle:${t.id}"></button><span><b>${esc(t.text)}</b><small class="${late ? 'alert' : ''}">${esc(facts)}</small>${t.answer ? `<small>Answer: ${esc(t.answer)}</small>` : ''}</span>${t.about ? `<button class="ext PDF" data-do="about:${esc(t.about)}">${esc(t.about)}</button>` : ''}<button class="plain" data-do="edit-todo:${t.id}"><u>Edit</u></button></div>`;
      })
      .join('')}</div>`;
  },

  deliver(v) {
    if (!v.deliveries.length) return nothing('Nothing delivered yet', 'Choose what to send in the panel. Scout freezes it in a dated ZIP, so you can always prove what you sent.');
    return `<div class="sets enter" id="deliveries">${v.deliveries
      .map((d, i) => `<article class="set" style="--k:${i}" data-delivery="${d.id}">${tiles(d.files.length)}<b>${esc(d.name)}</b>${when(d.at)}, ${esc(d.by)}<br>${plural(d.files.length, 'file')}, ${weight(d.size)}${d.note ? `<br>${esc(d.note)}` : ''}<div class="row">${button(`open-delivery:${d.id}`, 'folder', 'Show')}${button(`copy-delivery:${d.id}`, 'save', 'Save a copy')}</div></article>`)
      .join('')}</div><p>A delivery never changes, even as the files keep moving. To send it through ACC, save a copy in its folder on this computer.</p>`;
  },

  resume(v) {
    const p = v.project;
    const facts = shownFields(p).map((f) => [f.label, valueOf(p, f.id) || (f.kind === 'status' ? 'Active' : '')]);
    const verbs = { added: 'arrived', changed: 'changed', removed: 'was removed' };
    const events = [
      ...v.changes.map((c) => ({ at: c.at, text: `${baseName(c.rel)} ${verbs[c.kind]}`, by: '', fresh: true })),
      ...v.versions.map((x) => ({ at: x.at, text: `Version of ${x.file} saved${x.note ? `: “${x.note}”` : ''}`, by: x.by, fresh: false })),
      ...v.deliveries.map((d) => ({ at: d.at, text: `${d.name} delivered`, by: d.by, fresh: false })),
      ...v.exports.map((x) => ({ at: x.at, text: exported(x), by: x.by, fresh: false })),
      ...v.todos.map((t) => ({ at: t.at, text: `To-do added: “${t.text}”`, by: t.by, fresh: false })),
      ...v.todos.filter((t) => t.done).map((t) => ({ at: t.doneAt, text: `To-do resolved: “${t.text}”`, by: t.doneBy, fresh: false })),
    ].map((e) => ({ ...e, fresh: e.fresh || (e.at > v.seenAt && e.by !== state.status!.user) })).sort((a, b) => b.at - a.at);
    return `${facts.length ? `<dl class="card enter">${facts.map(([name, value], i) => `<div style="--k:${i}"><dt>${name}</dt><dd class="${value ? '' : 'empty'}">${esc(value) || 'Not written yet'}</dd></div>`).join('')}</dl>` : ''}
      <h2>History</h2>${events.length ? `<div class="events enter">${events.slice(0, 150).map((e, i) => `<div class="event ${e.fresh ? 'fresh' : ''}" style="--k:${Math.min(i, 20)}"><b>${esc(e.text)}</b><br>${when(e.at)}${e.by ? `, ${esc(e.by)}` : ''}</div>`).join('')}</div>` : '<p>Changes will appear here from now on.</p>'}`;
  },
};

const LIMIT = 300;
export function fileLines(files: FileInfo[], news = new Set(view()?.changes.map((c) => c.rel))): string {
  if (!files.length) return '<p>No files here.</p>';
  const lines = files.slice(0, LIMIT).map((f) => `<div class="line file" role="button" tabindex="0" data-do="choose:${esc(f.rel)}" aria-pressed="${state.chosen.has(f.rel)}"><span class="ext ${extension(f.name)}">${esc(extension(f.name).slice(0, 5))}</span><span><b>${esc(f.name)}</b><small>${when(f.modified)}, ${weight(f.size)}${f.cloudOnly ? ', only in the cloud' : ''}${news.has(f.rel) ? ', new since your last visit' : ''}</small></span><button class="plain" data-do="open:${esc(f.rel)}"><u>Open</u></button><button class="plain" data-do="reveal:${esc(f.rel)}"><u>Show in folder</u></button></div>`);
  return lines.join('') + (files.length > LIMIT ? `<p>Showing the newest ${LIMIT} of ${files.length}. Use the filter to find the rest.</p>` : '');
}

const plainFiles = (files: FileInfo[]) =>
  [...files]
    .sort((a, b) => b.modified - a.modified)
    .map((f) => `<div class="line"><span class="ext ${extension(f.name)}">${extension(f.name)}</span><span><b>${esc(f.name)}</b><small>${when(f.modified)}, ${weight(f.size)}</small></span><span class="row">${extension(f.name) === 'PDF' ? `<button class="plain" data-do="view:${esc(f.rel)}"><u>View</u></button>` : ''}<button class="plain" data-do="open:${esc(f.rel)}"><u>Open</u></button></span></div>`)
    .join('');

const versionForm = (rel: string) => `<form data-form="version" data-rel="${esc(rel)}">${field('note', 'What changed?', '', 'placeholder="E.g. Moved the panel"')}<button class="main">Save version</button></form>`;

const PANELS: Record<Tab, (v: ProjectView) => string> = {
  check(v) {
    const group = currentGroup(v);
    const s = currentSheet(v);
    if (!group || !s) return `<p class="top">Check</p><p class="say">Sheets and dates appear here on their own when files reach the folder.</p>`;
    const differs = changed(v, s);
    const text = s.warnings.map((w) => `<p class="say alert">${esc(w.text)}</p>`).join('');
    const saved = s.pdf ? versionsOf(v, s.pdf.rel) : [];
    const tools = missing(s)
      ? `<div class="tools">${button(`todo-about:${s.code}`, 'note', 'Leave a to-do', 'main wide')}</div>`
      : `${differs ? '<p class="say alert">Changed since the version you saved.</p>' : s.warnings.length ? '' : '<p class="say">Up to date.</p>'}
        <div class="tools">${differs && s.pdf ? button(`compare:${s.pdf.rel}`, 'compare', 'See what changed', 'main wide') : ''}${s.pdf ? button(`markup:${s.pdf.rel}`, 'note', 'Mark up', differs ? '' : 'main wide') + button(`view:${s.pdf.rel}`, 'frame', 'View') + button(`measure:${s.pdf.rel}`, 'length', 'Measure') + button(`open:${s.pdf.rel}`, 'open', 'Open PDF') : ''}${s.dwg ? button(`open:${s.dwg.rel}`, 'open', 'Open DWG') : ''}${button(`reveal:${mainFile(s)!.rel}`, 'folder', 'Folder')}${button(`todo-about:${s.code}`, 'note', 'To-do')}</div>
        ${versionForm(mainFile(s)!.rel)}`;
    const dates = [s.pdf && `PDF: ${when(s.pdf.exported)}${s.pdf.dated ? '' : ' (file date)'}`, s.dwg && `DWG: ${when(s.dwg.exported)}`].filter(Boolean).join('<br>');
    return `<p class="top">Scout found</p><div class="big">${esc(s.code)}</div><p class="say">${esc(s.name)}</p>${text}${tools}
      <div class="foot"><p>${dates}</p>${saved.length ? `<p id="saved"><b>${plural(saved.length, 'saved version')}</b><br>Last: ${esc(saved[0].note || when(saved[0].at))}</p>` : '<p id="saved">No saved versions of this sheet</p>'}
      <div class="tools">${button(`model:${group.key}`, 'clock', 'The model changed')}${button(`group-settings:${group.key}`, 'settings', 'Expected sheets')}</div>
      ${group.modelChanged ? `<p>Last model change: ${when(group.modelChanged)}, ${esc(group.modelChangedBy)}</p>` : ''}</div>`;
  },

  gather(v) {
    const n = state.chosen.size;
    const set = v.sets.find((s) => s.id === state.set);
    if (n) {
      const one = n === 1 ? v.scan.files.find((f) => state.chosen.has(f.rel)) : undefined;
      return `<p class="top">New set</p><div class="big" id="chosen">${n}</div><p class="say">${n === 1 ? 'file' : 'files'} chosen</p>
        <form data-form="set">${field('name', 'Name of the set', '', 'required placeholder="E.g. Client delivery"')}<button class="main">Create set with ${plural(n, 'file')}</button></form>
        ${set ? button(`extend:${set.id}`, 'add', `Add to ${set.name}`) : ''}${one ? versionForm(one.rel) : ''}
        <button class="plain" data-do="unchoose"><u>Clear selection</u></button>`;
    }
    if (set) {
      const { files, missing: gone } = resolveSet(v, set);
      return `<p class="top">Set</p><p class="big medium">${esc(set.name)}</p><p class="say">${plural(files.length, 'file')}</p>
        ${gone.length ? `<p class="say alert">Missing: ${esc(gone.map(baseName).join(', '))}</p>` : ''}
        ${set.folders.length ? `<p>Always includes what is in ${esc(set.folders.join(', '))}.</p>` : ''}
        <div class="tools">${button(`deliver-set:${set.id}`, 'box', 'Deliver this set', 'main wide')}${button(`set-folder:${set.id}`, 'folder', 'Add a folder')}${button(`remove-set:${set.id}`, 'remove', 'Remove set')}</div>
        <div class="foot"><ul>${files.slice(0, 40).map((f) => `<li>${esc(f.name)}</li>`).join('')}</ul></div>`;
    }
    return `<p class="top">Gather</p><p class="big medium">Pick the files that belong together</p><p class="say">Any type, from any folder. Scout does not move them.</p>`;
  },

  compare(v) {
    const n = v.differs.length;
    return `<p class="top">Since the last version</p><div class="big">${n}</div><p class="say ${n ? 'alert' : ''}">${n ? `${n === 1 ? 'file' : 'files'} changed.` : 'No saved file has changed.'}</p>
      ${n ? `<p>${esc(v.differs.map(baseName).join(', '))}</p>` : ''}<div class="foot"><p>A version is a full copy kept with the project, so the whole team can open it.</p></div>`;
  },

  redline(v) {
    const open = v.todos.filter((t) => !t.done);
    const oldest = Math.min(...open.map((t) => t.at));
    const days = Math.floor((Date.now() - oldest) / 86_400_000);
    const codes = [...new Set(v.scan.groups.flatMap((g) => g.sheets.map((s) => s.code)))];
    return `<p class="top">To resolve</p><div class="big">${open.length}</div><p class="say ${days > 2 ? 'alert' : ''}">${open.length ? (days > 0 ? `The oldest has waited ${plural(days, 'day')}.` : 'All of them are from today.') : 'Nothing left to do.'}</p>
      <form data-form="todo">${field('text', 'Write a to-do', '', 'required placeholder="What is missing?"')}
      <label>Sheet<input name="about" id="f-about" list="codes" value="${esc(state.about)}" placeholder="Optional" autocomplete="off"></label><datalist id="codes">${codes.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      ${field('owner', 'Who does it', '', 'placeholder="Optional"')}<label>Due<input type="date" name="due" id="f-due"></label><button class="main">Add to-do</button></form>`;
  },

  deliver(v) {
    const c = counts(v);
    const problems = [c.missing && `${plural(c.missing, 'sheet is', 'sheets are')} not exported`, c.behind && `${plural(c.behind, 'sheet')} fell behind`].filter(Boolean).join(' and ');
    const groups = v.scan.groups.filter((g) => g.sheets.some((s) => s.pdf || s.dwg));
    const options = [
      ...v.sets.map((s) => [`set:${s.id}`, s.name]),
      ...groups.flatMap((g) => [[`group:${g.key}`, `${g.name}: PDF and DWG`], [`pdf:${g.key}`, `${g.name}: only PDF`]]),
    ];
    const chosen = state.set ? `set:${state.set}` : '';
    return `<p class="top">Next delivery</p><p class="big medium">Revision ${v.deliveries.length + 1}</p>${problems ? `<p class="say alert">Before you deliver: ${problems}.</p>` : c.sheets ? '<p class="say">Every sheet is up to date.</p>' : ''}
      ${options.length ? `<form data-form="deliver"><label>What to deliver<select name="what" id="f-what">${options.map(([value, name]) => `<option value="${esc(value)}" ${value === chosen ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
      ${field('name', 'Name', `Revision ${v.deliveries.length + 1}`, 'required')}${field('note', 'Note', '', 'placeholder="Optional"')}<button class="main">Create ZIP</button></form>` : '<p>Create a set in Gather first.</p>'}`;
  },

  resume(v) {
    const p = v.project;
    const facts = shownFields(p).map((f) => valueOf(p, f.id) || (f.kind === 'status' ? 'Active' : ''));
    const written = facts.filter(Boolean).length;
    const n = v.changes.length;
    return `<p class="top">Since your last visit</p><div class="big">${n}</div><p class="say">${n ? `${n === 1 ? 'file' : 'files'} changed.` : 'You have seen everything.'}</p>
      <div class="tools">${n ? button('seen', 'done', 'Mark as seen', 'main wide') : ''}${button('edit-project', 'pen', written === facts.length ? 'Edit card' : 'Complete the card', n ? 'wide' : 'main wide')}</div>
      <div class="foot"><p>${facts.length ? `<b>${written} of ${facts.length} written</b><br>${written === facts.length ? 'Nothing is missing on this card.' : 'What is missing would help someone else carry on.'}` : '<b>Only the name and the folder</b><br>Edit the card to add who is in charge, the next step or anything else.'}</p>${p.edited ? `<p>Edited ${when(p.edited)}, ${esc(p.editedBy)}</p>` : ''}</div>`;
  },
};

export const panel = (v: ProjectView) => PANELS[state.tab](v);

export function project(v: ProjectView): string {
  const notice = v.scan.error
    || (v.scan.unreadable ? `${plural(v.scan.unreadable, 'folder')} could not be read, so something may be missing here.` : '')
    || (v.scan.truncated ? 'This folder has too many files. Scout shows only the first 60,000.' : '');
  return `<div class="project"><section class="table"><div class="bar"><button class="plain" data-do="home" aria-label="All projects">${LOGO}</button><button class="plain" data-do="home">All projects</button>${trust(v.scan.at)}</div>
    <h1>${esc(v.project.name)}</h1>${notice ? `<p class="notice">${esc(notice)}${v.project.folder === ELSEWHERE && v.scan.error ? ` ${button('edit-project', 'folder', 'Choose folder')}` : ''}</p>` : ''}
    <div class="tabs" role="tablist">${TABS.map((t) => { const n = t.count(v); return `<button role="tab" aria-selected="${t.tab === state.tab}" data-do="tab:${t.tab}">${icon(t.icon)}<span>${t.name}</span>${n ? `<em>${n}</em>` : ''}</button>`; }).join('')}</div>
    <main class="page">${PAGES[state.tab](v)}</main></section><aside class="panel change">${panel(v)}</aside></div>`;
}
