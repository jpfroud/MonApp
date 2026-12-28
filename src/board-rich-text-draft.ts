import { boardRichTextLimits, normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';

type DraftRebase = { ok: true; format: BoardLabelTextFormat | null } | { ok: false };
export type DraftEditHint = { before: { start: number; end: number }; caret: number };

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

export function repairBoardRichTextList(text: string, lines: readonly BoardRichTextListLine[]) {
  const result: BoardRichTextListLine[] = [];
  for (const [start, line] of [...new Map(lines.map(line => [line.start, line])).entries()].sort(([a], [b]) => a - b)) {
    if (start > text.length || (start > 0 && text[start - 1] !== '\n')) continue;
    const previous = result.at(-1);
    const adjacent = previous && text.indexOf('\n', previous.start) + 1 === start ? previous : undefined;
    const depth = adjacent ? Math.min(line.depth, adjacent.depth + 1) as BoardRichTextListLine['depth'] : 1;
    const continuation = line.continuation && adjacent?.depth === depth && adjacent.kind === line.kind;
    result.push({ start, depth, kind: line.kind, ...(continuation && { continuation }) });
  }
  return result;
}

/** Plage remplacée entre deux textes ; la place du curseur lève le doute entre deux mots identiques. */
export function changedDraftRange(previous: string, next: string, hint?: DraftEditHint) {
  if (hint) {
    const newEnd = hint.caret;
    const oldEnd = newEnd - (next.length - previous.length);
    const start = Math.min(hint.before.start, newEnd);
    const aligned = (text: string, from: number, to: number) => {
      const segments = graphemes.segment(text);
      const boundary = (index: number) => index === text.length || segments.containing(index)?.index === index;
      return boundary(from) && boundary(to);
    };
    if (Number.isSafeInteger(hint.before.start) && Number.isSafeInteger(hint.before.end) && Number.isSafeInteger(newEnd)
      && start >= 0 && start <= hint.before.start && hint.before.start <= hint.before.end && hint.before.end <= oldEnd
      && newEnd >= start && newEnd <= next.length && oldEnd <= previous.length
      && previous.slice(0, start) === next.slice(0, start) && previous.slice(oldEnd) === next.slice(newEnd)
      && aligned(previous, start, oldEnd) && aligned(next, start, newEnd)) {
      return { start, oldEnd, newEnd };
    }
  }
  const before = [...graphemes.segment(previous)];
  const after = [...graphemes.segment(next)];
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix].segment === after[prefix].segment) prefix += 1;

  let previousSuffix = before.length;
  let nextSuffix = after.length;
  while (previousSuffix > prefix && nextSuffix > prefix
    && before[previousSuffix - 1].segment === after[nextSuffix - 1].segment) {
    previousSuffix -= 1;
    nextSuffix -= 1;
  }
  return {
    start: before[prefix]?.index ?? previous.length,
    oldEnd: before[previousSuffix]?.index ?? previous.length,
    newEnd: after[nextSuffix]?.index ?? next.length,
  };
}

export function rebaseBoardRichTextDraft(previousText: string, nextText: string, format: BoardLabelTextFormat | null,
  hint?: DraftEditHint): DraftRebase {
  const previous = normalizeBoardRichTextLines(previousText);
  const basis = normalizeBoardRichTextLines(nextText);
  if (/\p{Cs}/u.test(basis) || basis.length > boardRichTextLimits.text || (format && format.label.basis !== previous)) return { ok: false };
  if (!format || basis === previous) return { ok: true, format };

  const { start, oldEnd, newEnd } = changedDraftRange(previous, basis, hint);
  const shift = newEnd - oldEnd;
  const { defaults, runs, list } = format.label;
  const rebased: BoardRichTextRun[] = [];
  for (const run of runs ?? []) {
    if (run.start < start) rebased.push({ ...run, end: Math.min(run.end, start) });
    if (run.end > oldEnd) rebased.push({ ...run, start: Math.max(run.start, oldEnd) + shift, end: run.end + shift });
  }
  const replaced = runs?.find(run => run.start <= start && oldEnd <= run.end && run.start < oldEnd);
  if (newEnd > start && replaced) {
    const { start: _start, end: _end, link, ...style } = replaced;
    const insideLink = link && replaced.start < start && oldEnd < replaced.end;
    if (Object.keys(style).length || insideLink) rebased.push({ ...style, start, end: newEnd, ...(insideLink && { link }) });
  }
  rebased.sort((a, b) => a.start - b.start);

  const mappedLines = list?.flatMap(line => {
    if (line.start <= start) return [line];
    return line.start >= oldEnd ? [{ ...line, start: line.start + shift }] : [];
  });
  const lines = mappedLines && repairBoardRichTextList(basis, mappedLines);
  if (!defaults && !rebased.length && !lines?.length) return { ok: true, format: null };
  try {
    return { ok: true, format: normalizeBoardTextFormat({ version: 1, label: {
      basis, ...(defaults && { defaults }), ...(rebased.length > 0 && { runs: rebased }), ...(lines?.length && { list: lines }),
    } }, { kind: 'label', text: basis }) };
  } catch {
    return { ok: false };
  }
}
