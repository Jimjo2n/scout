// Movement. The viewfinder is the character: it jumps from sheet to sheet, and sheets fly
// from where they are to where they are kept. Everything stops when the person turns
// animations off, or when Windows is set to reduce them.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let wanted = true;

export const still = () => !wanted || reduced.matches;

export function setAnimations(on: boolean) {
  wanted = on;
  document.documentElement.toggleAttribute('data-still', still());
}
reduced.addEventListener('change', () => setAnimations(wanted));

type Place = Element | null | undefined;

/** A sheet travels from one element to another. */
export function fly(from: Place, to: Place, order = 0): Promise<void> {
  if (still() || !from || !to) return Promise.resolve();
  const [a, b] = [from.getBoundingClientRect(), to.getBoundingClientRect()];
  const sheet = document.createElement('div');
  sheet.className = 'flying';
  Object.assign(sheet.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.append(sheet);
  const [x, y] = [b.left - a.left, b.top - a.top];
  const small = Math.min(1, 90 / a.width);
  const flight = sheet.animate(
    [
      { transform: 'none' },
      { transform: `translate(${x * 0.5}px, ${y * 0.5 - 50}px) scale(${(1 + small) / 2}) rotate(3deg)`, offset: 0.5 },
      { transform: `translate(${x}px, ${y}px) scale(${small})`, opacity: 0.9 },
    ],
    { duration: 540, delay: order * 60, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'both' },
  );
  return flight.finished.then(() => sheet.remove(), () => sheet.remove());
}

/** Moves the viewfinder over an element, lifting it a little on the way. */
export function frame(finder: HTMLElement, target: HTMLElement, instant = false) {
  let [x, y] = [0, 0];
  for (let e: HTMLElement | null = target; e && e !== finder.parentElement; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  const from = getComputedStyle(finder).transform;
  const to = `translate(${x - 12}px, ${y - 12}px)`;
  Object.assign(finder.style, { transform: to, width: `${target.offsetWidth + 24}px`, height: `${target.offsetHeight + 24}px` });
  if (instant || still() || from === 'none') return;
  finder.animate([{ transform: from }, { transform: `${to} scale(1.06)`, offset: 0.7 }, { transform: to }], {
    duration: 460,
    easing: 'cubic-bezier(.45, 0, .2, 1)',
  });
  target.animate([{ transform: 'none' }, { transform: 'translateY(-12px)', offset: 0.45 }, { transform: 'none' }], {
    duration: 500,
    delay: 160,
    easing: 'cubic-bezier(.3, 1.6, .5, 1)',
  });
}

/** The chosen stack fills the window and becomes the table. */
export async function curtain(from: Place, change: () => void) {
  if (still() || !from) return change();
  const a = from.getBoundingClientRect();
  const cloth = document.createElement('div');
  cloth.className = 'curtain';
  Object.assign(cloth.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.append(cloth);
  try {
    await cloth.animate([{}, { left: 0, top: 0, width: '100vw', height: '100vh' }], {
      duration: 360, easing: 'cubic-bezier(.7, 0, .2, 1)', fill: 'forwards',
    }).finished;
    change();
    await cloth.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished;
  } finally {
    cloth.remove();
  }
}

/** The page grows from the small sheet that was clicked. */
export function growFrom(element: HTMLElement | null, from: DOMRect | null) {
  if (still() || !element || !from) return;
  const to = element.getBoundingClientRect();
  if (!to.width) return;
  element.animate(
    [{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
      { transformOrigin: '0 0', transform: 'none' }],
    { duration: 460, easing: 'cubic-bezier(.2, .85, .25, 1)' },
  );
}
