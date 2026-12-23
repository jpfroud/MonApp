import type { BoardObject, Point } from '../model';

type Stroke = readonly Point[];
/** Un morceau plus court ne se voit pas : il laisserait un point oublié sur le tableau. */
const shortestPiece = 0.5;

function toSegment(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const along = length ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length)) : 0;
  return Math.hypot(point.x - from.x - along * dx, point.y - from.y - along * dy);
}

const between = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * Part du segment [a, b] à moins de `radius` du passage de la gomme. Le long du segment, cette distance est convexe :
 * ce qui disparaît est donc d’un seul tenant.
 */
function erasedSpan(a: Point, b: Point, from: Point, to: Point, radius: number): [number, number] | undefined {
  if (Math.min(a.x, b.x) - radius > Math.max(from.x, to.x) || Math.max(a.x, b.x) + radius < Math.min(from.x, to.x)
    || Math.min(a.y, b.y) - radius > Math.max(from.y, to.y) || Math.max(a.y, b.y) + radius < Math.min(from.y, to.y)) return;
  const away = (t: number) => toSegment(between(a, b, t), from, to);
  let [low, high] = [0, 1];
  for (let step = 0; step < 40; step += 1) {
    const third = (high - low) / 3;
    if (away(low + third) <= away(high - third)) high -= third;
    else low += third;
  }
  const nearest = [0, 1, (low + high) / 2].reduce((best, t) => away(t) < away(best) ? t : best);
  if (away(nearest) > radius) return;
  const edge = (outside: number) => {
    if (away(outside) <= radius) return outside;
    let [inner, outer] = [nearest, outside];
    for (let step = 0; step < 30; step += 1) {
      const middle = (inner + outer) / 2;
      if (away(middle) <= radius) inner = middle;
      else outer = middle;
    }
    return outer;
  };
  return [edge(0), edge(1)];
}

function lengthOf(piece: Stroke) {
  let length = 0;
  for (let index = 1; index < piece.length; index += 1) length += Math.hypot(piece[index].x - piece[index - 1].x, piece[index].y - piece[index - 1].y);
  return length;
}

const visible = (piece: Stroke) => lengthOf(piece) >= shortestPiece;

/** Ce qui reste d’un trait après un passage de gomme ; `undefined` si elle ne l’a pas touché. */
export function cutStroke(points: Stroke, from: Point, to: Point, radius: number): Point[][] | undefined {
  if (!points.length) return;
  if (points.length === 1) return toSegment(points[0], from, to) <= radius ? [] : undefined;
  const pieces: Point[][] = [];
  let piece: Point[] = [points[0]];
  let touched = false;
  for (let index = 1; index < points.length; index += 1) {
    const [a, b] = [points[index - 1], points[index]];
    const erased = erasedSpan(a, b, from, to, radius);
    if (!erased) { piece.push(b); continue; }
    touched = true;
    const [start, end] = erased;
    if (start > 0) piece.push(between(a, b, start));
    pieces.push(piece);
    piece = end < 1 ? [between(a, b, end), b] : [];
  }
  if (!touched) return;
  pieces.push(piece);
  return pieces.filter(visible);
}

/** Le tracé n’a pas changé : une coupe calculée sur `source` vaut encore pour `latest`. */
export function sameTrace(source: BoardObject, latest: BoardObject) {
  return source.x === latest.x && source.y === latest.y
    && (source.points === latest.points || JSON.stringify(source.points) === JSON.stringify(latest.points));
}

/** Place et tracé d’un morceau, comme si on venait de le dessiner. `origin` est la place du trait d’origine. */
export function pieceGeometry(piece: Stroke, origin: Point): Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'points'> {
  const left = Math.min(...piece.map(({ x }) => x));
  const top = Math.min(...piece.map(({ y }) => y));
  return { x: origin.x + left, y: origin.y + top, w: Math.max(...piece.map(({ x }) => x)) - left, h: Math.max(...piece.map(({ y }) => y)) - top,
    points: piece.map(({ x, y }) => ({ x: x - left, y: y - top })) };
}

/**
 * Le plus long morceau garde l’objet, donc ses commentaires et sa place dans le plan ; les autres sont de nouveaux traits.
 * Coupé en plusieurs, un trait seul reste un seul dessin : ses morceaux forment un groupe.
 */
export function strokePieces(stroke: BoardObject, pieces: readonly Stroke[], sketchId: string = crypto.randomUUID()) {
  const [kept, ...others] = [...pieces].sort((a, b) => lengthOf(b) - lengthOf(a));
  const group = others.length && !stroke.groupId ? { groupId: sketchId } : {};
  return { kept: { ...pieceGeometry(kept, stroke), ...group },
    added: others.map((piece): BoardObject => ({ ...stroke, ...group, id: crypto.randomUUID(), ...pieceGeometry(piece, stroke) })) };
}
