import type { BoardObject, Point } from './model';
import { quarterTurned } from '../server/drawing-looks.mjs';
import { canHoldTurn, shapeRotationDegrees } from '../server/shape-rotation.mjs';

type TurnedFields = Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'points' | 'rotation' | 'rotationActive' | 'turned' | 'handRoute'>>;
/** `x`, `y`, `w` et `h` sont toujours là : la suite du geste cherche avec eux la zone d’arrivée. */
export type TurnedPlace = TurnedFields & Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;

const isLine = ({ type }: BoardObject) => type === 'line' || type === 'arrow' || type === 'connector';

/** Un trait se tourne par ses points, une liaison par ses bouts libres, le reste par un angle. */
export function canTurn(object: BoardObject) {
  return object.type === 'pen' || isLine(object) || canHoldTurn(object);
}

export function roundedAngle(angle: number) {
  const turned = Number((((angle + 180) % 360 + 360) % 360 - 180).toFixed(1));
  return turned === 0 ? 0 : turned;
}

export function snappedAngle(angle: number) {
  return roundedAngle(Math.round(angle / 15) * 15);
}

/** L’angle, écrit pour une version qui connaît `turned` ; il remplace l’ancienne écriture d’une forme seule. */
export function turnedAngle(object: Pick<BoardObject, 'rotationActive'>, angle: number): TurnedFields {
  return { rotation: angle, turned: angle !== 0, ...(object.rotationActive !== undefined && { rotationActive: false }) };
}

/** Fait tourner la sélection comme un seul dessin autour de `middle`. */
export function turnedSelection(objects: readonly BoardObject[], middle: Point, degrees: number): Map<string, TurnedPlace> {
  const quarters = Math.round(degrees / 90) % 4;
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const around = ({ x, y }: Point): Point => ({
    x: middle.x + (x - middle.x) * cos - (y - middle.y) * sin,
    y: middle.y + (x - middle.x) * sin + (y - middle.y) * cos,
  });
  return new Map(objects.map(object => {
    const { x, y, w, h, points } = object;
    if (points && (object.type === 'pen' || isLine(object))) {
      // Après ses deux bouts, une liaison garde la direction de ses côtés d’attache : ce ne sont pas des positions.
      const drawn = (object.type === 'pen' ? points : points.slice(0, 2)).map(point => around({ x: x + point.x, y: y + point.y }));
      const left = drawn.reduce((least, point) => Math.min(least, point.x), Infinity);
      const top = drawn.reduce((least, point) => Math.min(least, point.y), Infinity);
      return [object.id, { x: left, y: top,
        w: drawn.reduce((most, point) => Math.max(most, point.x), -Infinity) - left,
        h: drawn.reduce((most, point) => Math.max(most, point.y), -Infinity) - top,
        points: [...drawn.map(point => ({ x: point.x - left, y: point.y - top })), ...points.slice(drawn.length)],
        // Attaché, un tracé façonné suit la rotation de ses objets ; libre des deux bouts, il n’a que cet angle.
        ...(object.handRoute?.turns && !object.fromId && !object.toId && quarters && { handRoute: quarterTurned(object.handRoute, quarters) }) }];
    }
    const center = around({ x: x + w / 2, y: y + h / 2 });
    return [object.id, { x: center.x - w / 2, y: center.y - h / 2, w, h,
      ...(canHoldTurn(object) && turnedAngle(object, roundedAngle(shapeRotationDegrees(object) + degrees))) }];
  }));
}
