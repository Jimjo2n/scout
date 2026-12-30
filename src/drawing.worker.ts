import create from '../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js';
import { LibreDwg, Dwg_File_Type, type DwgDatabase, type DwgViewportEntity } from '@mlightcad/libredwg-web';
import wasm from '../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm?url';

// Decode off the UI thread and retain the database only while this drawing is open.
async function decode(bytes: ArrayBuffer) {
  const lib = LibreDwg.createByWasmInstance(
    await create({ locateFile: () => new URL(wasm, self.location.href).href }),
  );
  const ptr = lib.dwg_read_data(bytes, Dwg_File_Type.DWG);
  if (!ptr) throw Error('LibreDWG could not read this drawing.');
  let db: DwgDatabase;
  try {
    db = lib.convert(ptr);
  } finally {
    lib.dwg_free(ptr);
  }
  const blocks = db.tables.BLOCK_RECORD.entries;
  const model = blocks.find((b) => /^\*model_space$/i.test(b.name));
  if (!model) throw Error('No model space found.');
  const layouts = db.objects.LAYOUT.slice().sort((a, b) => a.tabOrder - b.tabOrder);
  const papers = layouts.flatMap((l) => {
    const block = blocks.find((b) => b.handle === l.paperSpaceTableId || b.layout === l.handle);
    return block && block !== model ? [{ l, block }] : [];
  });
  const normal = blocks.filter((b) => !/^\*(model|paper)_space/i.test(b.name));
  const svg = (block: typeof model) =>
    lib.dwg_to_svg({
      ...db,
      tables: {
        ...db.tables,
        BLOCK_RECORD: { ...db.tables.BLOCK_RECORD, entries: [...normal, { ...block, name: model.name }] },
      },
    });
  let base = '';
  function layout(index: number) {
    if (!base) base = svg(model!);
    if (!index) return base;
    const { l, block } = papers[index - 1];
    let paper = svg(block);
    const ports = block.entities
      .filter((e): e is DwgViewportEntity => e.type === 'VIEWPORT')
      .filter(
        (e) =>
          e.viewportId !== 1 && e.viewHeight > 0 && e.width > 0 && e.height > 0 && !(e.statusBitFlags & 131072),
      );
    const [x, y, w, h] = [l.minLimit.x, l.minLimit.y, l.maxLimit.x - l.minLimit.x, l.maxLimit.y - l.minLimit.y];
    if (w > 0 && h > 0) paper = paper.replace(/viewBox="[^"]*"/, `viewBox="${x} ${-y - h} ${w} ${h}"`);
    const body = base.slice(base.indexOf('</defs>') + 7, base.lastIndexOf('</svg>'));
    const windows = ports
      .map((v, i) => {
        const k = v.height / v.viewHeight,
          c = v.viewportCenter,
          t = v.targetPoint,
          d = v.displayCenter;
        const angle = ((v.viewTwistAngle || 0) * 180) / Math.PI;
        return `<clipPath id="vp${i}"><rect x="${c.x - v.width / 2}" y="${-c.y - v.height / 2}" width="${v.width}" height="${v.height}"/></clipPath><g clip-path="url(#vp${i})"><g transform="translate(${c.x} ${-c.y}) scale(${k}) translate(${-d.x} ${d.y}) rotate(${-angle}) translate(${-t.x} ${t.y})">${body}</g></g>`;
      })
      .join('');
    return paper.replace('</defs>', () => '</defs>' + windows);
  }
  return { names: ['Model', ...papers.map((p) => p.l.layoutName)], layout };
}
let open: Awaited<ReturnType<typeof decode>>;
self.onmessage = async ({ data }) => {
  try {
    if (data.bytes) {
      open = await decode(data.bytes);
      postMessage({ names: open.names });
    } else postMessage({ svg: open.layout(data.index) });
  } catch (e) {
    postMessage({ error: String(e) });
  }
};
