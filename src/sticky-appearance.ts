import { newStickySide, stickyRectangleRatio as rectangleRatio } from '../server/sticky-look.mjs';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

export type StickyFormat = 'rectangle' | 'square' | 'round';
export type StickySize = 'small' | 'medium' | 'large' | 'original';
export type StickyAppearancePatch = Partial<Pick<BoardObject, 'w' | 'h' | 'shape' | 'strokeWidth'>>;

export const stickySizeOptions = [['small', t('Petit')], ['medium', t('Moyen')], ['large', t('Grand')], ['original', t('Taille par défaut')]] satisfies [StickySize, string][];

/** Petit côté sur lequel le texte automatique et les étiquettes se composent avant de prendre l’échelle de la note. */
export const stickyUnitSide = newStickySide;
/** Un post-it naît carré et jaune ; le rectangle garde la même hauteur et s’élargit nettement. */
export const defaultStickyDimensions = { w: newStickySide, h: newStickySide };
export const defaultStickyColor = '#fff1a5';

export function nextStickyX(source: BoardObject, objects: readonly BoardObject[]) {
  const gap = 24;
  let x = source.x + source.w + gap;
  const neighbours = objects.filter(object => object.id !== source.id && object.type !== 'frame'
    && object.y < source.y + source.h && object.y + object.h > source.y && object.x + object.w + gap > x)
    .sort((a, b) => a.x - b.x);
  for (const neighbour of neighbours) {
    if (neighbour.x >= x + source.w + gap) break;
    x = Math.max(x, neighbour.x + neighbour.w + gap);
  }
  return x;
}

export function roundedSticky(object: Pick<BoardObject, 'type' | 'shape'>) {
  return object.type === 'sticky' && object.shape === 'ellipse';
}

export function stickyFormat(object: BoardObject): StickyFormat {
  return roundedSticky(object) ? 'round' : object.w === object.h ? 'square' : 'rectangle';
}

export function stickySize(format: StickyFormat, preset: StickySize) {
  const scale = preset === 'small' ? 0.75 : preset === 'medium' ? 1.125 : preset === 'large' ? 1.5 : 1;
  const { h } = defaultStickyDimensions;
  return { w: Math.round((format === 'rectangle' ? h * rectangleRatio : h) * scale), h: Math.round(h * scale) };
}

export function stickyFormatPatch(object: BoardObject, format: StickyFormat): StickyAppearancePatch {
  const shape = format === 'round' ? 'ellipse' : 'rounded-rectangle';
  const side = Math.max(16, Math.min(object.w, object.h));
  const geometry = format === 'rectangle'
    ? { w: side * rectangleRatio, h: side }
    : { w: side, h: side };
  return { shape, ...(geometry.w !== object.w || geometry.h !== object.h ? geometry : {}) };
}

export function stickyBorderEnabled(object: Pick<BoardObject, 'stroke' | 'strokeWidth'>) {
  const width = object.strokeWidth ?? 1;
  return width > 1 || (width > 0 && Boolean(object.stroke));
}

export function stickyBorderInk(object: Pick<BoardObject, 'stroke' | 'strokeWidth'>) {
  return object.stroke ?? (stickyBorderEnabled(object) ? '#534761' : '#25244614');
}

/** Largeur ou hauteur saisie : un post-it change l’autre côté avec elle, sans qu’aucun passe sous 16. */
export function sizedPatch(object: BoardObject, field: 'w' | 'h', value: number): Partial<Pick<BoardObject, 'w' | 'h'>> {
  if (object.type !== 'sticky' || !(object.w > 0) || !(object.h > 0)) return { [field]: value };
  const scale = Math.min(1e6 / Math.max(object.w, object.h), Math.max(16 / Math.min(object.w, object.h), value / object[field]));
  return { w: object.w * scale, h: object.h * scale };
}
