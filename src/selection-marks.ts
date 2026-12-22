import type { BoardObject, Point } from './model';
import { connectionSides, sideMiddle, type ConnectionSide } from './connector-route';
import { rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';

type Viewport = Point & { zoom: number };
type Box = { x: number; y: number; width: number; height: number };

export const selectionColor = '#2f66e8';

const pointGap = 16;
const pointRadius = 5;
const pointSnap = 14;
// Sur un objet minuscule à l'écran, les points masqueraient l'objet au lieu de l'aider.
const smallestSide = 28;
export const lineEndRadius = 6;

/** Distance maximale entre un objet et les repères peints autour de lui, en pixels d'écran. */
export const connectionPointReach = pointGap + pointRadius + 1;

export function hasConnectionPoints(object: BoardObject, zoom: number) {
  return ['sticky', 'text', 'rect', 'ellipse', 'image', 'card', 'table', 'code', 'document', 'chart', 'video'].includes(object.type)
    && object.opacity !== 0 && Math.min(object.w, object.h) * zoom >= smallestSide;
}

/** Les quatre points placés face au milieu de chaque côté, en pixels d'écran. */
export function connectionPoints(object: BoardObject, camera: Viewport): Record<ConnectionSide, Point> {
  const gap = pointGap / camera.zoom;
  const { x, y, w, h } = object;
  const place = (point: Point) => {
    const turned = rotateShapePoint(object, point);
    return { x: turned.x * camera.zoom + camera.x, y: turned.y * camera.zoom + camera.y };
  };
  return {
    n: place({ x: x + w / 2, y: y - gap }), e: place({ x: x + w + gap, y: y + h / 2 }),
    s: place({ x: x + w / 2, y: y + h + gap }), w: place({ x: x - gap, y: y + h / 2 }),
  };
}

export function connectionPointAt(object: BoardObject, camera: Viewport, screen: Point, reach = pointSnap): ConnectionSide | undefined {
  if (!hasConnectionPoints(object, camera.zoom)) return;
  const points = connectionPoints(object, camera);
  let closest = reach;
  let found: ConnectionSide | undefined;
  for (const side of connectionSides) {
    const gap = Math.hypot(points[side].x - screen.x, points[side].y - screen.y);
    if (gap <= closest) { closest = gap; found = side; }
  }
  return found;
}

/** Côté sur lequel se pose un connecteur : relâché près d'un point de connexion ou au milieu du bord qui lui fait face. */
export function connectionSnapAt(object: BoardObject, camera: Viewport, screen: Point): ConnectionSide | undefined {
  const point = connectionPointAt(object, camera, screen);
  if (point || !hasConnectionPoints(object, camera.zoom)) return point;
  return connectionSides.find(side => {
    const middle = rotateShapePoint(object, sideMiddle(object, side));
    return Math.hypot(middle.x * camera.zoom + camera.x - screen.x, middle.y * camera.zoom + camera.y - screen.y) <= 10;
  });
}

export function drawConnectionPoints(context: CanvasRenderingContext2D, object: BoardObject, camera: Viewport, chosen?: ConnectionSide) {
  if (!hasConnectionPoints(object, camera.zoom)) return;
  const points = connectionPoints(object, camera);
  context.save();
  context.strokeStyle = selectionColor;
  context.lineWidth = 1.5;
  for (const side of connectionSides) {
    context.fillStyle = side === chosen ? selectionColor : '#fff';
    context.beginPath();
    context.arc(points[side].x, points[side].y, pointRadius + (side === chosen ? 1.5 : 0), 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
  context.restore();
}

/** Contour en pointillé qui réunit plusieurs objets sélectionnés. */
/** Une ligne sélectionnée ne s’encadre pas : elle montre ses deux extrémités, pleines quand on peut les tirer. */
export function drawLineEnds(context: CanvasRenderingContext2D, ends: readonly Point[], movable: boolean) {
  context.save();
  context.lineWidth = 1.5;
  context.fillStyle = movable ? selectionColor : '#fff';
  context.strokeStyle = movable ? '#fff' : selectionColor;
  for (const { x, y } of ends) {
    context.beginPath();
    context.arc(x, y, lineEndRadius, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
  context.restore();
}

export function drawGroupOutline(context: CanvasRenderingContext2D, { x, y, width, height }: Box) {
  const padding = 12;
  context.save();
  context.strokeStyle = selectionColor;
  context.lineWidth = 1.5;
  context.lineCap = 'round';
  context.setLineDash([1, 5]);
  context.strokeRect(x - padding, y - padding, width + 2 * padding, height + 2 * padding);
  context.restore();
}

/** Cadenas posé sur le coin inférieur droit d'un objet verrouillé. */
export function drawLockBadge(context: CanvasRenderingContext2D, object: BoardObject, camera: Viewport) {
  const corner = rotateShapePoint(object, { x: object.x + object.w, y: object.y + object.h });
  const x = corner.x * camera.zoom + camera.x + 5;
  const y = corner.y * camera.zoom + camera.y + 5;
  context.save();
  context.fillStyle = '#1b2733';
  context.beginPath();
  context.arc(x, y, 11, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#fff';
  context.lineWidth = 1.5;
  context.stroke();
  context.beginPath();
  context.arc(x, y - 1.5, 2.8, Math.PI, 0);
  context.stroke();
  context.fillStyle = '#fff';
  context.fillRect(x - 4.5, y - 1, 9, 6.5);
  context.restore();
}

const rotationReach = { from: 11, to: 26 };

/** Bande située juste à l'extérieur d'un coin : y saisir le pointeur fait pivoter l'objet. */
export function rotationCornerAt(object: BoardObject, camera: Viewport, screen: Point) {
  const { zoom } = camera;
  const local = rotateShapePoint(object, { x: (screen.x - camera.x) / zoom, y: (screen.y - camera.y) / zoom }, true);
  const beyond = (value: number, start: number, size: number) => value < start ? (value - start) * zoom : value > start + size ? (value - start - size) * zoom : 0;
  const dx = beyond(local.x, object.x, object.w);
  const dy = beyond(local.y, object.y, object.h);
  if (!dx || !dy) return;
  const gap = Math.hypot(dx, dy);
  if (gap < rotationReach.from || gap > rotationReach.to) return;
  return (Math.atan2(dy, dx) * 180) / Math.PI + shapeRotationDegrees(object);
}

const rotationCursors = new Map<number, string>();

/** Flèche courbe orientée selon le coin, comme le veut l'usage des outils de dessin. */
export function rotationCursor(angle: number) {
  const step = ((Math.round((angle + 45) / 15) * 15) % 360 + 360) % 360;
  const known = rotationCursors.get(step);
  if (known) return known;
  const path = 'M7 15.5a8.5 8.5 0 0 1 8.5-8.5M12.5 3.5 16 7l-3.5 3.5M3.5 12.5 7 16l3.5-3.5';
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">`
    + `<g transform="rotate(${step + 90} 12 12)"><path d="${path}" stroke="#fff" stroke-width="4"/><path d="${path}" stroke="#1b2733" stroke-width="1.8"/></g></svg>`;
  const cursor = `url("data:image/svg+xml,${encodeURIComponent(drawing)}") 12 12, grab`;
  rotationCursors.set(step, cursor);
  return cursor;
}
