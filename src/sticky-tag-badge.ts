import type { BoardObject } from './model';
import type { TagColors } from './board-tags.ts';
import { colorContrast } from './canvas-object-style.ts';
import { roundedSticky, stickyUnitSide } from './sticky-appearance.ts';
import { stickyTagKey } from './sticky-tags.ts';

const segments = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** Signes entiers : un émoji fait de plusieurs signes ne se coupe pas. */
const signs = (label: string) => Array.from(segments.segment(label), ({ segment }) => segment);

export const stickyTagBadgeStyle = { height: 18, size: 11, fill: '#e7f2ef', ink: '#245649' };
/** Les noms s’écrivent tant qu’ils se lisent ; vue de loin, une couleur se repère encore. */
export const readsTagNames = (zoom: number) => stickyTagBadgeStyle.size * zoom >= 7;
export const showsTagColors = (zoom: number) => stickyTagBadgeStyle.height * zoom >= 2;

/** L’étiquette et ses marges suivent l’échelle de la note, comme son texte. */
const badgeScale = (object: BoardObject) => Math.min(object.w, object.h) / stickyUnitSide;
const badgeBottom = (object: BoardObject, scale: number) => roundedSticky(object) ? object.h * 0.19 : 8 * scale;

export function stickyTagBadge(object: BoardObject) {
  if (object.type !== 'sticky' || !object.tags?.length || object.w < 72 || object.h < 64) return null;
  const { height, size } = stickyTagBadgeStyle;
  const count = object.tags.length > 1 ? `+${object.tags.length - 1}` : '';
  const scale = badgeScale(object), side = object.w / scale;
  const width = roundedSticky(object) ? Math.min(side - 24, side * 0.64) : side - 24;
  const chars = signs(object.tags[0]);
  const labelWidth = width - 14 - (count ? 20 : 0);
  const limit = Math.max(2, Math.floor(labelWidth / (size * 0.62)));
  const label = chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : object.tags[0];
  return { x: object.x + (object.w - width * scale) / 2, y: object.y + object.h - height * scale - badgeBottom(object, scale),
    w: width * scale, h: height * scale, label, labelWidth: labelWidth * scale, count, scale };
}

/** Bas de la place laissée au texte. Elle reste la même quand la note devient trop petite pour montrer ses étiquettes : le texte ne saute pas. */
export function stickyTagTop(object: BoardObject) {
  if (object.type !== 'sticky' || !object.tags?.length) return object.h;
  const scale = badgeScale(object);
  return object.h - (stickyTagBadgeStyle.height + 3) * scale - badgeBottom(object, scale);
}

/** Encre noire ou blanche : l’une des deux atteint toujours 4,5 sur une couleur pleine. */
export const tagInk = (color: string) => (colorContrast('#ffffff', color) ?? 0) >= 4.5 ? '#ffffff' : '#000000';
export const tagChipStyle = (color?: string) => color ? { fill: color, ink: tagInk(color) } : { fill: stickyTagBadgeStyle.fill, ink: stickyTagBadgeStyle.ink };

/** Trait léger, dans l’encre de la puce : une étiquette de la couleur de son post-it s’en détache encore. */
export const tagChipOutline = 0.2;

const inset = 7;
const gap = 4;

const widths = new Map<string, number>();

/** Largeur estimée, la même pour le canevas et les exports, qui n’ont pas tous de quoi mesurer. */
function textWidth(char: string) {
  let width = widths.get(char);
  if (width === undefined) {
    width = stickyTagBadgeStyle.size * (/[\s.,:;'’!|()[\]iIjlftr-]/u.test(char) ? 0.36 : /[mwMW@%—]/u.test(char) ? 0.92
      : /\p{Extended_Pictographic}/u.test(char) && !/\p{N}/u.test(char) ? 1.3
      : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char) ? 1.05 : /[\p{Lu}\p{N}]/u.test(char) ? 0.7 : 0.6);
    widths.set(char, width);
  }
  return width;
}

