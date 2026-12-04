import type { BoardObject, Point } from './model';
import type { VisitorConnectorStyleTarget } from './visitor-board-api';

export const visitorConnectorColor = '#7051a7';

export function sameConnectorStyleTarget(before: VisitorConnectorStyleTarget, current: VisitorConnectorStyleTarget | undefined) {
  return current?.id === before.id && current.scope === before.scope && current.epoch === before.epoch
    && current.generation === before.generation && current.from.objectId === before.from.objectId
    && current.from.createdRevision === before.from.createdRevision && current.to.objectId === before.to.objectId
    && current.to.createdRevision === before.to.createdRevision;
}

export function visitorConnectorObject(id: string, from: BoardObject, end: Point, to?: BoardObject): BoardObject {
  const start = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const finish = to ? { x: to.x + to.w / 2, y: to.y + to.h / 2 } : end;
  const x = Math.min(start.x, finish.x);
  const y = Math.min(start.y, finish.y);
  return {
    id, type: 'connector', x, y, w: Math.abs(start.x - finish.x), h: Math.abs(start.y - finish.y),
    color: visitorConnectorColor, lineAnchors: 'outline', lineEndArrow: 'arrow', fromId: from.id,
    ...(to && { toId: to.id }),
    points: [{ x: start.x - x, y: start.y - y }, { x: finish.x - x, y: finish.y - y }],
  };
}
