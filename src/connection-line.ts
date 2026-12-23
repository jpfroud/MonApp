import { maximumTextSize } from '../server/text-size.mjs';
import type { BoardObject, Point } from './model';
import { shownFrame } from '../server/frame-appearance.mjs';
import { rotateShapePoint } from '../server/shape-rotation.mjs';
import { bpmnObjectGeometry, bpmnOutlineAnchor, type BpmnGeometry } from './bpmn-shape.ts';
import { connectorSides, sidedConnectorRoute } from './connector-route.ts';

type Box = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type LabelArea = Box & { center: Point; size: number; padding: number; text: string };
type ConnectionStyle = Required<Pick<BoardObject, 'lineRoute' | 'linePattern' | 'lineStartArrow' | 'lineEndArrow'>>;
type CurvePoints = readonly [Point, Point, Point, Point];
type ConnectionPath = { kind: 'polyline'; points: readonly Point[] } | { kind: 'curve'; points: CurvePoints };
type ConnectionGeometry = {
  start: Point;
  end: Point;
  path: ConnectionPath;
  heads: Array<readonly [Point, Point, Point]>;
  dash: number[];
  strokeWidth: number;
  bounds: Box;
  loopRight?: number;
  labelCenter?: Point;
  /** Milieu propre à une route écartée ou à côtés choisis, avant tout déplacement du libellé. */
  routeCenter?: Point;
  horizontal?: boolean;
};

type ConnectionLane = { index: number; count: number };
type SeparatedRoute = { path: ConnectionPath; labelCenter: Point; loopRight?: number };

export const connectionLabelFontSize = 15;
export const connectionLabelBackground = '#ffffff';

const labelCache = new WeakMap<BoardObject, string>();
const geometryCache = new WeakMap<BoardObject, ConnectionGeometry>();
const sceneLanes = new WeakMap<ReadonlyMap<string, BoardObject>, Map<string, ConnectionLane>>();

export function isConnectionLine(object: Pick<BoardObject, 'type'>) {
  return object.type === 'line' || object.type === 'arrow' || object.type === 'connector';
}

export function connectionPairKey(from: string, to: string) {
  return JSON.stringify(from < to ? [from, to] : [to, from]);
}

export function connectionLanePair(object: BoardObject) {
  const { fromId, toId } = object;
  if (object.type !== 'connector' || object.cardDependency || object.lineAnchors !== 'outline' || !fromId || !toId
    || fromId !== toId && object.lineRoute !== 'curve' || connectorSides(object)) return undefined;
  return connectionPairKey(fromId, toId);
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
  for (const object of objects.values()) {
    const pair = connectionLanePair(object);
    if (!pair || !objects.has(object.fromId!) || !objects.has(object.toId!)) continue;
    const siblings = groups.get(pair);
    if (siblings) siblings.push(object.id);
    else groups.set(pair, [object.id]);
  }
  const lanes = new Map<string, ConnectionLane>();
  for (const siblings of groups.values()) {
    if (siblings.length < 2) continue;
    siblings.sort();
    siblings.forEach((id, index) => lanes.set(id, { index, count: siblings.length }));
  }
  sceneLanes.set(objects, lanes);
  return lanes;
}

export function connectionStyle(object: BoardObject): ConnectionStyle {
  return {
    lineRoute: object.lineRoute ?? 'straight',
    linePattern: object.linePattern ?? 'solid',
    lineStartArrow: object.lineStartArrow ?? 'none',
    lineEndArrow: object.lineEndArrow ?? (object.type === 'arrow' || object.type === 'connector' ? 'arrow' : 'none'),
  };
}

/** Objet auquel une ligne s’attache. Une grille se relie par le bord que l’on voit, bande du titre comprise. */
function attachedNode(id: string | undefined, objects: ReadonlyMap<string, BoardObject>) {
  const node = id ? objects.get(id) : undefined;
  return node && shownFrame(node);
}

function center(object: Box) {
  return { x: object.x + object.w / 2, y: object.y + object.h / 2 };
}

function outlineAnchor(node: BoardObject, toward: Point, middle = center(node), symbol?: BpmnGeometry): Point {
  if (symbol) return bpmnOutlineAnchor(symbol, toward);
  toward = rotateShapePoint(node, toward, true);
  const dx = toward.x - middle.x;
  const dy = toward.y - middle.y;
  if ((!dx && !dy) || !node.w || !node.h) return middle;
  const xRatio = Math.abs(2 * dx / node.w);
  const yRatio = Math.abs(2 * dy / node.h);
  let extent = Math.max(xRatio, yRatio);
  if (node.type === 'ellipse' || ((node.type === 'rect' || node.type === 'sticky') && node.shape === 'ellipse')) extent = Math.hypot(xRatio, yRatio);
  if (node.type === 'rect' && node.shape === 'diamond') extent = xRatio + yRatio;
  return rotateShapePoint(node, { x: middle.x + dx / extent, y: middle.y + dy / extent });
}

