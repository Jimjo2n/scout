// Runs the real PDF worker, engine included, outside the browser.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { build } from 'esbuild';

const wasm = createRequire(import.meta.url).resolve('@embedpdf/pdfium/pdfium.wasm');
const bundle = await build({
  entryPoints: ['src/pdf.worker.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [{
    name: 'wasm-url',
    setup(b) {
      b.onResolve({ filter: /\.wasm\?url$/ }, () => ({ path: wasm, namespace: 'url' }));
      b.onLoad({ filter: /.*/, namespace: 'url' }, () => ({ contents: `export default ${JSON.stringify(wasm)}` }));
    },
  }],
});
const waiting = new Map();
globalThis.self = {
  postMessage({ id, result, error }) {
    const [done, fail] = waiting.get(id);
    error === undefined ? done(result) : fail(new Error(error));
  },
};
const file = new URL('./.worker.mjs', import.meta.url);
writeFileSync(file, bundle.outputFiles[0].text);
await import(file.href);
let last = 0;
const call = (name, ...args) =>
  new Promise((done, fail) => {
    waiting.set(++last, [done, fail]);
    self.onmessage({ data: { id: last, name, args } });
  });

/** A small PDF, with the private keys that Bluebeam adds to its marks. */
function pdf({ pages = 1, lines = '100 100 m 400 100 l S', rotate = 0 } = {}) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', ''];
  const kids = [];
  for (let i = 0; i < pages; i++) {
    const content = `2 w ${lines} ${20 + i * 30} 600 m ${40 + i * 30} 600 l S`;
    objects.push(`<</Length ${content.length}>>stream\n${content}\nendstream`);
    const stream = objects.length;
    let annots = '';
    if (i === 0) {
      objects.push('<</Type/Annot/Subtype/Polygon/Rect[100 200 300 400]/Vertices[110 210 290 210 290 390 110 390]/C[1 0 0]/BE<</S/C/I 1>>/NM(cloud1)/T(Reviewer)/Contents(Check the panel)/BSIColumnData[(Electrical)(B-2)]/Subj(Cloud)>>');
      objects.push('<</Type/Annot/Subtype/Line/Rect[400 100 600 120]/L[400 110 600 110]/IT/LineDimension/Measure<</Type/Measure/Subtype/RL/R(1 in = 4 ft)>>/BBMeasure<</X 1>>/NM(length1)/Contents(12 ft)>>');
      annots = `/Annots[${objects.length - 1} 0 R ${objects.length} 0 R]`;
    }
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 792 612]/Rotate ${rotate}/Contents ${stream} 0 R${annots}>>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<</Type/Pages/Kids[${kids.join(' ')}]/Count ${pages}>>`;
  let out = '%PDF-1.7\n';
  const at = objects.map((o, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
const copy = (bytes) => bytes.slice().buffer;
const mark = (tool, more = {}) => ({
  id: crypto.randomUUID(), tool, page: 0, x: 300, y: 300, x2: 420, y2: 380, points: [], text: tool, at: Date.now(), size: 1, ...more,
});
const plan = (more) => ({ marks: [], pages: null, merged: [], password: '', author: 'Ana', ...more });

test('reads the comments of other programs', async () => {
  const { id, pages } = await call('open', copy(pdf()));
  assert.deepEqual(pages, [{ width: 792, height: 612 }]);
  const comments = await call('comments', id);
  assert.deepEqual(comments.map((c) => [c.author, c.text]), [['Reviewer', 'Check the panel'], ['', '12 ft']]);
  await call('close', id);
});

test('adds every kind of mark without touching what was there', async () => {
  const original = pdf();
  const tools = ['note', 'text', 'cloud', 'arrow', 'line', 'ellipse', 'strike', 'underline', 'shape', 'highlight', 'pen', 'stamp', 'length', 'area', 'count'];
  const marks = tools.map((t) => mark(t, { points: [[300, 300], [320, 340], [350, 310]] }));
  marks.push(mark('reply', { replyTo: 'cloud1', state: 'Completed', text: 'Done' }));
  const out = await call('build', copy(original), plan({ marks }));
  assert.ok(Buffer.from(out.subarray(0, original.length)).equals(Buffer.from(original)), 'the original bytes come first');
  const { id } = await call('open', copy(out));
  const comments = await call('comments', id);
  assert.equal(comments.length, 2 + tools.length + 2 + 1); // length and area also write their value
  for (const m of marks) assert.equal(comments.find((c) => c.id === m.id)?.text, m.text, m.tool);
  const reply = comments.find((c) => c.replyTo);
  assert.deepEqual([reply.replyTo, reply.state, reply.author], ['cloud1', 'Completed', 'Ana']);
  if (process.env.SCOUT_KEEP) writeFileSync(process.env.SCOUT_KEEP, out);
});

test('a mark lands where it was drawn, also on a rotated page', async () => {
  for (const rotate of [0, 90, 180, 270]) {
    const out = await call('build', copy(pdf({ rotate })), plan({ marks: [mark('shape', { x: 300, y: 200, x2: 400, y2: 260 })] }));
    const { id } = await call('open', copy(out));
    const picture = await call('render', id, 0, 1);
    const at = (x, y) => picture.data.subarray((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 3);
    const red = (x, y) => [-1, 0, 1].some((d) => { const [r, g] = at(x + d, y + d); return r > 150 && g < 150; });
    assert.ok(red(300, 230) && red(400, 230) && red(350, 200) && red(350, 260), `rotation ${rotate}`);
    await call('close', id);
  }
});

test('reorders, turns, removes and merges pages', async () => {
  const bytes = pdf({ pages: 3 });
  const page = (source, n, turns = 0) => ({ source, page: n, turns });
  const turned = await call('build', copy(bytes), plan({ pages: [page(0, 0, 1), page(0, 1), page(0, 2)] }));
  let opened = await call('open', copy(turned));
  assert.deepEqual(opened.pages.map((p) => p.width), [612, 792, 792]);
  assert.ok(Buffer.from(turned.subarray(0, bytes.length)).equals(Buffer.from(bytes)));

  const other = pdf({ lines: '10 10 m 500 500 l S', rotate: 90 });
  const out = await call('build', copy(bytes), plan({ pages: [page(0, 2), page(1, 0), page(0, 0)], merged: [copy(other)] }));
  opened = await call('open', copy(out));
  assert.deepEqual(opened.pages.map((p) => p.width), [792, 612, 792]);
  // Each test page has a short line at the top whose place tells which page it was.
  const picture = await call('render', opened.id, 0, 1);
  const dark = (x) => picture.data[(12 * picture.width + x) * 4] < 128;
  assert.deepEqual([dark(30), dark(60), dark(90)], [false, false, true]);
  assert.equal((await call('comments', opened.id)).filter((c) => c.page === 2).length, 2);
});

test('finds what was added and what was removed', async () => {
  const before = await call('open', copy(pdf({ lines: '100 500 m 200 500 l S 500 300 m 600 300 l S' })));
  const after = await call('open', copy(pdf({ lines: '100 500 m 200 500 l S 300 100 m 400 100 l S' })));
  const result = await call('compare', before.id, 0, after.id, 0, 1600);
  assert.equal(result.zones.length, 2);
  const added = result.zones.find((z) => z.added > z.removed);
  const removed = result.zones.find((z) => z.removed > z.added);
  assert.ok(added.x < 300 && added.x + added.width > 400 && added.y < 512 && added.y + added.height > 512);
  assert.ok(removed.x < 500 && removed.y < 312 && removed.y + removed.height > 312);
  const same = await call('compare', after.id, 0, after.id, 0, 1600);
  assert.equal(same.zones.length, 0);
});

test('explains why a PDF does not open', async () => {
  await assert.rejects(call('open', copy(new TextEncoder().encode('not a pdf'))), /damaged/);
  assert.ok(readFileSync(wasm).length > 1e6);
});

