import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardObject } from './model';
import { textStyle } from './canvas-object-style.ts';
import { boardRichTextFontFamily, loadBoardRichTextFont, type BoardRichTextFontFamily } from './board-rich-text-fonts.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, type BoardRichTextLine, type BoardRichTextSegmentStyle } from './board-rich-text-layout.ts';
import { fitStickyTextSize, stickyTextFont, stickyTextLeading } from './sticky-text-layout.ts';

type Box = { x: number; y: number; width: number; height: number };
type Range = { start: number; end: number };
type Token = Range & { whitespace: boolean; boundaries: number[] };
type Paragraph = Range & { segments: BoardRichTextLine['segments']; tokens: Token[] };
type Line = { paragraph: Paragraph; start: number; end: number };

type Layout = {
  source: string; size: number; leading: number; baseline: number; offset: number;
  align: 'left' | 'center' | 'right'; lines: BoardRichTextLine[];
};

const boardFont = 'Inter, Segoe UI, sans-serif';
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const layouts = new Map<string, { format: BoardLabelTextFormat; key: string; layout: Layout }>();
let measureContext: CanvasRenderingContext2D | null | undefined;

export function clearRichCanvasLayouts() {
  layouts.clear();
}

export async function preloadRichCanvasFonts(formats: ReadonlyMap<string, BoardLabelTextFormat>) {
  const families = new Set<BoardRichTextFontFamily>();
  for (const { label } of formats.values()) {
    if (label.defaults?.family) families.add(label.defaults.family);
    for (const run of label.runs ?? []) if (run.family) families.add(run.family);
    if (families.size === 3) break;
  }
  await Promise.all([...families].flatMap(family => family === 'mono' ? [loadBoardRichTextFont(family)]
    : [loadBoardRichTextFont(family), loadBoardRichTextFont(family, { italic: true })]));
}

function canvasFont(style: BoardRichTextSegmentStyle, size: number, fallback: string) {
  return `${style.fontStyle} ${style.fontWeight} ${size}px ${style.family ? boardRichTextFontFamily(style.family) : fallback}`;
}

function tokenize(line: string, start: number): Token[] {
  const tokens: Token[] = [];
  for (const { index, segment } of graphemes.segment(line)) {
    const from = start + index, to = from + segment.length;
    const whitespace = segment === ' ' || segment === '\t';
    const last = tokens.at(-1);
    if (last && last.whitespace === whitespace) {
      last.end = to;
      last.boundaries.push(to);
    } else tokens.push({ start: from, end: to, whitespace, boundaries: [from, to] });
  }
  return tokens;
}

function wrapRichLines(source: string, paragraphs: Paragraph[], width: number, limit: number,
  measure: (paragraph: Paragraph, start: number, end: number) => number) {
  const lines: Line[] = [];
  let complete = true;
  for (const paragraph of paragraphs) {
    if (lines.length === limit) return { lines, complete: false };
    let start = paragraph.start;
    let end = start;
    const emit = () => lines.push({ paragraph, start, end: start + source.slice(start, end).trimEnd().length });
    for (const { start: from, end: to, whitespace, boundaries } of paragraph.tokens) {
      if (measure(paragraph, start, to) <= width) { end = to; continue; }
      if (source.slice(start, end).trimEnd()) {
        emit();
        if (lines.length === limit) return { lines, complete: false };
      }
      start = end = whitespace ? to : from;
      if (start === to) continue;
      if (measure(paragraph, from, to) <= width) { end = to; continue; }
      for (let index = 1; index < boundaries.length; index += 1) {
        const at = boundaries[index - 1], next = boundaries[index];
        if (end > start && measure(paragraph, start, next) > width) {
          emit();
          if (lines.length === limit) return { lines, complete: false };
          start = at;
        }
        if (measure(paragraph, at, next) > width) complete = false;
        end = next;
      }
    }
    emit();
  }
  return { lines, complete };
}

