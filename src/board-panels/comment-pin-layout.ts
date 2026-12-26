import type { Point } from '../model';

export type ScreenBox = Point & { width: number; height: number };

const edge = 8;
const stackGap = 4;
const attempts = 24;
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
const cellKey = (column: number, row: number) => column * 1e6 + row;

/** Une pastille d’objet mord sur son bord droit, sous la poignée du coin et au-dessus du point de connexion. */
function objectPinSpot(box: ScreenBox): Point {
  return { x: box.x + box.width - Math.min(12, box.width / 3), y: box.y + Math.min(12, box.height / 3) };
}

/** Une pastille de point libre pose sa pointe, en bas à gauche, exactement sur ce point. */
export function pointPinSpot(point: Point, size: number): Point {
  return { x: point.x, y: point.y - size };
}

function overlaps(spot: Point, size: number, box: ScreenBox) {
  return spot.x < box.x + box.width && spot.x + size > box.x && spot.y < box.y + box.height && spot.y + size > box.y;
}

/**
 * Place chaque pastille au plus près de son attache : hors des barres, et assez loin des autres pour rester visable.
 * Aucune n’est retirée faute de place : elle recouvre alors sa voisine.
 */
export function layoutCommentPins(pins: readonly { id: string; box: ScreenBox }[], { width, height, size, spacing, obstacles }: {
  width: number;
  height: number;
  size: number;
  /** Écart minimal entre deux pastilles. */
  spacing: number;
  obstacles: readonly ScreenBox[];
}) {
  const spots = new Map<string, Point>();
  const ranks = new Map<string, number>();
  /** Pastilles posées, par case de la largeur d’un écart : seules les cases voisines peuvent gêner. */
  const cells = new Map<number, (Point & { order: number })[]>();
  /** Cases sans place libre alentour : y chercher encore coûterait à chaque image, pour rien. */
  const full = new Set<number>();
  const rankOf = (value: number) => Math.floor(value / spacing);
  const cellOf = ({ x, y }: Point) => cellKey(rankOf(x), rankOf(y));

  const inside = ({ x, y }: Point): Point => ({
    x: Math.round(limit(x, edge, Math.max(edge, width - size - edge))),
    y: Math.round(limit(y, edge, Math.max(edge, height - size - edge))),
  });

  function put(spot: Point) {
    const pin = { ...spot, order: spots.size };
    const placed = cells.get(cellOf(spot));
    if (placed) placed.push(pin);
    else cells.set(cellOf(spot), [pin]);
  }

  /** Première pastille posée trop près de cette place. */
  function neighbour({ x, y }: Point) {
    let first: Point & { order: number } | undefined;
    for (let column = rankOf(x) - 1; column <= rankOf(x) + 1; column++) for (let row = rankOf(y) - 1; row <= rankOf(y) + 1; row++) {
      const pin = cells.get(cellKey(column, row))?.find(other => Math.abs(other.x - x) < spacing && Math.abs(other.y - y) < spacing);
      if (pin && (!first || pin.order < first.order)) first = pin;
    }
    return first;
  }

  /** Places voisines du premier gêneur, ou rien si la place est libre. */
  function detours(spot: Point): Point[] | undefined {
    const bar = obstacles.find(box => overlaps(spot, size, box));
    if (bar) return [
      { x: bar.x + bar.width + stackGap, y: spot.y }, { x: bar.x - size - stackGap, y: spot.y },
      { x: spot.x, y: bar.y + bar.height + stackGap }, { x: spot.x, y: bar.y - size - stackGap },
    ];
    const pin = neighbour(spot);
    return pin && [
      { x: pin.x + spacing, y: spot.y }, { x: spot.x, y: pin.y + spacing },
      { x: spot.x, y: pin.y - spacing }, { x: pin.x - spacing, y: spot.y },
    ];
  }

  function nearest(wanted: Point) {
    const start = inside(wanted);
    if (full.has(cellOf(start))) return start;
    const seen = new Set<number>();
    const waiting = [{ ...start, far: 0 }];
    for (let attempt = 0; waiting.length && attempt < attempts; attempt++) {
      let next = 0;
      for (let index = 1; index < waiting.length; index++) if (waiting[index].far < waiting[next].far) next = index;
      const [spot] = waiting.splice(next, 1);
      const around = detours(spot);
      if (!around) return { x: spot.x, y: spot.y };
      for (const candidate of around) {
        const { x, y } = inside(candidate);
        const key = cellKey(x, y);
        if (seen.has(key)) continue;
        seen.add(key);
        waiting.push({ x, y, far: Math.hypot(x - wanted.x, y - wanted.y) });
      }
    }
    full.add(cellOf(start));
    return start;
  }

  for (const { id, box } of pins) {
    // Une ligne n’a que son milieu : la pastille y pose sa pointe, comme sur un point libre.
    const { x, y } = box.width + box.height > 0 ? objectPinSpot(box) : pointPinSpot(box, size);
    // Les fils d’un même objet, ou laissés ensemble au même point, se rangent l’un sous l’autre.
    const place = `${x} ${y}`;
    const rank = ranks.get(place) ?? 0;
    ranks.set(place, rank + 1);
    const spot = nearest({ x, y: y + rank * (size + stackGap) });
    put(spot);
    spots.set(id, spot);
  }
  return spots;
}

/** La carte s’ouvre à droite de la pastille, sinon à gauche, dessous ou dessus, sans jamais quitter la zone libre. */
export function commentCardSpot(pin: Point, size: number, { width, height }: { width: number; height: number }, free: ScreenBox): Point {
  const first = { x: free.x + edge, y: free.y + edge };
  const last = { x: Math.max(first.x, free.x + free.width - width - edge), y: Math.max(first.y, free.y + free.height - height - edge) };
  const [right, left] = [pin.x + size + edge, pin.x - width - edge];
  const [below, above] = [pin.y + size + edge, pin.y - height - edge];
  const beside = right <= last.x ? right : left >= first.x ? left : undefined;
  const y = beside !== undefined ? pin.y - edge : below <= last.y ? below : above >= first.y ? above : pin.y - edge;
  return {
    x: Math.round(limit(beside ?? pin.x + (size - width) / 2, first.x, last.x)),
    y: Math.round(limit(y, first.y, last.y)),
  };
}
