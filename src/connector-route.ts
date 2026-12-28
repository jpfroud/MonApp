import type { BoardObject, Point } from './model';
import { bpmnObjectGeometry, bpmnOutlineAnchor, type BpmnGeometry } from './bpmn-shape.ts';
import { shownShape } from './figure-shapes.ts';
import { shapeVertices } from './shape-geometry.ts';
import { rotatedShapeBounds, rotateShapePoint } from '../server/shape-rotation.mjs';
import { shownHandRoute, turnedHandRoute } from '../server/drawing-looks.mjs';
import { handRoutePoints } from './hand-route.ts';

export type ConnectionSide = 'n' | 'e' | 's' | 'w';
type Box = { x: number; y: number; w: number; h: number };
export type RouteStart = { point: Point; normal?: Point; box?: Box };
type End = RouteStart;
type CurvePoints = readonly [Point, Point, Point, Point];
export type ConnectorRoute = { labelCenter: Point; path: { kind: 'polyline'; points: readonly Point[] } | { kind: 'curve'; points: CurvePoints } };

export const connectionSides = ['n', 'e', 's', 'w'] as const;
const normals: Record<ConnectionSide, Point> = { n: { x: 0, y: -1 }, e: { x: 1, y: 0 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 } };
const lead = 24;

/**
 * Après son départ et son arrivée, un connecteur peut porter la direction de ses deux côtés d'attache.
 * (0, 0) laisse le côté automatique. Une version antérieure ignore ces points et choisit les côtés elle-même.
 */
export function connectorSidePoints(from?: ConnectionSide, to?: ConnectionSide): Point[] {
  return from || to ? [from, to].map(side => side ? { ...normals[side] } : { x: 0, y: 0 }) : [];
}

function sideOf(direction?: Point): ConnectionSide | undefined {
  if (!direction || !direction.x && !direction.y) return undefined;
  if (Math.abs(direction.x) >= Math.abs(direction.y)) return direction.x > 0 ? 'e' : 'w';
  return direction.y > 0 ? 's' : 'n';
}

export function connectorSides({ points, fromId, toId }: BoardObject): readonly [ConnectionSide | undefined, ConnectionSide | undefined] | undefined {
  if (points?.length !== 4 && points?.length !== 6 || fromId === toId) return undefined;
  const from = fromId ? sideOf(points[2]) : undefined;
  const to = toId ? sideOf(points[3]) : undefined;
  return from || to ? [from, to] : undefined;
}

export function sideMiddle({ x, y, w, h }: Box, side: ConnectionSide): Point {
  return { x: side === 'w' ? x : side === 'e' ? x + w : x + w / 2, y: side === 'n' ? y : side === 's' ? y + h : y + h / 2 };
}

/**
 * Point du contour en face de cette part d'un côté, comptée depuis la gauche ou le haut de l'objet non tourné.
 * Un côté ne touche pas toujours la forme, comme les flancs d'un triangle.
 */
function outlinePoint(node: BoardObject, side: ConnectionSide, share: number): Point {
  const normal = normals[side];
  const symbol = bpmnObjectGeometry(node);
  if (symbol) return symbolPoint(symbol, normal, share);
  const edge = sideMiddle(node, side);
  const place = normal.x ? { x: edge.x, y: node.y + node.h * share } : { x: node.x + node.w * share, y: edge.y };
  const shape = shownShape(node);
  if (share !== .5 && (shape === 'ellipse' || node.type === 'ellipse' && shape === undefined)) {
    const depth = .5 - Math.sqrt(Math.max(0, .25 - (share - .5) ** 2));
    return { x: place.x - normal.x * node.w * depth, y: place.y - normal.y * node.h * depth };
  }
  const vertices = shape && (node.type === 'rect' || shape !== node.shape)
    ? (shapeVertices as Record<string, readonly (readonly [number, number])[] | undefined>)[shape] : undefined;
  if (!vertices) return place;
  const [along, across] = normal.x ? [0, 1] : [1, 0];
  const crossings = vertices.flatMap((start, index) => {
    const end = vertices[(index + 1) % vertices.length];
    const before = start[across] - share, after = end[across] - share;
    return before === after || before * after > 0 ? [] : [start[along] + (end[along] - start[along]) * before / (before - after)];
  });
  if (!crossings.length) return place;
  const position = side === 'n' || side === 'w' ? Math.min(...crossings) : Math.max(...crossings);
  return normal.x ? { x: node.x + node.w * position, y: place.y } : { x: place.x, y: node.y + node.h * position };
}

