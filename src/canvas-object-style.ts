import type { BoardObject } from './model';
import type { BoardPaper } from './board-background';
import { bpmnObjectGeometry } from './bpmn-shape.ts';
import { frameTitleInside } from '../server/frame-appearance.mjs';
import { frameLevels } from '../server/frame-paint-order.mjs';
import { fitsShapeText, fittedShapeTextSize, shapeTextSize } from './shape-text-size.ts';
import { t } from './i18n/text.ts';

export const canvasInk = '#29263d';

/** Encre des contours, des traits et du crayon à la création. */
export const creationInk = '#33404b';
export const creationShapeStyle = { stroke: creationInk, fill: '#ffffff' } as const;
export const memberShapeStyle = { ...creationShapeStyle, strokeWidth: 2, textAlign: 'center' } as const;

/** Couleurs franches pour tracer, relier et écrire. */
export const inkSwatches = [
  { value: '#33404b', label: t('Ardoise') }, { value: '#7b8794', label: t('Gris moyen') }, { value: '#ffffff', label: t('Blanc') },
  { value: '#d9413b', label: t('Rouge') }, { value: '#ee7a2f', label: t('Orange') }, { value: '#f2b61f', label: t('Or') },
  { value: '#2f9e5b', label: t('Vert') }, { value: '#139a9a', label: t('Sarcelle') }, { value: '#2f66e8', label: t('Bleu roi') },
  { value: '#7b52d3', label: t('Violet') }, { value: '#d6478f', label: t('Fuchsia') }, { value: '#8a5a3c', label: t('Brun') },
];

/** Texte neuf, dans la proportion de Mural : un titre de 60 et un paragraphe de 48 pour un post-it de 168, le nôtre en fait 160. */
export const newTexts = {
  heading: { text: t('Titre'), fontSize: 57, fontWeight: 'bold' },
  paragraph: { text: t('Paragraphe'), fontSize: 46 },
} as const;
const newTextWidth = 500;
/** Largeur d’un texte neuf. Sur un petit écran, `view` la borne : ce que l’on écrit reste visible. */
export const roomForText = (view?: { width: number; zoom: number }) =>
  view?.width ? Math.max(160, Math.min(newTextWidth, Math.floor(view.width * .88 / view.zoom))) : newTextWidth;

function luminance(hex: string) {
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/iu.test(hex)) return;
  const canonical = hex.length === 4 ? hex.replace(/([\da-f])/giu, '$1$1') : hex;
  const component = (offset: number) => {
    const value = Number.parseInt(canonical.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * component(1) + 0.7152 * component(3) + 0.0722 * component(5);
}

export function colorContrast(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  return a === undefined || b === undefined ? undefined : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Une couleur importée peut s’écrire `rgb(…)` ou `rgba(…)`. */
function hexadecimal(color: string) {
  const parts = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+(\d*\.?\d+)(%?))?\s*\)$/u.exec(color);
  if (!parts) return color;
  const alpha = parts[4] === undefined ? 1 : Number(parts[4]) / (parts[5] ? 100 : 1);
  return `#${[...parts.slice(1, 4).map(Number), alpha * 255].map(channel => Math.min(255, Math.round(channel)).toString(16).padStart(2, '0')).join('')}`;
}

