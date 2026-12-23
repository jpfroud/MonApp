import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import type { BoardObject } from '../model';
import { parseTableText, tableCellLimit } from '../table';
import { followCell, layoutTable, neighbourCell, nextCell, tableRange, type TableCell } from '../table-style';
import { searchesFromBoardText } from '../typing/typed-keys';
import type { TableCellsControl } from './table-cells-model';
import './table-cells.css';

const range = ({ value, selectionStart, selectionEnd }: HTMLTextAreaElement) => ({
  start: selectionStart === 0 && selectionEnd === 0, end: selectionStart === value.length && selectionEnd === value.length,
});

/** Saisie en place dans un tableau : la couche suit le tableau peint, en unités du canevas. */
export default function TableCellLayer({ layer, object, control, fontFamily, ink, undo, leave }: {
  layer: Ref<HTMLDivElement>;
  object: BoardObject;
  control: TableCellsControl;
  fontFamily: string;
  ink: string;
  /** Annule le dernier geste sur le tableau ; absent quand rien ne s’annule ici. */
  undo?: () => void;
  leave: () => void;
}) {
  const { selection, change, write } = control;
  const table = layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h });
  const chosen = selection && tableRange(table.style, selection.anchor, selection.focus);
  const cell = selection && table.cells.find(entry => entry.row === tableRange(table.style, selection.anchor).row
    && entry.column === tableRange(table.style, selection.anchor).column);
  const field = useRef<HTMLTextAreaElement>(null);
  const draft = useRef<{ id: string; row: number; column: number; before: string; text: string; base?: string; refused?: string } | null>(null);
  const [, repaint] = useState(0);
  const several = Boolean(chosen && cell && (chosen.rows !== cell.rows || chosen.columns !== cell.columns));
  const address = cell ? `${cell.row}:${cell.column}` : '';
  // Le champ reste le même, curseur compris, quand sa ligne change de place sous la saisie.
  const place = useRef({ address: '', field: 0, moved: '' });
  if (place.current.address !== address) {
    place.current = { address, field: place.current.field + Number(place.current.moved !== address), moved: '' };
  }
  const opened = place.current.field;
  const latest = useRef(write);
  latest.current = write;
  const latestDraft = useRef(control.onDraft);
  latestDraft.current = control.onDraft;

  function save() {
    const current = draft.current;
    draft.current = null;
    latestDraft.current?.(false);
    // Quitter la cellule sans corriger un texte refusé l’abandonne ; le message l’a rappelé.
    if (current && current.text !== current.before && current.text !== current.refused) {
      const { id, refused, ...edit } = current;
      latest.current(id, [edit]);
    }
  }

  // Une autre personne ajoute ou retire une ligne ou une colonne : la cellule ouverte et sa saisie restent avec les leurs.
  const painted = useRef({ id: object.id, text: object.text });
  useLayoutEffect(() => {
    const { id, text } = painted.current;
    painted.current = { id: object.id, text: object.text };
    if (!selection || id !== object.id || text === object.text) return;
    const before = parseTableText(text), after = parseTableText(object.text);
    const anchor = followCell(before, after, selection.anchor), focus = followCell(before, after, selection.focus);
    const current = draft.current;
    const moved = current && followCell(before, after, current);
    if (current && !(anchor && focus && moved)) {
      // Sa ligne a disparu : la saisie ne suit personne d’autre. La suite se compare encore au dernier tableau qui la contenait.
      painted.current = { id, text };
      return;
    }
    if (!anchor || !focus || JSON.stringify([anchor, focus]) === JSON.stringify([selection.anchor, selection.focus])) return;
    if (current) draft.current = { ...current, ...moved, base: object.text };
    const target = current ? draft.current! : tableRange(table.style, anchor);
    place.current.moved = `${target.row}:${target.column}`;
    // Un texte refusé puis corrigé et enregistré ne revient pas.
    change({ ...selection, anchor, focus, refused: current ? selection.refused : undefined });
  }, [object.id, object.text]);
  // Changer de cellule, de tableau ou d’écran enregistre ce qui vient d’être écrit. Ce départ doit précéder
  // l’effet suivant, qui rend un texte refusé : un effet passif effacerait ce texte juste après.
  useLayoutEffect(() => {
    const current = draft.current;
    if (current && (current.id !== object.id || `${current.row}:${current.column}` !== address)) save();
  }, [object.id, address]);
  useLayoutEffect(() => () => save(), []);
  // La barre garde le curseur dans le champ : le texte part avant la commande qu’elle lance.
  useEffect(() => {
    const press = (event: PointerEvent) => { if (event.target !== field.current) save(); };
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
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (selection?.selectText) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [object.id, opened, several]);

  if (!selection || !chosen || !cell) return null;
  const inner = table.inner(cell);
  const current = draft.current?.id === object.id && draft.current.row === cell.row && draft.current.column === cell.column ? draft.current : null;

  const go = (next: TableCell | undefined, selectText = false) => {
    if (!next) return;
    save();
    change({ id: object.id, anchor: next, focus: next, ...(selectText && { selectText }) });
  };

  function press(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (searchesFromBoardText(event)) return;
    event.stopPropagation();
    if (event.nativeEvent.isComposing || !selection || !chosen || !cell) return;
    const { key, shiftKey } = event;
    if (key === 'Escape' || key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
      change(null);
      leave();
      return;
    }
    // Rien d’écrit dans cette cellule : Annuler revient sur le geste d’avant, qui peut être la pose du tableau.
    if (undo && !draft.current && (event.ctrlKey || event.metaKey) && !event.altKey && !shiftKey && key.toLowerCase() === 'z') {
      event.preventDefault();
      change(null);
      leave();
      undo();
      return;
    }
    if (key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const next = nextCell(table.cells, cell, shiftKey ? -1 : 1);
      if (next) go(next, true);
      else { save(); change(null); leave(); }
      return;
    }
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[key];
    if (arrow && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const [dx, dy] = arrow;
      const at = range(event.currentTarget);
      const whole = selection.selectText && event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === event.currentTarget.value.length;
      const { value, selectionStart, selectionEnd } = event.currentTarget;
      // Au milieu du texte, la flèche déplace le curseur ; au bord, elle passe à la cellule voisine.
      const leaves = several || whole || (dx < 0 && at.start) || (dx > 0 && at.end)
        || (dy < 0 && selectionStart === selectionEnd && !value.slice(0, selectionStart).includes('\n'))
        || (dy > 0 && selectionStart === selectionEnd && !value.slice(selectionEnd).includes('\n'));
      if (!leaves) return;
      const focus = shiftKey ? tableRange(table.style, selection.focus) : cell;
      const next = neighbourCell(table.cells, focus, dx, dy);
      event.preventDefault();
      if (!next) return;
      if (shiftKey) { save(); change({ ...selection, focus: next, selectText: undefined }); }
      else go(next, true);
      return;
    }
    if (several && (key === 'Delete' || key === 'Backspace')) {
      event.preventDefault();
      write(object.id, table.cells.filter(entry => entry.text && entry.row >= chosen.row && entry.row < chosen.row + chosen.rows
        && entry.column >= chosen.column && entry.column < chosen.column + chosen.columns)
        .map(({ row, column, text }) => ({ row, column, before: text, text: '' })));
    } else if (several && key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Écrire remplace le choix de plusieurs cellules par la première.
      change({ id: object.id, anchor: cell, focus: cell });
    }
  }

  return <div className="table-cells" ref={layer} style={{ width: object.w, height: object.h }}>
    <textarea ref={field} key={opened} className="table-cells__field" data-testid="table-cell-editor" spellCheck
      data-several={several || undefined} readOnly={several} maxLength={tableCellLimit}
      aria-label={several ? `Cellules ${String.fromCharCode(65 + chosen.column)}${chosen.row + 1} à ${String.fromCharCode(64 + chosen.column + chosen.columns)}${chosen.row + chosen.rows}`
        : `Cellule ${String.fromCharCode(65 + cell.column)}${cell.row + 1}`}
      value={current?.text ?? cell.text}
      onChange={event => {
        draft.current = { id: object.id, row: cell.row, column: cell.column, before: current?.before ?? cell.text, text: event.currentTarget.value,
          base: current ? current.base : object.text, refused: current?.refused };
        latestDraft.current?.(true);
        repaint(value => value + 1);
      }}
      // Changer de fenêtre n’abandonne pas un texte refusé : seul un départ de la cellule le fait.
      onBlur={() => { if (draft.current?.refused === undefined || draft.current.text !== draft.current.refused) save(); }}
      onKeyDown={press}
      onKeyUp={event => event.stopPropagation()}
      onPointerDown={event => {
        event.stopPropagation();
        if (several && !event.shiftKey) change({ id: object.id, anchor: cell, focus: cell });
      }}
      onDoubleClick={event => event.stopPropagation()}
      style={{ left: inner.x, top: inner.y, width: inner.width, height: inner.height,
        color: object.textColor ?? ink, fontFamily, fontSize: table.maxFont, fontStyle: object.fontStyle,
        fontWeight: object.fontWeight === 'bold' ? 700 : cell.row === 0 ? 675 : 500, textAlign: object.textAlign ?? 'left' }}/>
    <div className="table-cells__outline" aria-hidden="true" style={{ left: table.cellWidth * chosen.column, top: table.cellHeight * chosen.row,
      width: table.cellWidth * chosen.columns, height: table.cellHeight * chosen.rows }} data-several={several || undefined}/>
  </div>;
}