/** Un symbole BPMN ne connaît son bord que dans une direction depuis son centre : on cherche celle qui mène à la part voulue. */
function symbolPoint(symbol: BpmnGeometry, normal: Point, share: number): Point {
  const { body, center } = symbol;
  if (share === .5) return bpmnOutlineAnchor(symbol, { x: center.x + normal.x, y: center.y + normal.y });
  const across = normal.x ? 'y' : 'x';
  const wanted = normal.x ? body.y + body.h * share : body.x + body.w * share;
  const toward = (offset: number) => bpmnOutlineAnchor(symbol, normal.x
    ? { x: center.x + normal.x * body.w / 2, y: center.y + offset * body.h / 2 } : { x: center.x + offset * body.w / 2, y: center.y + normal.y * body.h / 2 });
  let low = -1, high = 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (toward(middle)[across] < wanted) low = middle;
    else high = middle;
  }
  return toward((low + high) / 2);
}

/** Point d'attache d'un objet, sa direction de sortie et l'étendue de l'objet, rotation comprise. */
export function attachment(node: BoardObject, side: ConnectionSide, share = .5) {
  const place = outlinePoint(node, side, share);
  const point = rotateShapePoint(node, place);
  const tip = rotateShapePoint(node, { x: place.x + normals[side].x, y: place.y + normals[side].y });
  return { point, normal: { x: tip.x - point.x, y: tip.y - point.y }, box: rotatedShapeBounds(node) as Box };
}

/** Place du bord sous ce point, à cette distance au plus : son côté, et la part de ce côté. */
export function edgePlace(node: BoardObject, point: Point, reach: number): { side: ConnectionSide; share: number } | undefined {
  const { x, y } = rotateShapePoint(node, point, true);
  const share = (value: number) => Math.round(Math.min(.95, Math.max(.05, value)) * 1e4) / 1e4;
  const places = connectionSides.map(side => {
    const part = share(normals[side].x ? (y - node.y) / node.h : (x - node.x) / node.w);
    return { side, share: part, gap: distance(outlinePoint(node, side, part), { x, y }) };
  });
  const { gap, ...nearest } = places.reduce((best, place) => place.gap < best.gap ? place : best);
  return gap <= reach ? nearest : undefined;
}

