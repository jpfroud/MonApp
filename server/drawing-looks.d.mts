import type { BoardObject, Figure, HandRoute, LineTip, Point } from '../src/model';

export const lineTips: readonly LineTip[];
export const figureShapes: Readonly<Record<Figure, 'rectangle' | 'rounded-rectangle' | 'ellipse'>>;
export const lineLookFields: readonly ['startTip', 'endTip', 'dashGap', 'bend', 'handRoute'];
export const drawingLookFields: readonly ['startTip', 'endTip', 'dashGap', 'bend', 'handRoute', 'figure'];
export const bendLimit: number;
export function shownFigure(object: Pick<BoardObject, 'type' | 'shape' | 'figure'>): Figure | undefined;
export function shownTip(object: BoardObject, end: 'start' | 'end'): LineTip | undefined;
export function shownBend(object: BoardObject): Point | undefined;
export function omitEmptyLooks<T extends object>(object: T): T;
export const handRouteTurnLimit: number;
export function shownHandRoute(object: Pick<BoardObject, 'handRoute' | 'fromId' | 'toId'>): HandRoute | undefined;
export function handRouteReach(object: Pick<BoardObject, 'handRoute' | 'lineRoute' | 'fromId' | 'toId'>, start: Point, end: Point): { x: number[]; y: number[] };
