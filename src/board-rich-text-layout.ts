import type { BoardRichTextDefaults, BoardRichTextFamily, BoardRichTextLabel, BoardRichTextRun } from '../server/board-rich-text.mjs';

type FontStyle = 'normal' | 'italic';
type LineRange = { start: number; end: number };

export type BoardRichTextLineBase = {
  family?: BoardRichTextFamily;
  fontSize: number;
  fontWeight: number;
  normalWeight: number;
  fontStyle: FontStyle;
  textColor: string;
};

export type BoardRichTextSegmentStyle = {
  family?: BoardRichTextFamily;
  fontSize: number;
  fontWeight: number;
  fontStyle: FontStyle;
  color: string;
  underline: boolean;
  strikethrough: boolean;
  link?: string;
};

type StyledRange = LineRange & { style: BoardRichTextSegmentStyle };
export type BoardRichTextLine = { width: number; segments: Array<StyledRange & { x: number; width: number }> };
export type BoardRichTextMeasure = (text: string, style: BoardRichTextSegmentStyle) => number;

const graphemeSegmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

export function normalizeBoardRichTextLines(text: string) {
  return text.replace(/\r\n?/gu, '\n');
}

function inheritedStyle(base: BoardRichTextLineBase, defaults?: BoardRichTextDefaults, run?: BoardRichTextRun): BoardRichTextSegmentStyle {
  const family = run?.family ?? defaults?.family ?? base.family;
  return {
    ...(family !== undefined && { family }),
    fontSize: base.fontSize,
    fontWeight: run?.bold === undefined ? base.fontWeight : run.bold ? 700 : base.normalWeight,
    fontStyle: run?.italic === undefined ? base.fontStyle : run.italic ? 'italic' : 'normal',
    color: run?.color ?? base.textColor,
    underline: run?.underline ?? defaults?.underline ?? false,
    strikethrough: run?.strikethrough ?? defaults?.strikethrough ?? false,
    ...(run?.link !== undefined && { link: run.link }),
  };
}

function sameStyle(a: BoardRichTextSegmentStyle, b: BoardRichTextSegmentStyle) {
  return a.family === b.family && a.fontSize === b.fontSize && a.fontWeight === b.fontWeight && a.fontStyle === b.fontStyle
    && a.color === b.color && a.underline === b.underline && a.strikethrough === b.strikethrough && a.link === b.link;
}

function lineStyles(label: BoardRichTextLabel, { start, end }: LineRange, base: BoardRichTextLineBase,
  boundary: (index: number) => boolean): StyledRange[] | undefined {
  const segments: StyledRange[] = [];
  const normal = inheritedStyle(base, label.defaults);
  let cursor = start;
  function append(until: number, style: BoardRichTextSegmentStyle) {
    if (cursor >= until) return;
    const previous = segments.at(-1);
    if (previous && sameStyle(previous.style, style)) previous.end = until;
    else segments.push({ start: cursor, end: until, style });
    cursor = until;
  }
  let lastRunEnd = 0;
  for (const run of label.runs ?? []) {
    if (!Number.isSafeInteger(run.start) || !Number.isSafeInteger(run.end) || run.start < lastRunEnd
      || run.end <= run.start || run.end > label.basis.length) return undefined;
    lastRunEnd = run.end;
    if (run.end <= start || run.start >= end) continue;
    const from = Math.max(start, run.start), to = Math.min(end, run.end);
    if (!boundary(from) || !boundary(to)) return undefined;
    append(from, normal);
    append(to, inheritedStyle(base, label.defaults, run));
  }
  append(end, normal);
  return segments;
}

/** Projects one newline-free range of the LF-normalized source. Offsets are UTF-16. */
export function projectBoardRichTextLine(text: string, label: BoardRichTextLabel | null | undefined, range: LineRange,
  base: BoardRichTextLineBase, measure: BoardRichTextMeasure): BoardRichTextLine | undefined {
  const source = normalizeBoardRichTextLines(text);
  const { start, end } = range;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > source.length) return undefined;
  let graphemes: Intl.Segments | undefined;
  const boundary = (index: number) => index === 0 || index === source.length
    || (graphemes ??= graphemeSegmenter.segment(source)).containing(index)?.index === index;
  const newline = source.indexOf('\n', start);
  if ((newline >= 0 && newline < end) || !boundary(start) || !boundary(end)) return undefined;
  if (start === end) return { width: 0, segments: [] };

  const rich = label?.basis === source ? lineStyles(label, range, base, boundary) : undefined;
  const styled = rich ?? [{ start, end, style: inheritedStyle(base) }];
  let width = 0;
  const segments: BoardRichTextLine['segments'] = [];
  for (const segment of styled) {
    const advance = measure(source.slice(segment.start, segment.end), segment.style);
    if (!Number.isFinite(advance) || advance < 0 || !Number.isFinite(width + advance)) return undefined;
    segments.push({ ...segment, x: width, width: advance });
    width += advance;
  }
  return { width, segments };
}
