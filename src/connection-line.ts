import { boundedDash } from '../server/frame-appearance.mjs';
import { unspacedPieces } from './word-breaks.ts';
import { mindMapColumnGap } from './mind-map-tools/tree-layout.ts';
import { maximumTextSize } from '../server/text-size.mjs';
import type { BoardObject, LineTip, Point } from './model';
import { shownFrame } from '../server/frame-appearance.mjs';
import { rotateShapePoint } from '../server/shape-rotation.mjs';
import { bpmnObjectGeometry, bpmnOutlineAnchor, type BpmnGeometry } from './bpmn-shape.ts';
import { shownBend, shownFigure, shownHandRoute, shownTip } from '../server/drawing-looks.mjs';
import { figureVertices } from './figure-shapes.ts';
import { tippedLine, type LinePath as ConnectionPath, type TipShape } from './line-tips.ts';
import { connectedCell, connectorCells } from './connector-cells.ts';
import { connectorSides, edgePlace, attachment, levelled, sidedConnectorRoute } from './connector-route.ts';
import { detouredRoute } from './connector-detour.ts';

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type LabelArea = Box & { center: Point; size: number; padding: number; text: string; /** Hauteur que le texte peut prendre sans déborder du trait. */ room: number };
type ConnectionStyle = Required<Pick<BoardObject, 'lineRoute' | 'linePattern' | 'lineStartArrow' | 'lineEndArrow'>>
  & { startTip: LineTip | null; endTip: LineTip | null; dashGap: 'wide' | null };
type CurvePoints = readonly [Point, Point, Point, Point];
type ConnectionGeometry = {
  start: Point;
  end: Point;
  /** Trait entier, d’un bout à l’autre. */
  path: ConnectionPath;
  /** Le même avant la courbure choisie. */
  base: ConnectionPath;
  /** Ce qui se trace : un bout plein ou creux remplace la fin du trait. */
  drawn: ConnectionPath;
  /** Flèches et barres, tracées comme le trait. */
  heads: Array<readonly Point[]>;
  tips: readonly TipShape[];
  dash: number[];
  strokeWidth: number;
  bounds: Box;
  loopRight?: number;
  labelCenter?: Point;
  bend?: Point;
  /** Milieu propre à une route écartée ou à côtés choisis, avant tout déplacement du libellé. */
  routeCenter?: Point;
  horizontal?: boolean;
};

type ConnectionLane = { index: number; count: number };
type SeparatedRoute = { path: ConnectionPath; labelCenter: Point; loopRight?: number };

export const connectionLabelFontSize = 15;
const labelLines = 3, labelLeading = 1.25;
export const connectionLabelBackground = '#ffffff';

const labelCache = new WeakMap<BoardObject, string>();
const geometryCache = new WeakMap<BoardObject, ConnectionGeometry>();
type SceneLanes = { curves: Map<string, ConnectionLane>; twins: Map<string, readonly BoardObject[]> };
const sceneLanes = new WeakMap<ReadonlyMap<string, BoardObject>, SceneLanes>();

export function isConnectionLine(object: Pick<BoardObject, 'type'>) {
  return object.type === 'line' || object.type === 'arrow' || object.type === 'connector';
}

export function connectionPairKey(from: string, to: string) {
  return JSON.stringify(from < to ? [from, to] : [to, from]);
}

function curvePair(object: BoardObject) {
  const { fromId, toId } = object;
  if (object.type !== 'connector' || object.cardDependency || object.lineAnchors !== 'outline' || !fromId || !toId
    || fromId !== toId && object.lineRoute !== 'curve' || connectorSides(object) || connectorCells(object).some(Boolean)) return undefined;
  return connectionPairKey(fromId, toId);
}

/** Les autres liaisons d’une même paire suivent le même chemin : elles s’écartent aussi, sauf un tracé ou une attache choisis à la main. */
function twinPair(object: BoardObject) {
  const { fromId, toId } = object;
  if (object.type !== 'connector' || object.cardDependency || object.lineAnchors !== 'outline' || !fromId || !toId || fromId === toId
    || curvePair(object) || connectorCells(object).some(Boolean) || shownHandRoute(object) || shownBend(object)) return undefined;
  return connectionPairKey(fromId, toId);
}

/** Change dès que la place d’une liaison parmi celles de la même paire peut changer. */
export function connectionLanePair(object: BoardObject) {
  const curve = curvePair(object);
  if (curve) return curve;
  const twin = twinPair(object);
  return twin && `${twin} ${object.lineRoute ?? 'straight'} ${connectorSides(object)?.map(side => side ?? '').join() ?? ''}`;
}

export function invalidateConnectionLanes(objects: ReadonlyMap<string, BoardObject>) {
  sceneLanes.delete(objects);
}

export function reuseConnectionLanes(source: ReadonlyMap<string, BoardObject>, target: ReadonlyMap<string, BoardObject>) {
  const lanes = sceneLanes.get(source);
  if (lanes) sceneLanes.set(target, lanes);
}

