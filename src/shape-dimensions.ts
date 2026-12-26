import type { BoardObject, BoardView, Point } from './model';
import { locale } from './i18n/text.ts';

type ShapeBox = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type Surface = { width: number; height: number };

const edge = 8;
const height = 24;
const halfWidth = 80;
let numberFormat: Intl.NumberFormat | undefined;

export function isCreationClick(gesture: { start: Point; end: Point; rawLineEnd?: Point; snap?: { pointer: Point; rawEnd: Point } }, zoom: number) {
  const start = gesture.snap?.pointer ?? gesture.start;
  const end = gesture.snap?.rawEnd ?? gesture.rawLineEnd ?? gesture.end;
  return Math.hypot(end.x - start.x, end.y - start.y) * zoom < 5;
}

export function shapeDimensionHint(shape: ShapeBox, view: BoardView, surface: Surface) {
  if (surface.width <= edge * 2 || surface.height <= height + edge * 2) return null;
  const x = view.x + (shape.x + shape.w / 2) * view.zoom;
  const top = view.y + shape.y * view.zoom;
  const bottom = top + shape.h * view.zoom;
  const inset = Math.min(halfWidth + edge, surface.width / 2);
  const below = bottom + edge;
  const maxY = surface.height - height - edge;
  const y = below <= maxY ? below : top - height - edge;
  const format = numberFormat ??= new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
  return {
    text: format.format(shape.w) + ' × ' + format.format(shape.h),
    x: Math.max(inset, Math.min(surface.width - inset, x)),
    y: Math.max(edge, Math.min(maxY, y)),
  };
}
