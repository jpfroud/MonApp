import type { BoardObject, Point } from '../src/model';

type Rectangle = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type RotationShape = Rectangle & Pick<BoardObject, 'rotation' | 'rotationActive'> & { type?: string };

export function isShapeRotationTarget(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' };
export function shapeRotationDegrees(object: Pick<BoardObject, 'rotation' | 'rotationActive'>): number;
export function rotateShapePoint(object: RotationShape, point: Point, inverse?: boolean): Point;
export function rotatedShapeBounds(object: RotationShape, box?: Rectangle): Rectangle;
export const shapeRotationSchema: string;
