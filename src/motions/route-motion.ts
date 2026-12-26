import { handRouteTurnLimit } from '../../server/drawing-looks.mjs';
import { attachmentPoints, connectorCells } from '../connector-cells.ts';
import { connectionSides, connectorSidePoints, connectorSides } from '../connector-route.ts';
import type { BoardObject } from '../model';
import type { ShapedConnector } from '../shape-connector.ts';
import { motionOrigin, type Motion } from './object-motions.ts';

/** Deux côtés (0 : bout libre), direction du premier segment avec les quarts de tour des deux objets, deux places d’attache ; le reste va par paires, une par segment. */
const heading = 5;

/** Tracé en cours, tel que les autres le voient pendant le geste. */
export function routeMotion(line: BoardObject, shape: ShapedConnector): Motion {
  const { from = .5, to = .5, axis, turns = [], quarters = [0, 0] } = shape.handRoute;
  const [first, second] = connectorSides({ ...line, ...shape }) ?? [];
  const code = (side?: typeof first) => side ? connectionSides.indexOf(side) + 1 : 0;
  return { ids: [line.id], from: motionOrigin(line), kind: 'route', values: [code(first), code(second), (axis === 'y' ? 1 : 0) + 2 * quarters[0] + 8 * quarters[1], from, to, ...turns.flat()] };
}

export function isRoute(values: readonly number[]) {
  const pairs = (values.length - heading) / 2;
  return Number.isInteger(pairs) && pairs >= 0 && pairs <= handRouteTurnLimit && values.every(Number.isFinite);
}

export const sameRouteShape = (first: readonly number[], second: readonly number[]) => first.length === second.length
  && first.slice(0, 3).every((value, index) => value === second[index]);

export function routedLine(line: BoardObject, values: readonly number[]): BoardObject {
  const [first, second, direction, from, to, ...rest] = values;
  const quarters: [number, number] = [direction >> 1 & 3, direction >> 3 & 3];
  const [start = { x: 0, y: 0 }, end = { x: line.w, y: line.h }] = line.points ?? [];
  return { ...line, lineRoute: 'elbow', lineAnchors: 'outline',
    points: [start, end, ...attachmentPoints(connectorSidePoints(connectionSides[first - 1], connectionSides[second - 1]), connectorCells(line))],
    handRoute: { from, to, axis: direction & 1 ? 'y' : 'x', turns: Array.from({ length: rest.length / 2 }, (_, index) => [rest[index * 2], rest[index * 2 + 1]]),
      ...(quarters.some(Boolean) && { quarters }) } };
}
