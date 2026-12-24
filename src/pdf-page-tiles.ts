import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

export type PageArea = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
export type PageTile = {
  /** Partie du tableau à dessiner. */
  area: PageArea;
  /** Sa place dans la page, en pixels. */
  x: number; y: number; width: number; height: number;
};
export type TiledPage = { width: number; height: number; tiles: PageTile[] };

/** Côté maximal d’une image, celui de `renderBoardPage` : tous les navigateurs savent la dessiner. */
export const tileSide = 2048;
// Deux images voisines se recouvrent un peu, sinon un trait blanc apparaît entre elles à certains zooms.
const overlap = 2;
const maximumScale = 2;

function cuts(length: number): [start: number, end: number][] {
  if (length <= tileSide) return [[0, length]];
  const count = Math.ceil(length / (tileSide - overlap));
  const step = Math.ceil(length / count);
  return Array.from({ length: count }, (_, index) => [index * step, Math.min(length, (index + 1) * step + overlap)]);
}

/**
 * Découpe une grande page en images, à deux pixels par unité tant que `pixels` le permet.
 * Une seule image de 2 048 pixels de côté rendrait illisible un tableau entier ; c’est le dernier recours, quand `pixels` n’en permet pas plus.
 */
export function pageTiles(area: PageArea, pixels: number): TiledPage {
  if (![area.x, area.y, area.w, area.h].every(Number.isFinite) || area.w <= 0 || area.h <= 0) {
    throw new Error(t('La page à exporter doit avoir une largeur et une hauteur positives.'));
  }
  const scale = pixels <= tileSide ** 2 ? Math.min(maximumScale, tileSide / area.w, tileSide / area.h)
    : Math.min(maximumScale, Math.sqrt(pixels / area.w / area.h));
  const width = Math.max(1, Math.ceil(area.w * scale));
  const height = Math.max(1, Math.ceil(area.h * scale));
  const columns = cuts(width);
  const rows = cuts(height);
  if (columns.length === 1 && rows.length === 1) return { width, height, tiles: [{ area, x: 0, y: 0, width, height }] };
  const horizontal = area.w / width;
  const vertical = area.h / height;
  return { width, height, tiles: rows.flatMap(([top, bottom]) => columns.map(([left, right]) => ({
    area: { x: area.x + left * horizontal, y: area.y + top * vertical, w: (right - left) * horizontal, h: (bottom - top) * vertical },
    x: left, y: top, width: right - left, height: bottom - top,
  }))) };
}
