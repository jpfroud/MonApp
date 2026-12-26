import { inkOnFill, isAutomaticInk } from './canvas-object-style.ts';
import type { BoardRichTextDefaults, BoardRichTextFamily, BoardRichTextLabel, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';

type FontStyle = 'normal' | 'italic';
type LineRange = { start: number; end: number };

export type BoardRichTextLineBase = {
  family?: BoardRichTextFamily;
  fontSize: number;
  fontWeight: number;
  normalWeight: number;
  fontStyle: FontStyle;
  textColor: string;
  /** Encre d’un passage remis en « Automatique » ; absente, c’est celle du libellé. */
  automaticColor?: string;
  /** Personne n’a choisi la couleur du libellé : elle s’adapte au surlignage. */
  automatic?: boolean;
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
  highlight?: string;
};

type StyledRange = LineRange & { style: BoardRichTextSegmentStyle };
export type BoardRichTextLine = { width: number; segments: Array<StyledRange & { x: number; width: number }> };
export type BoardRichTextMeasure = (text: string, style: BoardRichTextSegmentStyle) => number;
export type BoardRichTextListParagraph = Pick<BoardRichTextListLine, 'kind' | 'depth'> & { groupStart: number; marker?: string };

const graphemeSegmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

export function normalizeBoardRichTextLines(text: string) {
  return text.replace(/\r\n?/gu, '\n');
}

/** Projects the markers at LF-normalized paragraph starts without modifying the source. */
export function projectBoardRichTextList(text: string, label: BoardRichTextLabel | null | undefined): ReadonlyMap<number, BoardRichTextListParagraph> {
  const paragraphs = new Map<number, BoardRichTextListParagraph>();
  if (!label?.list?.length) return paragraphs;
  const source = normalizeBoardRichTextLines(text);
  if (label.basis !== source) return paragraphs;

  const levels: { kind: BoardRichTextListLine['kind']; number: number }[] = [];
  let previous: BoardRichTextListLine | undefined;
  let groupStart = 0;
  for (const line of label.list) {
    const { start, kind, depth, continuation } = line;
    if (!Number.isSafeInteger(start) || start < 0 || start > source.length || (start > 0 && source[start - 1] !== '\n')
      || (previous !== undefined && start <= previous.start) || (kind !== 'bullet' && kind !== 'ordered')
      || (depth !== 1 && depth !== 2 && depth !== 3) || (continuation !== undefined && continuation !== true)) return new Map();
    const adjacent = previous !== undefined && source.indexOf('\n', previous.start) + 1 === start;
    if (!previous || !adjacent) {
      if (depth !== 1 || continuation) return new Map();
      levels.length = 0;
      groupStart = start;
    } else if (depth > previous.depth + 1) return new Map();

    if (continuation) {
      if (previous?.kind !== kind || previous.depth !== depth) return new Map();
      paragraphs.set(start, { kind, depth, groupStart });
    } else {
      const current = levels[depth - 1];
      const number = current?.kind === kind ? current.number + 1 : 1;
      levels.length = depth;
      levels[depth - 1] = { kind, number };
      paragraphs.set(start, { kind, depth, groupStart, marker: kind === 'ordered' ? `${number}.` : '•' });
    }
    previous = line;
  }
  return paragraphs;
}

/** Encre d’un passage. Automatique, elle se lit sur le surlignage plutôt que sur le papier. */
function passageInk(base: BoardRichTextLineBase, run?: BoardRichTextRun) {
  const automatic = run?.color ? isAutomaticInk(run.color) : base.automatic;
  if (run?.highlight && automatic) return inkOnFill(run.highlight);
  return !run?.color ? base.textColor : automatic ? base.automaticColor ?? run.color : run.color;
}

function inheritedStyle(base: BoardRichTextLineBase, defaults?: BoardRichTextDefaults, run?: BoardRichTextRun): BoardRichTextSegmentStyle {
  const family = run?.family ?? defaults?.family ?? base.family;
  return {
    ...(family !== undefined && { family }),
    fontSize: base.fontSize,
    fontWeight: run?.bold === undefined ? base.fontWeight : run.bold ? 700 : base.normalWeight,
    fontStyle: run?.italic === undefined ? base.fontStyle : run.italic ? 'italic' : 'normal',
    color: passageInk(base, run),
    underline: run?.underline ?? defaults?.underline ?? false,
    strikethrough: run?.strikethrough ?? defaults?.strikethrough ?? false,
    ...(run?.link !== undefined && { link: run.link }),
    ...(run?.highlight !== undefined && { highlight: run.highlight }),
  };
}

function sameStyle(a: BoardRichTextSegmentStyle, b: BoardRichTextSegmentStyle) {
  return a.family === b.family && a.fontSize === b.fontSize && a.fontWeight === b.fontWeight && a.fontStyle === b.fontStyle
    && a.color === b.color && a.underline === b.underline && a.strikethrough === b.strikethrough && a.link === b.link
    && a.highlight === b.highlight;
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
