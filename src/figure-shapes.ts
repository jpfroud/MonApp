import { figureShapes, shownFigure } from '../server/drawing-looks.mjs';
import { addedFigures, arc, mirrored, type FigureDetail, type FigureDrawing, type Vertex } from './figure-paths.ts';
import type { BoardObject, DrawnShape, Figure, ShapeKind } from './model';

export type { FigureDetail } from './figure-paths.ts';

const added = <Part,>(part: (drawing: FigureDrawing) => Part) =>
  Object.fromEntries(Object.entries(addedFigures).map(([figure, drawing]) => [figure, part(drawing)])) as Record<keyof typeof addedFigures, Part>;

/** Bosses réparties autour d’une ellipse, ramenées à la boîte : largeur entière, hauteur donnée. */
function puffs(count: number, height: number): Vertex[] {
  const corners = Array.from({ length: count }, (_, index) => {
    const angle = (index + 0.5) * 2 * Math.PI / count;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const raw = corners.flatMap(([ax, ay], index) => {
    const [bx, by] = corners[(index + 1) % count];
    const radius = Math.hypot(bx - ax, by - ay) / 2;
    const start = Math.atan2(ay - by, ax - bx) * 180 / Math.PI;
    return arc((ax + bx) / 2, (ay + by) / 2, radius, radius, start, start + 180, 10).slice(0, -1);
  });
  const side = (axis: 0 | 1) => { const values = raw.map(point => point[axis]); const low = Math.min(...values); return { low, size: Math.max(...values) - low }; };
  const across = side(0), down = side(1);
  return raw.map(([x, y]) => [(x - across.low) / across.size, (y - down.low) / down.size * height]);
}

const rim = 0.13;
const roundBubble: Vertex[] = [...arc(0.5, 0.41, 0.5, 0.41, 134, -254, 56), [0.13, 1]];
const squareBubble: Vertex[] = [...arc(0.1, 0.12, 0.1, 0.12, 180, 270, 6), ...arc(0.9, 0.12, 0.1, 0.12, 270, 360, 6),
  ...arc(0.9, 0.69, 0.1, 0.12, 0, 90, 6), [0.4, 0.81], [0.13, 1], [0.2, 0.81], ...arc(0.1, 0.69, 0.1, 0.12, 90, 180, 6)];
const thought = puffs(9, 0.8);

export const figureVertices: Readonly<Record<Figure, readonly Vertex[]>> = {
  cylinder: [...arc(0.5, rim, 0.5, rim, 180, 360, 24), ...arc(0.5, 1 - rim, 0.5, rim, 0, 180, 24)],
  cloud: puffs(9, 1),
  'bubble-round-left': roundBubble, 'bubble-round-right': mirrored(roundBubble),
  'bubble-square-left': squareBubble, 'bubble-square-right': mirrored(squareBubble),
  'bubble-thought-left': thought, 'bubble-thought-right': mirrored(thought),
  ...added(({ outline }) => outline),
};

const thoughtDots: readonly FigureDetail[] = [arc(0.24, 0.87, 0.06, 0.055, 0, 360, 20), arc(0.12, 0.965, 0.035, 0.032, 0, 360, 16)]
  .map(points => ({ points, closed: true }));
export const figureDetails: Readonly<Partial<Record<Figure, readonly FigureDetail[]>>> = {
  cylinder: [{ points: arc(0.5, rim, 0.5, rim, 180, 0, 24), closed: false }],
  'bubble-thought-left': thoughtDots,
  'bubble-thought-right': thoughtDots.map(({ points }) => ({ points: mirrored(points), closed: true })),
  ...added(({ details = [] }) => details),
};

const roundArea = [0.15, 0.13, 0.7, 0.56] as const;
const squareArea = [0.04, 0.04, 0.92, 0.73] as const;
const thoughtArea = [0.17, 0.15, 0.66, 0.5] as const;
export const figureTextAreas = {
  cylinder: [0.04, 2 * rim, 0.92, 1 - 3 * rim] as const, cloud: [0.17, 0.18, 0.66, 0.64] as const,
  'bubble-round-left': roundArea, 'bubble-round-right': roundArea,
  'bubble-square-left': squareArea, 'bubble-square-right': squareArea,
  'bubble-thought-left': thoughtArea, 'bubble-thought-right': thoughtArea,
  ...added(({ text }) => text),
};

/** Crochets et accolades : le contour se remplit sans se tracer. */
export const bareFigure = (shape: string | undefined) => shape !== undefined && Boolean((addedFigures as Record<string, FigureDrawing | undefined>)[shape]?.bare);

/** Forme à dessiner : la silhouette quand elle vaut encore, sinon la forme enregistrée. */
export function shownShape(object: Pick<BoardObject, 'type' | 'shape' | 'figure'>): DrawnShape | undefined {
  return shownFigure(object) ?? object.shape;
}

export const isFigure = (shape: string | undefined): shape is Figure => shape !== undefined && Object.hasOwn(figureShapes, shape);

/** Champs à enregistrer pour cette forme ; `previous` dit s’il y a une silhouette à effacer. */
export function shapeFields(shape: DrawnShape, previous: Pick<BoardObject, 'figure'>): { shape: ShapeKind; figure?: Figure | null } {
  if (isFigure(shape)) return { shape: figureShapes[shape], figure: shape };
  return { shape, ...(previous.figure !== undefined && { figure: null }) };
}

/** Les mêmes, pour un objet qui devient une forme. */
export const shapeLook = (shape: DrawnShape): { shape: ShapeKind; figure?: Figure } => isFigure(shape) ? { shape: figureShapes[shape], figure: shape } : { shape };

/** Les mêmes, pour un nouvel objet ; des crochets laissent voir le tableau. */
export const shapeCreation = (shape: DrawnShape): { shape: ShapeKind; figure?: Figure; fill?: string } => isFigure(shape)
  ? { shape: figureShapes[shape], figure: shape, ...(bareFigure(shape) && { fill: '#ffffff00' }) } : { shape };
