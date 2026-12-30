// The marks a person draws: how they look on screen and how they are written in the PDF.
// Only standard annotations are used, so Bluebeam and Acrobat can read and edit them.
import type { PdfAnnotationObject } from '@embedpdf/models';

export type Tool =
  | 'line' | 'ellipse' | 'strike' | 'underline' | 'symbol' | 'note' | 'text' | 'cloud' | 'arrow' | 'shape' | 'highlight' | 'pen' | 'stamp'
  | 'length' | 'area' | 'count' | 'reply';

export interface Mark {
  id: string;
  tool: Tool;
  page: number;
  /** Start and end, in page units from the top left. */
  x: number;
  y: number;
  x2: number;
  y2: number;
  points: [number, number][];
  text: string;
  at: number;
  replyTo?: string;
  state?: 'Completed';
  /** Size of the mark relative to a letter page, so it reads the same on a large sheet. */
  size: number;
}

const INK = '#16143A';
const RED = '#CF3417';
const BLUE = '#3A33C0';
const YELLOW = '#FBE37B';

const TYPE = { text: 1, freeText: 3, line: 4, square: 5, circle: 6, highlight: 9, ink: 15 };
const SOLID = 1;
const CLOSED_ARROW = 5;
const BUTT = 6;
const NONE = 0;
const HELVETICA_BOLD = 5;
const MULTIPLY = 1;

export const isLine = (t: Tool) => t === 'arrow' || t === 'length';
export const isPoint = (t: Tool) => t === 'note' || t === 'text' || t === 'stamp' || t === 'count';

function box(m: Mark) {
  return {
    x: Math.min(m.x, m.x2),
    y: Math.min(m.y, m.y2),
    width: Math.abs(m.x2 - m.x),
    height: Math.abs(m.y2 - m.y),
  };
}

function label(m: Mark, text: string) {
  const height = 12 * m.size;
  const width = Math.max(text.length * height * 0.72, height * 2) + height;
  return { width, height: height * 1.5, font: height };
}

/** Where the value of a measurement is written. */
function valueAt(m: Mark) {
  const { width, height } = label(m, m.text);
  const middle = { x: (m.x + m.x2) / 2, y: (m.y + m.y2) / 2 };
  return m.tool === 'length'
    ? { x: middle.x - width / 2, y: middle.y - height - 3 * m.size }
    : { x: middle.x - width / 2, y: middle.y - height / 2 };
}

