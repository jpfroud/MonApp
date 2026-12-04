import { boardRichTextFamilies, normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';

type TextStyle = Omit<BoardRichTextRun, 'start' | 'end'>;
type SelectionStyle = Pick<TextStyle, 'family' | 'bold' | 'italic' | 'underline' | 'strikethrough'>;

export type BoardRichTextSelection = { start: number; end: number };

export type BoardRichTextSelectionPatch = { [Key in keyof SelectionStyle]?: SelectionStyle[Key] | null };
type SelectionPatch = BoardRichTextSelectionPatch & { link?: string | null };
export type BoardRichTextSelectionResult = { ok: true; format: BoardLabelTextFormat | null }
  | { ok: false; reason: 'invalid-selection' | 'invalid-style' | 'invalid-format' };

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const booleanStyles = ['bold', 'italic', 'underline', 'strikethrough'] as const;
const runStyles = ['family', ...booleanStyles, 'color', 'link'] as const;
const editableStyles = new Set<string>(['family', ...booleanStyles]);

function validPatch(patch: BoardRichTextSelectionPatch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false;
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every(key => editableStyles.has(key)) && keys.every(key => {
    const value = patch[key as keyof SelectionStyle];
    if (value === null) return true;
    return key === 'family' ? boardRichTextFamilies.some(family => family === value) : typeof value === 'boolean';
  });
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
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > basis.length) {
    return { ok: false, reason: 'invalid-selection' };
  }
  const segments = graphemes.segment(basis);
  if (segments.containing(start)?.index !== start || (end < basis.length && segments.containing(end)?.index !== end)) {
    return { ok: false, reason: 'invalid-selection' };
  }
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
