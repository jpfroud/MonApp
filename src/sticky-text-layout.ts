import { keepTextSigns, signShrink } from './french-signs.ts';
import { textStyle } from './canvas-object-style.ts';
import { remember } from './distant-text.ts';
import type { BoardObject } from './model';
import { stickyTagBadge } from './sticky-tag-badge.ts';
import { roundedSticky } from './sticky-appearance.ts';

export const stickyTextFont = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

export const stickyTextLeading = 1.24;
/** Une ligne prend au plus cette part du côté de la note : un mot seul garde la taille des notes voisines au lieu de remplir la sienne. */
const largestLine = 1 / 5;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const characterWrappingScripts = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Yi}]+$/u;
let measureContext: CanvasRenderingContext2D | null | undefined;

export function wrapsBetweenCharacters(text: string) {
  return characterWrappingScripts.test(text);
}

type TextLayout = {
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

export function stickyTextBox(object: BoardObject, tag = stickyTagBadge(object)) {
  const round = roundedSticky(object);
  const rectangularPadding = Math.max(0, Math.min(15, object.w * 0.09, object.h * 0.09));
  const padding = round ? object.w * 0.16 : rectangularPadding;
  const paddingTop = round ? object.h * 0.16 : rectangularPadding;
  const width = Math.max(0, object.w - padding * 2);
  const bottom = Math.min(object.h - paddingTop, tag ? tag.y - object.y - 3 : object.h);
  return { padding, paddingTop, width, height: Math.max(0, bottom - paddingTop) };
}

export function fitStickyTextSize(text: string, note: { w: number; h: number; fontSize?: number }, width: number, height: number,
  wrap: (size: number, breakWords: boolean, strandSigns?: boolean) => { complete: boolean; breaksWord?: boolean; strandsSign?: boolean }) {
  if (note.fontSize !== undefined) return note.fontSize;
  const maxSize = Math.min(96, Math.min(note.w, note.h) * largestLine / stickyTextLeading, width * 0.56, height * 0.58);
  if (!text.trim() || maxSize <= 4) return Math.min(32, maxSize);

  function largestFit(low: number, high: number, breakWords: boolean, strandSigns = true) {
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

  const fitted = largestFit(16, Math.floor(maxSize * 4), true);
  // Un signe resté seul : une taille à peine plus petite le garde souvent avec son mot.
  const withSigns = ({ size, strandsSign }: NonNullable<typeof fitted>) => strandsSign
    ? largestFit(Math.max(16, Math.ceil(size * signShrink * 4)), size * 4 - 1, false, false)?.size ?? size : size;
  if (!fitted) return 4;
  if (!fitted.breaksWord) return withSigns(fitted);
  // Allow a larger reduction while a whole word still fits at the default sticky
  // size. Scale that threshold on wide notes so long tokens cannot shrink the label.
  const readableSize = Math.max(17, width / 8);
  const lower = Math.max(16, Math.ceil(Math.min(fitted.size * (2 / 3), readableSize) * 4));
  const whole = largestFit(lower, fitted.size * 4 - 1, false);
  return whole ? withSigns(whole) : fitted.size;
}

function wrapLines(paragraphs: string[][], width: number, limit: number, breakWords: boolean, strandSigns: boolean, measure: (text: string) => number) {
  const lines: string[] = [];
  let complete = true;
  let breaksWord = false;
  let strandsSign = false;
  for (const paragraph of paragraphs) {
    if (lines.length === limit) return { lines, complete: false };
    let line = '';
    const tokens = keepTextSigns(paragraph, value => measure(value) <= width, () => { strandsSign = true; });
    if (strandsSign && !strandSigns) return { lines, complete: false };
    for (const token of tokens) {
      if (measure(line + token) <= width) {
        line += token;
        continue;
      }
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
      if (splitsWord && !breakWords) return { lines, complete: false };
      breaksWord ||= splitsWord;
      for (const { segment } of graphemes.segment(token)) {
        if (line && measure(line + segment) > width) {
          lines.push(line);
          if (lines.length === limit) return { lines, complete: false };
          line = '';
        }
        if (measure(segment) > width) complete = false;
        line += segment;
      }
    }
    if (lines.length === limit) return { lines, complete: false };
    lines.push(line.trimEnd());
  }
  return { lines, complete, breaksWord, strandsSign };
}

export function stickyTextLayout(object: BoardObject, text = object.text ?? ''): TextLayout {
  const { fontWeight: weight, fontStyle: italic, textAlign: align } = textStyle(object);
  const tag = stickyTagBadge(object);
  const round = roundedSticky(object);
  const last = layouts.get(object.id);
  if (last && last.text === text && last.width === object.w && last.height === object.h && last.round === round && last.tag === !!tag
    && last.size === object.fontSize && last.weight === weight && last.italic === italic && last.align === align) return last.layout;

  const { padding, paddingTop, width, height } = stickyTextBox(object, tag);
  if (measureContext === undefined && typeof document !== 'undefined') measureContext = document.createElement('canvas').getContext('2d');
  const context = measureContext;
  const paragraphs = text.split(/\r\n?|\n/u).map(paragraph => paragraph.match(/[^ \t]+|[ \t]+/gu) ?? []);
  const wrap = (size: number, breakWords = true, strandSigns = true) => {
    if (context) context.font = `${italic} ${weight} ${size}px ${stickyTextFont}`;
    const leading = size * stickyTextLeading;
    return wrapLines(paragraphs, width, Math.max(1, Math.floor(height / leading)), breakWords, strandSigns, value =>
      context?.measureText(value.replaceAll('\t', '    ')).width ?? [...value].length * size * 0.55);
  };
  const size = fitStickyTextSize(text, object, width, height, wrap);
  const leading = size * stickyTextLeading;
  const { lines, complete } = size > 0 && width > 0 && height > 0 ? wrap(size) : { lines: [], complete: false };
  const metrics = size > 0 ? context?.measureText('Égj') : undefined;
  const ascent = metrics?.fontBoundingBoxAscent ?? size * 0.8;
  const descent = metrics?.fontBoundingBoxDescent ?? size * 0.2;
  const widths = lines.map(line => context?.measureText(line.replaceAll('\t', '    ')).width ?? [...line].length * size * 0.55);
  const layout = { lines, widths, overflows: !complete, padding, paddingTop, width, height, size, leading, weight, italic, align,
    offset: complete ? Math.max(0, (height - lines.length * leading) / 2) : 0,
    baseline: ascent + (leading - ascent - descent) / 2,
  };
  // Movement produces fresh object instances. Keep a bounded cache independent of position and zoom.
  remember(layouts, object.id, { text, width: object.w, height: object.h, round, tag: !!tag, size: object.fontSize, weight, italic, align, layout });
  return layout;
}
