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

const holdsNote = (area: BoardObject, { x, y, w, h }: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>) =>
  x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h;

/**
 * Place de la note suivante : à droite. Dans une zone libre, une rangée pleine continue dessous, au début de la rangée ; la note ne sort
 * de la zone que s’il n’y a plus de place.
 */
export function nextStickyPlace(source: BoardObject, objects: readonly BoardObject[], area?: BoardObject) {
  const beside = { x: nextStickyX(source, objects), y: source.y };
  if (!area || !holdsNote(area, source) || holdsNote(area, { ...source, ...beside })) return beside;
  const others = objects.filter(({ id }) => id !== source.id);
  const start = Math.min(source.x, ...others.filter(note => note.type === 'sticky' && holdsNote(area, note)
    && note.y < source.y + source.h && note.y + note.h > source.y).map(({ x }) => x));
  for (let y = source.y + source.h + 24; y + source.h <= area.y + area.h; y += source.h + 24) {
    // Une note imaginaire juste avant la rangée : la suivante tombe à son début, ou après ce qui l’occupe.
    const x = nextStickyX({ ...source, x: start - source.w - 24, y }, others);
    // Ni sur une grille ni sur une autre zone posées dans celle-ci.
    const covers = others.some(zone => zone.type === 'frame' && zone.id !== area.id && holdsNote(area, zone)
      && zone.x < x + source.w && zone.x + zone.w > x && zone.y < y + source.h && zone.y + zone.h > y);
    if (!covers && holdsNote(area, { ...source, x, y })) return { x, y };
  }
  // Plus de place : à cheval sur le bord, la note semblerait dedans et ne suivrait pas la zone.
  const edge = area.x + area.w;
  return beside.x >= edge + 24 ? beside : { x: nextStickyX({ ...source, x: edge - source.w }, others), y: source.y };
}

/** Post-it qui suivent celui-ci dans sa zone : l’ordre de la grille, ou sa rangée puis la rangée du dessous. */
export function followingNotes(source: BoardObject, objects: readonly BoardObject[], area: BoardObject): BoardObject[] {
  const noteIds = area.gridArea?.noteIds;
  if (noteIds) {
    const byId = new Map(objects.map(object => [object.id, object]));
    return noteIds.slice(noteIds.indexOf(source.id) + 1).flatMap(id => byId.get(id) ?? []);
  }
  const middle = ({ y, h }: BoardObject) => y + h / 2;
  const notes = objects.filter(({ id, type, frameParentId }) => type === 'sticky' && id !== source.id && frameParentId === area.id);
  const right = notes.filter(note => Math.abs(middle(note) - middle(source)) < source.h / 2 && note.x > source.x);
  if (right.length) return right.sort((a, b) => a.x - b.x);
  const below = notes.filter(note => middle(note) - middle(source) >= source.h / 2);
  const row = Math.min(...below.map(middle));
  return below.filter(note => middle(note) - row < source.h / 2).sort((a, b) => a.x - b.x);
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