function connectionLanes(objects: ReadonlyMap<string, BoardObject>) {
  const previous = sceneLanes.get(objects);
  if (previous) return previous;
  const groups = new Map<string, string[]>();
  const pairs = new Map<string, BoardObject[]>();
  for (const object of objects.values()) {
    const twin = twinPair(object);
    if (twin && objects.has(object.fromId!) && objects.has(object.toId!)) {
      const siblings = pairs.get(twin);
      if (siblings) siblings.push(object);
      else pairs.set(twin, [object]);
      continue;
    }
    const pair = curvePair(object);
    if (!pair || !objects.has(object.fromId!) || !objects.has(object.toId!)) continue;
    const siblings = groups.get(pair);
    if (siblings) siblings.push(object.id);
    else groups.set(pair, [object.id]);
  }
  const curves = new Map<string, ConnectionLane>();
  for (const siblings of groups.values()) {
    if (siblings.length < 2) continue;
    siblings.sort();
    siblings.forEach((id, index) => curves.set(id, { index, count: siblings.length }));
  }
  const lanes = { curves, twins: new Map([...pairs].filter(([, siblings]) => siblings.length > 1)) };
  sceneLanes.set(objects, lanes);
  return lanes;
}

export function connectionStyle(object: BoardObject): ConnectionStyle {
  return {
    lineRoute: object.lineRoute ?? 'straight',
    linePattern: object.linePattern ?? 'solid',
    lineStartArrow: object.lineStartArrow ?? 'none',
    lineEndArrow: object.lineEndArrow ?? (object.type === 'arrow' || object.type === 'connector' ? 'arrow' : 'none'),
    startTip: object.startTip ?? null,
    endTip: object.endTip ?? null,
    dashGap: object.dashGap ?? null,
  };
}

/** Objet auquel une ligne s’attache. Une grille se relie par le bord que l’on voit, bande du titre comprise ; un tableau, parfois par une cellule. */
export function attachedNode(line: BoardObject, end: 'from' | 'to', objects: ReadonlyMap<string, BoardObject>) {
  const id = end === 'from' ? line.fromId : line.toId;
  const node = id ? objects.get(id) : undefined;
  const cell = node?.type === 'table' ? connectorCells(line)[end === 'from' ? 0 : 1] : undefined;
  return node && (cell && connectedCell(node, cell) || shownFrame(node));
}

function center(object: Box) {
  return { x: object.x + object.w / 2, y: object.y + object.h / 2 };
}

/** Bord d’une silhouette dans cette direction depuis son centre ; le plus lointain quand elle a un creux. */
function figureAnchor(node: Box, vertices: readonly (readonly [number, number])[], { x: dx, y: dy }: Point): Point {
  const middle = center(node);
  let reach = 0;
  vertices.forEach(([ax, ay], index) => {
    const [bx, by] = vertices[(index + 1) % vertices.length];
    const from = { x: (ax - 0.5) * node.w, y: (ay - 0.5) * node.h };
    const side = { x: (bx - ax) * node.w, y: (by - ay) * node.h };
    const cross = dx * side.y - dy * side.x;
    if (!cross) return;
    const along = (from.x * side.y - from.y * side.x) / cross, across = (from.x * dy - from.y * dx) / cross;
    if (along > reach && across >= 0 && across <= 1) reach = along;
  });
  return { x: middle.x + dx * reach, y: middle.y + dy * reach };
}

function outlineAnchor(node: BoardObject, toward: Point, middle = center(node), symbol?: BpmnGeometry): Point {
  if (symbol) return bpmnOutlineAnchor(symbol, toward);
  toward = rotateShapePoint(node, toward, true);
  const dx = toward.x - middle.x;
  const dy = toward.y - middle.y;
  if ((!dx && !dy) || !node.w || !node.h) return middle;
  const figure = shownFigure(node);
  if (figure) return rotateShapePoint(node, figureAnchor(node, figureVertices[figure], { x: dx, y: dy }));
  const xRatio = Math.abs(2 * dx / node.w);
  const yRatio = Math.abs(2 * dy / node.h);
  let extent = Math.max(xRatio, yRatio);
  if (node.type === 'ellipse' || ((node.type === 'rect' || node.type === 'sticky') && node.shape === 'ellipse')) extent = Math.hypot(xRatio, yRatio);
  if (node.type === 'rect' && node.shape === 'diamond') extent = xRatio + yRatio;
  return rotateShapePoint(node, { x: middle.x + dx / extent, y: middle.y + dy / extent });
}

/** Une branche de carte mentale quitte son parent par le côté tourné vers l’enfant : dans une colonne, aucune ne passe sous un nœud voisin. */
function mindMapSideways(from: BoardObject, to: BoardObject) {
  if (to.type !== 'rect' || to.mindMapParentId !== from.id) return undefined;
  const sideways = Math.max(to.x - from.x - from.w, from.x - to.x - to.w);
  const upright = Math.max(to.y - from.y - from.h, from.y - to.y - to.h);
  const inPlace = (gap: number) => Math.abs(gap - mindMapColumnGap) < 1;
  return sideways >= 0 && inPlace(sideways) !== inPlace(upright) ? inPlace(sideways) : sideways >= upright;
}

