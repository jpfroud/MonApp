import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ClipboardEvent, type KeyboardEvent, type Ref, type RefObject } from 'react';
import { dynamicStyleOf } from '../dynamic-table/dynamic-table';
import type { BoardObject } from '../model';
import { parseTableText, tableCellLimit, type TableRows } from '../table';
import { previewTable, settleTable } from '../table-size';
import { duplicateTableLine, pastedRanks, removeTableLines, tableAxisFull } from '../table-structure';
import { followCell, layoutTable, neighbourCell, nextCell, rangesMeet, tableRange, writeTableStyle, type TableCell } from '../table-style';
import { frozenPlace } from '../table-view';
import { cellFontFamily } from '../table-cell-format';
import { copiedCells, copiedCellsHtml, pastedRows, pastedWords, pasteRows } from './cell-clipboard';
import { cutFromPaste, cutPasteNotice } from '../pasted-length';
import CellTextBar, { type CellMark } from './CellTextBar';
import { addTextStep, type CellTextStep } from './cell-word-formats';
import { applyBoardRichTextSelectionLink, applyBoardRichTextSelectionStyle, sampleBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch, type BoardRichTextSelectionResult } from '../board-rich-text-selection';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { bulletTyped, nextBullet } from './cell-bullets';
import { shownWords, type TableWords } from './table-words';
import { formatChosenCells, toggleCellCode, toggleCellMark, withCellFont } from './table-text-format';
import { maskedInvitationNotice, withoutSecretLinks } from '../links/link-card';
import { searchesFromBoardText } from '../typing/typed-keys';
import { typedWithin } from '../typing/unasked-close.ts';
import { selectedRanges, type TableCellSelection, type TableCellsControl } from './table-cells-model';
import './table-cells.css';
import { t } from '../i18n/text.ts';

const range = ({ value, selectionStart, selectionEnd }: HTMLTextAreaElement) => ({
  start: selectionStart === 0 && selectionEnd === 0, end: selectionStart === value.length && selectionEnd === value.length,
});

