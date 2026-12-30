import { canvasArea } from './canvas-area.mjs';
import { rotatedShapeBounds } from './shape-rotation.mjs';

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

const isLine = ({ type }) => type === 'line' || type === 'arrow' || type === 'connector';
/** Un trait ne couvre rien ; une zone se dessine sous les objets et ne cache qu’une autre zone. */
const hides = (source, other) => !isLine(source) && !isLine(other) && (source.type === 'frame') === (other.type === 'frame');
/** Un bord commun ne cache rien. */
const touches = 2;
/** Place que prend un objet à l’écran, tourné compris. */
const upright = object => {
  const { x, y, w, h } = object.rotation ? rotatedShapeBounds(object) : object;
  return { x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) };
};

/**
 * Vrai quand la copie d’un de ces objets couvrirait un voisin, même en partie : le voisin, ou la copie, serait caché. Un objet qui contient
 * déjà l’original, une grande image de fond par exemple, reçoit aussi la copie. `exactly` : seule compte la place exacte d’un objet de même
 * taille, là où un léger décalage couvre forcément l’original. `others` n’est lu qu’au besoin.
 */
export function placesTaken(sources, others) {
  let exact, around, from;
  const own = new Set(sources.flatMap(({ id }) => id ?? []));
  return (shift, exactly = false) => {
    if (!exact) {
      const all = others();
      exact = new Set(all.map(object => place(object)));
      const boxes = all.filter(object => object.opacity !== 0 && !own.has(object.id)).map(object => ({ ...upright(object), type: object.type }));
      from = sources.map(upright);
      around = sources.map((source, index) => boxes.filter(other => hides(source, other) && !holds(other, from[index], { x: 0, y: 0 })));
    }
    return sources.some((source, index) => {
      if (exact.has(place(source, shift))) return true;
      if (exactly) return false;
      const { x, y, w, h } = from[index];
      return around[index].some(other => Math.min(x + shift.x + w, other.x + other.w) - Math.max(x + shift.x, other.x) > touches
        && Math.min(y + shift.y + h, other.y + other.h) - Math.max(y + shift.y, other.y) > touches);
    });
  };
}

/** Au-delà, la copie recouvre plutôt que de partir trop loin. */
const longestRow = 1000;
/** Pas essayés de chaque côté avant de renoncer à rester près de l’original. */
const nearSteps = 3;

/**
 * Trajet d’une copie : à droite de toute la sélection, à la même hauteur, au premier des trois pas qui ne couvre personne ; sinon dessous. `boxes` est la place que
 * prend chaque original, `bounds` les bords du tableau blanc, `zone` la zone libre qui tient la sélection. Quand la droite sort de
 * la zone ou du tableau blanc, la copie passe dessous ; si le dessous sort de la zone, elle la quitte par la droite. Dans le coin
 * du tableau blanc, elle recouvre l’original avec un léger décalage vers l’intérieur : répété, il ne retombe jamais sur une copie.
 * `taken` écarte une place où la copie cacherait un objet. Entourée de partout, elle se pose à droite, sans tomber exactement sur un autre.
 */
export function copyShift(boxes, { bounds, zone, taken = () => false } = {}) {
  const box = boxAround(boxes);
  const canvas = bounds ? canvasArea(bounds) : undefined;
  const right = box.x + box.w, bottom = box.y + box.h;
  const across = { x: box.w + copyGap, y: 0 }, below = { x: 0, y: box.h + copyGap };
  const inCanvas = shift => !canvas || right + shift.x <= canvas.x + canvas.w && bottom + shift.y <= canvas.y + canvas.h;
  /** Première place libre dans cette direction, tant que `fits` l’accepte. */
  const first = (step, fits, steps = longestRow, exactly = false) => {
    for (let count = 1; count <= steps; count++) {
      const shift = { x: step.x * count, y: step.y * count };
      if (!fits(shift)) return;
      if (!taken(shift, exactly)) return shift;
    }
  };
  const inZone = shift => holds(zone, box, shift) && inCanvas(shift);
  const within = zone && (first(across, inZone, nearSteps) ?? first(below, inZone, nearSteps) ?? first(across, inZone, longestRow, true) ?? first(below, inZone, longestRow, true));
  if (within) return within;
  const onRight = shift => !canvas || right + shift.x <= canvas.x + canvas.w, onBottom = shift => !canvas || bottom + shift.y <= canvas.y + canvas.h;
  const beside = first(across, onRight, nearSteps) ?? first(below, onBottom, nearSteps) ?? first(across, onRight, longestRow, true)
    ?? (canvas && first(below, shift => bottom + shift.y <= canvas.y + canvas.h));
  if (beside) return beside;
  if (!canvas) return across;
  // Presque aussi grande que le tableau blanc, elle se décale d’autant qu’il reste de place.
  const step = (before, after) => before >= copyGap || before >= after ? -Math.max(0, Math.min(copyGap, before)) : Math.min(copyGap, after);
  const corner = { x: step(box.x - canvas.x, canvas.x + canvas.w - right), y: step(box.y - canvas.y, canvas.y + canvas.h - bottom) };
  return (corner.x || corner.y) && first(corner, shift => holds(canvas, box, shift), longestRow, true) || corner;
}