export function attachments(node: BoardObject | undefined, side: ConnectionSide | undefined, free: Point, share?: number): End[] {
  if (!node) return [{ point: free }];
  return side ? [attachment(node, side, share)] : connectionSides.map(candidate => attachment(node, candidate));
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function advance(point: Point, direction: Point, reach: number): Point {
  return { x: point.x + direction.x * reach, y: point.y + direction.y * reach };
}

function between(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Retire les points confondus et les étapes d'une même ligne droite. */
export function tidy(points: readonly Point[]) {
  const path: Point[] = [];
  for (const point of points) {
    const last = path.at(-1);
    if (last && Math.abs(last.x - point.x) < .01 && Math.abs(last.y - point.y) < .01) continue;
    const before = path.at(-2);
    // Deux attaches à la même hauteur ne le sont qu'à un arrondi près.
    const level = last && before && (['x', 'y'] as const).some(axis => Math.abs(before[axis] - last[axis]) < .01 && Math.abs(point[axis] - last[axis]) < .01);
    if (last && before && (level || (last.x - before.x) * (point.y - last.y) === (last.y - before.y) * (point.x - last.x))
      && (last.x - before.x) * (point.x - last.x) + (last.y - before.y) * (point.y - last.y) > 0) path.pop();
    path.push(point);
  }
  return path;
}

export function crosses(a: Point, b: Point, box?: Box) {
  return Boolean(box && Math.max(a.x, b.x) > box.x + 1 && Math.min(a.x, b.x) < box.x + box.w - 1
    && Math.max(a.y, b.y) > box.y + 1 && Math.min(a.y, b.y) < box.y + box.h - 1);
}

/**
 * Longueur du premier et du dernier segment. Deux bouts proches se partagent la place entre eux : au-delà, le tracé
 * dépasserait l’autre bout et reviendrait sur ses pas.
 */
function leadOf({ point, normal }: End, other: End) {
  if (!normal) return 0;
  const way = normals[sideOf(normal)!];
  const room = (other.point.x - point.x) * way.x + (other.point.y - point.y) * way.y;
  if (room <= 0) return lead;
  const facing = other.normal && normals[sideOf(other.normal)!];
  const turn = facing ? way.x * facing.x + way.y * facing.y : 0;
  return turn > 0 ? lead : Math.min(lead, turn < 0 ? room / 2 : room);
}

/** `around` : objets à contourner, à `berth` de distance. Sans passage simple, le coût dépasse `blockedRoute`. */
export const blockedRoute = 1e5;
const berth = 16;
export const elbow = (from: End, to: End) => cheaperElbow(from, to, [], [], Infinity)!;

/** Le meilleur coude dont le coût reste sous `ceiling`, s’il y en a un. */
export function cheaperElbow(from: End, to: End, around: readonly Box[], beside: readonly Box[], ceiling: number) {
  const straighten = (end: End, other: End) => end.normal ? advance(end.point, normals[sideOf(end.normal)!], leadOf(end, other)) : end.point;
  const first = straighten(from, to), last = straighten(to, from);
  const middle = between(first, last);
  const boxes = [from.box, to.box].flatMap(box => box ? [box] : []);
  const left = Math.min(first.x, last.x, ...boxes.map(box => box.x - lead));
  const right = Math.max(first.x, last.x, ...boxes.map(box => box.x + box.w + lead));
  const top = Math.min(first.y, last.y, ...boxes.map(box => box.y - lead));
  const bottom = Math.max(first.y, last.y, ...boxes.map(box => box.y + box.h + lead));
  const alongX = (x: number) => [{ x, y: first.y }, { x, y: last.y }];
  const alongY = (y: number) => [{ x: first.x, y }, { x: last.x, y }];
  let best: { points: Point[]; cost: number } | undefined;
  const ends = distance(from.point, first) + distance(last, to.point);
  // Un tracé a deux points au moins ; un pixel couvre les arrondis.
  // À longueur égale, le premier passage essayé reste, même à un arrondi près : le coude se place au milieu.
  const limit = () => best ? best.cost - .01 : ceiling;
  const tooLong = (length: number) => ends + length + 79 >= limit();
  if (tooLong(distance(first, last))) return undefined;
  for (const bends of [alongX(middle.x), alongY(middle.y), alongX(last.x), alongX(first.x), alongX(left), alongX(right), alongY(top), alongY(bottom),
    ...beside.flatMap(box => [alongX(box.x - berth), alongX(box.x + box.w + berth), alongY(box.y - berth), alongY(box.y + box.h + berth)])]) {
    if (tooLong(distance(first, bends[0]) + distance(bends[0], bends[1]) + distance(bends[1], last))) continue;
    const points = tidy([from.point, first, ...bends, last, to.point]);
    let cost = points.length * 40;
    for (let index = 1; index < points.length; index += 1) cost += distance(points[index - 1], points[index]);
    // Déjà plus long qu’un autre : inutile de chercher ce qu’il traverse.
    if (cost >= limit()) continue;
    // Le coût ne fait que monter : au-delà du meilleur, le reste du tracé n’a plus à être comparé aux objets.
    for (let index = 1; index < points.length && cost < limit(); index += 1) {
      const start = points[index - 1], end = points[index];
      if (index > 1 && crosses(start, end, from.box) || index < points.length - 1 && crosses(start, end, to.box)
        || around.some(box => crosses(start, end, box))) cost += blockedRoute;
      const before = points[index - 2];
      if (before && (start.x - before.x) * (end.x - start.x) + (start.y - before.y) * (end.y - start.y) < 0) cost += blockedRoute;
    }
    if (cost < limit()) best = { points, cost };
  }
  return best;
}

function curve(from: End, to: End) {
  const span = distance(from.point, to.point);
  const reach = Math.min(Math.max(span * .45, lead), 240);
  const leave = from.normal && advance(from.point, from.normal, reach);
  const arrive = to.normal && advance(to.point, to.normal, reach);
  const first = leave ?? between(from.point, arrive ?? to.point);
  const last = arrive ?? between(to.point, first);
  return { points: [from.point, first, last, to.point] as const, cost: distance(from.point, first) + distance(first, last) + distance(last, to.point) };
}

function straight(from: End, to: End) {
  const dx = to.point.x - from.point.x, dy = to.point.y - from.point.y;
  const backwards = (from.normal && from.normal.x * dx + from.normal.y * dy < 0 ? 1 : 0) + (to.normal && to.normal.x * dx + to.normal.y * dy > 0 ? 1 : 0);
  return { points: [from.point, to.point], cost: Math.hypot(dx, dy) + backwards * 1e5 };
}

export function halfway(points: readonly Point[]): Point {
  let remaining = points.reduce((sum, point, index) => index ? sum + distance(points[index - 1], point) : 0, 0) / 2;
  for (let index = 1; index < points.length; index += 1) {
    const length = distance(points[index - 1], points[index]);
    if (length >= remaining && length) {
      const ratio = remaining / length;
      return { x: points[index - 1].x + (points[index].x - points[index - 1].x) * ratio, y: points[index - 1].y + (points[index].y - points[index - 1].y) * ratio };
    }
    remaining -= length;
  }
  return points[0];
}

/** Au plus cet écart entre deux faces, un coude serait un petit crochet : le trait passe droit. */
const nearlyLevel = 15;

/** Les deux attaches glissées chacune de la moitié de l’écart, pour que des objets presque alignés se relient d’un trait droit. */
export function levelled(from: BoardObject | undefined, to: BoardObject | undefined, start: End, end: End): readonly [End, End] {
  const same = [start, end] as const;
  if (!from || !to || from.id === to.id || !start.normal || !end.normal || from.rotation || to.rotation) return same;
  // Bords collés ou centres confondus : aucune direction ne mène de l’un à l’autre.
  const sides = [sideOf(start.normal), sideOf(end.normal)] as const;
  if (!sides[0] || !sides[1]) return same;
  const way = normals[sides[0]], facing = normals[sides[1]];
  if (way.x + facing.x || way.y + facing.y || (end.point.x - start.point.x) * way.x + (end.point.y - start.point.y) * way.y <= 0) return same;
  const across = way.x ? 'y' : 'x', size = way.x ? 'h' : 'w';
  const gap = end.point[across] - start.point[across];
  if (Math.abs(gap) < .01 || Math.abs(gap) > nearlyLevel || Math.abs(gap) > .6 * Math.min(from[size], to[size])) return same;
  const moved = [attachment(from, sides[0], .5 + gap / 2 / from[size]), attachment(to, sides[1], .5 - gap / 2 / to[size])] as const;
  return Math.abs(moved[0].point[across] - moved[1].point[across]) < .01 ? moved : same;
}

const known = new WeakMap<BoardObject, { from?: BoardObject; to?: BoardObject; route: ConnectorRoute }>();

/** Tracé d'un connecteur façonné à la main, ou dont au moins un côté d'attache est fixé. Un côté libre prend la face la mieux placée. */
export function sidedConnectorRoute(object: BoardObject, from: BoardObject | undefined, to: BoardObject | undefined): ConnectorRoute | undefined {
  const hand = shownHandRoute(object);
  const sides = connectorSides(object) ?? (hand?.turns ? [undefined, undefined] as const : undefined);
  if (!sides) return undefined;
  const cached = known.get(object);
  if (cached && cached.from === from && cached.to === to) return cached.route;
  const [first = { x: 0, y: 0 }, second = { x: object.w, y: object.h }] = object.points ?? [];
  const [start, end] = [first, second].map(point => ({ x: object.x + point.x, y: object.y + point.y }));
  const starts = attachments(from, sides[0], start, hand?.from);
  const ends = attachments(to, sides[1], end, hand?.to);
  const kind = object.lineRoute ?? 'straight';
  const trace: (from: End, to: End) => { points: readonly Point[]; cost: number } = kind === 'elbow' ? elbow : kind === 'curve' ? curve : straight;
  const shaped = kind === 'elbow' && hand && starts.length === 1 && ends.length === 1 ? handRoutePoints(turnedHandRoute(object, from, to)!, starts[0], ends[0]) : undefined;
  const drawn = shaped && tidy(shaped);
  let best: ReturnType<typeof trace> | undefined = drawn && { points: drawn, cost: 0 };
  if (!best) for (const a of starts) for (const b of ends) {
    const candidate = kind === 'elbow' && !hand?.from && !hand?.to ? trace(...levelled(from, to, a, b)) : trace(a, b);
    if (!best || candidate.cost < best.cost) best = candidate;
  }
  const { points } = best!;
  const route: ConnectorRoute = kind === 'curve'
    ? { path: { kind, points: points as CurvePoints }, labelCenter: { x: (points[0].x + 3 * points[1].x + 3 * points[2].x + points[3].x) / 8,
      y: (points[0].y + 3 * points[1].y + 3 * points[2].y + points[3].y) / 8 } }
    : { path: { kind: 'polyline', points }, labelCenter: halfway(points) };
  known.set(object, { from, to, route });
  return route;
}