export function connectionEndpoints(object: BoardObject, objects: ReadonlyMap<string, BoardObject>): readonly [Point, Point, boolean?] {
  const from = attachedNode(object, 'from', objects);
  const to = object.toId === object.fromId ? from : attachedNode(object, 'to', objects);
  const sided = sidedConnectorRoute(object, from, to);
  if (sided) return [sided.path.points[0], sided.path.points.at(-1)!];
  const outlined = object.lineAnchors === 'outline';
  const fromSymbol = outlined && from ? bpmnObjectGeometry(from) : undefined;
  const toSymbol = from === to ? fromSymbol : outlined && to ? bpmnObjectGeometry(to) : undefined;
  if (from && from === to) {
    const body = fromSymbol?.body ?? from;
    const middle = fromSymbol?.center ?? center(from);
    const separation = Math.max(1, Math.min(28, body.h * 0.15));
    const x = body.x + body.w;
    return [outlineAnchor(from, { x, y: middle.y - separation }, middle, fromSymbol),
      outlineAnchor(from, { x, y: middle.y + separation }, middle, fromSymbol)] as const;
  }
  const [start, end] = object.points ?? [];
  const a = from ? fromSymbol?.center ?? center(from) : start ? { x: object.x + start.x, y: object.y + start.y } : object;
  const b = to ? toSymbol?.center ?? center(to) : { x: object.x + (end?.x ?? object.w), y: object.y + (end?.y ?? object.h) };
  if (!outlined) return [a, b] as const;
  if (object.lineRoute === 'elbow' || object.lineRoute === 'curve') {
    const horizontal = (from && to ? mindMapSideways(from, to) : undefined) ?? Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const towardB = horizontal ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const towardA = horizontal ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
    const start = from ? outlineAnchor(from, towardB, a, fromSymbol) : a, end = to ? outlineAnchor(to, towardA, b, toSymbol) : b;
    if (object.lineRoute === 'elbow' && from && to && to.mindMapParentId !== from.id) {
      const way = horizontal ? { x: Math.sign(end.x - start.x), y: 0 } : { x: 0, y: Math.sign(end.y - start.y) };
      const [first, last] = levelled(from, to, { point: start, normal: way }, { point: end, normal: { x: -way.x, y: -way.y } });
      return [first.point, last.point, horizontal];
    }
    return [start, end, horizontal];
  }
  return [from ? outlineAnchor(from, b, a, fromSymbol) : a, to ? outlineAnchor(to, a, b, toSymbol) : b] as const;
}

