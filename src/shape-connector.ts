import { attachedNode, connectionGeometry } from './connection-line.ts';
import { attachmentPoints, connectorCells } from './connector-cells.ts';
import { attachment, connectionSides, connectorSidePoints, tidy, type ConnectionSide } from './connector-route.ts';
import { across, routePlaces, routePoints, routeTurns } from './hand-route.ts';
import { handRouteTurnLimit, quarterOf } from '../server/drawing-looks.mjs';
import type { BoardObject, HandRoute, Point } from './model';

type Axis = 'x' | 'y';
/** Segment pris : son rang, sa direction et la coordonnée qu'il garde sur toute sa longueur. */
export type HeldSegment = { index: number; axis: Axis; place: number };
export type ShapedConnector = Pick<BoardObject, 'points' | 'lineAnchors'> & { handRoute: HandRoute };

/** Au-delà de l'objet d'autant, l'attache change de côté ; plus près, elle reste au bord. */
const sideReach = 20;
/** Une attache s'arrête avant l'angle, souvent arrondi. */
const cornerGap = 8;
/** À l'écran, un segment s'aligne de lui-même sur son voisin. */
const alignment = 5;

/** Seul un trait à angles droits se façonne ; une boucle ou une dépendance garde le sien. */
export function canShapeConnector(line: BoardObject) {
  return line.lineRoute === 'elbow' && !line.cardDependency && (!line.fromId || line.fromId !== line.toId);
}

/** Distance de prise à l'écran, de part et d'autre du trait : 14 px à la souris, 24 au doigt. */
export const segmentReach = (touch: boolean) => touch ? 12 : 7;

/** Segment sous ce point, à cette distance au plus. */
export function segmentAt(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, { x, y }: Point, reach: number): HeldSegment | undefined {
  if (!canShapeConnector(line)) return undefined;
  const geometry = connectionGeometry(line, objects);
  const points = tidy(geometry.path.points);
  const route = routePlaces(points);
  if (!route || !openings(line, objects, points)) return undefined;
  let nearest = reach + geometry.strokeWidth / 2, found: HeldSegment | undefined;
  points.slice(1).forEach((end, index) => {
    const start = points[index];
    const gap = Math.hypot(x - Math.min(Math.max(start.x, end.x), Math.max(Math.min(start.x, end.x), x)),
      y - Math.min(Math.max(start.y, end.y), Math.max(Math.min(start.y, end.y), y)));
    if (gap <= nearest) {
      nearest = gap;
      found = { index, axis: index % 2 ? across(route.axis) : route.axis, place: route.places[index] };
    }
  });
  return found;
}

type Exit = { side: ConnectionSide; share: number; point: Point };
type End = { point: Point; node?: BoardObject; sign: number; exit?: Exit };

/** Attache la mieux tournée dans cette direction, à la hauteur demandée ou au plus près. */
function exitToward(node: BoardObject, axis: Axis, sign: number, place?: number): Exit | undefined {
  const lean = (side: ConnectionSide) => attachment(node, side).normal[axis] * sign;
  const side = connectionSides.reduce((best, candidate) => lean(candidate) > lean(best) + 1e-6 ? candidate : best);
  if (lean(side) < .3) return undefined;
  if (place === undefined) return { side, share: .5, point: attachment(node, side).point };
  const fixed = across(axis);
  const gap = Math.min(.5, cornerGap / (side === 'n' || side === 's' ? node.w : node.h));
  const at = (share: number) => attachment(node, side, share).point;
  let low = gap, high = 1 - gap;
  const rising = at(high)[fixed] >= at(low)[fixed];
  if (Math.abs(at(.5)[fixed] - place) < .01) return { side, share: .5, point: at(.5) };
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (at(middle)[fixed] < place === rising) low = middle;
    else high = middle;
  }
  const share = Math.round((low + high) / 2 * 1e5) / 1e5;
  return { side, share, point: at(share) };
}

