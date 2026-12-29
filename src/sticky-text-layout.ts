import { createTextMeasure } from './text-measure.ts';
import { keepTextSigns, signShrink } from './french-signs.ts';
import { lineDirections } from './bidi.ts';
import { longestFit } from './plain-text-lines.ts';
import { lineTokens, mayBreak, paintedText, wrapsBetweenCharacters, type WordBreaks } from './word-breaks.ts';
import { textStyle } from './canvas-object-style.ts';
import { remember } from './distant-text.ts';
import type { BoardObject } from './model';
import { stickyTagTop } from './sticky-tag-badge.ts';
import { stickyRectangleRatio } from '../server/sticky-look.mjs';
import { stickyUnitSide as unitSide } from './sticky-appearance.ts';
import { roundedSticky } from './sticky-appearance.ts';

export const stickyTextFont = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

export const stickyTextLeading = 1.24;
/** Une ligne prend au plus cette part du côté de la note : un mot seul garde la taille des notes voisines au lieu de remplir la sienne. */
const largestLine = 1 / 5;
/**
 * Au-delà des proportions du post-it rectangulaire, cette part grandit avec la longueur de la bande : couchée, une ligne finit par remplir
 * sa hauteur ; debout, un mot de huit lettres tient encore dans sa largeur. Elle ne dépend que de la note, jamais de son texte.
 */
const longestLine = { wide: 0.58, tall: 0.25 };
/** Plus petite taille automatique, pour une note de côté `unitSide`. */
const smallestSize = 1;
/** Le texte rétrécit jusqu’ici, sur une note de côté `unitSide`, plutôt que de couper un mot courant. */
const smallestWholeWord = 9;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const textMeasure = createTextMeasure();

type TextLayout = {
  /** Sens de chaque ligne, seulement si le texte contient de l’arabe ou de l’hébreu. */
  rtl?: boolean[];
  widths: number[];
  lines: string[];
  /** Une partie du texte ne tient pas dans la note. */
  overflows: boolean;
  padding: number;
  paddingTop: number;
  width: number;
  height: number;
  size: number;
  leading: number;
  offset: number;
  baseline: number;
  weight: number;
  italic: 'normal' | 'italic';
  align: 'left' | 'center' | 'right';
};

type CacheEntry = { text: string; width: number; height: number; round: boolean; tag: boolean; size?: number;
  weight: number; italic: TextLayout['italic']; align: TextLayout['align']; layout: TextLayout };
const layouts = new Map<string, CacheEntry>();

type UnitNote = { note: BoardObject; scale: number };
const unitNotes = new WeakMap<BoardObject, UnitNote>();

/**
 * En taille « Auto », le texte se compose toujours sur une note dont le petit côté fait `unitSide`, puis prend l’échelle de la vraie :
 * une note agrandie dans ses proportions garde ses lignes, et sa lettre grandit sans palier. Une taille choisie se compose sur la vraie note.
 */
export function stickyUnitNote(object: BoardObject): UnitNote {
  const side = Math.min(object.w, object.h);
  if (object.fontSize !== undefined || side === unitSide || !(side > 0) || !Number.isFinite(object.w + object.h)) return { note: object, scale: 1 };
  let unit = unitNotes.get(object);
  if (!unit) {
    const scale = side / unitSide;
    // Un reste de calcul, d’une échelle à l’autre, ne doit pas déplacer un retour à la ligne.
    const length = (value: number) => value === side ? unitSide : Math.max(unitSide, Math.round(value / scale * 64) / 64);
    unitNotes.set(object, unit = { note: { ...object, x: 0, y: 0, w: length(object.w), h: length(object.h) }, scale });
  }
  return unit;
}

export function stickyTextBox(object: BoardObject) {
  const round = roundedSticky(object);
  const side = Math.min(object.w, object.h) * 0.09;
  const rectangularPadding = Math.max(0, object.fontSize === undefined ? side : Math.min(15, side));
  const padding = round ? object.w * 0.16 : rectangularPadding;
  const paddingTop = round ? object.h * 0.16 : rectangularPadding;
  const width = Math.max(0, object.w - padding * 2);
  const bottom = Math.min(object.h - paddingTop, stickyTagTop(object));
  return { padding, paddingTop, width, height: Math.max(0, bottom - paddingTop) };
}

