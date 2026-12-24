import type { BoardObject, Point } from './model';
import { attachments, blockedRoute, connectorSides, crosses, elbow, halfway, type ConnectorRoute } from './connector-route.ts';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';
import { shownHandRoute } from '../server/drawing-looks.mjs';

type Box = { x: number; y: number; w: number; h: number };
type Obstacle = Box & { id: string; object: BoardObject };
type Scene = ReadonlyMap<string, BoardObject>;
type Index = { cells: Map<string, Obstacle[]>; wide: Obstacle[] };

const cell = 400;
/** Au-delà, un objet se compare à chaque trait plutôt que de remplir la grille. */
const widest = 16;
/** Marge autour du trait et de ses deux objets où chercher un passage. */
const around = 200;
/** Obstacles le long desquels un passage se cherche ; les autres se contrôlent seulement. */
const besideLimit = 12;
/** Une zone contient ses traits, un texte libre s’écrit dessus : aucun des deux ne les détourne. */
const passable = new Set<BoardObject['type']>(['frame', 'text', 'pen', 'line', 'arrow', 'connector']);

const indexes = new WeakMap<Scene, Index>();
/** Un tracé dépend de ses deux objets et de ceux d’alentour ; un nouveau relevé qui n’y change rien garde le résultat. */
const known = new WeakMap<BoardObject, { index: Index; from?: BoardObject; to?: BoardObject; area: Box; near: readonly Obstacle[]; route?: ConnectorRoute }>();

/** À appeler quand les objets de ce relevé changent sur place. */
export function invalidateObstacles(objects: Scene) {
  indexes.delete(objects);
}

function indexed(objects: Scene): Index {
  let index = indexes.get(objects);
  if (index) return index;
  index = { cells: new Map(), wide: [] };
  for (const object of objects.values()) {
    if (passable.has(object.type) || object.opacity === 0) continue;
    const { x, y, w, h } = rotatedShapeBounds(object) as Box;
    if (!(w > 0) || !(h > 0)) continue;
    const obstacle = { id: object.id, object, x, y, w, h };
    const [left, right, top, bottom] = [x, x + w, y, y + h].map(value => Math.floor(value / cell));
    if ((right - left + 1) * (bottom - top + 1) > widest) { index.wide.push(obstacle); continue; }
    for (let column = left; column <= right; column += 1) for (let row = top; row <= bottom; row += 1) {
      const key = `${column}:${row}`;
      const kept = index.cells.get(key);
      if (kept) kept.push(obstacle);
      else index.cells.set(key, [obstacle]);
    }
  }
  indexes.set(objects, index);
  return index;
}

const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function obstaclesIn({ cells, wide }: Index, area: Box) {
  const found = new Set(wide.filter(box => meets(box, area)));
  const [left, right, top, bottom] = [area.x, area.x + area.w, area.y, area.y + area.h].map(value => Math.floor(value / cell));
  if ((right - left + 1) * (bottom - top + 1) > cells.size) {
    for (const boxes of cells.values()) for (const box of boxes) if (meets(box, area)) found.add(box);
  } else for (let column = left; column <= right; column += 1) for (let row = top; row <= bottom; row += 1) {
    for (const box of cells.get(`${column}:${row}`) ?? []) if (meets(box, area)) found.add(box);
  }
  return [...found];
}

function boundsOf(points: readonly Point[], boxes: readonly Box[], margin: number): Box {
  const x = Math.min(...points.map(point => point.x), ...boxes.map(box => box.x)) - margin;
  const y = Math.min(...points.map(point => point.y), ...boxes.map(box => box.y)) - margin;
  return { x, y, w: Math.max(...points.map(point => point.x), ...boxes.map(box => box.x + box.w)) + margin - x,
    h: Math.max(...points.map(point => point.y), ...boxes.map(box => box.y + box.h)) + margin - y };
}

const crossed = (points: readonly Point[], boxes: readonly Box[]) =>
  boxes.filter(box => points.some((point, index) => index > 0 && crosses(points[index - 1], point, box)));

/**
 * Tracé en coude qui évite les formes placées sur son chemin, quand quelques angles droits y suffisent. Rien si le tracé d’origine
 * est libre, s’il a été façonné à la main ou s’il n’y a pas de passage simple : il garde alors sa place.
 */
export function detouredRoute(line: BoardObject, from: BoardObject | undefined, to: BoardObject | undefined, objects: Scene,
  original: () => readonly Point[]): ConnectorRoute | undefined {
  if (line.lineRoute !== 'elbow' || line.lineAnchors !== 'outline' || line.cardDependency || !from || !to || from.id === to.id
    || from.mindMapParentId === to.id || to.mindMapParentId === from.id) return undefined;
  const hand = shownHandRoute(line);
  if (hand?.turns) return undefined;
  const index = indexed(objects);
  const cached = known.get(line);
  const settled = cached?.from === from && cached.to === to ? cached : undefined;
  if (settled?.index === index) return settled.route;
  const ends = [from, to].map(node => rotatedShapeBounds(node) as Box);
  const points = settled ? [] : original();
  const area = settled?.area ?? boundsOf(points, ends, around);
  // Un objet posé contre l’un des deux, ou sous lui, fait partie de son départ.
  const others = (boxes: Obstacle[]) => boxes.filter(box => box.id !== from.id && box.id !== to.id && !ends.some(end => meets(end, box)));
  const near = others(obstaclesIn(index, area));
  const same = settled?.near.length === near.length && settled.near.every((box, at) => box.object === near[at].object);
  const route = same ? settled.route : search(settled ? original() : points);
  known.set(line, { index, from, to, area, near, route });
  return route;

  function search(points: readonly Point[]): ConnectorRoute | undefined {
    const blocking = crossed(points, near);
    if (!blocking.length) return undefined;
    const beside = [...new Set([...blocking, ...near])].slice(0, besideLimit);
    const sides = connectorSides(line);
    let best: ReturnType<typeof elbow> | undefined;
    for (const start of attachments(from, sides?.[0], points[0], hand?.from)) for (const end of attachments(to, sides?.[1], points.at(-1)!, hand?.to)) {
      const candidate = elbow(start, end, near, beside);
      if (!best || candidate.cost < best.cost) best = candidate;
    }
    // Hors de l’étendue fouillée, rien ne dit que la place est libre.
    if (!best || best.cost >= blockedRoute || best.points.some(({ x, y }) => x < area.x || y < area.y || x > area.x + area.w || y > area.y + area.h)) return undefined;
    return { path: { kind: 'polyline', points: best.points }, labelCenter: halfway(best.points) };
  }
}
