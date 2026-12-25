import type { BoardObject, Point } from './model';
import { connectionSides, sideMiddle, type ConnectionSide } from './connector-route';
import { spacingAxes, spacingIntervals, type SpacingAxis, type SpacingGrid } from './selection-spacing';
import { rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';

type Viewport = Point & { zoom: number };
type Box = { x: number; y: number; width: number; height: number };

export const selectionColor = '#2f66e8';
/** Trait sous la souris. */
export const hoveredLineColor = '#1b46a8';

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

/**
 * Une ligne sélectionnée ne s’encadre pas : elle montre ses deux extrémités, pleines quand elles tiennent à un objet,
 * blanches quand elles sont libres, plus petites quand on ne peut pas les tirer. `bend` est la poignée de sa courbe.
 */
export function drawLineEnds(context: CanvasRenderingContext2D, ends: readonly Point[], movable: boolean, attached: readonly boolean[], bend?: Point) {
  context.save();
  context.lineWidth = 1.5;
  const mark = ({ x, y }: Point, radius: number, filled: boolean) => {
    context.fillStyle = filled ? selectionColor : '#fff';
    context.strokeStyle = filled ? '#fff' : selectionColor;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  };
  ends.forEach((end, index) => mark(end, movable ? lineEndRadius : 4, attached[index]));
  if (bend) mark(bend, 5, false);
  context.restore();
}

/** Distance entre une sélection multiple et son cadre. Les poignées sont centrées sur les coins du cadre. */
export const groupOutlinePadding = 5;

/** Contour en pointillé qui réunit plusieurs objets sélectionnés, avec une poignée par coin quand la sélection se redimensionne. */
export function drawGroupOutline(context: CanvasRenderingContext2D, { x, y, width, height }: Box, handles: boolean, sides = false) {
  const [left, top] = [x - groupOutlinePadding, y - groupOutlinePadding];
  const [right, bottom] = [x + width + groupOutlinePadding, y + height + groupOutlinePadding];
  context.save();
  context.strokeStyle = selectionColor;
  context.lineWidth = 1.5;
  context.lineCap = 'round';
  context.setLineDash([1, 5]);
  context.strokeRect(left, top, right - left, bottom - top);
  if (handles) {
    context.setLineDash([]);
    context.fillStyle = '#fff';
    const [middle, center] = [(left + right) / 2, (top + bottom) / 2];
    for (const [cornerX, cornerY] of [[left, top], [right, top], [right, bottom], [left, bottom],
      ...(sides ? [[left, center], [right, center], [middle, top], [middle, bottom]] : [])]) {
      context.beginPath();
      context.roundRect(cornerX - 4, cornerY - 4, 8, 8, 2);
      context.fill();
      context.stroke();
    }
  }
  context.restore();
}

/** Objet pris dans une sélection multiple : un filet sur son bord. Le cadre et les poignées sont ceux de l’ensemble. */
export function drawGroupMember(context: CanvasRenderingContext2D, { x, y, width, height }: Box) {
  context.save();
  context.strokeStyle = selectionColor;
  context.lineWidth = 1;
  context.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);
  context.restore();
}

/** Un pointillé d’un objet à l’autre et un trait court au milieu. L’intervalle que l’on tire se remplit ; le trait que l’on survole s’épaissit. */
export function drawSpacing(context: CanvasRenderingContext2D, grid: SpacingGrid, camera: Viewport,
  marked?: { axis: SpacingAxis; index: number; pulled: boolean }) {
  context.save();
  context.fillStyle = '#2f66e833';
  context.strokeStyle = selectionColor;
  for (const axis of spacingAxes) {
    // Dans une grille, le repère se tient dans la rangée du milieu, entre deux objets.
    const across = grid[axis === 'x' ? 'y' : 'x'];
    const { start, end } = across[Math.floor((across.length - 1) / 2)];
    const level = (start + end) / 2 * camera.zoom + (axis === 'x' ? camera.y : camera.x);
    spacingIntervals(grid, axis).forEach((interval, index) => {
      const x = interval.x * camera.zoom + camera.x;
      const y = interval.y * camera.zoom + camera.y;
      const width = interval.width * camera.zoom;
      const height = interval.height * camera.zoom;
      const active = marked?.axis === axis && marked.index === index;
      if (active && marked.pulled) context.fillRect(x, y, width, height);
      const middle = axis === 'x' ? { x: x + width / 2, y: level } : { x: level, y: y + height / 2 };
      const line = (along: SpacingAxis, length: number) => {
        const [dx, dy] = along === 'x' ? [length / 2, 0] : [0, length / 2];
        context.beginPath();
        context.moveTo(middle.x - dx, middle.y - dy);
        context.lineTo(middle.x + dx, middle.y + dy);
        context.stroke();
      };
      context.lineCap = 'round';
      context.lineWidth = 1.5;
      context.setLineDash([1, 5]);
      line(axis, axis === 'x' ? width : height);
      context.setLineDash([]);
      context.lineWidth = active ? 5 : 3;
      line(axis === 'x' ? 'y' : 'x', Math.min(18, (end - start) * camera.zoom / 2));
    });
  }
  context.restore();
}

/** Cadenas blanc sur un carré sombre, à cheval sur le coin inférieur droit d’un objet verrouillé et choisi, ou sur le bout `end` d’une ligne. */
export function drawLockBadge(context: CanvasRenderingContext2D, object: BoardObject, camera: Viewport, end?: Point) {
  const corner = rotateShapePoint(object, { x: object.x + object.w, y: object.y + object.h });
  // De loin, la marque rapetisse pour laisser voir l’objet.
  const side = end ? 20 : Math.min(20, Math.max(9, Math.max(Math.abs(object.w), Math.abs(object.h)) * camera.zoom * 0.4));
  context.save();
  context.translate(end?.x ?? corner.x * camera.zoom + camera.x, end?.y ?? corner.y * camera.zoom + camera.y);
  context.scale(side / 20, side / 20);
  context.setLineDash([]);
  context.fillStyle = '#1b2733';
  context.strokeStyle = '#fff';
  context.lineWidth = 1.5;
  context.beginPath();
  context.roundRect(-10, -10, 20, 20, 5);
  context.fill();
  context.stroke();
  context.beginPath();
  context.arc(0, -1.8, 2.8, Math.PI, 0);
  context.stroke();
  context.fillStyle = '#fff';
  context.beginPath();
  context.roundRect(-4.5, -1.5, 9, 6.8, 1.2);
  context.fill();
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