export function connectionMidpoint(start: Point, end: Point): Point {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function connectionPath(start: Point, end: Point, route: ConnectionStyle['lineRoute'], alongX?: boolean): ConnectionPath {
  if (route === 'straight' || start.x === end.x || start.y === end.y) return { kind: 'polyline', points: [start, end] };
  // The symmetric controls/corners keep the label at the same midpoint for all routes.
  const middle = connectionMidpoint(start, end);
  const horizontal = alongX ?? Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
  const first = horizontal ? { x: middle.x, y: start.y } : { x: start.x, y: middle.y };
  const second = horizontal ? { x: middle.x, y: end.y } : { x: end.x, y: middle.y };
  return route === 'curve' ? { kind: 'curve', points: [start, first, second, end] }
    : { kind: 'polyline', points: [start, first, second, end] };
}

function separatedConnection(from: BoardObject, to: BoardObject, lane: ConnectionLane): SeparatedRoute {
  const fromSymbol = bpmnObjectGeometry(from);
  const a = fromSymbol?.center ?? center(from);
  if (from === to) {
    const body = fromSymbol?.body ?? from;
    const side = body.x + body.w;
    const level = lane.index * Math.min(28, 196 / (lane.count - 1));
    const spread = Math.max(1, Math.min(28, body.h * 0.15)) + body.h * 0.2 * lane.index / (lane.count - 1);
    const start = outlineAnchor(from, { x: side, y: a.y - spread }, a, fromSymbol);
    const end = outlineAnchor(from, { x: side, y: a.y + spread }, a, fromSymbol);
    const hinge = side + 12 + 8 * lane.index / (lane.count - 1);
    const right = side + 44 + level;
    const top = body.y - 10 - level;
    const bottom = body.y + body.h + 10 + level;
    return {
      loopRight: right, labelCenter: { x: right, y: top },
      path: { kind: 'polyline', points: [start, { x: hinge, y: start.y }, { x: hinge, y: top }, { x: right, y: top },
        { x: right, y: bottom }, { x: hinge, y: bottom }, { x: hinge, y: end.y }, end] },
    };
  }
  const toSymbol = bpmnObjectGeometry(to);
  const b = toSymbol?.center ?? center(to);
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const side = from.id < to.id ? 1 : -1;
  const offset = (lane.index - (lane.count - 1) / 2) * Math.min(48, 336 / (lane.count - 1));
  // Reverse arrows use the same physical family of lanes as forward arrows.
  const shift = length ? { x: -dy / length * offset * side, y: dx / length * offset * side } : { x: 0, y: offset };
  const first = { x: a.x + dx / 3 + shift.x, y: a.y + dy / 3 + shift.y };
  const second = { x: b.x - dx / 3 + shift.x, y: b.y - dy / 3 + shift.y };
  const start = outlineAnchor(from, first, a, fromSymbol);
  const end = outlineAnchor(to, second, b, toSymbol);
  const points = [start, first, second, end] as const;
  // On steep transitions, broad labels also need spacing along the travel axis.
  const verticalOrder = dx * side < 0 ? -1 : 1;
  const fraction = Math.abs(dy) > Math.abs(dx)
    ? 0.5 + (lane.index / (lane.count - 1) - 0.5) * 0.62 * Math.sign(dy) * verticalOrder : 0.5;
  return { path: { kind: 'curve', points }, labelCenter: cubicPoint(points, fraction) };
}

function cubicPoint([a, b, c, d]: CurvePoints, t: number) {
  const u = 1 - t;
  const first = u * u * u, second = 3 * u * u * t;
  const third = 3 * u * t * t, last = t * t * t;
  return { x: first * a.x + second * b.x + third * c.x + last * d.x,
    y: first * a.y + second * b.y + third * c.y + last * d.y };
}

/** Écart entre deux liaisons d’un même chemin : leurs flèches ne se touchent plus. */
const twinGap = 24;

function plainPath(object: BoardObject, from: BoardObject | undefined, to: BoardObject | undefined, objects: ReadonlyMap<string, BoardObject>) {
  const sided = sidedConnectorRoute(object, from, to);
  if (sided) return sided.path;
  const [start, end, horizontal] = connectionEndpoints(object, objects);
  return connectionPath(start, end, object.lineRoute ?? 'straight', horizontal);
}

const samePath = (a: ConnectionPath, b: ConnectionPath, reversed: boolean) => a.kind === b.kind && a.points.length === b.points.length
  && a.points.every((point, index) => distance(point, b.points[reversed ? b.points.length - 1 - index : index]) < 1);

/** Place de cette liaison parmi celles qui suivent exactement le même chemin, dans un sens ou dans l’autre. */
function twinLane(object: BoardObject, from: BoardObject, to: BoardObject, objects: ReadonlyMap<string, BoardObject>): ConnectionLane | undefined {
  const pair = twinPair(object);
  const siblings = pair && connectionLanes(objects).twins.get(pair);
  if (!siblings) return undefined;
  const own = plainPath(object, from, to, objects);
  // Un relevé tiré d’un autre garde ses listes, mais une liaison a pu y changer.
  const same = siblings.flatMap(({ id }) => {
    const other = id === object.id ? object : objects.get(id);
    if (!other || twinPair(other) !== pair) return [];
    const reversed = other.fromId !== object.fromId;
    return other === object || samePath(own, plainPath(other, reversed ? to : from, reversed ? from : to, objects), reversed) ? [id] : [];
  });
  // L’aperçu d’une liaison qui se tire n’est pas encore dans le relevé.
  if (!same.includes(object.id)) same.push(object.id);
  same.sort();
  return same.length > 1 ? { index: same.indexOf(object.id), count: same.length } : undefined;
}

/** Le même chemin, écarté de `shift` sur sa gauche, chaque bout ramené sur le contour de son objet. */
function besidePath(path: ConnectionPath, from: BoardObject, to: BoardObject, wanted: number): ConnectionPath {
  const { points } = path;
  const last = points.length - 1;
  const way = (index: number) => {
    const a = points[index], b = points[index + 1], length = distance(a, b) || 1;
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  };
  const ends = Math.min(distance(points[0], points[1]), distance(points[last - 1], points[last]));
  const room = Math.min(path.kind === 'polyline' && last > 1 ? ends * .6 : Infinity, Math.min(from.w, from.h, to.w, to.h) * .4);
  const shift = Math.sign(wanted) * Math.min(Math.abs(wanted), room);
  const across = path.kind === 'curve' ? (() => {
    const length = distance(points[0], points[last]) || 1;
    return { x: -(points[last].y - points[0].y) / length, y: (points[last].x - points[0].x) / length };
  })() : undefined;
  const moved = points.map((point, index) => {
    if (across) return { x: point.x + across.x * shift, y: point.y + across.y * shift };
    const before = way(Math.max(0, index - 1)), after = way(Math.min(last - 1, index));
    const straight = index === 0 || index === last || before.x * after.y === before.y * after.x;
    return straight ? { x: point.x - (index === last ? before : after).y * shift, y: point.y + (index === last ? before : after).x * shift }
      : { x: point.x - (before.y + after.y) * shift, y: point.y + (before.x + after.x) * shift };
  });
  const seat = (node: BoardObject, index: number, next: number) => {
    const place = edgePlace(node, moved[index], Math.max(node.w, node.h));
    if (!place) return;
    const { point } = attachment(node, place.side, place.share);
    // Un segment droit le reste : un objet tourné garde l’attache simplement décalée.
    if (path.kind === 'polyline' && last > 1 && Math.abs(point.x - moved[next].x) > .5 && Math.abs(point.y - moved[next].y) > .5) return;
    moved[index] = point;
  };
  seat(from, 0, 1);
  seat(to, last, last - 1);
  return path.kind === 'curve' ? { kind: 'curve', points: moved as unknown as CurvePoints } : { kind: 'polyline', points: moved };
}

/** Un angle droit s’arrondit un peu ; deux coudes proches se partagent la place. */
const cornerRadius = 8;
export type LineCorner = { point: Point; radius: number };

/** Sommets d’un trait brisé, chacun avec son arrondi. Seuls les coudes à angle droit en ont un. */
export function lineCorners(points: readonly Point[]): LineCorner[] {
  return points.map((point, index) => {
    const before = points[index - 1], after = points[index + 1];
    if (!before || !after) return { point, radius: 0 };
    const first = distance(before, point), second = distance(point, after);
    const turn = (point.x - before.x) * (after.x - point.x) + (point.y - before.y) * (after.y - point.y);
    return { point, radius: Math.abs(turn) > .01 * first * second ? 0 : Math.min(cornerRadius, first / 2, second / 2) };
  });
}

/** Sommets du trait. Une courbe est suivie d’assez près pour que l’écart ne se voie pas. */
function pathVertices(path: ConnectionPath): readonly Point[] {
  return path.kind === 'polyline' ? path.points : Array.from({ length: 65 }, (_, step) => cubicPoint(path.points, step / 64));
}

/** Point du trait à cette fraction de sa longueur, comptée depuis son départ. */
export function connectionPointAt({ path }: Pick<ConnectionGeometry, 'path'>, position: number): Point {
  const vertices = pathVertices(path);
  const lengths = vertices.map((point, index) => index ? distance(vertices[index - 1], point) : 0);
  let left = Math.min(1, Math.max(0, position)) * lengths.reduce((total, length) => total + length, 0);
  for (let index = 1; index < vertices.length; index++) {
    if (left <= lengths[index] && lengths[index]) {
      const from = vertices[index - 1], to = vertices[index], t = left / lengths[index];
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    }
    left -= lengths[index];
  }
  return { ...vertices.at(-1)! };
}

/** Fraction de la longueur du trait la plus proche de ce point. */
export function connectionPositionAt({ path }: Pick<ConnectionGeometry, 'path'>, point: Point): number {
  const vertices = pathVertices(path);
  let total = 0, nearest = Infinity, reached = 0;
  for (let index = 1; index < vertices.length; index++) {
    const from = vertices[index - 1], to = vertices[index], length = distance(from, to);
    const t = length ? Math.min(1, Math.max(0, ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length ** 2)) : 0;
    const gap = Math.hypot(point.x - (from.x + t * (to.x - from.x)), point.y - (from.y + t * (to.y - from.y)));
    if (gap < nearest) { nearest = gap; reached = total + t * length; }
    total += length;
  }
  return total ? reached / total : 0.5;
}

/** Point d’où vient une courbe, à une longueur de flèche de son bout : très courte, elle arrive de biais. */
function curveApproach([a, b, c, d]: CurvePoints, atEnd: boolean) {
  const points = (atEnd ? [a, b, c, d] : [d, c, b, a]) as unknown as CurvePoints;
  for (let step = 1; step < 32; step += 1) {
    const point = cubicPoint(points, 1 - step / 32);
    if (distance(point, points[3]) >= 14) return point;
  }
  return points[0];
}

function arrowHead(endpoint: Point, neighbor: Point, span: number) {
  const angle = Math.atan2(endpoint.y - neighbor.y, endpoint.x - neighbor.x);
  const length = Math.min(14, span / 3, distance(endpoint, neighbor));
  const tip = (direction: number) => ({ x: endpoint.x - length * Math.cos(direction), y: endpoint.y - length * Math.sin(direction) });
  return [tip(angle - Math.PI / 6), endpoint, tip(angle + Math.PI / 6)] as const;
}

/** Longueur de la ligne brisée ; celle d’une courbe ne dépasse jamais celle de ses points. */
const pathLength = (points: readonly Point[]) => points.reduce((sum, point, index) => index ? sum + Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) : 0, 0);

