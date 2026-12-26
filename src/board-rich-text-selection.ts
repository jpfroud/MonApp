import { boardRichTextFamilies, boardRichTextLimits, normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextFamily, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';

type TextStyle = Omit<BoardRichTextRun, 'start' | 'end'>;
type SelectionStyle = Pick<TextStyle, 'family' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'color' | 'highlight'>;

export type BoardRichTextSelection = { start: number; end: number };

export type BoardRichTextSelectionPatch = { [Key in keyof SelectionStyle]?: SelectionStyle[Key] | null };
export type BoardRichTextStyleSample = {
  family: BoardRichTextFamily | null;
  color: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  highlight: string | null;
};
export type BoardRichTextStyleBase = Partial<Pick<BoardRichTextStyleSample, 'family' | 'color' | 'bold' | 'italic'>>;
type StyleSampleResult = { ok: true; style: BoardRichTextStyleSample }
  | { ok: false; reason: 'invalid-selection' | 'invalid-format' | 'invalid-style' | 'mixed-style' };
type SelectionPatch = BoardRichTextSelectionPatch & { link?: string | null };
export type BoardRichTextSelectionResult = { ok: true; format: BoardLabelTextFormat | null }
  | { ok: false; reason: 'invalid-selection' | 'invalid-style' | 'invalid-format' };

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const booleanStyles = ['bold', 'italic', 'underline', 'strikethrough'] as const;
const visualStyles = ['family', ...booleanStyles, 'color'] as const;
const runStyles = [...visualStyles, 'highlight', 'link'] as const;
const editableStyles = new Set<string>([...visualStyles, 'highlight']);
const color = /^#[\da-f]{6}$/iu;

function validSelection(basis: string, { start, end }: BoardRichTextSelection) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > basis.length) return false;
  const segments = graphemes.segment(basis);
  return segments.containing(start)?.index === start && (end === basis.length || segments.containing(end)?.index === end);
}

function validPatch(patch: BoardRichTextSelectionPatch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false;
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every(key => editableStyles.has(key)) && keys.every(key => {
    const value = patch[key as keyof SelectionStyle];
    if (value === null) return true;
    if (key === 'family') return boardRichTextFamilies.some(family => family === value);
    if (key === 'color' || key === 'highlight') return typeof value === 'string' && color.test(value);
    return typeof value === 'boolean';
  });
}

