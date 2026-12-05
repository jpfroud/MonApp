import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardObject } from './model';
import { textStyle } from './canvas-object-style.ts';
import { isBpmnShape } from './bpmn-shape.ts';
import { boardRichTextFontFamily, loadBoardRichTextFont, type BoardRichTextFontFamily } from './board-rich-text-fonts.ts';
import { boardRichTextLinks } from './board-rich-text-links.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, projectBoardRichTextList,
  type BoardRichTextLine, type BoardRichTextListParagraph, type BoardRichTextSegmentStyle } from './board-rich-text-layout.ts';
import { fitStickyTextSize, stickyTextBox, stickyTextFont, stickyTextLayout, stickyTextLeading,
  wrapsBetweenCharacters } from './sticky-text-layout.ts';

type Box = { x: number; y: number; width: number; height: number };
type Range = { start: number; end: number };
type Token = Range & { whitespace: boolean; boundaries: number[] };
type Paragraph = Range & { segments: BoardRichTextLine['segments']; tokens: Token[]; list?: BoardRichTextListParagraph };
type Line = { paragraph: Paragraph; start: number; end: number; marker?: string };
type PaintedLine = BoardRichTextLine & { list?: { groupStart: number; indent: number; marker?: { text: string; x: number } } };

type Layout = {
  source: string; size: number; leading: number; baseline: number; ascent: number; descent: number; offset: number;
  align: 'left' | 'center' | 'right'; lines: PaintedLine[];
  listWidths: ReadonlyMap<number, number>; markerStyle: BoardRichTextSegmentStyle;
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

function wrapRichLines(source: string, paragraphs: Paragraph[], availableWidth: (paragraph: Paragraph) => number, limit: number,
  breakWords: boolean, measure: (paragraph: Paragraph, start: number, end: number) => number) {
  const lines: Line[] = [];
  let complete = true;
  let breaksWord = false;
  for (const paragraph of paragraphs) {
    if (lines.length === limit) return { lines, complete: false };
    const width = availableWidth(paragraph);
    if (width < 0) complete = false;
    let start = paragraph.start;
    let end = start;
    let marker = paragraph.list?.marker;
    const emit = () => {
      lines.push({ paragraph, start, end: start + source.slice(start, end).trimEnd().length, marker });
      marker = undefined;
    };
    for (const { start: from, end: to, whitespace, boundaries } of paragraph.tokens) {
      if (measure(paragraph, start, to) <= width) { end = to; continue; }
      if (source.slice(start, end).trimEnd()) {
        emit();
        if (lines.length === limit) return { lines, complete: false };
      }
      start = end = whitespace ? to : from;
      if (start === to) continue;
      if (measure(paragraph, from, to) <= width) { end = to; continue; }
      const splitsWord = !wrapsBetweenCharacters(source.slice(from, to));
      if (splitsWord && !breakWords) return { lines, complete: false };
      breaksWord ||= splitsWord;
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
  return { lines, complete, breaksWord };
}

function richCanvasLayout(object: BoardObject, source: string, format: BoardLabelTextFormat, box: Box, ink: string): Layout {
  const sticky = object.type === 'sticky';
  const fallback = sticky ? stickyTextFont : boardFont;
  const base = { ...textStyle(object, isBpmnShape(object.shape)), normalWeight: 550, textColor: ink };
  const key = JSON.stringify([object.type, box.width, box.height, object.fontSize, base.fontWeight, base.fontStyle, base.textAlign, ink]);
  const last = layouts.get(object.id);
  if (last?.format === format && last.key === key && last.layout.source === source) return last.layout;

  const list = projectBoardRichTextList(source, format.label);
  const markerStyle: BoardRichTextSegmentStyle = {
    family: format.label.defaults?.family, fontSize: base.fontSize, fontStyle: base.fontStyle, fontWeight: base.fontWeight,
    color: base.textColor, underline: false, strikethrough: false,
  };
  const paragraphs: Paragraph[] = [];
  let start = 0;
  for (const line of source.split('\n')) {
    const end = start + line.length;
    const projection = projectBoardRichTextLine(source, format.label, { start, end }, base, () => 0);
    paragraphs.push({ start, end, segments: projection?.segments ?? [], tokens: tokenize(line, start), list: list.get(start) });
    start = end + 1;
  }
  if (measureContext === undefined && typeof document !== 'undefined') measureContext = document.createElement('canvas').getContext('2d');
  const context = measureContext;
  let activeFont = '';
  function selectFont(style: BoardRichTextSegmentStyle, size: number) {
    const font = canvasFont(style, size, fallback);
    if (context && activeFont !== font) { context.font = font; activeFont = font; }
  }
  function measureText(text: string, style: BoardRichTextSegmentStyle, size: number) {
    selectFont(style, size);
    return context?.measureText(text).width ?? [...text].length * size * 0.55;
  }
  function measure(from: number, to: number, style: BoardRichTextSegmentStyle, size: number) {
    return measureText(source.slice(from, to).replaceAll('\t', '    '), style, size);
  }
  const ratio = sticky ? stickyTextLeading : 1.35;
  function wrap(size: number, breakWords = true) {
    const gap = size * .35;
    const steps = new Map<number, number>();
    const markerWidths = new Map<string, number>();
    function markerWidth(marker: string) {
      let width = markerWidths.get(marker);
      if (width === undefined) {
        width = measureText(marker, markerStyle, size);
        markerWidths.set(marker, width);
      }
      return width;
    }
    for (const { groupStart, kind, marker } of list.values()) {
      if (!marker) continue;
      // The list limit is 64 items. Reserve a two-digit slot before the counter reaches ten.
      const step = Math.max(size * 1.1, gap + markerWidth(marker), kind === 'ordered' ? gap + markerWidth('88.') : 0);
      steps.set(groupStart, Math.max(steps.get(groupStart) ?? 0, step));
    }
    const indent = (item: BoardRichTextListParagraph) => {
      const markerGutter = steps.get(item.groupStart) ?? 0;
      return markerGutter + (item.depth - 1) * Math.min(markerGutter, size * 0.9);
    };
    const wrapping = wrapRichLines(source, paragraphs, paragraph => box.width - (paragraph.list ? indent(paragraph.list) : 0),
      Math.max(1, Math.floor(box.height / (size * ratio))), breakWords,
      (paragraph, from, to) => paragraph.segments.reduce((width, segment) => {
        const start = Math.max(from, segment.start), end = Math.min(to, segment.end);
        return start < end ? width + measure(start, end, segment.style, size) : width;
      }, 0));
    return { ...wrapping, indent, markerWidth, gap };
  }

  const fitText = list.size && !source.trim() ? '•' : source;
  const size = sticky ? fitStickyTextSize(fitText, box.width, box.height, object.fontSize, wrap) : base.fontSize;
  const leading = size * ratio;
  const wrapping = size > 0 && box.width > 0 && box.height > 0 ? wrap(size) : undefined;
  let ascent = size * 0.8, descent = size * 0.2;
  const seen = new Set<string>();
  function accountForActiveFont() {
    if (!context || seen.has(activeFont)) return;
    seen.add(activeFont);
    const bounds = context.measureText('Égj');
    ascent = Math.max(ascent, bounds.fontBoundingBoxAscent ?? size * 0.8);
    descent = Math.max(descent, bounds.fontBoundingBoxDescent ?? size * 0.2);
  }
  const listWidths = new Map<number, number>();
  const placed = wrapping?.lines.map(({ start, end, paragraph, marker }): PaintedLine => {
    let width = 0;
    const segments = paragraph.segments.flatMap(segment => {
      const from = Math.max(start, segment.start), to = Math.min(end, segment.end);
      if (from >= to) return [];
      const style = { ...segment.style, fontSize: size };
      const advance = measure(from, to, style, size);
      accountForActiveFont();
      const result = { start: from, end: to, style, x: width, width: advance };
      width += advance;
      return [result];
    });
    if (!paragraph.list) return { width, segments };
    const { groupStart } = paragraph.list;
    const indent = wrapping.indent(paragraph.list);
    listWidths.set(groupStart, Math.max(listWidths.get(groupStart) ?? 0, indent + width));
    const item: NonNullable<PaintedLine['list']> = { groupStart, indent };
    if (marker) {
      selectFont(markerStyle, size);
      accountForActiveFont();
      item.marker = { text: marker, x: indent - wrapping.gap - wrapping.markerWidth(marker) };
    }
    return { width, segments, list: item };
  }) ?? [];
  const layout = { source, lines: placed, size, leading, ascent, descent, align: base.textAlign, listWidths, markerStyle,
    offset: sticky && wrapping?.complete ? Math.max(0, (box.height - placed.length * leading) / 2) : 0,
    baseline: ascent + (leading - ascent - descent) / 2 };
  if (!last && layouts.size >= 256) {
    const oldest = layouts.keys().next().value;
    if (oldest !== undefined) layouts.delete(oldest);
  }
  layouts.set(object.id, { format, key, layout });
  return layout;
}

export function stickyLabelFontSize(object: BoardObject, format?: BoardLabelTextFormat) {
  const source = normalizeBoardRichTextLines(object.text ?? '');
  if (format && format.label.basis === source) {
    const { width, height } = stickyTextBox(object);
    return richCanvasLayout(object, source, format, { x: 0, y: 0, width, height }, textStyle(object).textColor).size;
  }
  return stickyTextLayout(object).size;
}

export function readRichCanvasTextLayout(object: BoardObject, text: string, format: BoardLabelTextFormat, box: Box, ink: string) {
  const source = normalizeBoardRichTextLines(text);
  return format.label.basis === source ? richCanvasLayout(object, source, format, box, ink) : undefined;
}

type RichCanvasTextPainter = {
  text?: (value: string, x: number, baseline: number, style: BoardRichTextSegmentStyle) => void;
  rule?: (x: number, y: number, width: number, height: number, color: string) => void;
  link?: (fragment: Range, measuredBox: Box) => void;
};

export function visitRichCanvasText(layout: Layout, box: Box, painter: RichCanvasTextPainter) {
  const thickness = Math.max(.5, layout.size * .065);
  for (const [index, line] of layout.lines.entries()) {
    const bodyWidth = line.list ? layout.listWidths.get(line.list.groupStart) ?? line.width : line.width;
    const spareWidth = line.list ? Math.max(0, box.width - bodyWidth) : box.width - bodyWidth;
    const left = box.x + (layout.align === 'center' ? spareWidth / 2 : layout.align === 'right' ? spareWidth : 0);
    const lineTop = box.y + layout.offset + index * layout.leading;
    const baseline = lineTop + layout.baseline;
    if (line.list?.marker) {
      painter.text?.(line.list.marker.text, left + line.list.marker.x, baseline, layout.markerStyle);
    }
    const textLeft = left + (line.list?.indent ?? 0);
    // Keep each target in its own line even when a font's bounds extend into adjacent lines.
    const top = Math.max(lineTop, baseline - layout.ascent);
    const bottom = Math.min(lineTop + layout.leading, baseline + layout.descent);
    for (const { start, end, x, width, style } of line.segments) {
      const left = textLeft + x;
      painter.text?.(layout.source.slice(start, end).replaceAll('\t', '    '), left, baseline, style);
      if (style.underline || style.link) painter.rule?.(left, baseline + layout.size * .09, width, thickness, style.color);
      if (style.strikethrough) painter.rule?.(left, baseline - layout.size * .3, width, thickness, style.color);
      if (style.link) painter.link?.({ start, end }, { x: left, y: top, width, height: bottom - top });
    }
  }
}

function richCanvasTextVisible(object: BoardObject, layout: Layout, zoom: number) {
  return layout.size * zoom >= (object.type === 'sticky' ? 4 : 7) && layout.lines.length > 0;
}

type TextLink = ReturnType<typeof boardRichTextLinks>[number];
export type RichCanvasTextLinkRegion = TextLink & { box: Box; fragmentStart: number; fragmentEnd: number };

/** Measures painted text in the caller's unrotated label box, leaving scene visibility to the caller. */
export function readRichCanvasTextLinkRegions(object: BoardObject, text: string,
  format: BoardLabelTextFormat, box: Box, ink: string, zoom: number): RichCanvasTextLinkRegion[] {
  const links = boardRichTextLinks(text, format);
  if (!links.length) return [];
  const layout = readRichCanvasTextLayout(object, text, format, box, ink);
  if (!layout || !richCanvasTextVisible(object, layout, zoom)) return [];

  const regions: RichCanvasTextLinkRegion[] = [];
  let index = 0;
  visitRichCanvasText(layout, box, {
    link({ start, end }, measured) {
      while (links[index] && links[index].end <= start) index += 1;
      const link = links[index];
      if (!link || link.start > start || link.end < end) return;
      const x = Math.max(box.x, measured.x), y = Math.max(box.y, measured.y);
      const right = Math.min(box.x + box.width, measured.x + measured.width);
      const bottom = Math.min(box.y + box.height, measured.y + measured.height);
      if (x >= right || y >= bottom) return;
      regions.push({ ...link, box: { x, y, width: right - x, height: bottom - y }, fragmentStart: start, fragmentEnd: end });
    },
  });
  return regions;
}

export function drawRichCanvasText(context: CanvasRenderingContext2D, object: BoardObject, text: string,
  format: BoardLabelTextFormat, box: Box, ink: string, zoom: number) {
  const layout = readRichCanvasTextLayout(object, text, format, box, ink);
  if (!layout) return false;
  const sticky = object.type === 'sticky';
  if (!richCanvasTextVisible(object, layout, zoom)) return true;
  const fallback = sticky ? stickyTextFont : boardFont;
  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  visitRichCanvasText(layout, box, {
    text(value, x, baseline, style) {
      context.font = canvasFont(style, layout.size, fallback);
      context.fillStyle = style.color;
      context.fillText(value, x, baseline);
    },
    rule(x, y, width, height) {
      context.fillRect(x, y, width, height);
    },
  });
  context.restore();
  return true;
}