/** Les deux bouts du trait tel qu'il se voit ; rien si l'un d'eux ne peut pas suivre son segment. */
function openings(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, points: readonly Point[]): [End, End] | undefined {
  const route = routePlaces(points);
  if (!route) return undefined;
  const ends = (['from', 'to'] as const).map((edge, index): End | undefined => {
    const path = index ? [...points].reverse() : points;
    const node = attachedNode(line, edge, objects);
    const axis = !index || points.length % 2 === 0 ? route.axis : across(route.axis);
    const sign = Math.sign(path[1][axis] - path[0][axis]);
    if (!node) return { point: path[0], sign };
    const exit = exitToward(node, axis, sign, path[0][across(axis)]);
    return exit && { point: exit.point, node, sign, exit };
  });
  return ends[0] && ends[1] ? [ends[0], ends[1]] : undefined;
}

type Draft = { axis: Axis; places: number[]; held: number; ends: [End, End] };

/** Le même trait, parcouru depuis l'autre bout. */
function turnedRound({ axis, places, held, ends }: Draft): Draft {
  return { axis: places.length % 2 ? axis : across(axis), places: [...places].reverse(), held: places.length - 1 - held, ends: [ends[1], ends[0]] };
}

/**
 * Accorde le départ avec le segment tenu, s'il le touche ou le précède d'un rang. Le long du côté, l'attache glisse ; au-delà de l'objet,
 * elle passe sur le côté voisin avec un segment de plus ; ramené contre l'objet, le segment y reprend directement son attache.
 */
function settleStart(draft: Draft, snap: number): Draft {
  const { axis, places, held, ends: [start, end] } = draft;
  if (held > 1) return draft;
  const fixed = across(axis), place = places[held];
  const { node } = start;
  if (!node) {
    if (held === 0) {
      return Math.abs(place - start.point[fixed]) <= snap ? { ...draft, places: [start.point[fixed], ...places.slice(1)] }
        : { axis: fixed, places: [start.point[axis], ...places], held: 1, ends: [start, end] };
    }
    return Math.abs(place - start.point[axis]) <= snap ? { axis: fixed, places: [start.point[axis], ...places.slice(2)], held: 0, ends: [start, end] } : draft;
  }
  const { box } = attachment(node, start.exit!.side);
  const range = (along: Axis) => along === 'x' ? [box.x, box.x + box.w] : [box.y, box.y + box.h];
  const attached = (exit: Exit, sign: number): End => ({ point: exit.point, node, sign, exit });
  if (held === 0) {
    const [low, high] = range(fixed);
    if (place < low - sideReach || place > high + sideReach) {
      const sign = place > high ? 1 : -1;
      const exit = exitToward(node, fixed, sign);
      if (exit) return { axis: fixed, places: [exit.point[axis], ...places], held: 1, ends: [attached(exit, sign), end] };
    }
    const exit = exitToward(node, axis, start.sign, place)!;
    return { ...draft, places: [exit.point[fixed], ...places.slice(1)], ends: [attached(exit, start.sign), end] };
  }
  const { sign, point } = start;
  // Entre deux objets proches, chacun garde la moitié de la place.
  const reach = places.length === 3 ? Math.min(sideReach, Math.max(4, Math.abs(end.point[axis] - point[axis]) / 2)) : sideReach;
  if ((place - point[axis]) * sign >= reach) return draft;
  const [near, far] = range(fixed);
  const next = places.length > 2 ? places[2] : end.point[fixed];
  // À côté de l'objet, le segment s'arrête au bord ; il ne change d'attache qu'une fois amené contre lui.
  if ((place - point[axis]) * sign < 0 && (next < near - sideReach || next > far + sideReach)) {
    const [low, high] = range(axis);
    if (sign > 0 ? place <= low - sideReach : place >= high + sideReach) {
      const exit = exitToward(node, axis, -sign, places[0]);
      if (exit) return { ...draft, places: [exit.point[fixed], ...places.slice(1)], ends: [attached(exit, -sign), end] };
    }
    const toward = next > far ? 1 : -1;
    const exit = exitToward(node, fixed, toward, place);
    if (exit) return { axis: fixed, places: [exit.point[axis], ...places.slice(2)], held: 0, ends: [attached(exit, toward), end] };
  }
  return { ...draft, places: [places[0], point[axis] + sign * reach, ...places.slice(2)] };
}

/** Deux bouts sur la même ligne n'y restent pas quand un objet bouge : un coude au milieu les relie, invisible tant qu'ils sont alignés. */
function jogged({ axis, places, ends: [start, end] }: Draft) {
  const first = start.point[across(axis)], last = end.point[places.length % 2 ? across(axis) : axis];
  return places.length > 1 ? [first, ...places.slice(1, -1), last] : [first, (start.point[axis] + end.point[axis]) / 2, last];
}

