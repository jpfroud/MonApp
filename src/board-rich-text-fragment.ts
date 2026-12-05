import { boardRichTextLimits, normalizeEditableLabelFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { repairBoardRichTextList } from './board-rich-text-draft.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import type { BoardRichTextSelection } from './board-rich-text-selection.ts';

export type BoardRichTextFragment = { version: 1; text: string; format: BoardLabelTextFormat };
export const boardRichTextFragmentByteLimit = 2 * boardRichTextLimits.encodedBytes + 64;

type Capabilities = { lists?: boolean; links?: boolean };
type Failure = { ok: false };
type Capture = { ok: true; text: string; fragment: BoardRichTextFragment | null } | Failure;
type Paste = { ok: true; value: string; format: BoardLabelTextFormat | null; selection: BoardRichTextSelection } | Failure;

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const failure = { ok: false } as const;
const fullCapabilities = { lists: true, links: true };
const runStyles = ['family', 'bold', 'italic', 'underline', 'strikethrough', 'color', 'link'] as const;

function validSelection(text: string, { start, end }: BoardRichTextSelection) {
  if ([start, end].some(offset => !Number.isSafeInteger(offset)) || start < 0 || start > end || end > text.length) return false;
  const segments = graphemes.segment(text);
  return [start, end].every(offset => offset === text.length || segments.containing(offset)?.index === offset);
}

function lineEnd(text: string, start: number) {
  const newline = text.indexOf('\n', start);
  return newline < 0 ? text.length : newline;
}

function appendRun(runs: BoardRichTextRun[], run: BoardRichTextRun) {
  const previous = runs.at(-1);
  if (previous?.end === run.start && runStyles.every(key => previous[key] === run[key])) previous.end = run.end;
  else runs.push(run);
}

function captureRuns(format: BoardLabelTextFormat, { start, end }: BoardRichTextSelection) {
  const { defaults, runs } = format.label;
  const selected: BoardRichTextRun[] = [];
  let cursor = start;
  for (const run of runs ?? []) {
    const left = Math.max(start, run.start);
    const right = Math.min(end, run.end);
    if (left >= right) continue;
    if (defaults && cursor < left) appendRun(selected, { ...defaults, start: cursor - start, end: left - start });
    appendRun(selected, { ...defaults, ...run, start: left - start, end: right - start });
    cursor = right;
  }
  if (defaults && cursor < end) appendRun(selected, { ...defaults, start: cursor - start, end: end - start });
  return selected;
}

function captureList(basis: string, text: string, list: readonly BoardRichTextListLine[], { start, end }: BoardRichTextSelection) {
  const selected: BoardRichTextListLine[] = [];
  let rootDepth = 1;
  let previous: BoardRichTextListLine | undefined;
  for (const line of list) {
    if (line.start < start || line.start >= end || lineEnd(basis, line.start) > end) continue;
    const adjacent = previous !== undefined && lineEnd(basis, previous.start) + 1 === line.start;
    if (line.continuation && !adjacent) continue;
    if (!adjacent) rootDepth = line.depth;
    else rootDepth = Math.min(rootDepth, line.depth);
    selected.push({ ...line, start: line.start - start, depth: (line.depth - rootDepth + 1) as BoardRichTextListLine['depth'] });
    previous = line;
  }
  return repairBoardRichTextList(text, selected);
}

export function createBoardRichTextFragment(value: string, current: BoardLabelTextFormat | null, selection: BoardRichTextSelection): Capture {
  const basis = normalizeBoardRichTextLines(value);
  const { start, end } = selection;
  if (basis.length > boardRichTextLimits.text || !validSelection(basis, selection) || start === end) return failure;
  try {
    const format = normalizeEditableLabelFormat(current, basis, fullCapabilities);
    const text = basis.slice(start, end);
    if (!format) return { ok: true, text, fragment: null };
    const runs = captureRuns(format, selection);
    const list = captureList(basis, text, format.label.list ?? [], selection);
    if (!runs.length && !list.length) return { ok: true, text, fragment: null };
    const clipped = normalizeEditableLabelFormat({ version: 1, label: { basis: text,
      ...(runs.length && { runs }), ...(list.length && { list }) } }, text, fullCapabilities);
    return { ok: true, text, fragment: clipped && { version: 1, text, format: clipped } };
  } catch { return failure; }
}

function readFragment(input: unknown, capabilities: Capabilities): BoardRichTextFragment | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).length !== 3
    || !['version', 'text', 'format'].every(key => Object.hasOwn(input, key))) return;
  const { version, text, format: raw } = input as Record<string, unknown>;
  if (version !== 1 || typeof text !== 'string' || !text.length || text.length > boardRichTextLimits.text || text.includes('\r')) return;
  const format = normalizeEditableLabelFormat(raw, text, capabilities);
  if (format && !format.label.list?.some(({ start }) => start === text.length)) return { version, text, format };
}

function replaceList(value: string, previous: readonly BoardRichTextListLine[], fragment: BoardRichTextFragment,
  { start, end }: BoardRichTextSelection) {
  const pasted = fragment.format.label.list ?? [];
  const insertionEnd = start + fragment.text.length;
  if (pasted.some(line => (line.start === 0 && start > 0 && value[start - 1] !== '\n')
      || (lineEnd(fragment.text, line.start) === fragment.text.length && insertionEnd < value.length && value[insertionEnd] !== '\n'))) return;
  const mapped = previous.flatMap(line => {
    if (line.start < start || (!pasted.length && line.start === start)) return [line];
    return line.start >= end ? [{ ...line, start: line.start + insertionEnd - end }] : [];
  });
  if (!pasted.length) return repairBoardRichTextList(value, mapped);
  // A rich list paste must leave neighboring list entries valid without rewriting them.
  return [...mapped, ...pasted.map(line => ({ ...line, start: line.start + start }))].sort((a, b) => a.start - b.start);
}

export function pasteBoardRichTextFragment(text: string, current: BoardLabelTextFormat | null, selection: BoardRichTextSelection,
  input: unknown, supported: Capabilities = fullCapabilities): Paste {
  const basis = normalizeBoardRichTextLines(text);
  const { start, end } = selection;
  if (basis.length > boardRichTextLimits.text || !validSelection(basis, selection)) return failure;
  try {
    const fragment = readFragment(input, supported);
    if (!fragment) return failure;
    const previous = normalizeEditableLabelFormat(current, basis, supported)?.label;
    const value = basis.slice(0, start) + fragment.text + basis.slice(end);
    const caret = start + fragment.text.length;
    if (value.length > boardRichTextLimits.text || !validSelection(value, { start, end: caret })) return failure;
    const list = replaceList(value, previous?.list ?? [], fragment, selection);
    if (!list) return failure;

    const runs: BoardRichTextRun[] = [];
    for (const run of previous?.runs ?? []) {
      if (run.start < start) appendRun(runs, { ...run, end: Math.min(run.end, start) });
    }
    for (const run of captureRuns(fragment.format, { start: 0, end: fragment.text.length })) {
      appendRun(runs, { ...run, start: run.start + start, end: run.end + start });
    }
    for (const run of previous?.runs ?? []) {
      if (run.end > end) appendRun(runs, { ...run, start: Math.max(run.start, end) + caret - end, end: run.end + caret - end });
    }
    const defaults = previous?.defaults;
    const format = normalizeEditableLabelFormat({ version: 1, label: { basis: value,
      ...(defaults && { defaults }), ...(runs.length && { runs }), ...(list.length && { list }) } }, value, supported);
    return { ok: true, value, format, selection: { start: caret, end: caret } };
  } catch { return failure; }
}