function strokeDash({ linePattern: pattern, dashGap }: ConnectionStyle, width: number) {
  if (pattern === 'dashed') return [4 * width, (dashGap === 'wide' ? 8 : 3) * width];
  // A finite short dash renders a round dot consistently with round caps.
  if (pattern === 'dotted') return [0.01, 3 * width];
  return [];
}

/** Même courbe, dont le milieu passe par la place choisie. */
function bentPath(base: ConnectionPath, start: Point, end: Point, bend: Point): { path: ConnectionPath; middle: Point } {
  const dx = end.x - start.x, dy = end.y - start.y;
  const chord = connectionMidpoint(start, end);
  const curve: CurvePoints = base.kind === 'curve' ? base.points : [start, chord, chord, end];
  const middle = { x: chord.x + bend.x * dx - bend.y * dy, y: chord.y + bend.x * dy + bend.y * dx };
  const natural = cubicPoint(curve, 0.5);
  // Au milieu d’une cubique, ses deux points de contrôle comptent ensemble pour les trois quarts.
  const moved = (point: Point) => ({ x: point.x + (middle.x - natural.x) * 4 / 3, y: point.y + (middle.y - natural.y) * 4 / 3 });
  return { path: { kind: 'curve', points: [curve[0], moved(curve[1]), moved(curve[2]), curve[3]] }, middle };
}