function richCanvasLayout(object: BoardObject, source: string, format: BoardLabelTextFormat, box: Box, ink: string): Layout {
  const sticky = object.type === 'sticky';
  const fallback = sticky ? stickyTextFont : boardFont;
  const base = { ...textStyle(object), normalWeight: 550, textColor: ink };
  const key = JSON.stringify([object.type, box.width, box.height, object.fontSize, base.fontWeight, base.fontStyle, base.textAlign, ink]);
  const last = layouts.get(object.id);
  if (last?.format === format && last.key === key && last.layout.source === source) return last.layout;

  const paragraphs: Paragraph[] = [];
  let start = 0;
  for (const line of source.split('\n')) {
    const end = start + line.length;
    const projection = projectBoardRichTextLine(source, format.label, { start, end }, base, () => 0);
    paragraphs.push({ start, end, segments: projection?.segments ?? [], tokens: tokenize(line, start) });
    start = end + 1;
  }
  if (measureContext === undefined && typeof document !== 'undefined') measureContext = document.createElement('canvas').getContext('2d');
  const context = measureContext;
  let activeFont = '';
  function selectFont(style: BoardRichTextSegmentStyle, size: number) {
    const font = canvasFont(style, size, fallback);
    if (context && activeFont !== font) { context.font = font; activeFont = font; }
  }
  function measure(from: number, to: number, style: BoardRichTextSegmentStyle, size: number) {
    selectFont(style, size);
    const text = source.slice(from, to).replaceAll('\t', '    ');
    return context?.measureText(text).width ?? [...text].length * size * 0.55;
  }
  const ratio = sticky ? stickyTextLeading : 1.35;
  function wrap(size: number) {
    return wrapRichLines(source, paragraphs, box.width, Math.max(1, Math.floor(box.height / (size * ratio))),
      (paragraph, from, to) => paragraph.segments.reduce((width, segment) => {
        const start = Math.max(from, segment.start), end = Math.min(to, segment.end);
        return start < end ? width + measure(start, end, segment.style, size) : width;
      }, 0));
  }

  const size = sticky ? fitStickyTextSize(source, box.width, box.height, object.fontSize, value => wrap(value).complete) : base.fontSize;
  const leading = size * ratio;
  const { lines, complete } = size > 0 && box.width > 0 && box.height > 0 ? wrap(size) : { lines: [], complete: false };
  let ascent = size * 0.8, descent = size * 0.2;
  const seen = new Set<string>();
  const placed = lines.map(({ start, end, paragraph }) => {
    let width = 0;
    const segments = paragraph.segments.flatMap(segment => {
      const from = Math.max(start, segment.start), to = Math.min(end, segment.end);
      if (from >= to) return [];
      const style = { ...segment.style, fontSize: size };
      const advance = measure(from, to, style, size);
      if (context && !seen.has(activeFont)) {
        seen.add(activeFont);
        const bounds = context.measureText('Égj');
        ascent = Math.max(ascent, bounds.fontBoundingBoxAscent ?? size * 0.8);
        descent = Math.max(descent, bounds.fontBoundingBoxDescent ?? size * 0.2);
      }
      const result = { start: from, end: to, style, x: width, width: advance };
      width += advance;
      return [result];
    });
    return { width, segments };
  });
  const layout = { source, lines: placed, size, leading, align: base.textAlign,
    offset: sticky && complete ? Math.max(0, (box.height - lines.length * leading) / 2) : 0,
    baseline: ascent + (leading - ascent - descent) / 2 };
  if (!last && layouts.size >= 256) {
    const oldest = layouts.keys().next().value;
    if (oldest !== undefined) layouts.delete(oldest);
  }
  layouts.set(object.id, { format, key, layout });
  return layout;
}

export function drawRichCanvasText(context: CanvasRenderingContext2D, object: BoardObject, text: string,
  format: BoardLabelTextFormat, box: Box, ink: string, zoom: number) {
  const source = normalizeBoardRichTextLines(text);
  if (format.label.basis !== source) return false;
  const layout = richCanvasLayout(object, source, format, box, ink);
  const sticky = object.type === 'sticky';
  if (layout.size * zoom < (sticky ? 4 : 7) || !layout.lines.length) return true;
  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  for (const [index, line] of layout.lines.entries()) {
    const left = box.x + (layout.align === 'center' ? (box.width - line.width) / 2 : layout.align === 'right' ? box.width - line.width : 0);
    const baseline = box.y + layout.offset + layout.baseline + index * layout.leading;
    for (const { start, end, x, width, style } of line.segments) {
      context.font = canvasFont(style, layout.size, sticky ? stickyTextFont : boardFont);
      context.fillStyle = style.color;
      context.fillText(source.slice(start, end).replaceAll('\t', '    '), left + x, baseline);
      const thickness = Math.max(.5, layout.size * .065);
      if (style.underline) context.fillRect(left + x, baseline + layout.size * .09, width, thickness);
      if (style.strikethrough) context.fillRect(left + x, baseline - layout.size * .3, width, thickness);
    }
  }
  context.restore();
  return true;
}
