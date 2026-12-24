import type { BoardView, Point } from './model';
import { t } from './i18n/text.ts';

export type BoardCoverRegion = Point & { w: number; h: number };
type ViewportSize = { width: number; height: number };

const heightPerWidth = 9 / 16;

function validViewport({ width, height }: ViewportSize) {
  return width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height);
}

function within(value: number, limit: number) {
  return value >= 0 && value <= limit;
}

export function coverRegion(anchor: Point, cursor: Point, viewport: ViewportSize): BoardCoverRegion | undefined {
  const { width, height } = viewport;
  if (!validViewport(viewport) || !within(anchor.x, width) || !within(anchor.y, height)
    || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) return undefined;

  const dx = Math.min(width, Math.max(0, cursor.x)) - anchor.x;
  const dy = Math.min(height, Math.max(0, cursor.y)) - anchor.y;
  const rightward = cursor.x === anchor.x ? anchor.x <= width / 2 : cursor.x > anchor.x;
  const downward = cursor.y === anchor.y ? anchor.y <= height / 2 : cursor.y > anchor.y;
  const widthAvailable = rightward ? width - anchor.x : anchor.x;
  const heightAvailable = downward ? height - anchor.y : anchor.y;
  const desiredWidth = Math.max(Math.abs(dx), Math.abs(dy) / heightPerWidth);
  const boundedWidth = Math.min(desiredWidth, widthAvailable, heightAvailable / heightPerWidth);
  const h = Math.min(heightAvailable, boundedWidth * heightPerWidth);
  const w = Math.min(boundedWidth, h / heightPerWidth);
  if (!(w > 0 && h > 0)) return undefined;
  return { x: rightward ? anchor.x : anchor.x - w, y: downward ? anchor.y : anchor.y - h, w, h };
}

function notAbove(value: number, limit: number) {
  return Number.isFinite(value) && value - limit <= 8 * Number.EPSILON * Math.max(value, limit);
}

export function coverWorldRegion(region: BoardCoverRegion, viewport: ViewportSize, view: BoardView): BoardCoverRegion {
  const { width, height } = viewport;
  const { zoom } = view;
  const invalid = () => new Error(t('La zone de couverture est invalide. Sélectionnez de nouveau une zone sur le tableau.'));
  if (!validViewport(viewport) || !(zoom > 0) || ![view.x, view.y, zoom].every(Number.isFinite)
    || !within(region.x, width) || !within(region.y, height) || !(region.w > 0 && region.h > 0)
    || !notAbove(region.x + region.w, width) || !notAbove(region.y + region.h, height)) throw invalid();

  const aspectHeight = region.w * heightPerWidth;
  if (Math.abs(aspectHeight - region.h) > 8 * Number.EPSILON * Math.max(aspectHeight, region.h)) throw invalid();

  // Canvas supplies the world position at the center of this same CSS-pixel viewport.
  const x = view.x + (region.x - width / 2) / zoom;
  const y = view.y + (region.y - height / 2) / zoom;
  const w = region.w / zoom;
  const h = region.h / zoom;
  const right = x + w;
  const bottom = y + h;
  if (![x, y, w, h, right, bottom].every(Number.isFinite) || right <= x || bottom <= y) throw invalid();
  return { x, y, w, h };
}
