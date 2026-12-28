import { boardRichTextLimits, normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { rebaseBoardRichTextDraft, repairBoardRichTextList } from './board-rich-text-draft.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { parseBoardRichTextMarkdownLine } from './board-rich-text-markdown.ts';

type Line = BoardRichTextListLine;
type Selection = { start: number; end: number };
type ListResult = { ok: true; value: string; format: BoardLabelTextFormat | null; selection: Selection }
  /** La liste est pleine : la ligne suivante est écrite, hors d’elle. */
  | { ok: true; full: true; value: string; format: BoardLabelTextFormat | null; selection: Selection }
  | { ok: false; reason: 'invalid' | 'depth' };

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const invalidList = { ok: false, reason: 'invalid' } as const;
const depthLimit = { ok: false, reason: 'depth' } as const;
const marker = /^((?: {2}|\t)*)([-*]|[1-9]\d{0,8}\.)[ \t]+(.*)$/u;

const caret = (offset: number) => ({ start: offset, end: offset });
const lineAt = (text: string, offset: number) => offset > 0 ? text.lastIndexOf('\n', offset - 1) + 1 : 0;

function lineEnd(text: string, start: number) {
  const end = text.indexOf('\n', start);
  return end < 0 ? text.length : end;
}

function validSelection(text: string, selection: Selection) {
  const { start, end } = selection;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || end > text.length) return false;
  const segments = graphemes.segment(text);
  return [start, end].every(offset => offset === text.length || segments.containing(offset)?.index === offset);
}

