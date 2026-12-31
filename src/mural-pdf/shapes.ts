import { shapeVertices, type PolygonShapeKind } from '../shape-geometry.ts';
import { boxOf, type PathMark, type Subpath } from './marks.ts';

/** Une forme reconnue dans un tracé : son cadre droit, tourné de `angle` degrés autour de son milieu. */
export type Outline = { shape: 'rectangle' | 'rounded-rectangle' | 'ellipse' | PolygonShapeKind; x: number; y: number; w: number; h: number; angle: number };
type Point = readonly [number, number];

/** Suite de points d’un tracé, courbes découpées en `steps`. */
export function flatten({ x, y, segments, closed }: Subpath, steps = 8): Point[] {
  const points: Point[] = [[x, y]];
  let [px, py] = [x, y];
  for (const { curve, to } of segments) {
    if (!curve) points.push([to[0], to[1]]);
    else for (let step = 1; step <= steps; step += 1) {
      const t = step / steps, u = 1 - t;
      points.push([u ** 3 * px + 3 * u * u * t * to[0] + 3 * u * t * t * to[2] + t ** 3 * to[4], u ** 3 * py + 3 * u * u * t * to[1] + 3 * u * t * t * to[3] + t ** 3 * to[5]]);
    }
    [px, py] = to.slice(-2);
  }
  if (closed && Math.hypot(points[0][0] - px, points[0][1] - py) > 0.01) points.push(points[0]);
  return points;
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const turn = ([x, y]: Point, degrees: number): Point => {
  const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  return [x * cos - y * sin, x * sin + y * cos];
};

/** Sommets d’un polygone, sans point double ni point au milieu d’un côté. */
function corners(points: readonly Point[], slack: number) {
  const distinct = points.filter((point, index) => index === 0 || distance(point, points[index - 1]) > slack);
  if (distinct.length > 1 && distance(distinct[0], distinct.at(-1)!) <= slack) distinct.pop();
  return distinct.filter((point, index) => {
    const before = distinct[(index + distinct.length - 1) % distinct.length], after = distinct[(index + 1) % distinct.length];
    const length = distance(before, after);
    return length <= slack || Math.abs((after[0] - before[0]) * (point[1] - before[1]) - (after[1] - before[1]) * (point[0] - before[0])) / length > slack
      || distance(before, point) + distance(point, after) > length * 1.05;
  });
}

function area(points: readonly Point[]) {
  let sum = 0;
  for (const [index, [x, y]] of points.entries()) {
    const [nx, ny] = points[(index + 1) % points.length];
    sum += x * ny - nx * y;
  }
  return sum / 2;
}

/** Cadre droit de ces points une fois redressés de `angle`, remis à sa place. */
function framed(points: readonly Point[], angle: number) {
  const straight = points.map(point => turn(point, -angle));
  const box = boxOf(straight.flat());
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  const [cx, cy] = turn([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], angle);
  return { straight, box, w, h, place: { x: cx - w / 2, y: cy - h / 2, w, h, angle } };
}

const normal = (angle: number) => {
  const folded = ((angle + 45) % 90 + 90) % 90 - 45;
  return Math.abs(folded) < 0.2 ? 0 : folded;
};

const polygonKinds = ['triangle', 'diamond', 'hexagon', 'star', 'parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow'] as const;

/** Polygone de la bibliothèque dont les sommets tombent presque aux mêmes places, droit ou tourné d’un quart de tour. */
function polygon(points: readonly Point[]): Outline | undefined {
  let best: { gap: number; outline: Outline } | undefined;
  for (const angle of [0, 90, 180, -90]) {
    const { straight, box, w, h, place } = framed(points, angle);
    if (!(w > 0 && h > 0)) return;
    const scaled = straight.map(([x, y]): Point => [(x - box.x0) / w, (y - box.y0) / h]);
    for (const shape of polygonKinds) {
      const target = shapeVertices[shape];
      if (target.length !== scaled.length) continue;
      const gap = Math.max(...target.map(vertex => Math.min(...scaled.map(point => distance(point, vertex)))),
        ...scaled.map(point => Math.min(...target.map(vertex => distance(point, vertex)))));
      if (gap < 0.13 && gap < (best?.gap ?? Infinity) - 0.01) best = { gap, outline: { shape, ...place } };
    }
  }
  return best?.outline;
}

/** Forme d’un contour fermé, ou rien si aucune ne lui ressemble : une image la rendra. */
export function outlineOf(path: Subpath): Outline | undefined {
  const extent = boxOf(flatten(path, 4).flat()), slack = Math.max(0.05, Math.max(extent.x1 - extent.x0, extent.y1 - extent.y0) * 0.004);
  const curved = path.segments.some(({ curve }) => curve);
  if (!curved) {
    if (path.segments.length > 64) return;
    const vertices = corners(flatten(path), slack);
    if (vertices.length === 4) {
      const sides = vertices.map((point, index): Point => { const next = vertices[(index + 1) % 4]; return [next[0] - point[0], next[1] - point[1]]; });
      const square = sides.every((side, index) => {
        const next = sides[(index + 1) % 4];
        return Math.abs(side[0] * next[0] + side[1] * next[1]) <= 0.02 * Math.hypot(...side) * Math.hypot(...next);
      });
      if (square) {
        const angle = normal(Math.atan2(sides[0][1], sides[0][0]) * 180 / Math.PI);
        // Un carré posé sur sa pointe se lit comme un losange, au texte droit.
        return Math.abs(angle) > 44.5 ? polygon(vertices) : { shape: 'rectangle', ...framed(vertices, angle).place };
      }
    }
    return vertices.length >= 3 && vertices.length <= 10 ? polygon(vertices) : undefined;
  }
  if (path.segments.length > 64) return;
  // Le plus long côté droit donne l’inclinaison ; une ellipse la montre par ses quatre bouts.
  let angle = 0, longest = 0, last: Point = [path.x, path.y];
  const ends: Point[] = [last];
  for (const { curve, to } of path.segments) {
    const next = to.slice(-2) as [number, number];
    if (!curve && distance(last, next) > longest) { longest = distance(last, next); angle = normal(Math.atan2(next[1] - last[1], next[0] - last[0]) * 180 / Math.PI); }
    last = next;
    ends.push(next);
  }
  if (longest <= slack && path.segments.length === 4) {
    const [a, b, c, d] = ends, long: Point = [c[0] - a[0], c[1] - a[1]], short: Point = [d[0] - b[0], d[1] - b[1]];
    if (Math.abs(long[0] * short[0] + long[1] * short[1]) < 0.02 * Math.hypot(...long) * Math.hypot(...short)) angle = normal(Math.atan2(long[1], long[0]) * 180 / Math.PI);
  }
  const points = flatten(path, 6), { straight, box, w, h, place } = framed(points, angle);
  if (!(w > 0 && h > 0)) return;
  const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  if (straight.every(([x, y]) => Math.abs(Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2)) - 1) < 0.03)) return { shape: 'ellipse', ...place };
  if (Math.abs(area(straight)) < 0.775 * w * h) return;
  // Un coin arrondi garde chaque point près d’un bord, et ne creuse jamais la forme.
  const sign = Math.sign(area(straight));
  const convex = straight.every((point, index) => {
    const next = straight[(index + 1) % straight.length], after = straight[(index + 2) % straight.length];
    return sign * ((next[0] - point[0]) * (after[1] - next[1]) - (next[1] - point[1]) * (after[0] - next[0])) > -slack * Math.max(w, h) * 0.05;
  });
  const near = Math.max(slack, 0.3 * Math.min(w, h));
  const edged = straight.every(([x, y]) => Math.min(x - box.x0, box.x1 - x, y - box.y0, box.y1 - y) <= near);
  return convex && edged ? { shape: 'rounded-rectangle', ...place } : undefined;
}

/** Deux contours de même centre remplis d’un trait : un cadre, dont l’encre est la couleur du contour. */
export function ringOf({ subpaths, fill, stroke }: PathMark): { outline: Outline; width: number } | undefined {
  if (subpaths.length !== 2 || !fill || stroke) return;
  const shapes = subpaths.map(outlineOf);
  if (!shapes[0] || !shapes[1]) return;
  const [inner, outer] = [shapes[0], shapes[1]].sort((a, b) => a.w * a.h - b.w * b.h);
  const across = (outer.w - inner.w) / 2, down = (outer.h - inner.h) / 2;
  if (across <= 0 || Math.abs(across - down) > 0.35 * Math.max(across, down) || across > 0.25 * Math.min(outer.w, outer.h) || Math.abs(outer.angle - inner.angle) > 0.5) return;
  if (Math.abs(outer.x + across - inner.x) > across * 0.35 + 0.1 || Math.abs(outer.y + down - inner.y) > down * 0.35 + 0.1) return;
  return { outline: { ...outer, x: outer.x + across / 2, y: outer.y + down / 2, w: outer.w - across, h: outer.h - down }, width: across };
}
