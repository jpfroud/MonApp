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
type Turnable = Pick<BoardObject, 'rotation' | 'rotationActive' | 'turned'>;
export function quarterOf(node: Turnable | undefined): number;
export function quarterTurned(route: HandRoute, quarters: number): HandRoute;
export function turnedHandRoute(object: Pick<BoardObject, 'handRoute' | 'fromId' | 'toId'>, from?: Turnable, to?: Turnable): HandRoute | undefined;
export function handRouteReach(object: Pick<BoardObject, 'handRoute' | 'lineRoute' | 'fromId' | 'toId'>, start: Point, end: Point, from?: Turnable, to?: Turnable): { x: number[]; y: number[] };