function besideTwin(object: BoardObject, from: BoardObject, to: BoardObject, path: ConnectionPath, { index, count }: ConnectionLane): SeparatedRoute {
  // Aller et retour comptent leur place du même côté.
  const place = (index - (count - 1) / 2) * (object.fromId! < object.toId! ? 1 : -1);
  const beside = besidePath(path, from, to, place * Math.min(twinGap, 96 / (count - 1)));
  // Côte à côte sur un trait qui penche, deux textes larges se couvriraient : ils se suivent le long du chemin.
  const near = [.49, .51].map(position => connectionPointAt({ path: beside }, position));
  const upright = Math.abs(near[1].y - near[0].y) > .25 * Math.abs(near[1].x - near[0].x);
  return { path: beside, labelCenter: connectionPointAt({ path: beside }, upright ? .5 + place / count : .5) };
}

export function connectionGeometry(object: BoardObject, objects: ReadonlyMap<string, BoardObject>): ConnectionGeometry {
  const from = attachedNode(object, 'from', objects);
  const to = object.toId === object.fromId ? from : attachedNode(object, 'to', objects);
  const family = from && to && curvePair(object);
  const lane = family ? connectionLanes(objects).curves.get(object.id) : undefined;
  const chosen: SeparatedRoute | undefined = sidedConnectorRoute(object, from, to)
    ?? (lane && from && to ? separatedConnection(from, to, lane) : undefined);
  const routed: SeparatedRoute | undefined = detouredRoute(object, from, to, objects, () => {
    if (chosen) return chosen.path.points;
    const [start, end, horizontal] = connectionEndpoints(object, objects);
    return connectionPath(start, end, 'elbow', horizontal).points;
  }) ?? chosen;
  const twin = from && to && !family ? twinLane(object, from, to, objects) : undefined;
  const separated = twin ? besideTwin(object, from!, to!, routed?.path ?? plainPath(object, from, to, objects), twin) : routed;
  const [start, end, horizontal] = separated
    ? [separated.path.points[0], separated.path.points.at(-1)!, undefined] : connectionEndpoints(object, objects);
  const loop = !separated && from && from === to ? from : undefined;
  const loopBody = loop && object.lineAnchors === 'outline' ? bpmnObjectGeometry(loop)?.body ?? loop : loop;
  const loopRight = separated?.loopRight ?? (loopBody ? loopBody.x + loopBody.w + 44 : undefined);
  const cached = geometryCache.get(object);
  if (cached && cached.loopRight === loopRight && cached.horizontal === horizontal
    && samePoint(cached.start, start) && samePoint(cached.end, end)
    && (separated ? cached.routeCenter && samePoint(cached.routeCenter, separated.labelCenter) && cached.base.kind === separated.path.kind
      && cached.base.points.length === separated.path.points.length
      && separated.path.points.every((point, index) => samePoint(point, cached.base.points[index])) : !cached.routeCenter)) return cached;
  const style = connectionStyle(object);
  const base: ConnectionPath = separated?.path ?? (loopRight === undefined ? connectionPath(start, end, style.lineRoute, horizontal)
    : { kind: 'polyline', points: [start, { x: loopRight, y: start.y }, { x: loopRight, y: end.y }, end] });
  const span = distance(start, end);
  const bend = loopRight === undefined && span ? shownBend(object) : undefined;
  const bent = bend && bentPath(base, start, end, bend);
  const path = bent?.path ?? base;
  const strokeWidth = object.strokeWidth ?? 2.5;
  const heads: ConnectionGeometry['heads'] = [];
  let tips: ConnectionGeometry['tips'] = [];
  let drawn = path;
  if (strokeWidth && span > 9) {
    const startTip = shownTip(object, 'start'), endTip = shownTip(object, 'end');
    if (style.lineStartArrow === 'arrow' && !startTip) {
      const neighbor = path.kind === 'curve' ? curveApproach(path.points, false) : path.points.find(point => !samePoint(point, start));
      if (neighbor) heads.push(arrowHead(start, neighbor, span));
    }
    if (style.lineEndArrow === 'arrow' && !endTip && path.kind === 'curve') heads.push(arrowHead(end, curveApproach(path.points, true), span));
    else if (style.lineEndArrow === 'arrow' && !endTip) {
      for (let index = path.points.length - 2; index >= 0; index--) {
        const neighbor = path.points[index];
        if (samePoint(neighbor, end)) continue;
        heads.push(arrowHead(end, neighbor, span));
        break;
      }
    }
    if (startTip || endTip) {
      const tipped = tippedLine(path, startTip, endTip, strokeWidth, span);
      ({ drawn, tips } = tipped);
      heads.push(...tipped.bars);
    }
  }
  const margin = strokeWidth / 2;
  const extent = path.kind === 'curve' ? cubicExtent(path.points) : path.points;
  let left = Math.min(...extent.map(point => point.x));
  let right = Math.max(...extent.map(point => point.x));
  let top = Math.min(...extent.map(point => point.y));
  let bottom = Math.max(...extent.map(point => point.y));
  for (const head of [...heads, ...tips.map(tip => tip.points)]) {
    for (const point of head) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
  }
  const geometry = {
    start, end, path, base, drawn, heads, tips, bend, dash: boundedDash(strokeDash(style, strokeWidth), pathLength(path.points)), strokeWidth, loopRight, horizontal, routeCenter: separated?.labelCenter,
    labelCenter: object.labelPosition === undefined ? bent?.middle ?? separated?.labelCenter : connectionPointAt({ path }, object.labelPosition),
    bounds: { x: left - margin, y: top - margin, w: right - left + 2 * margin, h: bottom - top + 2 * margin },
  };
  geometryCache.set(object, geometry);
  return geometry;
}