/** Hauteur d’une ligne au plus grand, en part du petit côté. */
function largestShare({ w, h }: { w: number; h: number }) {
  const ratio = Math.max(w, h) / Math.min(w, h);
  return Math.min(w > h ? longestLine.wide : longestLine.tall, Math.max(largestLine, ratio * largestLine / stickyRectangleRatio));
}

export function fitStickyTextSize(text: string, note: { w: number; h: number; fontSize?: number }, width: number, height: number,
  wrap: (size: number, breakWords: WordBreaks, strandSigns?: boolean) => { complete: boolean; breaksWord?: boolean; strandsSign?: boolean }) {
  if (note.fontSize !== undefined) return note.fontSize;
  const capped = (share: number) => Math.floor(Math.min(Math.min(note.w, note.h) * share / stickyTextLeading, width * 0.56, height * 0.58) * 4 + 1e-6);
  const usual = capped(largestLine), largest = capped(largestShare(note));
  if (!(usual > 0)) return 0;
  if (!text.trim()) return largest / 4;

  function largestFit(low: number, high: number, breakWords: WordBreaks, strandSigns = true) {
    let fitted: { size: number; breaksWord?: boolean; strandsSign?: boolean } | undefined;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const { complete, breaksWord, strandsSign } = wrap(middle / 4, breakWords, strandSigns);
      if (complete) {
        fitted = { size: middle / 4, breaksWord, strandsSign };
        low = middle + 1;
      } else high = middle - 1;
    }
    return fitted;
  }

  const fitted = largestFit(smallestSize * 4, usual, true);
  // Un signe resté seul : une taille à peine plus petite le garde souvent avec son mot.
  const withSigns = ({ size, strandsSign }: NonNullable<typeof fitted>) => strandsSign
    ? largestFit(Math.max(smallestSize * 4, Math.ceil(size * signShrink * 4)), size * 4 - 1, false, false)?.size ?? size : size;
  if (!fitted) return smallestSize;
  if (!fitted.breaksWord) {
    // Une bande donne plus de place à ses lignes, tant qu’aucun mot n’y est coupé.
    const longer = fitted.size * 4 === usual && largest > usual ? largestFit(usual + 1, largest, false, false) : undefined;
    return longer?.size ?? withSigns(fitted);
  }
  // Allow a larger reduction while a whole word still fits at the default sticky
  // size. Scale that threshold on wide notes so long tokens cannot shrink the label.
  const readableSize = Math.max(17, width / 8);
  const lower = Math.max(smallestSize * 4, Math.ceil(Math.min(fitted.size * (2 / 3), readableSize) * 4));
  const whole = largestFit(lower, fitted.size * 4 - 1, false);
  if (whole) return withSigns(whole);
  // Une adresse peut se couper ; un mot courant, seulement quand il deviendrait illisible.
  const common = largestFit(Math.max(smallestSize * 4, smallestWholeWord * 4), fitted.size * 4, 'long');
  return common ? withSigns(common) : fitted.size;
}

function wrapLines(paragraphs: string[][], width: number, limit: number, breakWords: WordBreaks, strandSigns: boolean, measure: (text: string) => number) {
  const lines: string[] = [];
  let complete = true;
  let breaksWord = false;
  let strandsSign = false;
  for (const paragraph of paragraphs) {
    if (lines.length === limit) return { lines, complete: false };
    let line = '';
    const tokens = keepTextSigns(paragraph, value => measure(value) <= width, () => { strandsSign = true; });
    if (strandsSign && !strandSigns) return { lines, complete: false };
    for (let index = 0; index < tokens.length; index++) {
      const start = line, from = index;
      const reach = (count: number) => start + tokens.slice(from, from + count).join('');
      const taken = longestFit(tokens.length - from, count => measure(reach(count)) <= width);
      line = reach(taken);
      index += taken;
      if (index === tokens.length) break;
      const token = tokens[index];
      if (line.trimEnd()) {
        lines.push(line.trimEnd());
        if (lines.length === limit) return { lines, complete: false };
        line = '';
      }
      if (!token.trim()) continue;
      if (measure(token) <= width) {
        line = token;
        continue;
      }
      const splitsWord = !wrapsBetweenCharacters(token);
      if (splitsWord && !mayBreak(token, breakWords)) return { lines, complete: false };
      breaksWord ||= splitsWord;
      const signs = Array.from(graphemes.segment(token), ({ segment }) => segment);
      // Des espaces seules, avant lui, partagent sa première ligne.
      const indented = line !== '';
      if (indented) signs.unshift(line);
      line = '';
      for (let first = 0; first < signs.length;) {
        if (line) {
          lines.push(line);
          if (lines.length === limit) return { lines, complete: false };
        }
        const count = Math.max(1, longestFit(signs.length - first, size => measure(signs.slice(first, first + size).join('')) <= width));
        // Un signe plus large que la note, seul sur sa ligne : il dépasse.
        if (count === 1 && !(indented && !first) && measure(signs[first]) > width) complete = false;
        line = signs.slice(first, first + count).join('');
        first += count;
      }
    }
    if (lines.length === limit) return { lines, complete: false };
    lines.push(line.trimEnd());
  }
  return { lines, complete, breaksWord, strandsSign };
}

