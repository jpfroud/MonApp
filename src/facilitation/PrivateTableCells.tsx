import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { BoardObject, Point } from '../model';
import { parseTableText, serializeTableText, tableCellLimit } from '../table';
import { layoutTable, nextCell, type TableCell } from '../table-style';
import { t } from '../i18n/text.ts';

/** Une cellule d’un tableau privé, écrite à sa place. Entrée ou Tab passe à la suivante, Échap rend la main au tableau. */
export default function PrivateTableCells({ object, from, save, close, refuse }: {
  object: BoardObject; from?: Point; save: (text: string) => void; close: (keep: boolean) => void; refuse: (message: string) => void;
}) {
  const { cells, inner } = useMemo(() => layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h }), [object.text, object.points, object.w, object.h]);
  const [cell, setCell] = useState<TableCell>(() => {
    const at = from && cells.find(({ x, y, width, height }) => from.x >= x && from.x < x + width && from.y >= y && from.y < y + height);
    return { row: at?.row ?? 0, column: at?.column ?? 0 };
  });
  const box = cells.find(({ row, column }) => row === cell.row && column === cell.column) ?? cells[0];
  const [draft, setDraft] = useState(box.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const written = useRef({ draft, cell: box, text: object.text });
  written.current = { draft, cell: box, text: object.text };
  const last = useRef(object.text);
  const base = useRef(object.text);
  if (base.current !== object.text) last.current = base.current = object.text;
  // Le tableau écrit entre-temps sur un autre appareil : une cellule que personne n’a touchée ici suit, une frappe reste.
  const under = useRef(box);
  if (under.current !== box) {
    const { current: before } = under;
    under.current = box;
    if (before.row === box.row && before.column === box.column && before.text !== box.text && draft === before.text) {
      setDraft(box.text);
      written.current.draft = box.text;
    }
  }
  function commit() {
    const { draft, cell, text } = written.current;
    if (draft === cell.text) return;
    try {
      const rows = parseTableText(text);
      const next = serializeTableText(rows.map((row, r) => row.map((value, c) => r === cell.row && c === cell.column ? draft : value)));
      // Quitter le champ puis le fermer ne compte qu’une fois dans l’annulation.
      if (next === last.current) return;
      last.current = next;
      save(next);
    } catch (error) { refuse(error instanceof Error ? error.message : t('Cette cellule n’a pas pu être gardée.')); }
  }
  const committing = useRef(commit);
  committing.current = commit;
  // Quelle que soit la façon de quitter le champ, ce qui est écrit reste.
  useLayoutEffect(() => () => committing.current(), []);
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); field.current?.select(); }, [cell]);
  function go(step: 1 | -1) {
    commit();
    const next = nextCell(cells, box, step);
    if (!next) { close(true); return; }
    setCell(next);
    setDraft(cells.find(({ row, column }) => row === next.row && column === next.column)?.text ?? '');
  }
  function onKeyDown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Tab' || event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); go(event.shiftKey ? -1 : 1); }
  }
  const { x, y, width, height } = inner(box);
  const style: CSSProperties = { left: x, top: y, width, height, fontSize: box.font, fontWeight: box.look.weight, textAlign: box.look.align, lineHeight: 1.35, background: box.paper, color: box.look.color ?? '#20324a' };
  return <textarea ref={field} className="private-cell" aria-label={t('Cellule ligne {row}, colonne {column} du tableau privé', { row: box.row + 1, column: box.column + 1 })} value={draft} maxLength={tableCellLimit} spellCheck style={style}
    onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onKeyDown={onKeyDown}
    onChange={event => setDraft(event.target.value)} onBlur={() => { if (document.hasFocus()) { commit(); close(false); } }}/>;
}
