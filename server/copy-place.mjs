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

const place = ({ x, y, w, h }, shift = { x: 0, y: 0 }) => [x + shift.x, y + shift.y, w, h].map(value => Math.round(value * 10)).join(' ');

/** Vrai quand la copie d’un de ces objets tomberait exactement sur un objet de même taille : on la croirait perdue. `others` n’est lu qu’au besoin. */
export function placesTaken(sources, others) {
  let known;
  return shift => {
    known ??= new Set(others().map(object => place(object)));
    return sources.some(source => known.has(place(source, shift)));
  };
}

/** Au-delà, la copie recouvre plutôt que de partir trop loin. */
const longestRow = 1000;

/**
 * Trajet d’une copie : à droite de toute la sélection, à la même hauteur, que la place soit libre ou non. `boxes` est la place que
 * prend chaque original, `bounds` les bords du tableau blanc, `zone` la zone libre qui tient la sélection. Quand la droite sort de
 * la zone ou du tableau blanc, la copie passe dessous ; si le dessous sort de la zone, elle la quitte par la droite. Dans le coin
 * du tableau blanc, elle recouvre l’original avec un léger décalage vers l’intérieur : répété, il ne retombe jamais sur une copie.
 * `taken` écarte une place où la copie cacherait exactement un objet : elle va alors un pas plus loin, au bout de la rangée.
 */
export function copyShift(boxes, { bounds, zone, taken = () => false } = {}) {
  const box = boxAround(boxes);
  const canvas = bounds ? canvasArea(bounds) : undefined;
  const right = box.x + box.w, bottom = box.y + box.h;
  const across = { x: box.w + copyGap, y: 0 }, below = { x: 0, y: box.h + copyGap };
  const inCanvas = shift => !canvas || right + shift.x <= canvas.x + canvas.w && bottom + shift.y <= canvas.y + canvas.h;
  /** Première place libre dans cette direction, tant que `fits` l’accepte. */
  const first = (step, fits) => {
    for (let count = 1; count <= longestRow; count++) {
      const shift = { x: step.x * count, y: step.y * count };
      if (!fits(shift)) return;
      if (!taken(shift)) return shift;
    }
  };
  const inZone = shift => holds(zone, box, shift) && inCanvas(shift);
  const within = zone && (first(across, inZone) ?? first(below, inZone));
  if (within) return within;
  const beside = first(across, shift => !canvas || right + shift.x <= canvas.x + canvas.w)
    ?? (canvas && first(below, shift => bottom + shift.y <= canvas.y + canvas.h));
  if (beside) return beside;
  if (!canvas) return across;
  // Presque aussi grande que le tableau blanc, elle se décale d’autant qu’il reste de place.
  const step = (before, after) => before >= copyGap || before >= after ? -Math.max(0, Math.min(copyGap, before)) : Math.min(copyGap, after);
  const corner = { x: step(box.x - canvas.x, canvas.x + canvas.w - right), y: step(box.y - canvas.y, canvas.y + canvas.h - bottom) };
  return (corner.x || corner.y) && first(corner, shift => holds(canvas, box, shift)) || corner;
}
