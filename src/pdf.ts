// Talks to the PDF worker. If a PDF breaks the engine, the worker is thrown away and the
// next PDF starts with a clean one.
import type { Calls } from './pdf.worker';
import PdfWorker from './pdf.worker?worker';

type Reply = { id: number; result?: unknown; error?: string; broken?: boolean };
type Pending = { done: (value: never) => void; fail: (error: Error) => void };

export class Engine {
  private worker: Worker | null = null;
  private pending = new Map<number, Pending>();
  private last = 0;

  call<K extends keyof Calls>(name: K, args: Parameters<Calls[K]>, move: ArrayBuffer[] = []): Promise<Awaited<ReturnType<Calls[K]>>> {
    if (!this.worker) {
      this.worker = new PdfWorker();
      this.worker.onmessage = (event: MessageEvent<Reply>) => {
        const { id, result, error, broken } = event.data;
        const waiting = this.pending.get(id);
        this.pending.delete(id);
        if (error === undefined) waiting?.done(result as never);
        else waiting?.fail(new Error(error));
        if (broken) this.stop('damaged');
      };
      this.worker.onerror = () => this.stop('damaged');
    }
    const id = ++this.last;
    return new Promise((done, fail) => {
      this.pending.set(id, { done, fail });
      this.worker!.postMessage({ id, name, args }, move);
    });
  }

  stop(reason = 'closed') {
    this.worker?.terminate();
    this.worker = null;
    for (const { fail } of this.pending.values()) fail(new Error(reason));
    this.pending.clear();
  }
}

export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text === 'password') return 'This PDF asks for a password.';
  if (text === 'damaged') return 'This PDF is damaged and Scout cannot show it. Your PDF program may still open it.';
  return text;
}

export function paint(canvas: HTMLCanvasElement, picture: { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }) {
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext('2d')!.putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);
}
