import { canvasArea } from './canvas-area.mjs';

/** Écart entre une sélection et sa copie, en unités du tableau. */
export const copyGap = 24;

/** Cadre de plusieurs cadres ; un trait tiré vers la gauche ou le haut a des dimensions négatives. */
function boxAround(boxes) {
  const x = Math.min(...boxes.map(box => Math.min(box.x, box.x + box.w)));
  const y = Math.min(...boxes.map(box => Math.min(box.y, box.y + box.h)));
  return { x, y, w: Math.max(...boxes.map(box => Math.max(box.x, box.x + box.w))) - x, h: Math.max(...boxes.map(box => Math.max(box.y, box.y + box.h))) - y };
}

const holds = (area, box, shift) => box.x + shift.x >= area.x && box.x + box.w + shift.x <= area.x + area.w
  && box.y + shift.y >= area.y && box.y + box.h + shift.y <= area.y + area.h;

/**
 * Trajet d’une copie : à droite de toute la sélection, à la même hauteur, que la place soit libre ou non. `boxes` est la place que
 * prend chaque original, `bounds` les bords du tableau blanc, `zone` la zone libre qui tient la sélection. Quand la droite sort de
 * la zone ou du tableau blanc, la copie passe dessous ; si le dessous sort de la zone, elle la quitte par la droite. Dans le coin
 * du tableau blanc, elle recouvre l’original avec un léger décalage vers l’intérieur : répété, il ne retombe jamais sur une copie.
 */
export function copyShift(boxes, { bounds, zone } = {}) {
  const box = boxAround(boxes);
  const canvas = bounds ? canvasArea(bounds) : undefined;
  const right = box.x + box.w, bottom = box.y + box.h;
  const across = { x: box.w + copyGap, y: 0 }, below = { x: 0, y: box.h + copyGap };
  const inCanvas = shift => !canvas || right + shift.x <= canvas.x + canvas.w && bottom + shift.y <= canvas.y + canvas.h;
  const within = zone && [across, below].find(shift => holds(zone, box, shift) && inCanvas(shift));
  if (within) return within;
  if (!canvas || right + across.x <= canvas.x + canvas.w) return across;
  if (bottom + below.y <= canvas.y + canvas.h) return below;
  // Presque aussi grande que le tableau blanc, elle se décale d’autant qu’il reste de place.
  const step = (before, after) => before >= copyGap || before >= after ? -Math.max(0, Math.min(copyGap, before)) : Math.min(copyGap, after);
  return { x: step(box.x - canvas.x, canvas.x + canvas.w - right), y: step(box.y - canvas.y, canvas.y + canvas.h - bottom) };
}