function segmentDistance(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distance(point, from);
  const t = Math.min(1, Math.max(0, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

function hitsCurve(point: Point, [a, b, c, d]: CurvePoints, margin: number, error: number, depth = 0): boolean {
  // A separated curve may leave its endpoint box. Check the control hull for each subdivision.
  if (point.x < Math.min(a.x, b.x, c.x, d.x) - margin || point.x > Math.max(a.x, b.x, c.x, d.x) + margin
    || point.y < Math.min(a.y, b.y, c.y, d.y) - margin || point.y > Math.max(a.y, b.y, c.y, d.y) + margin) return false;
  if (depth >= 16 || Math.max(segmentDistance(b, a, d), segmentDistance(c, a, d)) <= error) {
    return segmentDistance(point, a, d) <= margin;
  }
  const ab = connectionMidpoint(a, b);
  const bc = connectionMidpoint(b, c);
  const cd = connectionMidpoint(c, d);
  const abc = connectionMidpoint(ab, bc);
  const bcd = connectionMidpoint(bc, cd);
  const middle = connectionMidpoint(abc, bcd);
  return hitsCurve(point, [a, ab, abc, middle], margin, error, depth + 1)
    || hitsCurve(point, [middle, bcd, cd, d], margin, error, depth + 1);
}

function hitsPolyline(point: Point, path: readonly Point[], margin: number) {
  return path.some((end, index) => index > 0 && segmentDistance(point, path[index - 1], end) <= margin);
}

export function connectionStrokeHit(point: Point, geometry: ConnectionGeometry, zoom: number) {
  const { path, heads, tips, strokeWidth } = geometry;
  const margin = 7 / zoom + strokeWidth / 2;
  return (path.kind === 'curve' ? hitsCurve(point, path.points, margin, 0.75 / zoom) : hitsPolyline(point, path.points, margin))
    || heads.some(head => hitsPolyline(point, head, margin)) || tips.some(tip => hitsPolyline(point, tip.points, margin));
}

export function connectionLabelStyle(object: BoardObject) {
  return {
    size: Math.min(maximumTextSize, object.fontSize ?? connectionLabelFontSize),
    weight: object.fontWeight === 'bold' ? 700 : 550,
    italic: object.fontStyle === 'italic' ? 'italic' : 'normal',
    color: object.textColor ?? '#29263d',
  } as const;
}

export function connectionLabelArea(object: BoardObject, start: Point, end: Point, zoom = 1, loopRight?: number, labelCenter?: Point): LabelArea | undefined {
  if (!object.text) return;
  const size = connectionLabelStyle(object).size;
  const length = loopRight === undefined ? Math.hypot(end.x - start.x, end.y - start.y) : loopRight - start.x;
  if (size * zoom < 8 || length < 24 || length * zoom < 32) return;
  let text = labelCache.get(object);
  if (text === undefined) {
    const compact = object.text.trim().replace(/\s+/gu, ' ');
    text = compact.length > 512 ? `${Array.from(compact).slice(0, 512).join('')}…` : compact;
    labelCache.set(object, text);
  }
  if (!text) return;

  const padding = Math.max(5, size * 0.4);
  // Un trait qui monte laisse au texte la largeur ; les autres, la hauteur. Un trait court prête toute sa longueur.
  const upright = loopRight === undefined && Math.abs(end.y - start.y) > Math.abs(end.x - start.x);
  const along = loopRight === undefined ? Math.max(length * 0.8, Math.min(length, upright ? 160 : 120), upright ? Math.min(160, size * 10) : 0) : 184;
  const whole = text.length * size * 1.25 + padding * 2;
  const w = Math.min(Math.max(260, size * 12), along, whole);
  if (w <= padding * 2) return;
  const room = upright ? Math.max(size * 1.5, length * 0.8) : Infinity;
  // Lignes attendues d’après une largeur moyenne de lettre ; la place exacte se mesure au dessin.
  const rows = Math.min(labelLines, Math.ceil(text.length * size * 0.65 / (w - padding * 2)));
  const h = Math.min(room, size * (1.5 + (rows - 1) * labelLeading));
  const center = labelCenter ?? connectionMidpoint(start, end);
  if (!labelCenter && loopRight !== undefined) {
    center.x = loopRight + w / 2 + 5;
    center.y = start.y - h / 2 - 6;
  }
  return { x: center.x - w / 2, y: center.y - h / 2, w, h, center, padding, size, text, room };
}

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** Texte réparti en lignes de cette largeur. `cut` coupe ce qui ne tient pas ; sinon, rien quand un mot ou une ligne dépasse. */
function labelRows(text: string, width: number, rows: number, measure: (text: string) => number, cut = false) {
  const longest = (value: string, mark = '') => {
    const chars = Array.from(graphemes.segment(value), ({ segment }) => segment);
    let low = 0, high = chars.length;
    while (low < high) {
      const length = Math.ceil((low + high) / 2);
      if (measure(chars.slice(0, length).join('') + mark) <= width) low = length;
      else high = length - 1;
    }
    return chars.slice(0, low).join('');
  };
  const lines: string[] = [];
  let line = '';
  // En chinois ou en japonais, un mot se coupe entre deux signes : ses morceaux se suivent alors sans espace.
  const words = text.split(' ').flatMap(word => unspacedPieces(word).map((piece, index) => ({ text: piece, space: index ? '' : ' ' })));
  for (let index = 0; index < words.length; index += 1) {
    const { text: word, space } = words[index], joined = line ? line + space + word : word;
    if (measure(joined) <= width) { line = joined; continue; }
    if (!cut && (measure(word) > width || line && lines.length + 1 >= rows)) return undefined;
    if (lines.length + 1 >= rows) return [...lines, `${longest(words.slice(index + 1).reduce((whole, next) => whole + next.space + next.text, joined), '…').trimEnd()}…`];
    if (line) { lines.push(line); line = ''; index -= 1; continue; }
    const start = longest(word) || Array.from(graphemes.segment(word), ({ segment }) => segment)[0];
    lines.push(start);
    words[index] = { text: word.slice(start.length), space: '' };
    index -= 1;
  }
  return line ? [...lines, line] : lines;
}

/** Le texte sur trois lignes au plus. Trop grand pour son trait, il rapetisse jusqu’à la taille ordinaire avant d’être coupé. */
export function layoutConnectionLabel(area: LabelArea, measure: (text: string) => number) {
  const smallest = Math.min(area.size, connectionLabelFontSize);
  let size = area.size;
  let lines: string[] | undefined;
  for (;;) {
    const scale = size / area.size;
    const width = area.w / scale - area.padding * 2;
    const rows = Math.min(labelLines, Math.max(1, Math.floor((area.room / size - 1.5) / labelLeading + 1.001)));
    lines = labelRows(area.text, width, rows, measure, size <= smallest);
    if (lines || size <= smallest) break;
    size = Math.max(smallest, size * .9);
  }
  if (!lines?.length || lines.every(line => line === '…')) return;
  const scale = size / area.size, padding = area.padding * scale;
  const w = Math.min(area.w, Math.max(...lines.map(measure)) * scale + 2 * padding);
  const h = size * (1.5 + (lines.length - 1) * labelLeading);
  const rows = lines.map((text, index) => ({ text, y: area.center.y + (index - (lines.length - 1) / 2) * size * labelLeading }));
  return { ...area, x: area.center.x - w / 2, y: area.center.y - h / 2, w, h, size, padding, text: lines.join(' '), rows };
}

/** Bouts d’une courbe et points où elle change de sens : le cadre suit le trait, pas les points qui le tirent. */
function cubicExtent(points: Extract<ConnectionPath, { kind: 'curve' }>['points']): Point[] {
  const turns = (['x', 'y'] as const).flatMap(axis => {
    const [p0, p1, p2, p3] = points.map(point => point[axis]);
    const [a, b, c] = [p3 - 3 * p2 + 3 * p1 - p0, 2 * (p2 - 2 * p1 + p0), p1 - p0];
    if (Math.abs(a) < 1e-9) return Math.abs(b) < 1e-9 ? [] : [-c / b];
    const root = Math.sqrt(b * b - 4 * a * c);
    return [(-b + root) / (2 * a), (-b - root) / (2 * a)];
  });
  return [points[0], points[3], ...turns.filter(at => at > 0 && at < 1).map(at => cubicPoint(points, at))];
}

export function connectionVisualBounds(object: BoardObject, { start, end, bounds, loopRight, labelCenter }: ConnectionGeometry, zoom = 1): Box {
  const label = connectionLabelArea(object, start, end, zoom, loopRight, labelCenter);
  if (!label) return bounds;
  const x = Math.min(bounds.x, label.x);
  const y = Math.min(bounds.y, label.y);
  const right = Math.max(bounds.x + bounds.w, label.x + label.w);
  const bottom = Math.max(bounds.y + bounds.h, label.y + label.h);
  return { x, y, w: right - x, h: bottom - y };
}

export function connectionLineBounds(object: BoardObject, objects: ReadonlyMap<string, BoardObject>, zoom = 1): Box {
  return connectionVisualBounds(object, connectionGeometry(object, objects), zoom);
}
