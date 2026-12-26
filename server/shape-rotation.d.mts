import type { BoardObject, Point } from '../src/model';

type Rectangle = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type RotationShape = Rectangle & Pick<BoardObject, 'rotation' | 'rotationActive' | 'turned' | 'shape'> & { type?: string };
export type RotatableObject = BoardObject & { type: 'rect' | 'ellipse' | 'sticky' | 'text' };

export function isLabelRotationType(type: unknown): type is 'sticky' | 'text';
export function isShapeRotationTarget(object: BoardObject | undefined): object is RotatableObject;
export function shapeRotationDegrees(object: Pick<BoardObject, 'rotation' | 'rotationActive' | 'turned'>): number;
export function canHoldTurn(object: BoardObject | undefined): boolean;
export function isValidTurn(object: BoardObject): boolean;
export function rotateShapePoint(object: RotationShape, point: Point, inverse?: boolean): Point;
export function rotatedShapeBounds(object: RotationShape, box?: Rectangle): Rectangle;
export function clipboardSelectionCenter(objects: readonly RotationShape[]): Point;
export function sceneBounds(objects: readonly RotationShape[]): Rectangle;
export const shapeRotationSchema: string;