function fitted(label: string, room: number) {
  const chars = signs(label);
  const width = chars.reduce((sum, char) => sum + textWidth(char), 0);
  if (width <= room) return { label, width, cut: false };
  let used = textWidth('…');
  let kept = 0;
  while (kept < chars.length && used + textWidth(chars[kept]) <= room) used += textWidth(chars[kept++]);
  return { label: `${chars.slice(0, Math.max(1, kept)).join('').trimEnd()}…`, width: room, cut: true };
}

type Box = { x: number; y: number; w: number; h: number };
/** `names` : l’étiquette de la puce en entier, ou celles que compte « +N ». */
export type StickyTagChip = Box & { label: string; labelWidth: number; names: readonly string[]; fill: string; ink: string; scale: number };

function layoutChips(object: BoardObject, tags: readonly string[], colors: TagColors): StickyTagChip[] | undefined {
  const badge = tags.length > 1 || tags.some(tag => colors.has(stickyTagKey(tag))) ? stickyTagBadge(object) : null;
  if (!badge) return;
  const { scale } = badge, room = badge.w / scale;
  const chips: StickyTagChip[] = [];
  let right = 0;
  const add = (label: string, labelWidth: number, names: readonly string[], color?: string) => {
    chips.push({ x: badge.x + right * scale, y: badge.y, w: (labelWidth + inset * 2) * scale, h: badge.h, label, labelWidth: labelWidth * scale, names, scale, ...tagChipStyle(color) });
    right += labelWidth + inset * 2 + gap;
  };
  const counterRoom = (hidden: number) => hidden ? fitted(`+${hidden}`, Infinity).width + inset * 2 + gap : 0;
  for (const [index, tag] of tags.entries()) {
    const { label, width, cut } = fitted(tag, room - right - inset * 2 - counterRoom(tags.length - index - 1));
    if (cut && index) break;
    add(label, width, [tag], colors.get(stickyTagKey(tag)));
  }
  const hidden = tags.length - chips.length;
  if (hidden) add(`+${hidden}`, fitted(`+${hidden}`, Infinity).width, tags.slice(chips.length));
  // Un post-it rond garde ses puces au milieu, là où sa forme leur laisse la place.
  const shift = roundedSticky(object) ? (room - right + gap) * scale / 2 : 0;
  return shift ? chips.map(chip => ({ ...chip, x: chip.x + shift })) : chips;
}

const uncoloured: TagColors = new Map();
const laidOut = new WeakMap<BoardObject, { colors: TagColors; chips: StickyTagChip[] | undefined }>();

/**
 * Puces d’un post-it à plusieurs étiquettes, ou dont l’étiquette a une couleur, dans la place du bandeau ordinaire : le texte ne bouge pas.
 * Les étiquettes qui ne tiennent pas entières sont comptées à la fin. Rend `undefined` pour garder le bandeau ordinaire.
 */
export function stickyTagChips(object: BoardObject, colors: TagColors = uncoloured) {
  if (!object.tags?.length || object.tags.length === 1 && !colors.size) return;
  let layout = laidOut.get(object);
  if (layout?.colors !== colors) laidOut.set(object, layout = { colors, chips: layoutChips(object, object.tags, colors) });
  return layout.chips;
}

/** Ce que peint cet endroit d’un post-it : une puce, ou le bandeau ordinaire avec toutes ses étiquettes. */
export function stickyTagsAt(object: BoardObject, colors: TagColors | undefined, zoom: number, { x, y }: { x: number; y: number }): (Box & { names: readonly string[] }) | undefined {
  const inside = (box: Box, around = 0) => x >= box.x - around && x <= box.x + box.w + around && y >= box.y && y <= box.y + box.h;
  const shown = zoom * badgeScale(object);
  const named = readsTagNames(shown);
  const chips = showsTagColors(shown) ? stickyTagChips(object, colors) : undefined;
  // L’espace entre deux puces appartient à ses voisines : la souris passe de l’une à l’autre sans trou.
  if (chips) return chips.find(chip => inside(chip, gap * chip.scale / 2) && (named || chip.fill !== stickyTagBadgeStyle.fill));
  const band = named ? stickyTagBadge(object) : null;
  return band && inside(band) ? { ...band, names: object.tags ?? [] } : undefined;
}
