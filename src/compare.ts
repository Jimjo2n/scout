// Compares two drawings pixel by pixel, forgiving a shift of one pixel, which is what
// two exports of the same view usually differ by.
import type { Area, Picture } from './pdf.worker';

export interface Comparison {
  /** The earlier page, with what was removed in red. */
  before: Picture;
  /** The current page, with what was added in blue. */
  after: Picture;
  /** Places that changed, in page units, largest first. */
  zones: (Area & { removed: number; added: number })[];
  sameSize: boolean;
}

const RED = [207, 52, 23];
const BLUE = [58, 51, 192];
const CELL = 16;

/** Darkness from 0 to 255, over white where the page has no pixel. */
function darkness(picture: Picture, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < Math.min(height, picture.height); y++) {
    for (let x = 0; x < Math.min(width, picture.width); x++) {
      const i = (y * picture.width + x) * 4;
      const { data } = picture;
      out[y * width + x] = 255 - (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) / 256;
    }
  }
  return out;
}

/** Marks what is drawn in `one` and has nothing near it in `other`. */
function onlyIn(one: Uint8Array, other: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(one.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (one[i] < 70) continue;
      let near = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = y + dy;
        if (row < 0 || row >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const column = x + dx;
          if (column >= 0 && column < width) near = Math.max(near, other[row * width + column]);
        }
      }
      if (one[i] - near > 60) out[i] = 1;
    }
  }
  return out;
}

function tint(dark: Uint8Array, changed: Uint8Array, color: number[], width: number, height: number): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < dark.length; i++) {
    const at = i * 4;
    // What did not change stays visible but steps back.
    const gray = 255 - dark[i] * 0.45;
    data[at] = changed[i] ? color[0] : gray;
    data[at + 1] = changed[i] ? color[1] : gray;
    data[at + 2] = changed[i] ? color[2] : gray;
    data[at + 3] = 255;
  }
  return { width, height, data };
}

function findZones(removed: Uint8Array, added: Uint8Array, width: number, height: number, scale: number): Comparison['zones'] {
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const count = [new Uint32Array(columns * rows), new Uint32Array(columns * rows)];
  for (let i = 0; i < removed.length; i++) {
    if (!removed[i] && !added[i]) continue;
    const cell = Math.floor(Math.floor(i / width) / CELL) * columns + Math.floor((i % width) / CELL);
    count[0][cell] += removed[i];
    count[1][cell] += added[i];
  }
  const seen = new Uint8Array(columns * rows);
  const filled = (cell: number) => count[0][cell] + count[1][cell] > 2;
  const zones: Comparison['zones'] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !filled(start)) continue;
    let [left, top, right, bottom, minus, plus] = [columns, rows, 0, 0, 0, 0];
    const pending = [start];
    seen[start] = 1;
    while (pending.length) {
      const cell = pending.pop()!;
      const [x, y] = [cell % columns, Math.floor(cell / columns)];
      [left, top] = [Math.min(left, x), Math.min(top, y)];
      [right, bottom] = [Math.max(right, x), Math.max(bottom, y)];
      minus += count[0][cell];
      plus += count[1][cell];
      // Two cells of reach join the strokes of one symbol or one line of text.
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
          const near = ny * columns + nx;
          if (!seen[near] && filled(near)) {
            seen[near] = 1;
            pending.push(near);
          }
        }
      }
    }
    zones.push({
      x: (left * CELL) / scale,
      y: (top * CELL) / scale,
      width: ((right - left + 1) * CELL) / scale,
      height: ((bottom - top + 1) * CELL) / scale,
      removed: minus,
      added: plus,
    });
  }
  return zones.sort((a, b) => b.removed + b.added - (a.removed + a.added)).slice(0, 200);
}

export function compareImages(before: Picture, after: Picture, scale: number): Comparison {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const old = darkness(before, width, height);
  const now = darkness(after, width, height);
  const removed = onlyIn(old, now, width, height);
  const added = onlyIn(now, old, width, height);
  return {
    before: tint(old, removed, RED, width, height),
    after: tint(now, added, BLUE, width, height),
    zones: findZones(removed, added, width, height, scale),
    sameSize: Math.abs(before.width - after.width) < 3 && Math.abs(before.height - after.height) < 3,
  };
}
