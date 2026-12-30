import { invoke } from '@tauri-apps/api/core';
import { esc } from './ui';
import { nameOf, type Item } from './tracking';
import CadWorker from './drawing.worker?worker';
import { compareImages } from './compare';
import { paint } from './pdf';

export async function drawing(dlg: HTMLDialogElement, f: Item, version?: number) {
  const comparing = version !== undefined;
  dlg.className = 'wide';
  dlg.innerHTML = `<div class="heading"><h2>${esc(nameOf(f.path))}</h2><button data-act="close">Close</button></div>
 <div class="cadbar"><select aria-label="Layout" disabled></select><button id="fit">Fit</button><span>2D preview · LibreDWG · Some entities and viewports may be omitted</span></div>
 <p id="cadstatus">Reading drawing…</p><div id="cadview"></div>`;
  const select = dlg.querySelector('select')!,
    stage = dlg.querySelector<HTMLElement>('#cadview')!,
    status = dlg.querySelector<HTMLElement>('#cadstatus')!;
  const paths = comparing ? [f.versions[version].copy, f.path] : [f.path];
  const jobs = paths.map(() => new CadWorker());
  dlg.addEventListener('close', () => jobs.forEach((w) => w.terminate()), { once: true });
  function call(w: Worker, data: { bytes?: ArrayBuffer; index?: number }) {
    return new Promise<{ names: string[]; svg: string }>((resolve, reject) => {
      w.onerror = (e) => reject(Error(e.message));
      w.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data));
      w.postMessage(data, data.bytes ? [data.bytes] : []);
    });
  }
  let scale = 1,
    x = 0,
    y = 0;
  function position() {
    stage
      .querySelectorAll('canvas')
      .forEach((c) => (c.style.transform = `translate(${x}px,${y}px) scale(${scale})`));
  }
  function reset() {
    scale = 1;
    x = y = 0;
    position();
  }
  dlg.querySelector<HTMLButtonElement>('#fit')!.onclick = reset;
  stage.onwheel = (e) => {
    e.preventDefault();
    scale = Math.min(15, Math.max(0.4, scale * Math.exp(-e.deltaY * 0.002)));
    position();
  };
  stage.onpointerdown = (e) => stage.setPointerCapture(e.pointerId);
  stage.onpointermove = (e) => {
    if (stage.hasPointerCapture(e.pointerId)) {
      x += e.movementX;
      y += e.movementY;
      position();
    }
  };
  try {
    const tabs = await Promise.all(
      paths.map(async (path, i) => {
        const bytes = await invoke<ArrayBuffer>('document_bytes', { path });
        return (await call(jobs[i], { bytes })).names;
      }),
    );
    for (const name of new Set(tabs.flat())) select.add(new Option(name, name));
    async function show() {
      stage.replaceChildren();
      select.disabled = true;
      status.textContent = 'Rendering…';
      try {
        const svgs = await Promise.all(
          jobs.map(async (w, i) => {
            const index = tabs[i].indexOf(select.value);
            if (index < 0) throw Error('Layout not present in both versions.');
            return (await call(w, { index })).svg;
          }),
        );
        const bounds = svgs.map(
          (s) =>
            s
              .match(/viewBox="([^"]+)"/)?.[1]
              .split(/\s+/)
              .map(Number) ?? [0, 0, 0, 0],
        );
        const left = Math.min(...bounds.map((b) => b[0])),
          top = Math.min(...bounds.map((b) => b[1]));
        const width = Math.max(...bounds.map((b) => b[0] + b[2])) - left,
          height = Math.max(...bounds.map((b) => b[1] + b[3])) - top;
        if (!(width > 0 || height > 0)) throw Error('No supported geometry in this layout.');
        const k = 2600 / Math.max(width, height),
          w = Math.ceil(width * k) + 40,
          h = Math.ceil(height * k) + 40;
        const images = await Promise.all(
          svgs.map(async (svg) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d')!;
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, w, h);
            // Keep all DWG-derived markup inside a non-interactive image.
            const source = svg
              .replace(/viewBox="[^"]*"/, `viewBox="${left - 20 / k} ${top - 20 / k} ${w / k} ${h / k}"`)
              .replace('width="100%" height="100%"', `width="${w}" height="${h}"`)
              .replaceAll('#ffffff', '#202030')
              .replaceAll('#FFFFFF', '#202030')
              .replaceAll('stroke-width="0.1%"', 'stroke-width="0.045%"');
            const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
            const img = new Image();
            try {
              img.src = url;
              await img.decode();
              ctx.drawImage(img, 0, 0, w, h);
            } finally {
              URL.revokeObjectURL(url);
            }
            return c;
          }),
        );
        if (comparing) {
          const pics = images.map((c) => c.getContext('2d')!.getImageData(0, 0, w, h));
          const diff = compareImages(pics[0], pics[1], k);
          paint(images[0], diff.before);
          paint(images[1], diff.after);
        }
        stage.replaceChildren(...images);
        reset();
        status.textContent = comparing
          ? 'Saved version · removals in red　 /　 Current · additions in blue'
          : 'Scroll to zoom · Drag to pan';
      } catch (e) {
        status.textContent = String(e);
      } finally {
        select.disabled = false;
      }
    }
    select.onchange = show;
    await show();
  } catch (e) {
    status.textContent = String(e);
  }
}
