// Small pieces shared by every screen.
const ICONS = {
  frame: 'M4 4h16v16H4z',
  note: 'M4 4h16v12h-9l-5 5v-5H4z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  cloud: 'M7 18a4 4 0 0 1-1-8 5 5 0 0 1 9-3 5 5 0 0 1 4 9 3 3 0 0 1-3 2z',
  arrow: 'M5 19 19 5M10 5h9v9',
  highlight: 'M4 20h16M7 15l9-10 4 4-9 7H7z',
  pen: 'M3 17c4-12 7-12 8-5s4 6 10-6',
  shape: 'M4 5h16v14H4z',
  stamp: 'M9 13V9a3 3 0 1 1 6 0v4M5 13h14v4H5zM5 21h14',
  length: 'M3 12h18M3 7v10M21 7v10',
  area: 'M4 6l14-2 2 14-12 2zM4 6l4 14',
  count: 'M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z',
  turn: 'M20 12a8 8 0 1 1-3-6M20 3v5h-5',
  remove: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  extract: 'M5 3h9v18H5zM14 12h7M18 9l3 3-3 3',
  merge: 'M4 4h7v16H4zM13 4h7v16h-7z',
  compare: 'M4 5h9v12H4zM11 8h9v12h-9z',
  save: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  open: 'M10 5H5v14h14v-5M13 5h6v6M19 5l-8 8',
  set: 'M4 8h12v12H4zM8 4h12v12',
  add: 'M12 5v14M5 12h14',
  box: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  clock: 'M12 7v5l4 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  done: 'M4 12l6 6L20 6',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 11H9',
  settings: 'M4 7h10M18 7h2M14 4v6M4 17h2M10 17h10M10 14v6',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15 15l6 6',
  folder: 'M3 6h7l2 3h9v11H3z',
  hand: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
} as const;
export type Icon = keyof typeof ICONS;

export const icon = (name: Icon) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

export const $ = <T extends HTMLElement = HTMLElement>(selector: string, inside: ParentNode = document) =>
  inside.querySelector<T>(selector);
export const $$ = <T extends HTMLElement = HTMLElement>(selector: string, inside: ParentNode = document) =>
  [...inside.querySelectorAll<T>(selector)];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Everything that comes from a file, a folder or a person goes through here. */
export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

export const button = (action: string, name: Icon, label: string, style = '') =>
  `<button type="button" class="${style}" data-do="${esc(action)}">${icon(name)}<span>${esc(label)}</span></button>`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function when(ms: number): string {
  if (!ms) return '';
  const date = new Date(ms);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(date)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year })}, ${time}`;
}

export function ago(ms: number): string {
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${plural(hours, 'hour')} ago` : `${plural(Math.floor(hours / 24), 'day')} ago`;
}

export function weight(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export const extension = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toUpperCase() : 'FILE');
export const baseName = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1);

let toastTimer = 0;
export function toast(text: string, bad = false) {
  const box = $('#toast')!;
  box.textContent = text;
  box.classList.toggle('bad', bad);
  // Opened again each time so that it stays above any dialog.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { box.textContent = ''; box.hidePopover(); }, bad ? 9000 : 4500);
}
export const fail = (error: unknown) => toast(error instanceof Error ? error.message : String(error), true);

/** Opens the shared dialog. `submit` keeps it open when it throws. */
export function ask(html: string, submit?: (data: FormData, form: HTMLFormElement) => Promise<void> | void) {
  const dialog = $<HTMLDialogElement>('#dialog')!;
  dialog.innerHTML = `<form method="dialog">${html}</form>`;
  const form = $<HTMLFormElement>('form', dialog)!;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const main = $<HTMLButtonElement>('button[type=submit]', form);
    if (main) main.disabled = true;
    try {
      await submit?.(new FormData(form), form);
      dialog.close();
    } catch (error) {
      const place = $('.problem', form);
      if (place) place.textContent = error instanceof Error ? error.message : String(error);
      else fail(error);
    } finally {
      if (main) main.disabled = false;
    }
  };
  if (!dialog.open) dialog.showModal();
}
export const closeDialog = () => $<HTMLDialogElement>('#dialog')!.close();
export const actions = (label: string) =>
  `<p class="problem" role="alert"></p><div class="row end"><button type="button" data-do="close-dialog">Cancel</button><button type="submit" class="main">${esc(label)}</button></div>`;
export const field = (name: string, label: string, value = '', more = '') =>
  `<label>${esc(label)}<input name="${name}" id="f-${name}" value="${esc(value)}" autocomplete="off" ${more}></label>`;
export const area = (name: string, label: string, value = '', more = '') =>
  `<label>${esc(label)}<textarea name="${name}" id="f-${name}" rows="3" ${more}>${esc(value)}</textarea></label>`;
