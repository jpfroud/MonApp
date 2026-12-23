import type { HandRoute, Point } from './model';

type Axis = 'x' | 'y';
type Box = { x: number; y: number; w: number; h: number };
export type RouteEnd = { point: Point; normal?: Point; box?: Box };

export const across = (axis: Axis): Axis => axis === 'x' ? 'y' : 'x';
/** Plus près de son objet, un segment de bout n'aurait plus la place de sa flèche. */
const shortestEnd = 4;
/** Part de la direction de sortie qui doit suivre le premier segment : un objet tourné sort de biais. */
const leaning = .3;

/** Sommets d'un tracé dont chaque segment est donné par sa coordonnée fixe, le premier allant selon `axis`. */
export function routePoints(axis: Axis, places: readonly number[], start: Point, end: Point): Point[] {
  const points = [start];
  let along = axis;
  for (let index = 1; index < places.length; index += 1) {
    points.push(along === 'x' ? { x: places[index], y: places[index - 1] } : { x: places[index - 1], y: places[index] });
    along = across(along);
  }
  return [...points, end];
}

function leaves({ point, normal }: RouteEnd, axis: Axis, next: number) {
  if (!normal) return true;
  return Math.abs(normal[axis]) >= leaning && (next - point[axis]) * Math.sign(normal[axis]) >= shortestEnd;
}

/** Tracé façonné entre ces deux bouts, ou rien quand un objet déplacé ne lui laisse plus la place de sortir ou d'arriver. */
export function handRoutePoints({ axis, turns }: HandRoute, start: RouteEnd, end: RouteEnd): Point[] | undefined {
  if (!axis || !turns) return undefined;
  const last = turns.length % 2 ? axis : across(axis);
  const places = [start.point[across(axis)]];
  let fixed = axis;
  for (const [share, offset] of turns) {
    places.push(start.point[fixed] + (end.point[fixed] - start.point[fixed]) * share + offset);
    fixed = across(fixed);
  }
  places.push(end.point[across(last)]);
  if (!leaves(start, axis, places[1]) || !leaves(end, last, places.at(-2)!)) return undefined;
  return routePoints(axis, places, start.point, end.point);
}

/** Direction du premier segment et coordonnée fixe de chacun ; rien si le trait n'est pas fait d'angles droits. */
export function routePlaces(points: readonly Point[]): { axis: Axis; places: number[] } | undefined {
  if (points.length < 2) return undefined;
  const directions = points.slice(1).map((point, index): Axis | undefined => {
    const flatX = Math.abs(point.y - points[index].y) < .01, flatY = Math.abs(point.x - points[index].x) < .01;
    return flatX === flatY ? undefined : flatX ? 'x' : 'y';
  });
  if (directions.some((axis, index) => !axis || axis === directions[index - 1])) return undefined;
  return { axis: directions[0]!, places: directions.map((axis, index) => points[index][across(axis!)]) };
}

const rounded = (value: number, unit: number) => Math.round(value * unit) / unit;

/** Réglage à garder pour ces segments : chacun suit la part du chemin où il se trouve ou, au-delà, sa distance au bout le plus proche. */
export function routeTurns(axis: Axis, places: readonly number[], start: Point, end: Point): NonNullable<HandRoute['turns']> {
  let fixed = across(axis);
  return places.slice(1, -1).map(place => {
    fixed = across(fixed);
    const from = start[fixed], to = end[fixed], span = to - from;
    const share = Math.abs(span) < 1 ? 0 : Math.min(1, Math.max(0, (place - from) / span));
    const kept = rounded(share, 1e6);
    return [kept, rounded(place - from - span * kept, 1e3)];
  });
}