export function connectionEndpoints(object: BoardObject, objects: ReadonlyMap<string, BoardObject>): readonly [Point, Point, boolean?] {
  const from = attachedNode(object.fromId, objects);
  const to = object.toId === object.fromId ? from : attachedNode(object.toId, objects);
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
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const towardB = horizontal ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const towardA = horizontal ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
    return [from ? outlineAnchor(from, towardB, a, fromSymbol) : a, to ? outlineAnchor(to, towardA, b, toSymbol) : b, horizontal];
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

function arrowHead(endpoint: Point, neighbor: Point, span: number) {
  const angle = Math.atan2(endpoint.y - neighbor.y, endpoint.x - neighbor.x);
  const length = Math.min(14, span / 3, distance(endpoint, neighbor));
  const tip = (direction: number) => ({ x: endpoint.x - length * Math.cos(direction), y: endpoint.y - length * Math.sin(direction) });
  return [tip(angle - Math.PI / 6), endpoint, tip(angle + Math.PI / 6)] as const;
}

function strokeDash(pattern: ConnectionStyle['linePattern'], width: number) {
  if (pattern === 'dashed') return [4 * width, 3 * width];
  // A finite short dash renders a round dot consistently with round caps.
  if (pattern === 'dotted') return [0.01, 3 * width];
  return [];
}

export function connectionGeometry(object: BoardObject, objects: ReadonlyMap<string, BoardObject>): ConnectionGeometry {
  const from = attachedNode(object.fromId, objects);
  const to = object.toId === object.fromId ? from : attachedNode(object.toId, objects);
  const family = from && to && connectionLanePair(object);
  const lane = family ? connectionLanes(objects).get(object.id) : undefined;
  const separated: SeparatedRoute | undefined = sidedConnectorRoute(object, from, to)
    ?? (lane && from && to ? separatedConnection(from, to, lane) : undefined);
  const [start, end, horizontal] = separated
    ? [separated.path.points[0], separated.path.points.at(-1)!, undefined] : connectionEndpoints(object, objects);
  const loop = !separated && from && from === to ? from : undefined;
  const loopBody = loop && object.lineAnchors === 'outline' ? bpmnObjectGeometry(loop)?.body ?? loop : loop;
  const loopRight = separated?.loopRight ?? (loopBody ? loopBody.x + loopBody.w + 44 : undefined);
  const cached = geometryCache.get(object);
  if (cached && cached.loopRight === loopRight && cached.horizontal === horizontal
    && samePoint(cached.start, start) && samePoint(cached.end, end)
    && (separated ? cached.routeCenter && samePoint(cached.routeCenter, separated.labelCenter) && cached.path.kind === separated.path.kind
      && cached.path.points.length === separated.path.points.length
      && separated.path.points.every((point, index) => samePoint(point, cached.path.points[index])) : !cached.routeCenter)) return cached;
  const style = connectionStyle(object);
  const path: ConnectionPath = separated?.path ?? (loopRight === undefined ? connectionPath(start, end, style.lineRoute, horizontal)
    : { kind: 'polyline', points: [start, { x: loopRight, y: start.y }, { x: loopRight, y: end.y }, end] });
  const span = distance(start, end);
  const strokeWidth = object.strokeWidth ?? 2.5;
  const heads: ConnectionGeometry['heads'] = [];
  if (strokeWidth && span > 9) {
    if (style.lineStartArrow === 'arrow') {
      const neighbor = path.points.find(point => !samePoint(point, start));
      if (neighbor) heads.push(arrowHead(start, neighbor, span));
    }
    if (style.lineEndArrow === 'arrow') {
      for (let index = path.points.length - 2; index >= 0; index--) {
        const neighbor = path.points[index];
        if (samePoint(neighbor, end)) continue;
        heads.push(arrowHead(end, neighbor, span));
        break;
      }
    }
  }
  // The convex hull of a cubic also bounds the drawn stroke.
  const margin = strokeWidth / 2;
  let left = Math.min(...path.points.map(point => point.x));
  let right = Math.max(...path.points.map(point => point.x));
  let top = Math.min(...path.points.map(point => point.y));
  let bottom = Math.max(...path.points.map(point => point.y));
  for (const head of heads) {
    for (const point of head) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
  }
  const geometry = {
    start, end, path, heads, dash: strokeDash(style.linePattern, strokeWidth), strokeWidth, loopRight, horizontal, routeCenter: separated?.labelCenter,
    labelCenter: object.labelPosition === undefined ? separated?.labelCenter : connectionPointAt({ path }, object.labelPosition),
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
  const { path, heads, strokeWidth } = geometry;
  const margin = 7 / zoom + strokeWidth / 2;
  return (path.kind === 'curve' ? hitsCurve(point, path.points, margin, 0.75 / zoom) : hitsPolyline(point, path.points, margin))
    || heads.some(head => hitsPolyline(point, head, margin));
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
  const w = Math.min(260, loopRight === undefined ? length * 0.8 : 184, text.length * size * 1.25 + padding * 2);
  if (w <= padding * 2) return;
  const h = size * 1.5;
  const center = labelCenter ?? connectionMidpoint(start, end);
  if (!labelCenter && loopRight !== undefined) {
    center.x = loopRight + w / 2 + 5;
    center.y = start.y - h / 2 - 6;
  }
  return { x: center.x - w / 2, y: center.y - h / 2, w, h, center, padding, size, text };
}

export function layoutConnectionLabel(area: LabelArea, measure: (text: string) => number) {
  let text = area.text;
  let width = measure(text);
  const available = area.w - area.padding * 2;
  if (width > available) {
    if (measure('…') > available) return;
    const chars = Array.from(text);
    let low = 0;
    let high = chars.length - 1;
    while (low < high) {
      const length = Math.ceil((low + high) / 2);
      if (measure(`${chars.slice(0, length).join('')}…`) <= available) low = length;
      else high = length - 1;
    }
    text = `${chars.slice(0, low).join('')}…`;
    width = measure(text);
  }
  const w = Math.min(area.w, width + 2 * area.padding);
  return { ...area, x: area.center.x - w / 2, w, text };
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
