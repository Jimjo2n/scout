// The project card. Only the folder and the name are needed; the rest are fields that each
// project adds or hides. Hiding a field never deletes what was written in it.
import { api, ELSEWHERE, type CardField, type Project } from './api';
import { state } from './state';
import { $, $$, actions, area, ask, baseName, button, esc, field, toast } from './ui';

const READY: CardField[] = (
  [
    ['number', 'Number', 'line'], ['client', 'Client', 'line'], ['status', 'Status', 'status'], ['about', 'What it is', 'long'],
    ['owner', 'Who is in charge', 'line'], ['nextStep', 'Next step', 'line'], ['contacts', 'Contacts', 'long'], ['notes', 'Notes', 'long'],
    ['address', 'Address', 'line'], ['phase', 'Phase', 'line'], ['start', 'Start date', 'date'], ['due', 'Due date', 'date'],
  ] as const
).map(([id, label, kind]) => ({ id, label, kind, shown: false }));
const OWN = ['number', 'client', 'status', 'about', 'owner', 'nextStep', 'contacts', 'notes'] as const;
const STATUSES = ['Active', 'On hold', 'Delivered', 'Archived'];
const isOwn = (id: string): id is (typeof OWN)[number] => (OWN as readonly string[]).includes(id);

/** What the team saved, plus the ready-made fields that it does not mention. */
export function card(): CardField[] {
  const saved = state.status!.card;
  return [...saved, ...READY.filter((f) => !saved.some((s) => s.id === f.id))];
}
export const valueOf = (p: Partial<Project>, id: string): string => (isOwn(id) ? p[id] : p.extra?.[id]) ?? '';
/** The fields a project shows. One that never chose also shows what already has something written. */
export const shownFields = (p: Partial<Project>) =>
  card().filter((f) => (p.fields ? p.fields.includes(f.id) : f.shown || !['', 'Active'].includes(valueOf(p, f.id))));