export function sampleBoardRichTextSelectionStyle(text: string, format: BoardLabelTextFormat | null,
  selection: BoardRichTextSelection, base: BoardRichTextStyleBase = {}): StyleSampleResult {
  const basis = normalizeBoardRichTextLines(text);
  const { start, end } = selection;
  if (basis.length > boardRichTextLimits.text || /\p{Cs}/u.test(basis) || !validSelection(basis, selection)) {
    return { ok: false, reason: 'invalid-selection' };
  }
  const baseColor = base.color?.replace(/^#([\da-f])([\da-f])([\da-f])$/iu, '#$1$1$2$2$3$3').toLowerCase();

  let style: BoardRichTextStyleSample | undefined;
  try {
    const label = normalizeBoardTextFormat(format, { kind: 'label', text: basis })?.label;
    const defaults = label?.defaults;
    function observe(left: number, right: number, run?: BoardRichTextRun) {
      if (left >= right || !/[^\n]/u.test(basis.slice(left, right))) return;
      const ink = run?.color ?? baseColor ?? null;
      if (ink !== null && !color.test(ink)) return 'invalid-style' as const;
      const current: BoardRichTextStyleSample = {
        family: run?.family ?? defaults?.family ?? base.family ?? null,
        color: ink,
        bold: run?.bold ?? base.bold ?? false,
        italic: run?.italic ?? base.italic ?? false,
        underline: run?.underline ?? defaults?.underline ?? false,
        strikethrough: run?.strikethrough ?? defaults?.strikethrough ?? false,
        highlight: run?.highlight ?? null,
      };
      if (style && [...visualStyles, 'highlight' as const].some(key => style?.[key] !== current[key])) return 'mixed-style' as const;
      style = current;
    }

    let cursor = start;
    for (const run of label?.runs ?? []) {
      const left = Math.max(start, run.start);
      const right = Math.min(end, run.end);
      if (left >= right) continue;
      const reason = observe(cursor, left) ?? observe(left, right, run);
      if (reason) return { ok: false, reason };
      cursor = right;
    }
    const reason = observe(cursor, end);
    if (reason) return { ok: false, reason };
  } catch { return { ok: false, reason: 'invalid-format' }; }
  return style ? { ok: true, style } : { ok: false, reason: 'invalid-selection' };
}

export function applyBoardRichTextSelectionStyle(
  text: string,
  previous: BoardLabelTextFormat | null,
  selection: BoardRichTextSelection,
  patch: BoardRichTextSelectionPatch,
) {
  return applySelection(text, previous, selection, patch, validPatch(patch));
}

export function applyBoardRichTextSelectionLink(text: string, previous: BoardLabelTextFormat | null,
  selection: BoardRichTextSelection, link: string | null) {
  return applySelection(text, previous, selection, { link }, link === null || normalizeObjectLink(link) !== undefined);
}

function applySelection(
  text: string,
  previous: BoardLabelTextFormat | null,
  { start, end }: BoardRichTextSelection,
  patch: SelectionPatch,
  valid: boolean,
): BoardRichTextSelectionResult {
  const basis = normalizeBoardRichTextLines(text);
  if (!validSelection(basis, { start, end })) return { ok: false, reason: 'invalid-selection' };
  if (!valid) return { ok: false, reason: 'invalid-style' };

  const source = { kind: 'label', text } as const;
  try {
    const label = normalizeBoardTextFormat(previous, source)?.label;
    const original = label?.runs ?? [];
    const edges = new Set([start, end]);
    for (const run of original) {
      edges.add(run.start);
      edges.add(run.end);
    }
    const boundaries = [...edges].sort((a, b) => a - b);
    const runs: BoardRichTextRun[] = [];
    let active = 0;
    for (let index = 1; index < boundaries.length; index += 1) {
      const left = boundaries[index - 1];
      const right = boundaries[index];
      while (active < original.length && original[active].end <= left) active += 1;
      const run = original[active];
      const style: TextStyle = {};
      if (run && run.start <= left) {
        const { start: _start, end: _end, ...rest } = run;
        Object.assign(style, rest);
      }
      if (left >= start && right <= end) {
        if (Object.hasOwn(patch, 'family')) {
          if (patch.family == null) delete style.family;
          else style.family = patch.family;
        }
        if (Object.hasOwn(patch, 'color')) {
          if (patch.color == null) delete style.color;
          else style.color = patch.color;
        }
        if (Object.hasOwn(patch, 'highlight')) {
          if (patch.highlight == null) delete style.highlight;
          else style.highlight = patch.highlight;
        }
        if (Object.hasOwn(patch, 'link')) {
          if (patch.link == null) delete style.link;
          else style.link = patch.link;
        }
        for (const key of booleanStyles) {
          if (!Object.hasOwn(patch, key)) continue;
          const value = patch[key];
          if (value == null) delete style[key];
          else style[key] = value;
        }
      }
      if (!Object.keys(style).length) continue;
      const last = runs.at(-1);
      if (last?.end === left && runStyles.every(key => last[key] === style[key])) last.end = right;
      else runs.push({ start: left, end: right, ...style });
    }

    if (!runs.length && !label?.defaults && !label?.list) return { ok: true, format: null };
    const format = normalizeBoardTextFormat({ version: 1, label: {
      basis,
      ...(label?.defaults && { defaults: label.defaults }),
      ...(label?.list && { list: label.list }),
      ...(runs.length > 0 && { runs }),
    } }, source);
    return { ok: true, format };
  } catch {
    return { ok: false, reason: 'invalid-format' };
  }
}
