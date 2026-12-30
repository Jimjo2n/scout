import { esc, toast } from './ui';
import { members, nameOf, type Project, type Group, type Item } from './tracking';

// Store mentions separately from visible names so renames do not break links.
export function notebook(
  dialog: HTMLDialogElement,
  p: Project,
  g: Group | undefined,
  save: () => Promise<void>,
  visit: (g: Group, f?: Item) => void,
) {
  const owner = g ?? p;
  const refs = p.sets.flatMap((s) => {
    s.id ??= crypto.randomUUID();
    return [
      { key: s.id, label: s.name, group: s, file: undefined as Item | undefined },
      ...members(p, s).map((f) => {
        f.id ??= crypto.randomUUID();
        return { key: s.id + '/' + f.id, label: s.name + ' / ' + nameOf(f.path), group: s, file: f };
      }),
    ];
  });
  const lookup = new Map(refs.map((r) => [r.key, r]));
  const links = new Map<string, string>();
  let serial = 0;
  function tag(key: string) {
    const text = '@[' + ++serial + ' · ' + (lookup.get(key)?.label ?? 'Unavailable reference') + ']';
    links.set(text, key);
    return text;
  }
  const initial = (owner.notes ?? '').replace(/@\{([a-f0-9/-]+)\}/g, (_, key) => tag(key));
  dialog.className = 'book';
  dialog.innerHTML = `<div class="heading"><small>${esc(p.name)} / ${g ? 'SET' : 'PROJECT'} NOTES</small><button id="done">Done</button></div>
 <h2>${esc(owner.name)}</h2><div class="bookbar"><button>Heading</button><button>Bullet</button><button>To-do</button><button>@ Mention</button><small></small></div>
 <textarea aria-label="Notes" placeholder="Write notes, or type @ to link a set or file."></textarea><div id="mentions"></div><div id="sheetnotes"></div>`;
  const editor = dialog.querySelector('textarea')!,
    preview = dialog.querySelector<HTMLElement>('#sheetnotes')!,
    menu = dialog.querySelector<HTMLElement>('#mentions')!,
    status = dialog.querySelector<HTMLElement>('.bookbar small')!;
  editor.value = initial;
  function draw() {
    const lines = editor.value.split('\n');
    preview.replaceChildren();
    lines.forEach((line, i) => {
      const task = /^- \[[ x]\] /.test(line);
      const el = document.createElement(line.startsWith('# ') ? 'h3' : 'p');
      if (task) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = line[3] === 'x';
        box.onchange = () => {
          lines[i] = '- [' + (box.checked ? 'x' : ' ') + '] ' + line.slice(6);
          editor.value = lines.join('\n');
          update();
        };
        el.append(box);
        line = line.slice(6);
      }
      line = line.replace(/^# /, '').replace(/^- /, '• ');
      let at = 0;
      while (at < line.length) {
        const next = [...links.keys()]
          .map((t) => ({ t, pos: line.indexOf(t, at) }))
          .filter((x) => x.pos >= 0)
          .sort((a, b) => a.pos - b.pos)[0];
        if (!next) {
          el.append(line.slice(at));
          break;
        }
        el.append(line.slice(at, next.pos));
        const r = lookup.get(links.get(next.t)!);
        const b = document.createElement('button');
        b.textContent = '@' + (r?.label ?? 'Unavailable reference');
        b.disabled = !r;
        if (r)
          b.onclick = async () => {
            await save();
            dialog.close();
            visit(r.group, r.file);
          };
        el.append(b);
        at = next.pos + next.t.length;
      }
      preview.append(el);
    });
  }
  function insert(text: string, start = editor.selectionStart) {
    editor.setRangeText(text, start, editor.selectionEnd, 'end');
    editor.focus();
    update();
  }
  function update() {
    let text = editor.value;
    links.forEach((key, label) => {
      text = text.replaceAll(label, '@{' + key + '}');
    });
    owner.notes = text;
    status.textContent = 'Saving…';
    void save()
      .then(() => {
        if (owner.notes === text) status.textContent = 'Saved locally';
      })
      .catch((e) => {
        status.textContent = 'Not saved';
        toast(String(e), true);
      });
    draw();
    menu.replaceChildren();
    const match = editor.value.slice(0, editor.selectionStart).match(/@([^@\n\[]*)$/);
    if (!match) return;
    const start = editor.selectionStart - match[0].length;
    for (const r of refs
      .filter((r) => (r.label + ' ' + (r.file?.path ?? '')).toLowerCase().includes(match[1].toLowerCase()))
      .slice(0, 40)) {
      const b = document.createElement('button');
      b.textContent = r.label + (r.file ? ' · ' + r.file.path : '');
      b.onclick = () => insert(tag(r.key) + ' ', start);
      menu.append(b);
    }
    if (!menu.childElementCount) menu.textContent = 'No matching sets or files';
  }
  editor.oninput = update;
  dialog
    .querySelectorAll<HTMLButtonElement>('.bookbar button')
    .forEach(
      (b, i) =>
        (b.onclick = () =>
          insert(
            (i < 3 && editor.selectionStart && !editor.value.slice(0, editor.selectionStart).endsWith('\n')
              ? '\n'
              : '') + ['# ', '- ', '- [ ] ', '@'][i],
          )),
    );
  dialog.querySelector<HTMLButtonElement>('#done')!.onclick = () =>
    save()
      .then(() => dialog.close())
      .catch((e) => toast(String(e), true));
  draw();
  editor.focus();
}
