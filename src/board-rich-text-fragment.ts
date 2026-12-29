import { boardRichTextLimits, normalizeEditableLabelFormat, projectEditableLabelFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { repairBoardRichTextList } from './board-rich-text-draft.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import type { BoardRichTextSelection } from './board-rich-text-selection.ts';

export type BoardRichTextFragment = { version: 1; text: string; format: BoardLabelTextFormat };
export const boardRichTextFragmentByteLimit = 2 * boardRichTextLimits.encodedBytes + 64;

type Capabilities = { lists?: boolean; links?: boolean; highlights?: boolean };
type Failure = { ok: false };
type Capture = { ok: true; text: string; fragment: BoardRichTextFragment | null } | Failure;
type Paste = { ok: true; value: string; format: BoardLabelTextFormat | null; selection: BoardRichTextSelection } | Failure;

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const failure = { ok: false } as const;
const fullCapabilities = { lists: true, links: true, highlights: true };
const runStyles = ['family', 'bold', 'italic', 'underline', 'strikethrough', 'color', 'link', 'highlight'] as const;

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

function captureRuns(runs: readonly BoardRichTextRun[], { start, end }: BoardRichTextSelection) {
  return runs.flatMap(run => {
    const left = Math.max(start, run.start);
    const right = Math.min(end, run.end);
    return left < right ? [{ ...run, start: left - start, end: right - start }] : [];
  });
}

function materializeFragmentRuns({ text, format }: BoardRichTextFragment) {
  const { defaults, runs = [] } = format.label;
  if (!defaults) return runs;
  const selected: BoardRichTextRun[] = [];
  let cursor = 0;
  for (const run of runs) {
    if (cursor < run.start) appendRun(selected, { ...defaults, start: cursor, end: run.start });
    appendRun(selected, { ...defaults, ...run });
    cursor = run.end;
  }
  if (cursor < text.length) appendRun(selected, { ...defaults, start: cursor, end: text.length });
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
    const { defaults } = format.label;
    const runs = captureRuns(format.label.runs ?? [], selection);
    const list = captureList(basis, text, format.label.list ?? [], selection);
    if (!defaults && !runs.length && !list.length) return { ok: true, text, fragment: null };
    const clipped = normalizeEditableLabelFormat({ version: 1, label: { basis: text,
      ...(defaults && { defaults }), ...(runs.length && { runs }), ...(list.length && { list }) } }, text, fullCapabilities);
    return { ok: true, text, fragment: clipped && { version: 1, text, format: clipped } };
  } catch { return failure; }
}

function readFragment(input: unknown, capabilities: Capabilities): BoardRichTextFragment | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).length !== 3
    || !['version', 'text', 'format'].every(key => Object.hasOwn(input, key))) return;
  const { version, text, format: raw } = input as Record<string, unknown>;
  if (version !== 1 || typeof text !== 'string' || !text.length || text.length > boardRichTextLimits.text || text.includes('\r')) return;
  // Un surlignage que l’arrivée ne sait pas garder s’efface ; le reste du passage se colle.
  const format = projectEditableLabelFormat(normalizeEditableLabelFormat(raw, text, { ...capabilities, highlights: true }), capabilities);
  if (format && !format.label.list?.some(({ start }) => start === text.length)) return { version, text, format };
}

function replaceList(basis: string, value: string, previous: readonly BoardRichTextListLine[], fragment: BoardRichTextFragment,
  { start, end }: BoardRichTextSelection) {
  const pasted = fragment.format.label.list ?? [];
  const insertionEnd = start + fragment.text.length;
  if (pasted.some(line => (line.start === 0 && start > 0 && value[start - 1] !== '\n')
      || (lineEnd(fragment.text, line.start) === fragment.text.length && insertionEnd < value.length && value[insertionEnd] !== '\n'))) return;
  // Coller au début d’un élément garde sa puce devant ; seul un passage de lignes entières le repousse.
  const retainsEditedItem = !pasted.length && end <= lineEnd(basis, start) && (start < end || !fragment.text.endsWith('\n'));
  // Une liste collée dans un élément encore vide prend sa place.
  const replacesItem = pasted.some(line => line.start === 0) && start === end && lineEnd(basis, start) === start;
  const anchors = previous.map(line => {
    if (replacesItem && line.start === start) return undefined;
    if (line.start < start || (retainsEditedItem && line.start === start)) return line.start;
    return line.start >= end ? line.start + insertionEnd - end : undefined;
  });
  const mapped: BoardRichTextListLine[] = [];
  for (const [index, line] of previous.entries()) {
    const anchor = anchors[index];
    if (anchor === undefined) continue;
    const predecessor = anchors[index - 1];
    if (line.continuation && (predecessor === undefined || lineEnd(value, predecessor) + 1 !== anchor)) return;
    mapped.push({ ...line, start: anchor });
  }
  // A rich list paste must leave neighboring list entries valid without rewriting them.
  return [...mapped, ...pasted.map(line => ({ ...line, start: line.start + start }))].sort((a, b) => a.start - b.start);
}

export function pasteBoardRichTextFragment(text: string, current: BoardLabelTextFormat | null, selection: BoardRichTextSelection,
  input: unknown, supported: Capabilities = fullCapabilities): Paste {
  const basis = normalizeBoardRichTextLines(text);
  const { start, end } = selection;
  if (basis.length > boardRichTextLimits.text || !validSelection(basis, selection)) return failure;
  try {
    let fragment = readFragment(input, supported);
    if (!fragment) return failure;
    // Le texte garde son surlignage même là où l’on ne peut pas en ajouter, chez un visiteur par exemple.
    const kept = { ...supported, highlights: true };
    const previous = normalizeEditableLabelFormat(current, basis, kept)?.label;
    const value = basis.slice(0, start) + fragment.text + basis.slice(end);
    const caret = start + fragment.text.length;
    if (value.length > boardRichTextLimits.text || !validSelection(value, { start, end: caret })) return failure;
    let list = replaceList(basis, value, previous?.list ?? [], fragment, selection);
    if (!list && fragment.format.label.list) {
      // Au milieu d’une phrase, une puce n’a pas sa place : les mots se collent sans elle, avec le reste de leur mise en forme.
      const { list: _bullets, ...label } = fragment.format.label;
      fragment = { ...fragment, format: { version: 1, label } };
      list = replaceList(basis, value, previous?.list ?? [], fragment, selection);
    }
    if (!list) return failure;

    const runs: BoardRichTextRun[] = [];
    for (const run of previous?.runs ?? []) {
      if (run.start < start) appendRun(runs, { ...run, end: Math.min(run.end, start) });
    }
    const replacesWholeLabel = start === 0 && end === basis.length;
    const inserted = replacesWholeLabel ? fragment.format.label.runs ?? [] : materializeFragmentRuns(fragment);
    for (const run of inserted) {
      appendRun(runs, { ...run, start: run.start + start, end: run.end + start });
    }
    for (const run of previous?.runs ?? []) {
      if (run.end > end) appendRun(runs, { ...run, start: Math.max(run.start, end) + caret - end, end: run.end + caret - end });
    }
    const defaults = replacesWholeLabel && fragment.format.label.defaults
      ? { ...previous?.defaults, ...fragment.format.label.defaults } : previous?.defaults;
    const format = normalizeEditableLabelFormat({ version: 1, label: { basis: value,
      ...(defaults && { defaults }), ...(runs.length && { runs }), ...(list.length && { list }) } }, value, kept);
    return { ok: true, value, format, selection: { start: caret, end: caret } };
  } catch { return failure; }
}