export function toAnnotations(m: Mark, author: string): PdfAnnotationObject[] {
  const at = new Date(m.at);
  const base = { pageIndex: m.page, author, created: at, modified: at, flags: ['print'], opacity: 1 };
  const stroke = { strokeWidth: 1.6 * m.size, strokeStyle: SOLID, color: 'transparent' };
  const rect = (r: { x: number; y: number; width: number; height: number }) => ({
    origin: { x: r.x, y: r.y },
    size: { width: r.width, height: r.height },
  });
  const b = box(m);
  const written = (text: string, at: { x: number; y: number }, color: string, more: object = {}) => {
    const l = label(m, text);
    return {
      ...base, id: crypto.randomUUID(), type: TYPE.freeText, rect: rect({ ...at, width: l.width, height: l.height }),
      contents: text, fontFamily: HELVETICA_BOLD, fontSize: l.font, fontColor: color, textAlign: 1, verticalAlign: 1,
      ...more,
    };
  };
  const line = (color: string, start: number, end: number, more: object) => {
    const room = 8 * m.size;
    return {
      ...base, ...stroke, id: m.id, type: TYPE.line, strokeColor: color, color,
      rect: rect({ x: b.x - room, y: b.y - room, width: b.width + 2 * room, height: b.height + 2 * room }),
      linePoints: { start: { x: m.x, y: m.y }, end: { x: m.x2, y: m.y2 } }, lineEndings: { start, end }, ...more,
    };
  };
  const make = (): object[] => {
    switch (m.tool) {
      case 'note':
        return [{ ...base, id: m.id, type: TYPE.text, rect: rect({ x: m.x, y: m.y - 20, width: 20, height: 20 }), contents: m.text, strokeColor: YELLOW, subject: 'Note', icon: 0 }];
      case 'reply':
        return [{
          ...base, id: m.id, type: TYPE.text, rect: rect({ x: m.x, y: m.y, width: 20, height: 20 }), contents: m.text,
          strokeColor: YELLOW, inReplyToId: m.replyTo, replyType: 1, flags: ['hidden', 'print', 'noZoom', 'noRotate'],
          ...(m.state ? { stateModel: 'Review', state: m.state } : {}),
        }];
      case 'text':
        return [{ ...written(m.text, { x: m.x, y: m.y }, RED, { subject: 'Text' }), id: m.id }];
      case 'stamp':
        return [{ ...written(m.text, { x: m.x, y: m.y }, BLUE, { subject: 'Stamp', backgroundColor: '#FFFFFF', strokeColor: BLUE, strokeWidth: 2 * m.size }), id: m.id }];
      case 'line':
        return [line(RED,NONE,NONE,{contents:m.text,subject:'Line'})];
      case 'ellipse':
        return [{...base,...stroke,id:m.id,type:TYPE.circle,strokeColor:RED,contents:m.text,subject:'Ellipse',rect:rect(b)}];
      case 'strike':
      case 'underline':
        return [{...base,id:m.id,type:m.tool==='strike'?12:10,rect:rect(b),segmentRects:[rect(b)],strokeColor:RED,contents:m.text,subject:m.tool==='strike'?'Strikeout':'Underline'}];
      case 'cloud':
      case 'shape': {
        const cloudy = m.tool === 'cloud';
        const room = cloudy ? 8 * m.size : 0;
        return [{
          ...base, ...stroke, id: m.id, type: TYPE.square, strokeColor: RED, contents: m.text, subject: cloudy ? 'Cloud' : 'Rectangle',
          rect: rect({ x: b.x - room, y: b.y - room, width: b.width + 2 * room, height: b.height + 2 * room }),
          ...(cloudy ? { cloudyBorderIntensity: Math.min(2, Math.max(1, m.size)), rectangleDifferences: { left: room, top: room, right: room, bottom: room } } : {}),
        }];
      }
      case 'highlight':
        return [{ ...base, id: m.id, type: TYPE.highlight, rect: rect(b), segmentRects: [rect(b)], strokeColor: YELLOW, contents: m.text, blendMode: MULTIPLY, subject: 'Highlight' }];
      case 'symbol':
    case 'pen': {
        const xs = m.points.map((p) => p[0]);
        const ys = m.points.map((p) => p[1]);
        const room = 2 * m.size;
        const [x, y] = [Math.min(...xs) - room, Math.min(...ys) - room];
        return [{
          ...base, id: m.id, type: TYPE.ink, strokeColor: RED, strokeWidth: stroke.strokeWidth, contents: m.text, subject: 'Pen',
          rect: rect({ x, y, width: Math.max(...xs) + room - x, height: Math.max(...ys) + room - y }),
          inkList: [{ points: m.points.map(([px, py]) => ({ x: px, y: py })) }],
        }];
      }
      case 'arrow':
        return [line(RED, NONE, CLOSED_ARROW, { contents: m.text, subject: 'Arrow' })];
      case 'length':
        return [
          line(BLUE, BUTT, BUTT, { contents: m.text, subject: 'Length' }),
          written(m.text, valueAt(m), BLUE, { backgroundColor: '#FFFFFF', subject: 'Scout measurement label' }),
        ];
      case 'area':
        return [
          { ...base, ...stroke, id: m.id, type: TYPE.square, rect: rect(b), strokeColor: BLUE, color: BLUE, opacity: 0.22, contents: m.text, subject: 'Area' },
          written(m.text, valueAt(m), BLUE, { backgroundColor: '#FFFFFF', subject: 'Scout measurement label' }),
        ];
      case 'count': {
        const r = 8 * m.size;
        return [{ ...written(m.text, { x: m.x - r, y: m.y - r }, INK, { backgroundColor: YELLOW, subject: 'Count' }), id: m.id }];
      }
    }
  };
  return make() as unknown as PdfAnnotationObject[];
}

const escape = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function cloudPath({ x, y, width, height }: { x: number; y: number; width: number; height: number }, size: number) {
  const step = 14 * size;
  const across = Math.max(2, Math.round(width / step));
  const down = Math.max(2, Math.round(height / step));
  const [a, d] = [width / across, height / down];
  const arcs = (n: number, dx: number, dy: number) => {
    const r = Math.max(Math.abs(dx), Math.abs(dy)) * 0.56;
    return `a${r} ${r} 0 0 1 ${dx} ${dy}`.repeat(n);
  };
  return `M${x} ${y}${arcs(across, a, 0)}${arcs(down, 0, d)}${arcs(across, -a, 0)}${arcs(down, 0, -d)}`;
}

