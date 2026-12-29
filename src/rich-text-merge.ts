import { normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { changedDraftRange, rebaseBoardRichTextDraft, repairBoardRichTextList } from './board-rich-text-draft.ts';
import { mergeTextEdits } from './text-edit-merge.ts';

export type RichTextState = { text: string | null; format: BoardLabelTextFormat | null };
type Style = Omit<BoardRichTextRun, 'start' | 'end'>;
type Label = BoardLabelTextFormat['label'];

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Pour chaque réglage : le mien si je l’ai changé depuis le départ, sinon celui déjà enregistré. */
function mergeFields<T extends object>(base: T, mine: T, theirs: T): T {
  const merged = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)]) as Set<keyof T & string>) {
    if (mine[key] === base[key]) continue;
    if (mine[key] === undefined) delete merged[key];
    else merged[key] = mine[key];
  }
  return merged;
}

/** Style des mots à une place. Les places se demandent dans l’ordre du texte. */
function styleReader(label: Label | undefined) {
  const runs = label?.runs ?? [];
  let next = 0;
  return (index: number): Style => {
    while (next < runs.length && runs[next].end <= index) next++;
    if (!runs[next] || runs[next].start > index) return {};
    const { start: _start, end: _end, ...style } = runs[next];
    return style;
  };
}

/** L’un a récrit ou retiré des mots que l’autre venait de mettre en forme : ce style, ou ce lien, n’a plus où se poser. */
function losesStyle(own: string, text: string, untouched: Label | undefined, mine: Label | undefined) {
  let { start, oldEnd } = changedDraftRange(own, text);
  if (start === oldEnd) return false;
  while (start > 0 && !/\s/u.test(own[start - 1])) start--;
  while (oldEnd < own.length && !/\s/u.test(own[oldEnd])) oldEnd++;
  const [before, after] = [styleReader(untouched), styleReader(mine)];
  for (let index = start; index < oldEnd; index++) if (!sameStyle(before(index), after(index))) return true;
  return false;
}

const sameStyle = (left: Style, right: Style) => Object.keys({ ...left, ...right }).every(key => left[key as keyof Style] === right[key as keyof Style]);

function mergeRuns(text: string, base: Label | undefined, mine: Label | undefined, theirs: Label | undefined) {
  const [before, own, other] = [styleReader(base), styleReader(mine), styleReader(theirs)];
  const runs: BoardRichTextRun[] = [];
  let last: Style = {};
  for (const { index, segment } of graphemes.segment(text)) {
    const style = mergeFields(before(index), own(index), other(index));
    const end = index + segment.length;
    if (Object.keys(style).length) {
      if (runs.at(-1)?.end === index && sameStyle(last, style)) runs.at(-1)!.end = end;
      else runs.push({ start: index, end, ...style });
    }
    last = style;
  }
  return runs;
}

function mergeList(base: Label | undefined, mine: Label | undefined, theirs: Label | undefined) {
  const at = (label: Label | undefined) => new Map((label?.list ?? []).map(line => [line.start, line]));
  const [before, own, other] = [at(base), at(mine), at(theirs)];
  const same = (left?: BoardRichTextListLine, right?: BoardRichTextListLine) =>
    left?.kind === right?.kind && left?.depth === right?.depth && left?.continuation === right?.continuation;
  const lines: BoardRichTextListLine[] = [];
  for (const start of new Set([...own.keys(), ...other.keys()])) {
    const line = same(own.get(start), before.get(start)) ? other.get(start) : own.get(start);
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * Réunit deux modifications d’un texte mis en forme : `theirs`, déjà enregistrée, garde ses mots et ses styles,
 * et `mine` y ajoute les siens. Rend `null` dès qu’un mot de l’un pourrait disparaître, que le résultat serait refusé,
 * ou qu’il ne resterait rien de `mine`.
 */
export function mergeRichTextEdits(base: RichTextState, mine: RichTextState, theirs: RichTextState): RichTextState | null {
  const [from, own, saved] = [base, mine, theirs].map(({ text }) => normalizeBoardRichTextLines(text ?? ''));
  const text = mergeTextEdits(from, own, saved);
  if (text === null) return null;
  // Ce que serait mon texte si je n’avais touché qu’aux mots : tout écart avec lui est un style que j’ai choisi.
  const untouched = rebaseBoardRichTextDraft(from, own, base.format);
  const resaved = rebaseBoardRichTextDraft(from, saved, base.format);
  if (!untouched.ok || !resaved.ok || losesStyle(own, text, untouched.format?.label, mine.format?.label)
    || losesStyle(saved, text, resaved.format?.label, theirs.format?.label)) return null;
  const [before, after, other] = [rebaseBoardRichTextDraft(own, text, untouched.format), rebaseBoardRichTextDraft(own, text, mine.format),
    rebaseBoardRichTextDraft(saved, text, theirs.format)];
  if (!before.ok || !after.ok || !other.ok) return null;
  const labels = [before.format?.label, after.format?.label, other.format?.label] as const;
  const defaults = mergeFields(base.format?.label.defaults ?? {}, mine.format?.label.defaults ?? {}, theirs.format?.label.defaults ?? {});
  const runs = mergeRuns(text, ...labels);
  const list = repairBoardRichTextList(text, mergeList(...labels));
  const hasDefaults = Object.keys(defaults).length > 0;
  try {
    const format = !hasDefaults && !runs.length && !list.length ? null : normalizeBoardTextFormat({ version: 1, label: {
      basis: text, ...(hasDefaults && { defaults }), ...(runs.length > 0 && { runs }), ...(list.length > 0 && { list }),
    } }, { kind: 'label', text });
    const same = (left: BoardLabelTextFormat | null, right: BoardLabelTextFormat | null) => JSON.stringify(left) === JSON.stringify(right);
    // Mes mots y sont déjà, ou je n’ai rien changé : sans style choisi ici, il n’y a pas de conflit, et celui de l’autre reste.
    const kept = same(mine.format, theirs.format) || same(mine.format, untouched.format) && (own === saved || own === from);
    return text === saved && same(format, theirs.format) && !(kept && (own === saved || own === from)) ? null : { text, format };
  } catch {
    return null;
  }
}
