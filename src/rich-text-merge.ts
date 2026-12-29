import { normalizeBoardTextFormat } from '../server/board-rich-text.mjs';
import type { BoardLabelTextFormat, BoardRichTextListLine, BoardRichTextRun } from '../server/board-rich-text.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { changedDraftRange, rebaseBoardRichTextDraft, repairBoardRichTextList, type DraftEditHint } from './board-rich-text-draft.ts';
import { mergeTextPieces, type MergedPiece } from './text-edit-merge.ts';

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

/** Style des mots à chaque place. */
function styleReader(label: Label | undefined) {
  const styles: Style[] = [];
  for (const { start, end, ...style } of label?.runs ?? []) for (let index = start; index < end; index++) styles[index] = style;
  return (index: number): Style => styles[index] ?? {};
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

/** Place de chaque caractère d’un texte dans un autre, hors de leur seule différence. */
function follow(from: string, to: string) {
  const { start, oldEnd, newEnd } = changedDraftRange(from, to);
  return { start, oldEnd, place: (index: number) => index < start ? index : index >= oldEnd && index < from.length ? index + newEnd - oldEnd : undefined };
}

/** Pour chaque caractère du texte réuni, sa place dans mon texte et dans celui de l’autre. Un ajout n’est que dans le texte de son auteur. */
function origins(from: string, own: string, saved: string, text: string, pieces: readonly MergedPiece[] | undefined) {
  if (!pieces) {
    const [mine, theirs] = [follow(text, own), follow(text, saved)];
    return Array.from({ length: text.length }, (_, index) => ({ mine: mine.place(index), theirs: theirs.place(index) }));
  }
  const [toOwn, toSaved, ownBase, savedBase] = [follow(from, own), follow(from, saved), follow(own, from), follow(saved, from)];
  const through = (index: number | undefined, to: ReturnType<typeof follow>) => index === undefined ? undefined : to.place(index);
  return pieces.flatMap(({ from: source, at, length }) => Array.from({ length }, (_, offset): { mine?: number; theirs?: number } => {
    const index = at + offset;
    if (source === 'base') return { mine: toOwn.place(index), theirs: toSaved.place(index) };
    if (source === 'local') return { mine: index, theirs: through(ownBase.place(index), toSaved) };
    return source ? { mine: through(savedBase.place(index), toOwn), theirs: index } : {};
  }));
}

/**
 * Style d’un ajout. Il garde celui que son auteur lui a donné. L’autre ne le change que s’il a remis en forme le passage où l’ajout se trouve :
 * les deux côtés, le mot qu’il complète, ou le style que l’ajout continuait.
 */
function addedStyle(written: Style, unchosen: Style, before: Style | undefined, left: Style | undefined, right: Style | undefined, glued: boolean): Style {
  const style = { ...written };
  const set = <K extends keyof Style>(key: K, value: Style[K]) => { if (value === undefined) delete style[key]; else style[key] = value; };
  for (const key of new Set([...Object.keys(unchosen), ...Object.keys(left ?? {})]) as Set<keyof Style>) {
    if (written[key] !== unchosen[key]) continue;
    if (unchosen[key] !== undefined) { if (left && before?.[key] === unchosen[key]) set(key, left[key]); }
    else if (left && (right?.[key] === left[key] || glued && key !== 'link')) set(key, left[key]);
  }
  return style;
}

type Side = { text: string; label: Label | undefined; unchosen: Label | undefined };

function mergeRuns(text: string, places: ReturnType<typeof origins>, base: { text: string; label: Label | undefined }, mine: Side, theirs: Side) {
  const start = styleReader(base.label), read = ({ text: written, label, unchosen }: Side) => ({ text: written, style: styleReader(label), unchosen: styleReader(unchosen), range: follow(base.text, written) });
  const [own, other] = [read(mine), read(theirs)];
  const added = (author: typeof own, reader: typeof own, index: number) => {
    const { start: from, oldEnd } = author.range, [left, right] = [from ? reader.range.place(from - 1) : undefined, reader.range.place(oldEnd)];
    // Un mot récrit garde son style : seul un ajout pur continue celui de gauche.
    const glued = from > 0 && index >= from && !/\s/u.test(base.text[from - 1] + author.text.slice(from, index + 1));
    return addedStyle(author.style(index), author.unchosen(index), from === oldEnd && from ? start(from - 1) : undefined,
      left === undefined ? undefined : reader.style(left), right === undefined ? undefined : reader.style(right), glued);
  };
  const runs: BoardRichTextRun[] = [];
  let last: Style = {};
  for (const { index, segment } of graphemes.segment(text)) {
    const { mine: here, theirs: there } = places[index];
    const style = here !== undefined && there !== undefined ? mergeFields(own.unchosen(here), own.style(here), other.style(there))
      : here !== undefined ? added(own, other, here) : there !== undefined ? added(other, own, there) : {};
    const end = index + segment.length;
    if (Object.keys(style).length) {
      if (runs.at(-1)?.end === index && sameStyle(last, style)) runs.at(-1)!.end = end;
      else runs.push({ start: index, end, ...style });
    }
    last = style;
  }
  return runs;
}

function mergeList(text: string, places: ReturnType<typeof origins>, base: Label | undefined, mine: Label | undefined, theirs: Label | undefined) {
  const at = (label: Label | undefined, side: 'mine' | 'theirs') => {
    const found = new Map(places.flatMap((place, index) => place[side] === undefined ? [] : [[place[side], index]]));
    return new Map((label?.list ?? []).flatMap(line => {
      // Une ligne se retrouve par son premier caractère ; vide ou récrite, par le retour à la ligne qui la précède.
      const first = found.get(line.start), previous = line.start ? found.get(line.start - 1) : -1;
      const start = first !== undefined && (first === 0 || text[first - 1] === '\n') ? first : previous === undefined ? undefined : previous + 1;
      return start === undefined ? [] : [[start, { ...line, start }] as const];
    }));
  };
  const [before, own, other] = [at(base, 'mine'), at(mine, 'mine'), at(theirs, 'theirs')];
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
  const merged = mergeTextPieces(from, own, saved);
  if (!merged) return null;
  const { text } = merged;
  // Ce que serait mon texte si je n’avais touché qu’aux mots : tout écart avec lui est un style que j’ai choisi.
  const untouched = rebaseBoardRichTextDraft(from, own, base.format);
  const resaved = rebaseBoardRichTextDraft(from, saved, base.format);
  if (!untouched.ok || !resaved.ok || losesStyle(own, text, untouched.format?.label, mine.format?.label)
    || losesStyle(saved, text, resaved.format?.label, theirs.format?.label)) return null;
  const places = origins(from, own, saved, text, merged.pieces);
  const defaults = mergeFields(base.format?.label.defaults ?? {}, mine.format?.label.defaults ?? {}, theirs.format?.label.defaults ?? {});
  const runs = mergeRuns(text, places, { text: from, label: base.format?.label }, { text: own, label: mine.format?.label, unchosen: untouched.format?.label },
    { text: saved, label: theirs.format?.label, unchosen: resaved.format?.label });
  const list = repairBoardRichTextList(text, mergeList(text, places, untouched.format?.label, mine.format?.label, theirs.format?.label));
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

/** Une étape d’écriture dans une cellule : une correction de la personne, ou la réunion de son texte avec celui de quelqu’un d’autre. */
export interface TextStep { text: string; hint?: DraftEditHint; joined?: { before: string; mine: string } }

/** Fait suivre les mots mis en forme de `text` pendant une étape. Réunis, les mots de chacun gardent leur style. */
export function followTextStep(text: string, format: BoardLabelTextFormat | null, { text: next, hint, joined }: TextStep) {
  if (joined && format) {
    const [before, mine] = [joined.before, joined.mine].map(normalizeBoardRichTextLines);
    const base = rebaseBoardRichTextDraft(text, before, format), own = base.ok ? rebaseBoardRichTextDraft(before, mine, base.format) : base;
    const merged = base.ok && own.ok ? mergeRichTextEdits({ text: before, format: base.format }, { text: mine, format: own.format }, { text, format }) : null;
    if (merged?.text === normalizeBoardRichTextLines(next)) return merged.format;
  }
  const rebased = rebaseBoardRichTextDraft(text, next, format, hint);
  return rebased.ok ? rebased.format : null;
}