function selectionLines(text: string, { start, end }: Selection) {
  const starts = [lineAt(text, start)];
  for (let at = text.indexOf('\n', start); at >= 0 && at + 1 < end; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return starts;
}

function writeList(value: string, source: BoardLabelTextFormat | null, list: Line[], selection: Selection,
  runs = source?.label.runs): ListResult {
  const defaults = source?.label.defaults;
  if (!defaults && !runs?.length && !list.length) return { ok: true, value, format: null, selection };
  try {
    const format = normalizeBoardTextFormat({ version: 1, label: {
      basis: value, ...(defaults && { defaults }), ...(runs?.length && { runs }), ...(list.length && { list }),
    } }, { kind: 'label', text: value });
    return { ok: true, value, format, selection };
  } catch { return invalidList; }
}

function replaceSelection(value: string, source: BoardLabelTextFormat | null, selection: Selection, inserted: string) {
  const next = value.slice(0, selection.start) + inserted + value.slice(selection.end);
  const nextSelection = caret(selection.start + inserted.length);
  const rebased = rebaseBoardRichTextDraft(value, next, source, { before: selection, caret: nextSelection.start });
  return rebased.ok ? { value: next, format: rebased.format, selection: nextSelection } : undefined;
}

export function toggleBoardRichTextList(text: string, format: BoardLabelTextFormat | null, selection: Selection, kind: Line['kind']): ListResult {
  const value = normalizeBoardRichTextLines(text);
  if (!validSelection(value, selection) || (format && format.label.basis !== value)) return invalidList;
  const starts = selectionLines(value, selection);
  const lines = new Map((format?.label.list ?? []).map(line => [line.start, line]));
  const remove = starts.every(start => lines.get(start)?.kind === kind);
  for (const start of starts) {
    const previous = lines.get(start);
    if (remove) lines.delete(start);
    else if (previous?.kind !== kind) lines.set(start, { start, kind, depth: previous?.depth ?? 1 });
  }
  return writeList(value, format, repairBoardRichTextList(value, [...lines.values()]), selection);
}

function indentList(value: string, format: BoardLabelTextFormat | null, selection: Selection, outdent: boolean): ListResult | undefined {
  const lines = format?.label.list ?? [];
  const starts = new Set(selectionLines(value, selection));
  const selected = new Set<number>();
  let owner = 0;
  for (const [index, line] of lines.entries()) {
    if (!line.continuation) owner = index;
    if (starts.has(line.start)) selected.add(owner);
  }
  if (!selected.size) return undefined;
  const moved = new Set<number>();
  for (const index of selected) {
    if (moved.has(index)) continue;
    const line = lines[index];
    const previous = lines[index - 1];
    // At the outer level, Shift+Tab leaves the editor by its ordinary focus order.
    if (outdent && line.depth === 1) return undefined;
    if (!outdent && line.depth === boardRichTextLimits.listDepth) return depthLimit;
    if (!outdent && (!previous || lineEnd(value, previous.start) + 1 !== line.start || previous.depth < line.depth)) return undefined;
    for (let cursor = index; cursor < lines.length; cursor += 1) {
      const item = lines[cursor];
      if (cursor > index && (lineEnd(value, lines[cursor - 1].start) + 1 !== item.start
        || item.depth < line.depth || (item.depth === line.depth && !item.continuation))) break;
      if (!outdent && item.depth === boardRichTextLimits.listDepth) return depthLimit;
      moved.add(cursor);
    }
  }
  const depthChange = outdent ? -1 : 1;
  const adjusted = lines.map((line, index) => moved.has(index) ? { ...line, depth: (line.depth + depthChange) as Line['depth'] } : line);
  return writeList(value, format, adjusted, selection);
}

/** La sélection touche une ligne de liste, même là où Tab ne peut pas en changer le niveau. */
export function touchesBoardRichTextList(text: string, format: BoardLabelTextFormat | null, selection: Selection) {
  const starts = selectionLines(normalizeBoardRichTextLines(text), selection);
  return format?.label.list?.some(line => starts.includes(line.start)) ?? false;
}

export function changeBoardRichTextListWithKey(text: string, format: BoardLabelTextFormat | null, selection: Selection,
  key: 'Enter' | 'Tab' | ' ' | 'Backspace', shift = false): ListResult | undefined {
  const value = normalizeBoardRichTextLines(text);
  if (!validSelection(value, selection) || (format && format.label.basis !== value)) return undefined;
  if (key === 'Tab') return indentList(value, format, selection, shift);
  const start = lineAt(value, selection.start);
  const list = format?.label.list ?? [];
  const line = list.find(entry => entry.start === start);

  if (key === ' ') {
    if (line || selection.start !== selection.end) return undefined;
    const prefix = value.slice(start, selection.start);
    const kind = prefix === '1.' ? 'ordered' : prefix === '-' || prefix === '*' ? 'bullet' : undefined;
    if (!kind) return undefined;
    const changed = replaceSelection(value, format, { start, end: selection.end }, '');
    if (!changed) return invalidList;
    const updated: Line = { start, kind, depth: 1 };
    return writeList(changed.value, changed.format,
      repairBoardRichTextList(changed.value, [...(changed.format?.label.list ?? []), updated]), changed.selection);
  }

  if (!line) return undefined;
  if (key === 'Backspace') {
    // Au début de la ligne, seule la puce s’en va : le texte reste où il est.
    if (selection.start !== start || selection.end !== start) return undefined;
    return writeList(value, format, repairBoardRichTextList(value, list.filter(entry => entry !== line)), selection);
  }
  if (!shift && selection.start === selection.end && value.slice(start, lineEnd(value, start)).trim() === '') {
    return writeList(value, format, repairBoardRichTextList(value, list.filter(entry => entry !== line)), selection);
  }
  const changed = replaceSelection(value, format, selection, '\n');
  if (!changed) return invalidList;
  if ((changed.format?.label.list?.length ?? 0) >= boardRichTextLimits.list) return { ...changed, ok: true, full: true };
  const updated: Line = { start: changed.selection.start, kind: line.kind, depth: line.depth, ...(shift && { continuation: true }) };
  return writeList(changed.value, changed.format,
    repairBoardRichTextList(changed.value, [...(changed.format?.label.list ?? []), updated]), changed.selection);
}

/**
 * Niveau de chaque ligne de liste collée, 0 pour les autres. Seul compte le retrait par rapport aux lignes d’avant : une liste
 * entièrement décalée, ou décalée de quatre espaces par niveau, garde les siens.
 */
function listDepths(lines: readonly string[]) {
  const levels: number[] = [];
  return lines.map(line => {
    const [, indentation] = marker.exec(line) ?? [];
    if (indentation === undefined) { levels.length = 0; return 0; }
    const room = indentation.replace(/\t/gu, '  ').length;
    while (levels.length && levels.at(-1)! > room) levels.pop();
    if (levels.at(-1) !== room) levels.push(room);
    return levels.length;
  });
}

/** Les numéros collés sont ceux que la liste montrerait, ou tous 1 comme l’écrit Markdown. « 12. mars » reste une date. */
function numberedLikeList(lines: readonly string[], depths: readonly number[]) {
  const counts: number[] = [];
  let ones = true;
  let counted = true;
  for (const [index, line] of lines.entries()) {
    const [, , symbol] = marker.exec(line) ?? [];
    if (!symbol) { counts.length = 0; continue; }
    const depth = depths[index] - 1;
    counts.length = Math.min(counts.length, depth + 1);
    if (!symbol.endsWith('.')) { counts[depth] = 0; continue; }
    counts[depth] = (counts[depth] ?? 0) + 1;
    ones &&= symbol === '1.';
    counted &&= Number.parseInt(symbol, 10) === counts[depth];
  }
  return ones || counted;
}

export function pasteBoardRichTextList(text: string, format: BoardLabelTextFormat | null, selection: Selection,
  clipboardText: string, { lists = true, links = false } = {}): ListResult | undefined {
  const value = normalizeBoardRichTextLines(text);
  if (clipboardText.length > 2 * boardRichTextLimits.text || !validSelection(value, selection)
    || (format && format.label.basis !== value)) return undefined;
  const fullLines = lineAt(value, selection.end) === selection.end && selection.start < selection.end;
  const standalone = lineAt(value, selection.start) === selection.start && (fullLines || lineEnd(value, selection.end) === selection.end);

  const contents: string[] = [];
  const list: Line[] = [];
  const runs: BoardRichTextRun[] = [];
  let offset = selection.start;
  let previousDepth = 0;
  const lines = normalizeBoardRichTextLines(clipboardText).split('\n');
  const depths = listDepths(lines);
  const numbered = numberedLikeList(lines, depths);
  for (const [index, line] of lines.entries()) {
    const found = lists && standalone ? marker.exec(line) : null;
    // Sous un numéro resté dans le texte, une puce en retrait n’a plus de liste où entrer : elle reste du texte aussi.
    const match = found && (numbered || !found[2].endsWith('.') && (depths[index] === 1 || previousDepth)) ? found : null;
    if (match) {
      const [, , symbol] = match;
      const depth = Math.min(depths[index], previousDepth + 1);
      if (depth > boardRichTextLimits.listDepth) return depthLimit;
      if (list.length >= boardRichTextLimits.list) return invalidList;
      list.push({ start: offset, kind: symbol.endsWith('.') ? 'ordered' : 'bullet', depth: depth as Line['depth'] });
      previousDepth = depth;
    } else {
      previousDepth = 0;
    }
    const parsed = parseBoardRichTextMarkdownLine(match?.[3] ?? line, { links });
    if (runs.length + parsed.runs.length > boardRichTextLimits.runs) return invalidList;
    for (const run of parsed.runs) runs.push({ ...run, start: run.start + offset, end: run.end + offset });
    contents.push(parsed.value);
    offset += parsed.value.length + 1;
  }
  if (!list.length && !runs.length) return undefined;
  const pasted = contents.join('\n');
  const changed = replaceSelection(value, format, selection, standalone && fullLines && !pasted.endsWith('\n') ? pasted + '\n' : pasted);
  if (!changed) return invalidList;
  const mappedLines = changed.format?.label.list ?? [];
  const listWithPaste = list.length ? mappedLines.filter(line => line.start < selection.start || line.start >= changed.selection.start) : mappedLines;
  if (runs.length) {
    for (const run of changed.format?.label.runs ?? []) {
      if (run.start < selection.start) runs.push({ ...run, end: Math.min(run.end, selection.start) });
      if (run.end > changed.selection.start) runs.push({ ...run, start: Math.max(run.start, changed.selection.start) });
    }
    runs.sort((left, right) => left.start - right.start);
  }
  return writeList(changed.value, changed.format, repairBoardRichTextList(changed.value, [...listWithPaste, ...list]), changed.selection,
    runs.length ? runs : undefined);
}
