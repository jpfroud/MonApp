import type { BoardObject } from './model';

export type CardDependency = BoardObject & { type: 'connector'; cardDependency: true; fromId: string; toId: string };
export type DependencyChange = { fromId: string; toId: string } | { id: string };
export type ChangeDependency = (change: DependencyChange, completion: { accept: () => void; reject: (message?: string) => void }) => boolean;

export function isCardDependency(object: BoardObject | undefined): object is CardDependency {
  return object?.type === 'connector' && object.cardDependency === true && !!object.fromId && !!object.toId;
}

export function createCardDependency(id: string, from: BoardObject, to: BoardObject): CardDependency {
  const start = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const end = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    id, type: 'connector', cardDependency: true, fromId: from.id, toId: to.id,
    x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }],
    stroke: '#7051a7', strokeWidth: 2.5, lineRoute: 'elbow', linePattern: 'dashed', lineEndArrow: 'arrow',
  };
}
