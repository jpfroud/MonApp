import type { BoardObject, Point } from './model';

export const visitorConnectorColor = '#7051a7';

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