/** The same mark as SVG, for the time before it is saved. */
export function toSvg(m: Mark): string {
  const b = box(m);
  const w = 1.6 * m.size;
  const red = `fill="none" stroke="${RED}" stroke-width="${w}"`;
  const at = `x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}"`;
  const written = (text: string, p: { x: number; y: number }, color: string, fill: string, border = '') => {
    const l = label(m, text);
    return `<g>${fill ? `<rect x="${p.x}" y="${p.y}" width="${l.width}" height="${l.height}" fill="${fill}" ${border}/>` : ''}<text x="${p.x + l.width / 2}" y="${p.y + l.height * 0.72}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${l.font}" font-weight="700" fill="${color}">${escape(text)}</text></g>`;
  };
  switch (m.tool) {
    case 'reply':
      return '';
    case 'note':
      return `<path d="M${m.x} ${m.y}m0 -20h20v15h-11l-5 5v-5h-4z" fill="${YELLOW}" stroke="${INK}" stroke-width="1.5"/>`;
    case 'text':
      return written(m.text || 'Text', { x: m.x, y: m.y }, RED, '');
    case 'stamp':
      return written(m.text, { x: m.x, y: m.y }, BLUE, '#fff', `stroke="${BLUE}" stroke-width="${2 * m.size}"`);
    case 'line':
      return `<path d="M${m.x} ${m.y}L${m.x2} ${m.y2}" ${red}/>`;
    case 'ellipse':
      return `<ellipse cx="${b.x+b.width/2}" cy="${b.y+b.height/2}" rx="${b.width/2}" ry="${b.height/2}" ${red}/>`;
    case 'strike':
    case 'underline':
      return `<path d="M${b.x} ${b.y+b.height*(m.tool==='strike'?.5:1)}h${b.width}" ${red}/>`;
    case 'cloud':
      return `<path d="${cloudPath(b, m.size)}" ${red}/>`;
    case 'shape':
      return `<rect ${at} ${red}/>`;
    case 'highlight':
      return `<rect ${at} fill="${YELLOW}" style="mix-blend-mode:multiply"/>`;
    case 'symbol':
    case 'pen':
      return `<path d="M${m.points.map((p) => p.join(' ')).join('L')}" ${red} stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'arrow': {
      const angle = Math.atan2(m.y2 - m.y, m.x2 - m.x);
      const tip = (s: number) => `${m.x2 - 9 * w * Math.cos(angle + s)} ${m.y2 - 9 * w * Math.sin(angle + s)}`;
      return `<path d="M${m.x} ${m.y}L${m.x2} ${m.y2}" ${red}/><path d="M${tip(0.4)}L${m.x2} ${m.y2}L${tip(-0.4)}Z" fill="${RED}"/>`;
    }
    case 'length':
      return `<path d="M${m.x} ${m.y}L${m.x2} ${m.y2}" stroke="${BLUE}" stroke-width="${w}"/><circle cx="${m.x}" cy="${m.y}" r="${2 * w}" fill="${BLUE}"/><circle cx="${m.x2}" cy="${m.y2}" r="${2 * w}" fill="${BLUE}"/>${written(m.text, valueAt(m), BLUE, '#fff')}`;
    case 'area':
      return `<rect ${at} fill="${BLUE}" fill-opacity=".2" stroke="${BLUE}" stroke-width="${w}"/>${written(m.text, valueAt(m), BLUE, '#fff')}`;
    case 'count':
      return written(m.text, { x: m.x - 8 * m.size, y: m.y - 8 * m.size }, INK, YELLOW);
  }
}

export interface Scale {
  /** Real size divided by drawn size: 50 for 1:50, 96 for 1/8" = 1'-0". */
  ratio: number;
  unit: 'm' | 'ft';
}

/** Page units are points: 72 to the inch. */
export function measure(m: Mark, scale: Scale): string {
  const feet = (points: number) => (points / 72 / 12) * scale.ratio;
  const [w, h] = [feet(Math.abs(m.x2 - m.x)), feet(Math.abs(m.y2 - m.y))];
  if (m.tool === 'area') {
    return scale.unit === 'm' ? `${(w * h * 0.09290304).toFixed(2)} m²` : `${(w * h).toFixed(1)} ft²`;
  }
  const length = Math.hypot(w, h);
  if (scale.unit === 'm') return `${(length * 0.3048).toFixed(2)} m`;
  const inches = Math.round(length * 12);
  return `${Math.floor(inches / 12)}'-${inches % 12}"`;
}


