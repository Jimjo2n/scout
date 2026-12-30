// PDFium runs here, away from the window: a PDF that breaks the engine only ends this
// worker. Built on EmbedPDF's engine, plus direct calls for rendering, page order,
// rotation and incremental saving.
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { PdfiumNative } from '@embedpdf/engines/pdfium';
import type { PdfAnnotationObject, PdfDocumentObject, Task } from '@embedpdf/models';
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { compareImages } from './compare';
import type { Mark } from './marks';
import { toAnnotations } from './marks';

export interface PageSize {
  width: number;
  height: number;
}
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Comment {
  id: string;
  type: number;
  page: number;
  author: string;
  text: string;
  subject: string;
  at: number;
  replyTo: string;
  state: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
/** One page of the result: where it comes from and how many quarter turns were added. */
export interface PagePlan {
  /** 0 is the open PDF; 1 and up are the merged ones, in order. */
  source: number;
  page: number;
  turns: number;
}
export interface Plan {
  marks: Mark[];
  pages: PagePlan[] | null;
  merged: ArrayBuffer[];
  password: string;
  author: string;
}

const ANNOTATIONS = 1;
const RGBA = 0x10;
const INCREMENTAL = 1;
const FULL = 2;

let engine: Promise<{ pdfium: WrappedPdfiumModule; native: PdfiumNative }> | undefined;
const documents = new Map<number, PdfDocumentObject>();
let next = 1;

const wait = <T, E>(task: Task<T, E>) => new Promise<T>((done, fail) => task.wait(done, fail));

function start() {
  engine ??= (async () => {
    const pdfium = await init({ locateFile: () => wasmUrl });
    pdfium.PDFiumExt_Init();
    return { pdfium, native: new PdfiumNative(pdfium, { fontFallback: null }) };
  })();
  return engine;
}

/** Parts of the compiled module that its types leave out. */
interface Runtime {
  HEAPU8: Uint8Array;
  wasmExports: { malloc(size: number): number; free(at: number): void };
  setValue(at: number, value: number, type: string): void;
  addFunction(f: (self: number, data: number, size: number) => number, signature: string): number;
  removeFunction(at: number): void;
}
const runtime = (pdfium: WrappedPdfiumModule) => pdfium.pdfium as unknown as Runtime;

/** The engine keeps the native pointer in a private cache. */
function pointer(native: PdfiumNative, doc: PdfDocumentObject): number {
  const cache = (native as unknown as { cache: { getContext(id: string): { docPtr: number } | undefined } }).cache;
  const context = cache.getContext(doc.id);
  if (!context) throw new Error('The PDF is not open.');
  return context.docPtr;
}

async function load(bytes: ArrayBuffer, password: string): Promise<PdfDocumentObject> {
  const { native } = await start();
  try {
    return await wait(native.openDocumentBuffer({ id: `d${next++}`, content: bytes }, { password }));
  } catch (error) {
    // 4 is FPDF_ERR_PASSWORD. The rest means the structure cannot be read.
    const code = (error as { reason?: { code?: number } }).reason?.code;
    throw new Error(code === 4 ? 'password' : 'damaged');
  }
}

function draw(pdfium: WrappedPdfiumModule, doc: number, page: number, scale: number, area: Area | null, annotations: boolean): Picture {
  const pagePtr = pdfium.FPDF_LoadPage(doc, page);
  if (!pagePtr) throw new Error('damaged');
  try {
    const fullWidth = Math.round(pdfium.FPDF_GetPageWidthF(pagePtr) * scale);
    const fullHeight = Math.round(pdfium.FPDF_GetPageHeightF(pagePtr) * scale);
    const x = area ? Math.floor(area.x * scale) : 0;
    const y = area ? Math.floor(area.y * scale) : 0;
    const width = Math.max(1, area ? Math.ceil(area.width * scale) : fullWidth);
    const height = Math.max(1, area ? Math.ceil(area.height * scale) : fullHeight);
    const bitmap = pdfium.FPDFBitmap_Create(width, height, 0);
    if (!bitmap) throw new Error('There is not enough memory to draw this page.');
    pdfium.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
    pdfium.FPDF_RenderPageBitmap(bitmap, pagePtr, -x, -y, fullWidth, fullHeight, 0, RGBA | (annotations ? ANNOTATIONS : 0));
    const buffer = pdfium.FPDFBitmap_GetBuffer(bitmap);
    const stride = pdfium.FPDFBitmap_GetStride(bitmap);
    const heap = runtime(pdfium).HEAPU8;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
      data.set(heap.subarray(buffer + row * stride, buffer + row * stride + width * 4), row * width * 4);
    }
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    pdfium.FPDFBitmap_Destroy(bitmap);
    return { width, height, data };
  } finally {
    pdfium.FPDF_ClosePage(pagePtr);
  }
}

