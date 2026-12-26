import type { BoardView, Point } from '../model.ts';
import type { PageArea } from '../pdf-page-tiles.ts';

export type SurfaceSize = { width: number; height: number };
/** En deçà, le geste est un clic, pas un cadre. */
export const smallestArea = 16;

const within = (value: number, limit: number) => Math.min(limit, Math.max(0, value));

/** Rectangle entre deux points, retenu dans la surface visible. */
export function drawnArea(from: Point, to: Point, { width, height }: SurfaceSize): PageArea {
  const [left, right] = [within(from.x, width), within(to.x, width)].sort((a, b) => a - b);
  const [top, bottom] = [within(from.y, height), within(to.y, height)].sort((a, b) => a - b);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function movedArea(area: PageArea, [dx, dy]: readonly [number, number], resize: boolean, { width, height }: SurfaceSize): PageArea {
  if (resize) {
    return { ...area, w: Math.max(smallestArea, Math.min(width - area.x, area.w + dx)), h: Math.max(smallestArea, Math.min(height - area.y, area.h + dy)) };
  }
  return { ...area, x: within(area.x + dx, width - area.w), y: within(area.y + dy, height - area.h) };
}

/** De l’écran au tableau : la vue donne la position du centre de la surface. */
export function worldArea(area: PageArea, { width, height }: SurfaceSize, { x, y, zoom }: BoardView): PageArea {
  return { x: x + (area.x - width / 2) / zoom, y: y + (area.y - height / 2) / zoom, w: area.w / zoom, h: area.h / zoom };
}