function input(f: CardField, value: string): string {
  const name = `value:${esc(f.id)}`;
  if (f.kind === 'long') return area(name, f.label, value);
  if (f.kind === 'date') return field(name, f.label, value, 'type="date"');
  if (f.kind === 'status') return `<label>${esc(f.label)}<select name="${name}">${STATUSES.map((s) => `<option ${s === (value || 'Active') ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`;
  return field(name, f.label, value);
}

export function projectDialog(project: Partial<Project>, path: string, saved: (p: Project) => void) {
  const fresh = !project.id;
  const shown = new Set(shownFields(project).map((f) => f.id));
  ask(
    `<h2>${fresh ? 'Add project' : 'Project card'}</h2>
     <div><label>Folder<span class="row"><input id="f-folder" value="${esc(path)}" placeholder="Choose the project folder" readonly>${button('pick-project-folder', 'folder', 'Choose')}</span></label>
     <input type="hidden" name="path" id="f-path"><p class="hint" id="folder-note">${project.folder === ELSEWHERE ? OUTSIDE : ''}</p></div>
     ${field('name', 'Name', project.name, 'required')}
     ${card().map((f) => `<div data-field="${esc(f.id)}" ${shown.has(f.id) ? '' : 'hidden'}>${input(f, valueOf(project, f.id))}</div>`).join('')}
     <fieldset><legend>Add or hide information</legend><div class="chips">${card().map((f) => `<label><input type="checkbox" name="use" value="${esc(f.id)}" ${shown.has(f.id) ? 'checked' : ''}><span>${esc(f.label)}</span></label>`).join('')}</div></fieldset>
     ${actions(fresh ? 'Add project' : 'Save')}`,
    async (data) => {
      const chosen = String(data.get('path') ?? '');
      if (!chosen && !project.folder) throw new Error('Choose the project folder.');
      const next: Partial<Project> = { ...project, name: String(data.get('name')), fields: data.getAll('use').map(String), extra: { ...project.extra } };
      for (const f of card()) {
        const value = String(data.get(`value:${f.id}`) ?? '');
        if (isOwn(f.id)) next[f.id] = value;
        else if (value || next.extra![f.id]) next.extra![f.id] = value;
      }
      saved(await api.saveProject(next, chosen));
    },
  );
  $('#dialog fieldset')!.addEventListener('change', (e) => {
    const box = e.target as HTMLInputElement;
    const place = $$('#dialog [data-field]').find((d) => d.dataset.field === box.value);
    if (!place) return;
    place.hidden = !box.checked;
    if (box.checked) $('input, textarea, select', place)?.focus();
  });
}

const OUTSIDE = 'It is outside the shared folder. It works on this computer, and each teammate chooses it on theirs.';
export async function projectFolderChosen(path: string) {
  const inside = await api.relativeFolder(path);
  $<HTMLInputElement>('#f-folder')!.value = path;
  $<HTMLInputElement>('#f-path')!.value = path;
  $('#folder-note')!.textContent = inside === null ? OUTSIDE : '';
  $('#dialog .problem')!.textContent = '';
  // "101. North Clinic" already says the number and the name.
  const [, number, name] = /^(?:(\d+)[.\s_-]+)?(.+)$/.exec(baseName(path.replace(/\\/g, '/'))) ?? [];
  const fill = (id: string, value?: string) => {
    const box = $$<HTMLInputElement>('#dialog input').find((i) => i.name === id);
    if (box && !box.closest('[hidden]') && !box.value && value) box.value = value;
  };
  fill('name', name);
  fill('value:number', number);
}

const row = (f: CardField) =>
  `<div class="card-field" data-id="${esc(f.id)}" data-kind="${f.kind}"><input type="checkbox" aria-label="New projects start with it" ${f.shown ? 'checked' : ''}><input type="text" value="${esc(f.label)}" aria-label="Name of the field" required>${READY.some((r) => r.id === f.id) ? '' : '<button type="button" class="plain" data-drop><u>Remove</u></button>'}</div>`;

/** Settings: which fields new projects start with, their names and the team's own fields. */
export function cardDialog(done: () => void) {
  ask(
    `<h2>Project cards</h2><p>Mark what new projects start with, and rename anything. The whole team shares this.</p>
     <div class="scroll" id="card-fields">${card().map(row).join('')}</div>
     <div class="row"><input id="new-field" placeholder="Another field" aria-label="Another field"><select id="new-kind" aria-label="Type"><option value="line">Short text</option><option value="long">Long text</option><option value="date">Date</option></select><button type="button" id="add-field">Add</button></div>
     ${actions('Save')}`,
    async () => {
      add();
      await api.saveCard(
        $$('#card-fields > div').map((d) => {
          const [box, label] = $$<HTMLInputElement>('input', d);
          return { id: d.dataset.id!, label: label.value, kind: d.dataset.kind as CardField['kind'], shown: box.checked };
        }),
      );
      toast('Project cards saved.');
      done();
    },
  );
  const add = () => {
    const box = $<HTMLInputElement>('#new-field')!;
    const label = box.value.trim();
    if (!label) return;
    // The same name gives the same id, so adding a removed field again brings back its values.
    const id = `own-${label.toLowerCase()}`;
    if (!$$('#card-fields > div').some((d) => d.dataset.id === id)) {
      const kind = $<HTMLSelectElement>('#new-kind')!.value as CardField['kind'];
      $('#card-fields')!.insertAdjacentHTML('beforeend', row({ id, label, kind, shown: true }));
      $('#card-fields')!.lastElementChild!.scrollIntoView();
    }
    box.value = '';
  };
  $('#add-field')!.onclick = add;
  $('#new-field')!.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  $('#card-fields')!.onclick = (e) => { const drop = (e.target as Element).closest('[data-drop]'); drop?.parentElement!.remove(); };
}