/** Saisie en place dans un tableau : la couche suit le tableau peint, en unités du canevas. */
export default function TableCellLayer({ server, layer, object, control, fontFamily, ink, backdrop, undo, redo, preview, typing, keys, menu, leave, eraser }: {
  /** Mots que le serveur garde à part pour ce tableau. */
  server?: TableWords;
  layer: Ref<HTMLDivElement>;
  object: BoardObject;
  control: TableCellsControl;
  fontFamily: string;
  ink: string;
  /** Fond vu à travers un tableau translucide. */
  backdrop?: string;
  /** Annule le dernier geste sur le tableau ; absent quand rien ne s’annule ici. */
  undo?: () => void;
  redo?: () => void;
  /** Peint le tableau agrandi par la saisie en cours ; `held` rend la main au tableau enregistré. */
  preview: (table: BoardObject | null, held?: BoardObject | null) => void;
  /** Annonce la saisie aux autres personnes ; sans texte, elle est finie. */
  typing?: (cell: TableCell | null, text?: string, changed?: boolean) => void;
  /** Touche déjà prise par une colonne typée. */
  keys?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** Ouvre le menu de la cellule choisie, sous elle. */
  menu?: (field: HTMLElement) => void;
  leave: () => void;
  /** Suppr reçu par le canevas alors que des cellules sont choisies : elles se vident, le tableau reste. */
  eraser: RefObject<(() => void) | null>;
}) {
  const { selection, change, write } = control;
  const draft = useRef<{ id: string; row: number; column: number; before: string; text: string; base?: string; refused?: string; steps?: readonly CellTextStep[] } | null>(null);
  /** Texte envoyé, pas encore revenu dans le tableau : la frappe qui continue part de lui, pas de l’ancien contenu. */
  const sent = useRef<{ id: string; row: number; column: number; text: string; /** Textes que la cellule affichée peut encore porter : deux envois rapprochés se suivent. */ olds: readonly string[]; size: string; answer?: 'kept' | 'refused' } | null>(null);
  const written = draft.current?.id === object.id ? draft.current : null;
  // La cellule grandit pendant la frappe, comme elle le fera une fois enregistrée.
  const shown = useMemo(() => {
    const { rows } = layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h });
    if (!written || rows[written.row]?.[written.column] === undefined || rows[written.row][written.column] === written.text) return object;
    const next = rows.map((cells, row) => row === written.row ? cells.map((text, column) => column === written.column ? written.text : text) : cells);
    // Trop long pour être enregistré : l’enregistrement le dira et rendra le texte ; la peinture, elle, ne doit jamais échouer.
    try { return previewTable(object, settleTable(object, { rows: next }), writeTableStyle); }
    catch { return object; }
  }, [object, written?.row, written?.column, written?.text]);
  const table = layoutTable(shown, { x: 0, y: 0, width: shown.w, height: shown.h }, backdrop);
  const chosen = selection && tableRange(table.style, selection.anchor, selection.focus);
  const cell = selection && (table.cells.find(entry => entry.row === tableRange(table.style, selection.anchor).row
    && entry.column === tableRange(table.style, selection.anchor).column)
    // Une ligne entière se choisit même quand sa première colonne est masquée.
    ?? (selection.axis && chosen ? table.cells.find(entry => rangesMeet(entry, chosen)) : undefined));
  const field = useRef<HTMLTextAreaElement>(null);
  const textBar = useRef<HTMLDivElement>(null);
  const caret = useRef(0);
  /** Passage choisi juste avant la frappe : il dit lequel de deux mots identiques vient d’être retiré. */
  const beforeInput = useRef<{ start: number; end: number }>(undefined);
  /** Accent ou caractère en cours de composition ; la commande de la barre attend sa fin. */
  const composing = useRef(false);
  const afterComposition = useRef<() => void>(undefined);
  const painted = useRef<BoardObject | null>(null);
  const [, repaint] = useState(0);
  const [chosenWords, setChosenWords] = useState<{ start: number; end: number } | null>(null);
  const wordsHere = () => {
    const text = field.current?.value ?? '', format = cell && shownWords(server, { ...cell, text, shown: text });
    return format?.label.basis === text ? format : undefined;
  };
  /** Adresse que porte déjà le passage choisi. */
  const chosenLink = () => chosenWords && chosenWords.start < chosenWords.end ? wordsHere()?.label.runs?.find(({ start, end, link }) => link && start < chosenWords.end && chosenWords.start < end)?.link : undefined;
  const markedWords = (mark: CellMark | 'underline') => {
    const text = field.current?.value ?? '';
    if (!cell || !chosenWords || chosenWords.start === chosenWords.end || chosenWords.end > text.length) return false;
    const format = wordsHere();
    const sample = sampleBoardRichTextSelectionStyle(text, format ?? null, chosenWords, { bold: cell.look.weight === 700, italic: cell.look.italic });
    return sample.ok && (mark === 'code' ? sample.style.family === 'mono' : sample.style[mark] === true);
  };
  const ranges = selection ? selectedRanges(table.style, selection) : [];
  const several = Boolean(chosen && cell && (ranges.length > 1 || chosen.rows !== cell.rows || chosen.columns !== cell.columns));
  const resting = several || Boolean(selection?.chosen);
  const address = cell ? `${cell.row}:${cell.column}` : '';
  // Le champ reste le même, curseur compris, quand sa ligne change de place sous la saisie.
  const place = useRef({ address: '', field: 0, moved: '' });
  if (place.current.address !== address) {
    place.current = { address, field: place.current.field + Number(place.current.moved !== address), moved: '' };
  }
  const opened = place.current.field;
  const latestSize = useRef('');
  latestSize.current = `${table.rows.length}:${table.columns}`;
  const latest = useRef(write);
  latest.current = write;
  const latestEdit = useRef(control.edit);
  latestEdit.current = control.edit;
  const latestDraft = useRef(control.onDraft);
  latestDraft.current = control.onDraft;
  const latestInterrupted = useRef(control.interrupted);
  latestInterrupted.current = control.interrupted;
  const latestTyping = useRef(typing);
  latestTyping.current = typing;

  /** Rend faux quand le texte est refusé : la suite viserait celui d’une autre personne. */
  function save(): Promise<boolean> | undefined {
    const current = draft.current;
    draft.current = null;
    latestDraft.current?.(false);
    latestTyping.current?.(null);
    const held = painted.current;
    painted.current = null;
    // Quitter la cellule sans corriger un texte refusé l’abandonne ; le message l’a rappelé.
    if (current && current.text !== current.before && current.text !== current.refused) {
      const { id, refused, ...edit } = current;
      const last = sent.current;
      const chained = last && last.answer !== 'refused' && last.id === id && last.row === edit.row && last.column === edit.column ? last.olds : [];
      const sending: NonNullable<typeof sent.current> = { id, row: edit.row, column: edit.column, text: edit.text, olds: [...chained, edit.before], size: latestSize.current };
      sent.current = sending;
      return Promise.resolve(latest.current(id, [edit])).then(kept => {
        sending.answer = kept === false ? 'refused' : 'kept';
        repaint(value => value + 1);
        return kept !== false;
      }).finally(() => preview(null, held));
    }
    if (held) preview(null, held);
  }
  // L’envoi se termine avant que le tableau affiché ne le porte : l’oubli attend ce rendu, ou un refus.
  useLayoutEffect(() => {
    const last = sent.current;
    if (!last?.answer) return;
    const painted = parseTableText(object.text)[last.row]?.[last.column];
    if (last.answer === 'refused' || last.id !== object.id || last.size !== latestSize.current
      || painted === last.text || !last.olds.includes(painted)) sent.current = null;
  });
  useLayoutEffect(() => {
    if (shown === object) {
      const held = painted.current;
      painted.current = null;
      if (held) preview(null, held);
      return;
    }
    painted.current = shown;
    preview(shown);
  }, [shown]);

  // Une autre personne ajoute ou retire une ligne ou une colonne : les cellules choisies et la saisie restent avec les leurs.
  const asking = Boolean(table.style.dynamic?.asking);
  const seen = useRef({ id: object.id, text: object.text, asking });
  const followed = useRef<TableCellSelection>(undefined);
  /** Une copie de ligne ou un collage choisit sa cellule avant d’arriver : ce choix se lit déjà dans le tableau d’après. */
  const awaited = useRef<{ selection: TableCellSelection; arrived: (rows: TableRows) => boolean }>(undefined);
  useLayoutEffect(() => {
    const { id, text, asking: started } = seen.current;
    seen.current = { id: object.id, text: object.text, asking };
    if (!selection || id !== object.id || text === object.text) return;
    // Le modèle de départ remplace tout le tableau : la cellule choisie se lit déjà dans celui d’après.
    if (started && !asking) {
      if (draft.current) {
        draft.current = { ...draft.current, base: object.text };
        // Le champ peint tient encore l’ancienne référence : la lettre suivante la remettrait, et le texte changerait de colonne.
        repaint(value => value + 1);
      }
      return;
    }
    const before = parseTableText(text), after = parseTableText(object.text);
    if (awaited.current?.selection === selection && awaited.current.arrived(after)) {
      awaited.current = undefined;
      return;
    }
    const follow = (cell: TableCell) => followCell(before, after, cell);
    const anchor = follow(selection.anchor), focus = follow(selection.focus);
    const more = selection.more?.flatMap(cell => follow(cell) ?? []);
    const current = draft.current;
    const moved = current && follow(current);
    if (current && !(anchor && focus && moved)) {
      // Sa ligne a disparu : la saisie ne suit personne d’autre. La suite se compare encore au dernier tableau qui la contenait.
      seen.current = { id, text, asking: started };
      return;
    }
    if (!anchor || !focus || JSON.stringify([anchor, focus, more]) === JSON.stringify([selection.anchor, selection.focus, selection.more])) return;
    if (current) draft.current = { ...current, ...moved, base: object.text };
    const target = current ? draft.current! : tableRange(table.style, anchor);
    place.current.moved = `${target.row}:${target.column}`;
    // Un texte refusé puis corrigé et enregistré ne revient pas.
    followed.current = { ...selection, anchor, focus, more, refused: current ? selection.refused : undefined };
    change(followed.current);
  }, [object.id, object.text, asking]);
  // Changer de cellule, de tableau ou d’écran enregistre ce qui vient d’être écrit. Ce départ doit précéder
  // l’effet suivant, qui rend un texte refusé : un effet passif effacerait ce texte juste après.
  useLayoutEffect(() => {
    const current = draft.current;
    if (current && (current.id !== object.id || `${current.row}:${current.column}` !== address)) void save();
  }, [object.id, address]);
  useLayoutEffect(() => () => {
    const { current } = draft;
    void save();
    // Fermée au milieu d’une phrase : étape masquée, tableau retiré par quelqu’un. Le début s’enregistre ici, la suite revient à son auteur.
    if (current && current.text !== current.before && typedWithin(1500)) latestInterrupted.current?.(current.text);
  }, []);
  // La barre garde le curseur dans le champ : le texte part avant la commande qu’elle lance.
  useEffect(() => {
    const press = (event: PointerEvent) => { if (event.target !== field.current && !textBar.current?.contains(event.target as Node)) void save(); };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, []);
  useLayoutEffect(() => {
    if (selection?.refused === undefined || !cell) return;
    // La même cellule a été réécrite entre-temps : la nouvelle saisie remplace le texte refusé.
    if (draft.current && draft.current.text !== draft.current.before) return;
    draft.current = { id: object.id, row: cell.row, column: cell.column, before: cell.text, text: selection.refused, base: object.text, refused: selection.refused };
    latestDraft.current?.(true);
    repaint(value => value + 1);
    // Le tableau peint peut arriver après le refus : la cellule n’existe alors qu’au rendu suivant.
  }, [selection, !cell]);
  // La cellule vient d’arriver, et la personne écrivait déjà : ses lettres y entrent comme si elle les y avait tapées.
  const taken = useRef<TableCellSelection>(undefined);
  useLayoutEffect(() => {
    if (!selection?.typed || !cell || taken.current === selection || draft.current) return;
    taken.current = selection;
    draft.current = { id: object.id, row: cell.row, column: cell.column, before: cell.text, text: selection.typed, base: object.text };
    latestDraft.current?.(true);
    repaint(value => value + 1);
  }, [selection, !cell]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (selection?.selectText || selection?.chosen) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [object.id, opened, several]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    const remember = () => { if (!composing.current) beforeInput.current = { start: input.selectionStart, end: input.selectionEnd }; };
    input.addEventListener('beforeinput', remember);
    return () => input.removeEventListener('beforeinput', remember);
  }, [opened, !cell]);
  // Un autre choix rend le clavier au champ ; une cellule qui s’ouvre pose le curseur à la fin de son texte.
  useLayoutEffect(() => {
    const input = field.current;
    if (!input || !selection || selection === followed.current) return;
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    if (selection.chosen) input.select();
    else if (!draft.current && !selection.selectText) input.setSelectionRange(input.value.length, input.value.length);
  }, [selection]);

  // Aussi remis à vide quand la cellule n’est plus montrée : Suppr vise alors de nouveau le tableau.
  useLayoutEffect(() => {
    eraser.current = selection && chosen && cell ? () => { field.current?.focus({ preventScroll: true }); erase(); } : null;
    return () => { eraser.current = null; };
  });

  if (!selection || !chosen || !cell) return null;
  const inner = table.inner(cell);
  const current = draft.current?.id === object.id && draft.current.row === cell.row && draft.current.column === cell.column ? draft.current : null;
  const saved = () => sent.current && sent.current.answer !== 'refused' && sent.current.id === object.id && sent.current.row === cell.row && sent.current.column === cell.column ? sent.current.text : cell.text;

  const go = (next: TableCell | undefined, selectText = false) => {
    if (!next) return;
    void save();
    change({ id: object.id, anchor: next, focus: next, ...(selection.chosen ? { chosen: true } : selectText && { selectText }) });
  };

  /** Une commande qui vise un rang ne se rejoue jamais sur un tableau dont le contenu a changé entre-temps. */
  function editSame(next: Parameters<TableCellsControl['edit']>[1], after?: Promise<boolean>) {
    // Après l’enregistrement d’une saisie, le contenu de référence est celui que cette saisie vient de donner.
    let expected = after ? undefined : object.text;
    const { length } = table.rows, { columns } = table;
    const write = () => latestEdit.current(object.id, (current, rows, fields) => {
      if (rows.length !== length || rows[0].length !== columns || expected !== undefined && current.text !== expected) return t('Le tableau vient de changer. Réessayez.');
      expected = current.text;
      return next(current, rows, fields);
    });
    void (after ? after.then(kept => { if (kept) return write(); }) : write());
  }

  /** Une plage copiée d’un tableur se répartit à partir de la cellule ; un simple texte se colle dans la cellule. */
  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!cell) return;
    const plain = event.clipboardData.getData('text/plain');
    const safe = withoutSecretLinks(plain, window.location.origin);
    if (safe !== plain) void control.edit(object.id, () => maskedInvitationNotice);
    const found = pastedRows(safe, event.clipboardData.getData('text/html'));
    if (!found || 'text' in found) {
      const text = found?.text ?? safe;
      if (several) { event.preventDefault(); fill(text.replace(/\r\n?/gu, '\n')); return; }
      const cut = event.currentTarget.readOnly ? 0 : cutFromPaste(event.currentTarget, text, tableCellLimit);
      if (cut) void control.edit(object.id, () => cutPasteNotice(cut, tableCellLimit));
      if (text === plain) return;
      event.preventDefault();
      // Comme une frappe : la limite de longueur et l’annulation valent toujours.
      document.execCommand('insertText', false, text);
      return;
    }
    event.preventDefault();
    const { row, column } = several && ranges.length === 1 ? { row: chosen!.row, column: chosen!.column } : cell;
    const usable = 'rows' in found ? found.rows : undefined, words = pastedWords(event.clipboardData.getData('text/html'));
    // Un refus prévisible laisse la saisie en cours dans sa cellule.
    const planned = usable ? pasteRows(object, { row, column }, usable, undefined, words) : 'refused' in found && found.refused;
    if (typeof planned === 'string' || !planned) { void control.edit(object.id, () => planned || t('Réessayez.')); return; }
    // Ce qui était déjà tapé s’enregistre d’abord : rien ne se perd si le collage est refusé.
    const ranks = pastedRanks(object, row, column, usable!);
    editSame((current, _, fields) => pasteRows(current, { row, column }, usable!, fields, words), save());
    const pasted: TableCellSelection = { id: object.id, chosen: true, anchor: { row, column }, focus: { row, column } };
    awaited.current = { selection: pasted, arrived: rows => usable!.every((cells, down) => cells.every((text, right) => rows[ranks.rows[down]]?.[ranks.columns[right]] === text)) };
    change(pasted);
  }

  /** Une valeur seule collée sur plusieurs cellules va dans chacune, comme dans un tableur. */
  function fill(text: string) {
    if (!text) return;
    if (text.length > tableCellLimit) { void control.edit(object.id, () => t('Une cellule contient {tableCellLimit} caractères au plus.', { tableCellLimit })); return; }
    void write(object.id, picked().filter(entry => entry.text !== text).map(({ row, column, text: before }) => ({ row, column, before, text, base: object.text, replaced: true })));
  }

  const picked = () => table.cells.filter(entry => ranges.some(range => rangesMeet(range, entry)));

  /** Plusieurs cellules choisies partent comme une plage de tableur ; dans une seule, le navigateur copie le texte choisi. */
  function copy(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!several || !selection) return;
    event.preventDefault();
    if (control.canCopy && !control.canCopy()) return;
    if (ranges.length > 1) { void control.edit(object.id, () => t('Ces cellules ne se touchent pas : copiez-les une plage à la fois.')); return; }
    const html = copiedCellsHtml(object, selection);
    event.clipboardData.setData('text/plain', copiedCells(object, selection));
    if (html) event.clipboardData.setData('text/html', html);
    if (event.type === 'cut') empty();
  }

  function empty() {
    void write(object.id, picked().filter(({ text }) => text).map(({ row, column, text }) => ({ row, column, before: text, text: '' })));
  }

  /** Un texte refusé et pas encore corrigé : une commande l’abandonnerait et toucherait celui de l’autre personne. */
  function holdsRefused() {
    const current = draft.current;
    if (!current || current.refused === undefined || current.text !== current.refused) return false;
    void control.edit(object.id, () => t('Votre texte n’est pas enregistré. Corrigez-le, ou appuyez sur Échap pour l’abandonner.'));
    field.current?.focus({ preventScroll: true });
    return true;
  }

  /** Ce qui est tapé s’enregistre d’abord, puis la mise en forme : un seul endroit pour la barre et les raccourcis. */
  /** Mots choisis dans la cellule ouverte ; rien quand le choix couvre tout son texte, ou rien : la commande vise alors la cellule. */
  function pickedWords() {
    const input = field.current;
    if (!control.words || !cell?.row || resting || !input || input.selectionStart === input.selectionEnd) return;
    const { selectionStart: start, selectionEnd: end, value } = input;
    return start === 0 && end === value.length ? undefined : { start, end };
  }
  function formatWords(words: { start: number; end: number }, change: (format: BoardLabelTextFormat | null, text: string) => BoardRichTextSelectionResult) {
    if (!cell) return;
    const { row, column } = cell, seen = field.current!.value;
    editSame((_, rows) => rows[row][column] !== seen ? t('Cette cellule vient d’être modifiée par quelqu’un d’autre.') : { words: { row, column, change: (format, text) => {
      const result = change(format?.label.basis === text ? format : null, text);
      return result.ok ? result.format : t('Ces mots ne peuvent pas prendre cette mise en forme.');
    } } }, save());
    // L’enregistrement ne déplace pas les mots choisis : une seconde commande peut suivre.
    setChosenWords(words);
  }
  const styleWords = (words: { start: number; end: number }, patch: BoardRichTextSelectionPatch) => formatWords(words, (format, text) => applyBoardRichTextSelectionStyle(text, format, words, patch));
  function colorText(color: string | null) {
    const words = pickedWords();
    if (!selection || holdsRefused()) return;
    if (words) styleWords(words, { color });
    else editSame(current => formatChosenCells(current, selection, { color }), save());
  }

  function format(mark: CellMark | 'underline') {
    if (!selection || holdsRefused()) return;
    const words = pickedWords();
    if (words && !composing.current) {
      const on = markedWords(mark);
      if (mark === 'code') withCellFont({ family: 'mono' }, () => styleWords(words, { family: on ? null : 'mono' }));
      else styleWords(words, { [mark]: on ? mark === 'underline' ? null : false : true });
      return;
    }
    if (composing.current) { afterComposition.current = () => format(mark); return; }
    if (mark === 'code') withCellFont({ family: 'mono' }, () => editSame(current => toggleCellCode(current, selection), save()));
    else editSame(current => toggleCellMark(current, selection, mark), save());
  }

  /** Une adresse écrite dans une cellule est un lien : elle s’ajoute au curseur, détachée des mots voisins. */
  function addLink(href: string | null) {
    if (!cell || holdsRefused()) return;
    const words = pickedWords() ?? (control.words && cell.row && chosenWords && chosenWords.end > chosenWords.start ? chosenWords : undefined);
    if (words) { formatWords(words, (format, text) => applyBoardRichTextSelectionLink(text, format, words, href)); return; }
    if (href === null) return;
    const { row, column } = cell, at = caret.current;
    editSame((_, rows, fields) => {
      if (row && fields?.[column]?.formula) return t('Cette colonne est calculée. Ajoutez le lien dans une colonne à saisir.');
      const text = rows[row][column], before = text.slice(0, at), after = text.slice(at);
      const next = `${before}${before && !/\s$/u.test(before) ? ' ' : ''}${href}${after && !/^\s/u.test(after) ? ' ' : ''}${after}`;
      return next.length > tableCellLimit ? t('Cette cellule est trop longue pour y ajouter un lien.')
        : { rows: rows.map((cells, index) => index === row ? cells.map((value, rank) => rank === column ? next : value) : cells) };
    }, save());
    change({ id: object.id, anchor: cell, focus: cell });
  }

  /** Suppr sur des cellules choisies : une ligne ou une colonne prise par sa poignée part, les autres se vident. */
  function erase() {
    if (!selection || !chosen) return;
    if (selection.axis) {
      const { axis } = selection;
      const index = axis === 'row' ? chosen.row : chosen.column, count = axis === 'row' ? chosen.rows : chosen.columns;
      if ((axis === 'row' ? table.rows.length : table.columns) <= count) return;
      editSame(current => removeTableLines(current, axis, index, count));
      change(null);
      leave();
    } else if (resting) empty();
  }

  function press(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (searchesFromBoardText(event)) return;
    event.stopPropagation();
    // Safari finit une composition par une touche 229, sans la signaler.
    if (event.nativeEvent.isComposing || event.keyCode === 229 || !selection || !chosen || !cell || keys?.(event)) return;
    const { key, shiftKey } = event;
    if (key === 'F10' && event.altKey && textBar.current) {
      event.preventDefault();
      textBar.current.querySelector('button')?.focus({ preventScroll: true });
      return;
    }
    // En cours de saisie, le menu du navigateur garde la correction et le collage du texte.
    if (menu && resting && (key === 'ContextMenu' || key === 'F10' && shiftKey)) {
      event.preventDefault();
      menu(event.currentTarget);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !shiftKey && key.toLowerCase() === 'd') {
      event.preventDefault();
      if (event.repeat) return;
      const saved = save();
      const { axis } = selection;
      if (!axis) void Promise.resolve(saved).then(control.duplicate);
      else if (!tableAxisFull(object, axis)) {
        const { row, column } = selection.anchor;
        editSame(current => duplicateTableLine(current, axis, axis === 'row' ? row : column));
        const next = axis === 'row' ? { anchor: { row: row + 1, column }, focus: { ...selection.focus, row: row + 1 } } : { anchor: { row, column: column + 1 }, focus: { ...selection.focus, column: column + 1 } };
        const copy = { id: object.id, axis, ...next };
        awaited.current = { selection: copy, arrived: axis === 'row' ? rows => JSON.stringify(rows[row]) === JSON.stringify(rows[row + 1])
          : rows => rows.every(cells => cells[column] === cells[column + 1]) };
        change(copy);
      }
      return;
    }
    const mark = (event.ctrlKey || event.metaKey) && !event.altKey && !shiftKey ? ({ b: 'bold', i: 'italic', u: 'underline' } as const)[key.toLowerCase()] : undefined;
    if (mark) {
      event.preventDefault();
      if (!event.repeat) format(mark);
      return;
    }
    if (selection.chosen && !several && (key === 'Enter' || key === 'F2') && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      event.currentTarget.setSelectionRange(cell.text.length, cell.text.length);
      change({ id: object.id, anchor: cell, focus: cell });
      return;
    }
    if (key === 'Escape' || key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void save();
      change(null);
      leave();
      return;
    }
    // Rien d’écrit dans cette cellule : Annuler revient sur le geste d’avant, qui peut être la pose du tableau, et Rétablir le refait.
    const letter = !draft.current && (event.ctrlKey || event.metaKey) && !event.altKey ? key.toLowerCase() : '';
    const step = letter === 'z' ? shiftKey ? redo : undo : letter === 'y' && !shiftKey ? redo : undefined;
    if (step) {
      event.preventDefault();
      change(null);
      leave();
      step();
      return;
    }
    const listed = key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !resting && cell.row ? nextBullet(event.currentTarget) : undefined;
    if (listed) {
      event.preventDefault();
      event.currentTarget.setRangeText(listed.text, listed.start, listed.end, 'end');
      event.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    // Dans un tableau dynamique, une cellule tient en général sur une ligne : Entrée valide et descend, Maj + Entrée va à la ligne.
    if (key === 'Enter' && !shiftKey && !event.altKey && !several && dynamicStyleOf(object) && (cell.row === 0 || dynamicStyleOf(object)!.columns[cell.column]?.kind !== 'paragraph')) {
      event.preventDefault();
      const below = neighbourCell(table.cells, cell, 0, 1);
      if (below) go(below, true);
      // Dernière ligne : la cellule reste ouverte, curseur au bout. Choisie, elle céderait son texte à la frappe suivante.
      else { void save(); change({ id: object.id, anchor: cell, focus: cell }); }
      return;
    }
    if (key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const next = nextCell(table.cells, cell, shiftKey ? -1 : 1);
      if (next) go(next, true);
      else { void save(); change(null); leave(); }
      return;
    }
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[key];
    if (arrow && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const [dx, dy] = arrow;
      const at = range(event.currentTarget);
      const whole = selection.selectText && event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === event.currentTarget.value.length;
      const { value, selectionStart, selectionEnd } = event.currentTarget;
      // Au milieu du texte, la flèche déplace le curseur ; au bord, elle passe à la cellule voisine.
      const leaves = resting || whole || (dx < 0 && at.start) || (dx > 0 && at.end)
        || (dy < 0 && selectionStart === selectionEnd && !value.slice(0, selectionStart).includes('\n'))
        || (dy > 0 && selectionStart === selectionEnd && !value.slice(selectionEnd).includes('\n'));
      if (!leaves) return;
      const focus = shiftKey ? tableRange(table.style, selection.focus) : cell;
      const next = neighbourCell(table.cells, focus, dx, dy);
      event.preventDefault();
      if (!next) return;
      if (shiftKey) { void save(); change({ ...selection, focus: next, selectText: undefined, axis: undefined }); }
      else go(next, true);
      return;
    }
    if ((selection.axis || resting) && (key === 'Delete' || key === 'Backspace')) {
      event.preventDefault();
      erase();
    } else if (several && key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Écrire remplace le choix de plusieurs cellules par la première.
      change({ id: object.id, anchor: cell, focus: cell, selectText: true });
    }
  }

  return <div className="table-cells" ref={layer} style={{ width: shown.w, height: shown.h }}>
    <textarea ref={field} key={opened} data-yields-pinch="" className="table-cells__field" {...frozenPlace(cell, table.frozen)} data-testid="table-cell-editor" spellCheck
      data-several={resting || undefined} inputMode={selection.chosen ? 'none' : undefined} readOnly={several} maxLength={tableCellLimit}
      aria-label={several ? t('Cellules {first} à {last}', { first: `${String.fromCharCode(65 + chosen.column)}${chosen.row + 1}`, last: `${String.fromCharCode(64 + chosen.column + chosen.columns)}${chosen.row + chosen.rows}` })
        : t('Cellule {name}', { name: `${String.fromCharCode(65 + cell.column)}${cell.row + 1}` })}
      value={current?.text ?? saved()}
      onChange={event => {
        const typed = cell.row ? bulletTyped(event.currentTarget) : undefined;
        if (typed) { event.currentTarget.value = typed.value; event.currentTarget.setSelectionRange(typed.caret, typed.caret); }
        const { value, selectionEnd } = event.currentTarget;
        const before = current?.before ?? saved();
        const picked = beforeInput.current ?? { start: selectionEnd, end: selectionEnd };
        beforeInput.current = undefined;
        draft.current = { id: object.id, row: cell.row, column: cell.column, before, text: value,
          steps: addTextStep(current?.steps ?? [], current?.text ?? before, value, picked, selectionEnd),
          base: current ? current.base : object.text, refused: current?.refused };
        latestDraft.current?.(true);
        typing?.({ row: cell.row, column: cell.column }, event.currentTarget.value, event.currentTarget.value !== draft.current.before);
        repaint(value => value + 1);
        if (selection.chosen) change({ id: object.id, anchor: cell, focus: cell });
      }}
      // Changer de fenêtre n’abandonne pas un texte refusé : seul un départ de la cellule le fait.
      onBlur={() => { if (draft.current?.refused === undefined || draft.current.text !== draft.current.refused) void save(); }}
      onKeyDown={press}
      onPaste={paste}
      onCopy={copy}
      onCut={copy}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => {
        composing.current = false;
        const run = afterComposition.current;
        afterComposition.current = undefined;
        if (run) setTimeout(run);
      }}
      onSelect={event => { const { selectionStart: start, selectionEnd: end } = event.currentTarget; caret.current = end; setChosenWords(current => current?.start === start && current.end === end ? current : { start, end }); }}
      onContextMenu={event => { if (menu && resting) event.preventDefault(); }}
      onKeyUp={event => event.stopPropagation()}
      onPointerDown={event => {
        event.stopPropagation();
        if (several && !event.shiftKey) change({ id: object.id, anchor: cell, focus: cell });
      }}
      onDoubleClick={event => event.stopPropagation()}
      style={{ ...({ '--left': `${inner.x}px`, '--top': `${inner.y}px` } as CSSProperties), left: inner.x, top: inner.y, width: inner.width, height: inner.height,
        color: cell.look.color ?? ink, fontFamily: cellFontFamily(cell.look, fontFamily), fontSize: cell.font, fontStyle: cell.look.italic ? 'italic' : 'normal',
        fontWeight: cell.look.weight, textAlign: cell.look.natural ? 'start' : cell.look.align,
        textDecoration: [cell.look.underline && 'underline', cell.look.strikethrough && 'line-through'].filter(Boolean).join(' ') || undefined }}/>
    {ranges.map(({ row, column, rows, columns }) => <div key={`${row}:${column}`} className="table-cells__outline" aria-hidden="true" data-several={several || undefined} {...frozenPlace({ row, column, rows, columns }, table.frozen)}
      style={{ ...({ '--left': `${table.xs[column]}px`, '--top': `${table.ys[row]}px` } as CSSProperties), left: table.xs[column], top: table.ys[row], width: table.xs[column + columns] - table.xs[column], height: table.ys[row + rows] - table.ys[row] }}/>)}
    {table.style.dynamic && !resting && !selection.axis && <CellTextBar key={`${object.id}:${opened}`} ref={textBar} table={object} selection={selection} below={cell.row === 0} stuck={frozenPlace(cell, table.frozen)}
      left={table.xs[cell.column]} top={table.ys[cell.row === 0 ? cell.row + cell.rows : cell.row]} mark={format} words={control.words && cell.row > 0 && chosenWords && chosenWords.end > chosenWords.start && !(chosenWords.start === 0 && chosenWords.end === (field.current?.value.length ?? 0)) ? markedWords : undefined} color={colorText} linked={chosenLink()} link={addLink} back={() => field.current?.focus({ preventScroll: true })}/>}
  </div>;
}