/** Couleur pleine que l’on voit quand `fill`, peut-être translucide, est posé sur `surface`. Une notation inconnue ne se calcule pas. */
export function overlaidColor(fill: string, surface = '#ffffff') {
  const paper = hexadecimal(canonicalFillColor(fill));
  if (!/^#[\da-f]{8}$/u.test(paper)) return /^#[\da-f]{6}$/u.test(paper) ? paper : undefined;
  const alpha = Number.parseInt(paper.slice(7), 16) / 255;
  const channel = (color: string, offset: number) => Number.parseInt(color.slice(offset, offset + 2), 16);
  return `#${[1, 3, 5].map(offset => Math.round(channel(paper, offset) * alpha + channel(surface, offset) * (1 - alpha))
    .toString(16).padStart(2, '0')).join('')}`;
}

const readable = new Map<string, string>();

/** Encre qui se lit sur ce papier : celle qu’on préfère, sinon l’encre d’origine, blanche, ou noire. L’une des deux dernières dépasse toujours 4,5. */
export function inkOnFill(fill: string, surface = '#ffffff', preferred: string = canvasInk) {
  const key = `${fill} ${surface} ${preferred}`;
  let ink = readable.get(key);
  if (ink === undefined) {
    const paper = overlaidColor(fill, surface);
    ink = !paper ? preferred : [preferred, canvasInk, '#ffffff'].find(color => (colorContrast(color, paper) ?? 0) >= 4.5) ?? '#000000';
    if (readable.size >= 512) readable.clear();
    readable.set(key, ink);
  }
  return ink;
}

/**
 * Encres écrites par l’application et non par une personne : l’encre d’origine, celle des fonds sombres, qu’une annulation écrit en clair,
 * puis celles des fiches de lien et des schémas importés.
 * « Automatique » enregistre la première : le serveur ne sait pas effacer une couleur, et la version précédente la lit telle quelle.
 */
const writtenInks: ReadonlySet<string> = new Set([canvasInk, '#f2f6fc', '#25313f', '#23343c', '#233b49', '#493b25']);

export function isAutomaticInk(color: string | undefined) {
  return !color || writtenInks.has(canonicalFillColor(color));
}

/** Couleur enregistrée pour ce texte ; un paragraphe ancien la porte dans `color`. */
export const ownInk = (object: BoardObject) => object.textColor ?? (object.type === 'text' ? object.color : undefined);

/** Personne n’a choisi la couleur de ce texte : elle suit ce qu’il y a dessous. */
export const hasAutomaticInk = (object: BoardObject) => isAutomaticInk(ownInk(object));

/** Le texte se pose sur le corps de l’objet ; celui d’un événement ou d’une décision BPMN s’écrit dessous, sur le tableau. */
function writesOnBody(object: BoardObject) {
  if (object.type === 'sticky' || object.type === 'card') return true;
  if (object.type !== 'rect' && object.type !== 'ellipse') return false;
  const bpmn = bpmnObjectGeometry(object);
  return !bpmn || bpmn.outline === 'rounded-rectangle';
}

/** Encre automatique d’un passage, dans un libellé peint en `ink` : la même, sauf si l’objet porte une couleur choisie. */
export function automaticPassageInk(object: BoardObject, ink: string, paper?: BoardPaper) {
  return hasAutomaticInk(object) ? ink : writesOnBody(object) ? inkOnFill(objectBodyFill(object), paper?.surface) : paper?.ink ?? canvasInk;
}

export function colorInput(value: string | undefined, fallback: string) {
  return value && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value) ? value.slice(0, 7) : fallback;
}

const frameTitleInk = '#676581';

/** Le titre se lit sur le fond de sa zone, et non sur celui du tableau. */
export function titleOnFill(object: BoardObject) {
  const fill = canonicalFillColor(objectBodyFill(object));
  return frameTitleInside(object) && !/^#[\da-f]{6}00$/u.test(fill) && overlaidColor(fill) !== undefined;
}

export function frameTitleColor(object: BoardObject, surface?: string) {
  if (!titleOnFill(object)) return surface ? inkOnFill(surface, undefined, frameTitleInk) : frameTitleInk;
  return inkOnFill(objectBodyFill(object), surface, frameTitleInk);
}

/** Texte d’une cellule, mis en page comme un objet : sa graisse ordinaire est celle du tableau, pas celle d’un texte libre. */
export type CellTextObject = BoardObject & { cellWeight?: number };

/** `surface` : fond du tableau, qui se voit à travers un papier translucide. */
export function textStyle(object: BoardObject, bpmn = false, surface?: string) {
  const baseSize = object.fontSize ?? (object.type === 'text' ? 23 : object.type === 'frame' ? 14 : shapeTextSize);
  // Without its own size, a text keeps the 23 it had before `newTexts`. Never grow the original two-unit inset.
  const textInset = Math.min(2, baseSize * 2 / (object.fontWeight === 'bold' ? 30 : 23));
  // Une petite forme garde la place de ses mots.
  const shapeInset = Math.max(4, Math.min(15, Math.min(object.w, object.h) * 0.16));
  const padding = object.type === 'text' ? textInset : object.type === 'frame' ? 8
    : object.type === 'rect' || object.type === 'ellipse' ? shapeInset : 15;
  const fontSize = fitsShapeText(object) ? fittedShapeTextSize(object, padding) : baseSize;
  const fontWeight = object.fontWeight === 'bold' ? 700 : object.type === 'frame' ? 650 : 550;
  const fontStyle = object.fontStyle ?? 'normal';
  const textAlign = object.textAlign ?? (bpmn || object.type === 'sticky' ? 'center' : 'left');
  const own = ownInk(object);
  const textColor = own && !isAutomaticInk(own) ? own : object.type === 'frame' ? frameTitleColor(object, surface)
    : writesOnBody(object) ? inkOnFill(objectBodyFill(object), surface, own) : canvasInk;
  return { fontSize, padding, fontWeight, fontStyle, textAlign, textColor };
}

export function renderedLabelColor(object: BoardObject, textColor: string, surfaceInk?: string) {
  return surfaceInk && hasAutomaticInk(object) ? surfaceInk : textColor;
}

export function textBackgroundInk(background: string) {
  if ((colorContrast(canvasInk, background) ?? 0) >= 4.5) return canvasInk;
  return (colorContrast('#ffffff', background) ?? 0) >= 4.5 ? '#ffffff' : '#000000';
}

