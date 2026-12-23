import type { BoardObject } from './model';
import type { boardBackgrounds } from './board-background';
import { bpmnObjectGeometry } from './bpmn-shape.ts';
import { frameTitleInside } from '../server/frame-appearance.mjs';
import { frameLevels } from '../server/frame-paint-order.mjs';

export const canvasInk = '#29263d';

/** Encre des contours, des traits et du crayon à la création. */
export const creationInk = '#33404b';
export const creationShapeStyle = { stroke: creationInk, fill: '#ffffff' } as const;
export const memberShapeStyle = { ...creationShapeStyle, strokeWidth: 2, textAlign: 'center' } as const;

/** Couleurs franches pour tracer, relier et écrire. */
export const inkSwatches = [
  { value: '#33404b', label: 'Ardoise' }, { value: '#7b8794', label: 'Gris moyen' }, { value: '#ffffff', label: 'Blanc' },
  { value: '#d9413b', label: 'Rouge' }, { value: '#ee7a2f', label: 'Orange' }, { value: '#f2b61f', label: 'Or' },
  { value: '#2f9e5b', label: 'Vert' }, { value: '#139a9a', label: 'Sarcelle' }, { value: '#2f66e8', label: 'Bleu roi' },
  { value: '#7b52d3', label: 'Violet' }, { value: '#d6478f', label: 'Fuchsia' }, { value: '#8a5a3c', label: 'Brun' },
];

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

export function colorInput(value: string | undefined, fallback: string) {
  return value && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value) ? value.slice(0, 7) : fallback;
}

const frameTitleInk = '#676581';

/** Teinte qui porte un texte : sous 60 % d’opacité, c’est surtout le tableau que l’on voit derrière lui. */
function carryingFill(object: BoardObject) {
  const fill = objectBodyFill(object);
  return fill !== plainAreaFill && /^#[\da-f]{8}$/iu.test(fill) && Number.parseInt(fill.slice(7), 16) >= 153 ? fill.slice(0, 7) : fill;
}

/** Le titre se lit sur le fond de sa zone, et non sur celui du tableau. */
export function titleOnFill(object: BoardObject) {
  return frameTitleInside(object) && luminance(carryingFill(object)) !== undefined;
}

export function frameTitleColor(object: BoardObject) {
  if (!titleOnFill(object)) return frameTitleInk;
  const fill = carryingFill(object);
  return (colorContrast(frameTitleInk, fill) ?? 0) >= 4.5 ? frameTitleInk : textBackgroundInk(fill);
}

export function textStyle(object: BoardObject, bpmn = false) {
  const fontSize = object.fontSize ?? (object.type === 'text' ? 23 : object.type === 'frame' ? 14 : 17);
  // Headings start bold at 30, paragraphs at 23. Never grow the original two-unit inset.
  const textInset = Math.min(2, fontSize * 2 / (object.fontWeight === 'bold' ? 30 : 23));
  // Une petite forme garde la place de ses mots.
  const shapeInset = Math.max(4, Math.min(15, Math.min(object.w, object.h) * 0.16));
  const padding = object.type === 'text' ? textInset : object.type === 'frame' ? 8
    : object.type === 'rect' || object.type === 'ellipse' ? shapeInset : 15;
  const fontWeight = object.fontWeight === 'bold' ? 700 : object.type === 'frame' ? 650 : 550;
  const fontStyle = object.fontStyle ?? 'normal';
  const textAlign = object.textAlign ?? (bpmn || object.type === 'sticky' ? 'center' : 'left');
  const textColor = object.textColor ?? (object.type === 'text' ? object.color ?? canvasInk : object.type === 'frame' ? frameTitleColor(object) : canvasInk);
  return { fontSize, padding, fontWeight, fontStyle, textAlign, textColor };
}

export function renderedLabelColor(object: BoardObject, textColor: string, surfaceInk?: string) {
  return surfaceInk && !object.textColor && !object.color ? surfaceInk : textColor;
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

export function labelInkAppearance(object: BoardObject, appearance: typeof boardBackgrounds[keyof typeof boardBackgrounds], textBackground?: string) {
  const bpmn = bpmnObjectGeometry(object);
  const onBoardSurface = object.type === 'text' || object.type === 'frame' || (bpmn && bpmn.outline !== 'rounded-rectangle');
  const surfaceInk = textBackground ? textBackgroundInk(textBackground) : onBoardSurface && 'ink' in appearance ? appearance.ink : undefined;
  return {
    foreground: renderedLabelColor(object, textStyle(object, Boolean(bpmn)).textColor, surfaceInk),
    background: textBackground ?? (onBoardSurface ? appearance.surface : objectBodyFill(object)),
    surface: appearance.surface,
  };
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
 * vient après toutes les zones libres ; une vignette ou une page publique, qui ne la reconnaît pas, la dessine au moins après celle
 * qui l’entoure.
 */
export function orderObjects<T extends BoardObject>(objects: readonly T[]): T[] {
  const levels = frameLevels(objects.filter(object => object.type === 'frame'));
  const level = (id: string) => levels.get(id) ?? 0;
  return [...objects].sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame')
    || (a.type === 'frame' && b.type === 'frame' ? Number(Boolean(a.gridArea)) - Number(Boolean(b.gridArea)) || level(a.id) - level(b.id) : 0)
    || (a.layer ?? 0) - (b.layer ?? 0));
}