function write(pdfium: WrappedPdfiumModule, doc: number, flags: number): Uint8Array<ArrayBuffer> {
  const module = runtime(pdfium);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const callback = module.addFunction((_self, data, length) => {
    chunks.push(module.HEAPU8.slice(data, data + length));
    size += length;
    return 1;
  }, 'iiii');
  const writer = module.wasmExports.malloc(8);
  try {
    module.setValue(writer, 1, 'i32');
    module.setValue(writer + 4, callback, 'i32');
    if (!pdfium.FPDF_SaveAsCopy(doc, writer, flags)) throw new Error('The PDF could not be written.');
  } finally {
    module.wasmExports.free(writer);
    module.removeFunction(callback);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function numbers<T>(pdfium: WrappedPdfiumModule, list: number[], use: (at: number) => T): T {
  const module = runtime(pdfium);
  const at = module.wasmExports.malloc(list.length * 4);
  list.forEach((n, i) => module.setValue(at + i * 4, n, 'i32'));
  try {
    return use(at);
  } finally {
    module.wasmExports.free(at);
  }
}

const calls = {
  async open(bytes: ArrayBuffer, password = '') {
    const doc = await load(bytes, password);
    const id = next++;
    documents.set(id, doc);
    return { id, pages: doc.pages.map((p): PageSize => ({ width: p.size.width, height: p.size.height })) };
  },

  async close(id: number) {
    const doc = documents.get(id);
    if (!doc) return;
    documents.delete(id);
    const { native } = await start();
    await wait(native.closeDocument(doc));
  },

  async render(id: number, page: number, scale: number, area: Area | null = null, annotations = true) {
    const { pdfium, native } = await start();
    return draw(pdfium, pointer(native, find(id)), page, scale, area, annotations);
  },

  async comments(id: number) {
    const { native } = await start();
    const doc = find(id);
    const out: Comment[] = [];
    for (const page of doc.pages) {
      for (const a of await wait(native.getPageAnnotations(doc, page))) {
        const extra = a as PdfAnnotationObject & { state?: string };
        // Links and form fields are part of the page, not comments.
        if (a.type === 2 || a.type === 16 || a.type === 20) continue;
        out.push({
          id: a.id,
          type: a.type,
          page: page.index,
          author: a.author ?? '',
          text: a.contents ?? '',
          subject: a.subject ?? '',
          at: (a.modified ?? a.created)?.getTime() ?? 0,
          replyTo: a.inReplyToId ?? '',
          state: extra.state ?? '',
          x: a.rect.origin.x,
          y: a.rect.origin.y,
          width: a.rect.size.width,
          height: a.rect.size.height,
        });
      }
    }
    return out;
  },

  async compare(before: number, beforePage: number, after: number, afterPage: number, longest: number) {
    const { pdfium, native } = await start();
    const size = find(after).pages[afterPage].size;
    const scale = longest / Math.max(size.width, size.height);
    return compareImages(
      draw(pdfium, pointer(native, find(before)), beforePage, scale, null, false),
      draw(pdfium, pointer(native, find(after)), afterPage, scale, null, false),
      scale,
    );
  },

  /**
   * Applies the changes to a fresh copy of the original bytes. Marks and rotation are
   * added at the end of the file, so whatever Bluebeam or Acrobat left stays untouched.
   */
  async build(bytes: ArrayBuffer, plan: Plan) {
    const { pdfium, native } = await start();
    const doc = await load(bytes, plan.password);
    const merged: PdfDocumentObject[] = [];
    try {
      for (const mark of plan.marks) {
        const page = doc.pages[mark.page];
        for (const annotation of toAnnotations(mark, plan.author)) {
          await wait(native.createPageAnnotation(doc, page, annotation));
        }
      }
      const at = pointer(native, doc);
      let flags = INCREMENTAL;
      if (plan.pages) {
        const name = (p: { source: number; page: number }) => `${p.source}:${p.page}`;
        const wanted = plan.pages.map(name);
        let current = doc.pages.map((p) => name({ source: 0, page: p.index }));
        for (let i = current.length - 1; i >= 0; i--) {
          if (wanted.includes(current[i])) continue;
          pdfium.FPDFPage_Delete(at, i);
          current.splice(i, 1);
          flags = FULL; // a removed page must not stay hidden inside the file
        }
        for (const [index, content] of plan.merged.entries()) {
          const pages = plan.pages.filter((p) => p.source === index + 1).map((p) => p.page);
          if (!pages.length) continue;
          const other = await load(content, '');
          merged.push(other);
          const ok = numbers(pdfium, pages, (list) =>
            pdfium.FPDF_ImportPagesByIndex(at, pointer(native, other), list, pages.length, current.length),
          );
          if (!ok) throw new Error('The other PDF could not be added.');
          current = current.concat(pages.map((page) => name({ source: index + 1, page })));
        }
        wanted.forEach((page, to) => {
          const from = current.indexOf(page);
          if (from === to) return;
          if (!numbers(pdfium, [from], (list) => pdfium.FPDF_MovePages(at, list, 1, to))) {
            throw new Error('The pages could not be moved.');
          }
          current.splice(to, 0, ...current.splice(from, 1));
        });
        plan.pages.forEach((page, i) => {
          if (page.turns % 4 === 0) return;
          const pagePtr = pdfium.FPDF_LoadPage(at, i);
          pdfium.FPDFPage_SetRotation(pagePtr, (pdfium.FPDFPage_GetRotation(pagePtr) + page.turns) % 4);
          pdfium.FPDF_ClosePage(pagePtr);
        });
      }
      const out = write(pdfium, at, flags);
      // Read the result before anyone replaces a file with it.
      const check = await load(out.slice().buffer, plan.password);
      const pages = check.pages.length;
      await wait(native.closeDocument(check));
      if (pages !== (plan.pages?.length ?? doc.pages.length)) throw new Error('The new PDF did not pass its check.');
      return out;
    } finally {
      for (const other of merged) await wait(native.closeDocument(other));
      await wait(native.closeDocument(doc));
    }
  },
};

function find(id: number): PdfDocumentObject {
  const doc = documents.get(id);
  if (!doc) throw new Error('The PDF is not open.');
  return doc;
}

export type Calls = typeof calls;

function buffers(value: unknown, out: ArrayBuffer[] = []): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) out.push(value.buffer as ArrayBuffer);
  else if (value && typeof value === 'object') for (const inner of Object.values(value)) buffers(inner, out);
  return out;
}

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (event: MessageEvent<{ id: number; name: keyof Calls; args: unknown[] }>) => {
  const { id, name, args } = event.data;
  // PDFium does one thing at a time.
  queue = queue.then(async () => {
    try {
      const result = await (calls[name] as (...a: unknown[]) => Promise<unknown>)(...args);
      self.postMessage({ id, result }, { transfer: buffers(result) });
    } catch (error) {
      const broken = error instanceof WebAssembly.RuntimeError;
      self.postMessage({ id, broken, error: error instanceof Error ? error.message : JSON.stringify(error) });
    }
  });
};