/** Fond d’une zone sans couleur choisie : sa transparence n’est pas un réglage à reporter sur la couleur suivante. */
export const plainAreaFill = '#ffffffc9';

export function objectBodyFill(object: BoardObject) {
  return object.fill ?? (object.type === 'sticky' ? object.color ?? '#fff1a5' : object.type === 'frame' ? plainAreaFill : '#fff');
}

export function labelInkAppearance(object: BoardObject, appearance: BoardPaper, textBackground?: string) {
  const bpmn = bpmnObjectGeometry(object);
  const onBoardSurface = object.type === 'text' || object.type === 'frame' && !titleOnFill(object) || (bpmn && bpmn.outline !== 'rounded-rectangle');
  const surfaceInk = textBackground ? textBackgroundInk(textBackground) : onBoardSurface ? appearance.ink : undefined;
  return {
    foreground: renderedLabelColor(object, textStyle(object, Boolean(bpmn), appearance.surface).textColor, surfaceInk),
    background: textBackground ?? (onBoardSurface ? appearance.surface : objectBodyFill(object)),
    surface: appearance.surface,
  };
}

/** Zones qui se voient, dans leur ordre de peinture. */
export function paintedAreas(objects: Iterable<BoardObject>): BoardObject[] {
  const areas: BoardObject[] = [];
  for (const object of objects) if (object.type === 'frame' && object.opacity !== 0) areas.push(object);
  return areas.length > 1 ? orderObjects(areas) : areas;
}

/** Ce qui se voit derrière cet objet : le fond du tableau, puis les zones posées sous son centre. Un objet au corps opaque n’en dépend pas. */
export function paperUnder(object: BoardObject, areas: readonly BoardObject[], paper: BoardPaper): BoardPaper {
  if (!areas.length || object.type === 'pen' || writesOnBody(object) && /^#(?:[\da-f]{3}|[\da-f]{6})$/iu.test(objectBodyFill(object))) return paper;
  const x = object.x + object.w / 2, y = object.y + object.h / 2;
  let { surface } = paper;
  for (const area of areas) {
    if (area.id === object.id) break;
    if (x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h) surface = overlaidColor(objectBodyFill(area), surface) ?? surface;
  }
  if (surface === paper.surface) return paper;
  const ink = inkOnFill(surface);
  return { surface, ...(ink !== canvasInk && { ink }) };
}

export function canonicalFillColor(value: string) {
  const fill = value.trim().toLowerCase();
  if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/u.test(fill)) return fill;
  const hex = fill.slice(1);
  const expanded = hex.length <= 4 ? Array.from(hex, digit => digit + digit).join('') : hex;
  return `#${expanded.length === 8 && expanded.endsWith('ff') ? expanded.slice(0, 6) : expanded}`;
}

/**
 * Ordre de peinture : les zones d’abord, chacune après celles qui la contiennent ou l’entourent, puis le reste par calque. Une grille
 * vient après les zones libres, puis celles qu’elle tient sous ses post-it ; une vignette ou une page publique, qui ne la reconnaît pas, la dessine au moins après celle
 * qui l’entoure.
 */
export function orderObjects<T extends BoardObject>(objects: readonly T[]): T[] {
  const levels = frameLevels(objects.filter(object => object.type === 'frame'));
  const level = (id: string) => levels.get(id) ?? 0;
  const areas = new Map(objects.flatMap(object => object.type === 'frame' ? [[object.id, object] as const] : []));
  const tiers = new Map<string, number>();
  // Libre : 0 ; grille : 1 ; zone que tient une grille : un rang de plus qu’elle, et la grille posée dessus un rang de plus encore.
  function tier(area: T): number {
    const known = tiers.get(area.id);
    if (known !== undefined) return known;
    tiers.set(area.id, area.gridArea ? 1 : 0);
    const parent = area.frameParentId ? areas.get(area.frameParentId) : undefined;
    let rank = area.gridArea ? 1 : parent ? parent.gridArea ? tier(parent) + 1 : tier(parent) : 0;
    if (area.gridArea) for (const other of kept) {
      if (other !== area && other.w * other.h > area.w * area.h && other.x <= area.x && other.y <= area.y && other.x + other.w >= area.x + area.w && other.y + other.h >= area.y + area.h) rank = Math.max(rank, tier(other) + 1);
    }
    tiers.set(area.id, rank);
    return rank;
  }
  const kept = [...areas.values()].filter(area => !area.gridArea && area.frameParentId && areas.get(area.frameParentId)?.gridArea);
  for (const area of areas.values()) tier(area);
  return [...objects].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame')
    || (a.type === 'frame' && b.type === 'frame' ? tiers.get(a.id)! - tiers.get(b.id)! || level(a.id) - level(b.id) : 0)
    || (a.layer ?? 0) - (b.layer ?? 0));
}
