import { Plus } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { TableRows } from '../table';
import { hiddenRanks } from '../table-view';
import type { TableStyle } from '../table-style';
import { checkedCell, columnChoices } from './dynamic-table';

interface Held { row: number; pointer: number; x: number; y: number; moved: boolean; dx: number; dy: number; over?: string }

/** Lignes d’un tableau rangées en colonnes d’après une colonne de choix. Déplacer une carte écrit ce choix dans sa ligne, pour tout le monde. */
export default function TableLanes({ rows, style, group, editable, scale, tab, move, add }: {
  rows: TableRows;
  style: TableStyle;
  group: number;
  editable: boolean;
  scale: () => number;
  tab: number;
  move: (row: number, value: string) => void;
  add: (value: string) => void;
}) {
  const [held, show] = useState<Held | null>(null);
  const live = useRef<Held | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const hold = (next: Held | null) => { live.current = next; show(next); };
  const { columns } = style.dynamic!;
  const masked = hiddenRanks(style.hidden?.rows, rows.length), maskedColumns = hiddenRanks(style.hidden?.columns, rows[0].length);
  const choices = columnChoices(rows, group, columns[group]?.list);
  const lanes = ['', ...choices].map(value => ({ value, label: value || 'Sans choix',
    lines: rows.flatMap((row, index) => index && !masked.has(index) && row.some(cell => cell.trim()) && row[group].trim() === value ? [index] : []) }));
  // Sans carte à ranger, « Sans choix » n’a rien à montrer.
  const shown = lanes.filter(({ value, lines }) => value || lines.length || !choices.length);

  function drag(event: PointerEvent<HTMLElement>) {
    const current = live.current;
    if (!current || event.pointerId !== current.pointer) return;
    event.stopPropagation();
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) <= 4) return;
    const over = [...root.current!.querySelectorAll<HTMLElement>('[data-lane]')].find(lane => {
      const box = lane.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX < box.right && event.clientY >= box.top - 20 && event.clientY < box.bottom + 20;
    })?.dataset.lane;
    hold({ ...current, moved: true, dx: dx / scale(), dy: dy / scale(), over });
  }
  function drop(event: PointerEvent<HTMLElement>) {
    if (event.type === 'pointerup') drag(event);
    const current = live.current;
    if (!current || event.pointerId !== current.pointer) return;
    event.stopPropagation();
    hold(null);
    if (event.type === 'pointerup' && current.moved && current.over !== undefined && current.over !== rows[current.row]?.[group].trim()) move(current.row, current.over);
  }
  function press(event: KeyboardEvent<HTMLElement>, row: number, value: string) {
    if (event.key === 'Escape' && live.current) { event.stopPropagation(); hold(null); return; }
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const next = shown[shown.findIndex(lane => lane.value === value) + step];
    if (!next || !editable) return;
    move(row, next.value);
    // La carte change de colonne : le clavier la suit.
    window.setTimeout(() => [...root.current?.querySelectorAll<HTMLElement>('[data-lane]') ?? []].find(lane => lane.dataset.lane === next.value)
      ?.querySelector<HTMLElement>(`[data-row="${row}"]`)?.focus({ preventScroll: true }), 60);
  }

  return <div className="table-lanes" ref={root} data-testid="table-lanes" data-dragging={held?.moved || undefined}
    onWheel={event => { if (!event.ctrlKey && !event.metaKey && event.currentTarget.scrollWidth > event.currentTarget.clientWidth) event.stopPropagation(); }}>
    {shown.map(({ value, label, lines }) => <section key={value} className="table-lanes__lane" data-lane={value} aria-label={label} data-over={held?.moved && held.over === value || undefined}>
      <h4><span>{label}</span><small>{lines.length}</small></h4>
      <ul>
        {lines.map(row => {
          const taken = held?.row === row && held.moved ? held : undefined;
          const details = rows[row].flatMap((cell, column) => column && column !== group && !maskedColumns.has(column) && cell.trim()
            ? [columns[column]?.kind === 'check' ? cell === checkedCell ? rows[0][column] || 'Fait' : '' : cell.trim()] : []).filter(Boolean);
          return <li key={row}><div className="table-lanes__card" role="group" tabIndex={tab} data-row={row} data-held={taken ? '' : undefined}
            aria-label={`${rows[row][0].trim() || 'Sans titre'}, ${label}${editable ? '. Flèches gauche et droite pour changer de colonne' : ''}`}
            style={taken && { transform: `translate(${taken.dx}px, ${taken.dy}px)` }}
            onPointerDown={editable ? event => {
              event.stopPropagation();
              if (event.button || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              hold({ row, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, dx: 0, dy: 0 });
            } : undefined} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop} onKeyDown={event => press(event, row, value)}>
            <strong>{rows[row][0].trim() || 'Sans titre'}</strong>{details.length > 0 && <span>{details.join(' · ')}</span>}
          </div></li>;
        })}
      </ul>
      {editable && <button type="button" className="table-lanes__add" tabIndex={tab} aria-label={`Ajouter une ligne dans « ${label} »`} onClick={() => add(value)}><Plus aria-hidden="true"/>Ajouter</button>}
    </section>)}
  </div>;
}
