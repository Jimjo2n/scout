// Movement. The lookout is the character: it peeks from behind the chosen sheet, and sheets fly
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

/** The two eyes of the logo, looking out from behind an edge. */
export const EYES = '<svg class="eyes" viewBox="-2 -2 120 62" aria-hidden="true"><g class="whites"><circle cx="29" cy="30" r="28"/><circle cx="87" cy="30" r="28"/></g><g class="pupils"><circle cx="29" cy="30" r="13"/><circle cx="87" cy="30" r="13"/></g></svg>';

/** Turns the eyes towards an element. */
export function look(eyes: Place, target: Place) {
  const pupils = eyes?.querySelector<SVGElement>('.pupils');
  if (!eyes || !pupils || !target) return;
  const [a, b] = [eyes.getBoundingClientRect(), target.getBoundingClientRect()];
  const [x, y] = [b.left + b.width / 2 - a.left - a.width / 2, b.top + b.height / 2 - a.top - a.height / 2];
  const far = Math.hypot(x, y) || 1;
  pupils.style.transform = `translate(${(x / far) * 13}px, ${(y / far) * 13}px)`;
}

/** Moves the corners and the eyes to an element, lifting it a little on the way. */
export function frame(finder: HTMLElement, target: HTMLElement, instant = false) {
  let [x, y] = [0, 0];
  for (let e: HTMLElement | null = target; e && e !== finder.parentElement; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  const from = getComputedStyle(finder).transform;
  const to = `translate(${x - 12}px, ${y - 12}px)`;
  Object.assign(finder.style, { transform: to, width: `${target.offsetWidth + 24}px`, height: `${target.offsetHeight + 24}px` });
  const eyes = finder.querySelector('.eyes');
  look(eyes, document.querySelector('.panel') ?? target);
  if (instant || still() || from === 'none') return;
  eyes?.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(100%)', offset: 0.5 }, { transform: 'none' }], {
    duration: 700,
    easing: 'cubic-bezier(.3, 1.4, .5, 1)',
  });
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
