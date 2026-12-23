import type { Point } from './model';

export type Place = { x: number; y: number; w: number; h: number };
type Size = Pick<Place, 'w' | 'h'>;

/** Au-delà, les rangées essayées s’espacent : la place trouvée est un peu moins juste, jamais occupée. */
const closeRows = 400;

const meets = (a: Place, b: Place, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * Coin libre le plus proche de celui demandé. Rangée par rangée, de la plus proche à la plus lointaine, on cherche la première place
 * à gauche et à droite ; une rangée plus lointaine que la meilleure place ne peut plus l’améliorer.
 */
function nearest(size: Size, wanted: Point, taken: readonly Place[], gap: number, spacing: number, within?: Place): Point | undefined {
  const { w, h } = size;
  if (within && (w > within.w || h > within.h)) return undefined;
  const up = (value: number) => spacing ? Math.ceil(value / spacing - 1e-9) * spacing : value;
  const down = (value: number) => spacing ? Math.floor(value / spacing + 1e-9) * spacing : value;
  const [left, top, right, bottom] = within
    ? [up(within.x), up(within.y), down(within.x + within.w - w), down(within.y + within.h - h)] : [-Infinity, -Infinity, Infinity, Infinity];
  if (left > right || top > bottom) return undefined;
  const near = within ? taken.filter(place => meets(within, place, gap)) : taken;
  const start = { x: Math.min(right, Math.max(left, wanted.x)), y: Math.min(bottom, Math.max(top, wanted.y)) };
  const rows = [start.y, ...near.flatMap(place => [down(place.y - gap - h), up(place.y + place.h + gap)])]
    .filter(y => y >= top && y <= bottom).sort((a, b) => Math.abs(a - wanted.y) - Math.abs(b - wanted.y));
  const step = near.length > closeRows ? h / 8 : 0;
  const tried = new Set<number>();
  let best: Point | undefined;
  let distance = Infinity;
  for (const y of rows) {
    const away = Math.abs(y - wanted.y);
    if (away >= distance) break;
    const row = step ? Math.round(y / step) : y;
    if (tried.has(row)) continue;
    tried.add(row);
    const met = near.filter(place => y < place.y + place.h + gap && place.y < y + h + gap)
      .map(place => ({ from: place.x - gap - w, to: place.x + place.w + gap })).sort((a, b) => a.from - b.from);
    // Places interdites de cette rangée, réunies quand elles se touchent ou ne laissent aucun coin entre elles.
    const closed: { from: number; to: number }[] = [];
    for (const { from, to } of met) {
      const last = closed.at(-1);
      if (last && up(last.to) > down(from)) last.to = Math.max(last.to, to);
      else closed.push({ from, to });
    }
    const blocking = closed.find(({ from, to }) => start.x > from && start.x < to);
    for (const x of blocking ? [down(blocking.from), up(blocking.to)] : [start.x]) {
      const far = Math.hypot(x - wanted.x, away);
      if (x >= left && x <= right && far < distance) [best, distance] = [{ x, y }, far];
    }
  }
  return best;
}

const common = (a: Place, b: Place | undefined): Place => {
  if (!b) return a;
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

/**
 * Où poser ce que l’on ajoute sans viser. La place demandée, si rien ne l’occupe ; sinon la plus proche dans la zone où l’on ajoute,
 * puis dans la vue, puis ailleurs sur le canevas. Un canevas plein garde un décalage : rien ne se cache exactement sous rien.
 */
export function freePlace(box: Place, taken: readonly Place[], { view, zone, limit, gap = 24, spacing = 0 }:
  { view?: Place; zone?: Place; limit?: Place; gap?: number; spacing?: number } = {}): Point {
  const wanted = { x: box.x, y: box.y };
  const outside = limit && (box.x < limit.x || box.y < limit.y || box.x + box.w > limit.x + limit.w || box.y + box.h > limit.y + limit.h);
  if (!outside && !taken.some(place => meets(box, place, 0))) return wanted;
  const areas = [...zone ? [view ? common(zone, view) : zone] : [], ...view ? [view] : []].map(area => common(area, limit));
  for (const area of [...areas, limit]) {
    const found = nearest(box, wanted, taken, gap, spacing, area);
    if (found) return found;
  }
  const step = spacing || gap;
  // Le décalage reste dans le canevas ou la zone, et y recommence au bord, tant que l’objet y tient.
  const along = (from: number, size: number, start = -Infinity, length = Infinity) => {
    const room = length - size;
    if (room === Infinity || room < 0) return (shift: number) => from + shift;
    const offset = Math.min(room, Math.max(0, from - start));
    const turn = Math.floor(room / step) * step + step;
    return (shift: number) => shift && offset + shift > room ? start + (offset % step + shift) % turn : start + offset + shift;
  };
  const [atX, atY] = [along(box.x, box.w, limit?.x, limit?.w), along(box.y, box.h, limit?.y, limit?.h)];
  const spots = Array.from({ length: 40 }, (_, index) => ({ x: atX(index * step), y: atY(index * step) }))
    .filter(({ x, y }) => !limit || box.w > limit.w || box.h > limit.h || x + box.w <= limit.x + limit.w && y + box.h <= limit.y + limit.h);
  return spots.find(spot => !taken.some(({ x, y }) => Math.abs(x - spot.x) < 1 && Math.abs(y - spot.y) < 1)) ?? spots[0];
}