const scaledLayouts = new WeakMap<TextLayout, TextLayout & { scale: number }>();

function scaledLayout(layout: TextLayout, scale: number): TextLayout {
  const last = scaledLayouts.get(layout);
  if (last?.scale === scale) return last;
  const { widths, padding, paddingTop, width, height, size, leading, offset, baseline } = layout;
  const next = { ...layout, scale, widths: widths.map(line => line * scale), padding: padding * scale, paddingTop: paddingTop * scale,
    width: width * scale, height: height * scale, size: size * scale, leading: leading * scale, offset: offset * scale, baseline: baseline * scale };
  scaledLayouts.set(layout, next);
  return next;
}

export function stickyTextLayout(object: BoardObject, text = object.text ?? ''): TextLayout {
  const { note, scale } = stickyUnitNote(object);
  return scale === 1 ? composedLayout(note, text) : scaledLayout(composedLayout(note, text), scale);
}

function composedLayout(object: BoardObject, text: string): TextLayout {
  const { fontWeight: weight, fontStyle: italic, textAlign: align } = textStyle(object);
  const tag = Boolean(object.tags?.length);
  const round = roundedSticky(object);
  const last = layouts.get(object.id);
  if (last && last.text === text && last.width === object.w && last.height === object.h && last.round === round && last.tag === tag
    && last.size === object.fontSize && last.weight === weight && last.italic === italic && last.align === align) return last.layout;

  const { padding, paddingTop, width, height } = stickyTextBox(object);
  const context = textMeasure();
  const paragraphs = text.split(/\r\n?|\n/u).map(lineTokens);
  const wrap = (size: number, breakWords: WordBreaks = true, strandSigns = true) => {
    if (context) context.font = `${italic} ${weight} ${size}px ${stickyTextFont}`;
    const leading = size * stickyTextLeading;
    return wrapLines(paragraphs, width, Math.max(1, Math.floor(height / leading)), breakWords, strandSigns, value =>
      context?.measureText(paintedText(value)).width ?? [...value].length * size * 0.55);
  };
  const size = fitStickyTextSize(text, object, width, height, wrap);
  const leading = size * stickyTextLeading;
  const { lines: wrapped, complete } = size > 0 && width > 0 && height > 0 ? wrap(size) : { lines: [], complete: false };
  const lines = wrapped.map(line => line.replace(/\u00ad$/u, '-'));
  const metrics = size > 0 ? context?.measureText('Égj') : undefined; // hors traduction : mesure de la police
  const ascent = metrics?.fontBoundingBoxAscent ?? size * 0.8;
  const descent = metrics?.fontBoundingBoxDescent ?? size * 0.2;
  const widths = lines.map(line => context?.measureText(line.replaceAll('\t', '    ')).width ?? [...line].length * size * 0.55);
  const layout = { lines, rtl: lineDirections(text, lines), widths, overflows: !complete, padding, paddingTop, width, height, size, leading, weight, italic, align,
    offset: complete ? Math.max(0, (height - lines.length * leading) / 2) : 0,
    baseline: ascent + (leading - ascent - descent) / 2,
  };
  // Movement produces fresh object instances. Keep a bounded cache independent of position and zoom.
  remember(layouts, object.id, { text, width: object.w, height: object.h, round, tag, size: object.fontSize, weight, italic, align, layout });
  return layout;
}
