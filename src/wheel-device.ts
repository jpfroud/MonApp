export type WheelDevice = 'mouse' | 'trackpad';
export type WheelGesture = { device: WheelDevice; at: number };

type WheelStep = Pick<WheelEvent, 'deltaMode' | 'deltaX' | 'deltaY' | 'timeStamp'> & { wheelDeltaX?: number; wheelDeltaY?: number };

let recognized: WheelDevice | undefined;
/** Appareil du dernier défilement sur un tableau, pour le montrer dans le menu « Navigation ». */
export const recognizedWheelDevice = () => recognized;
export function noteWheelDevice(device: WheelDevice) { recognized = device; }

const sameGestureDelay = 250;
const near = (value: number, target: number) => Math.abs(value - target) < 0.01;

/**
 * Aucun navigateur ne dit quel périphérique défile. Une molette avance par crans, un pavé tactile par petits pas
 * continus et souvent sur deux axes : le premier pas d’un geste décide, la suite du geste garde la même réponse.
 */
export function wheelGesture(step: WheelStep, previous?: WheelGesture, pixelRatio = 1): WheelGesture {
  // Firefox ne compte en lignes que si ce mode est lu avant les distances.
  const { deltaMode } = step;
  const { deltaX, deltaY, timeStamp: at } = step;
  if (deltaMode) return { device: 'mouse', at };
  if (deltaX && deltaY) return { device: 'trackpad', at };
  if (previous && at - previous.at < sameGestureDelay) return { device: previous.device, at };
  const distance = Math.abs(deltaY || deltaX);
  const ticks = Math.abs(step.wheelDeltaY || step.wheelDeltaX || 0);
  const physical = distance * pixelRatio;
  const notched = distance >= 100 || (ticks > 0 && ticks % 120 === 0)
    // Molette à haute résolution sous Windows, puis molette accélérée de macOS.
    || near(ticks / distance, 1.2) || Math.abs(physical - Math.round(physical)) > 1e-4;
  return { device: notched ? 'mouse' : 'trackpad', at };
}

/** Tours de molette, en crans. Un cran vaut 120 `wheelDelta` quel que soit le zoom de la page, 3 lignes dans Firefox, ou 100 points. */
export function wheelNotches({ deltaMode, deltaY, wheelDeltaY }: WheelStep) {
  if (deltaMode) return deltaMode === 1 ? deltaY / 3 : Math.sign(deltaY) * 2;
  return wheelDeltaY && wheelDeltaY % 120 === 0 ? -wheelDeltaY / 120 : deltaY / 100;
}

/** Pincement ou défilement fin avec une touche. Chromium annonce aussi 120 `wheelDelta` pour un pincement : la distance les sépare. */
export function isPinch({ deltaMode, deltaY, wheelDeltaY }: WheelStep, pixelRatio = 1) {
  if (deltaMode) return false;
  const notched = wheelDeltaY ? wheelDeltaY % 120 === 0 : false;
  return Math.abs(deltaY) * (notched ? pixelRatio : 1) < 99;
}