/** Ce que devient le connecteur quand le segment pris à l'appui arrive à cette coordonnée. */
export function shapedConnector(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, { index, axis }: Pick<HeldSegment, 'index'> & { axis?: Axis }, place: number, zoom: number): ShapedConnector | undefined {
  const points = tidy(connectionGeometry(line, objects).path.points);
  const route = routePlaces(points);
  const ends = route && openings(line, objects, points);
  if (!route || !ends || index >= route.places.length) return undefined;
  // Le tracé a changé depuis l'appui : ce rang est devenu un autre segment.
  if (axis && axis !== (index % 2 ? across(route.axis) : route.axis)) return undefined;
  const snap = alignment / zoom;
  const neighbour = [route.places[index - 2], route.places[index + 2]].find(other => other !== undefined && Math.abs(other - place) <= snap);
  const places = route.places.map((other, at) => at === index ? neighbour ?? place : other);
  const draft = turnedRound(settleStart(turnedRound(settleStart({ axis: route.axis, places, held: index, ends }, snap)), snap));
  const [start, end] = draft.ends;
  const visible = tidy(routePoints(draft.axis, jogged(draft), start.point, end.point));
  const kept = routePlaces(visible);
  if (!kept) return undefined;
  const final = jogged({ ...draft, ...kept });
  if (final.length - 2 > handRouteTurnLimit) return undefined;
  const [first = { x: 0, y: 0 }, second = { x: line.w, y: line.h }] = line.points ?? [];
  const moved = (exit?: Exit) => exit && exit.share !== .5 ? exit.share : undefined;
  const from = moved(start.exit), to = moved(end.exit);
  const quarters: [number, number] = [quarterOf(start.node), quarterOf(end.node)];
  return {
    points: [first, second, ...attachmentPoints(connectorSidePoints(start.exit?.side, end.exit?.side), connectorCells(line))], lineAnchors: 'outline',
    handRoute: { ...(from !== undefined && { from }), ...(to !== undefined && { to }), axis: kept.axis, turns: routeTurns(kept.axis, final, start.point, end.point),
      ...(quarters.some(Boolean) && { quarters }) },
  };
}

/** Le même connecteur, au tracé automatique : ses côtés d'attache redeviennent libres, ses cellules restent. */
export function automaticRoute(line: BoardObject): Pick<BoardObject, 'points'> & { handRoute: null } {
  const [first = { x: 0, y: 0 }, second = { x: line.w, y: line.h }] = line.points ?? [];
  return { points: [first, second, ...attachmentPoints([], connectorCells(line))], handRoute: null };
}

/**
 * Pas au clavier : la flèche pousse le segment choisi s'il va dans ce sens, sinon celui du milieu. Arrêté au bord d'un objet,
 * le segment passe d'un pas de l'autre côté.
 */
export function steppedConnector(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, step: Point, chosen?: number) {
  const before = tidy(connectionGeometry(line, objects).path.points);
  const route = routePlaces(before);
  if (!route) return undefined;
  const fixed: Axis = step.x ? 'x' : 'y';
  const able = route.places.flatMap((_, index) => (index % 2 ? route.axis : across(route.axis)) === fixed ? [index] : []);
  const middle = (route.places.length - 1) / 2;
  const index = chosen !== undefined && able.includes(chosen) ? chosen : able.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  if (index === undefined) return undefined;
  const seen = JSON.stringify(before);
  for (const further of [0, sideReach + cornerGap]) {
    const shape = shapedConnector(line, objects, { index }, route.places[index] + step[fixed] + Math.sign(step[fixed]) * further, Infinity);
    if (!shape) continue;
    const after = tidy(connectionGeometry({ ...line, ...shape }, objects).path.points);
    if (JSON.stringify(after) === seen) continue;
    const place = route.places[index] + step[fixed];
    const next = routePlaces(after);
    const held = next?.places.reduce((best, other, at) => (at % 2 ? next.axis : across(next.axis)) === fixed
      && (best < 0 || Math.abs(other - place) < Math.abs(next.places[best] - place)) ? at : best, -1);
    return { shape, index: held };
  }
  return undefined;
}
