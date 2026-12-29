import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { parseTableText, type TableRows } from '../table';
import { followCell, type TableStyle } from '../table-style';
import type { TableView } from './dynamic-table-style';
import { tableLanes } from './table-lanes';
import { t } from '../i18n/text.ts';

/** `seen` : contenu du tableau à l’appui. Il désigne la carte même si quelqu’un trie ou ajoute une ligne pendant le geste. */
interface Held { row: number; seen: string | undefined; pointer: number; x: number; y: number; moved: boolean; dx: number; dy: number; over?: string }

/** Lignes d’un tableau rangées en colonnes d’après une colonne de choix. Déplacer une carte écrit ce choix dans sa ligne, pour tout le monde. */
export default function TableLanes({ text, rows, style, group, view, editable, scale, tab, move, add }: {
  text: string | undefined;
  rows: TableRows;
  style: TableStyle;
  group: number;
  view?: TableView;
  editable: boolean;
  scale: () => number;
  tab: number;
  move: (row: number, value: string, seen: string | undefined) => void;
  add: (value: string) => void;
}) {
  const [held, show] = useState<Held | null>(null);
  const live = useRef<Held | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const following = useRef<{ row: number; value: string; at: number } | null>(null);
  const hold = (next: Held | null) => { live.current = next; show(next); };
  const shown = tableLanes(rows, style, group, view);
  const placeOf = ({ row, seen }: Held) => seen === text ? row : followCell(parseTableText(seen), rows, { row, column: group })?.row;
  const heldRow = held?.moved ? placeOf(held) : undefined;
  // La carte change de colonne quand l’écriture part : le clavier la suit alors, sauf s’il est déjà ailleurs.
  useEffect(() => {
    const next = following.current, active = document.activeElement;
    if (!next) return;
    // Refusé, le déplacement ne vient plus : la carte de quelqu’un d’autre ne prend pas le clavier.
    if (Date.now() - next.at > 5000) { following.current = null; return; }
    if (active && active !== document.body && !root.current?.contains(active)) { following.current = null; return; }
    const card = [...root.current?.querySelectorAll<HTMLElement>('[data-lane]') ?? []].find(({ dataset }) => dataset.lane === next.value)?.querySelector<HTMLElement>(`[data-row="${next.row}"]`);
    if (!card) return;
    following.current = null;
    card.focus({ preventScroll: true });
  });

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
    // Le contenu vu à l’appui part avec le geste : une carte modifiée ou retirée entre-temps se refuse, avec un message.
    if (event.type === 'pointerup' && current.moved && current.over !== undefined && current.over !== parseTableText(current.seen)[current.row]?.[group].trim()) move(current.row, current.over, current.seen);
  }
  function press(event: KeyboardEvent<HTMLElement>, row: number, value: string) {
    if (event.key === 'Escape' && live.current) { event.stopPropagation(); hold(null); return; }
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const next = shown[shown.findIndex(lane => lane.value === value) + step];
    if (!next || !editable) return;
    // Le premier déplacement n’est pas encore affiché : un second appui viserait l’ancienne colonne.
    if (following.current?.row === row && Date.now() - following.current.at < 1000) return;
    following.current = { row, value: next.value, at: Date.now() };
    move(row, next.value, text);
  }

  return <div className="table-lanes" data-yields-pinch="" ref={root} data-testid="table-lanes" data-dragging={held?.moved || undefined}
    onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} onLostPointerCapture={drop}
    onWheel={event => { if (!event.ctrlKey && !event.metaKey && event.currentTarget.scrollWidth > event.currentTarget.clientWidth) event.stopPropagation(); }}>
    {shown.map(({ value, label, cards }) => <section key={value} className="table-lanes__lane" data-lane={value} aria-label={label} data-over={held?.moved && held.over === value || undefined}>
      <h4><span>{label}</span><small>{cards.length}</small></h4>
      <ul>
        {cards.map(({ row, title, details }) => {
          const taken = held && heldRow === row ? held : undefined;
          return <li key={row}><div className="table-lanes__card" role="group" tabIndex={tab} data-row={row} data-held={taken ? '' : undefined}
            aria-label={editable ? t('{title}, {label}. Flèches gauche et droite pour changer de colonne', { title, label }) : `${title}, ${label}`}
            style={taken && { transform: `translate(${taken.dx}px, ${taken.dy}px)` }}
            onPointerDown={editable ? event => {
              event.stopPropagation();
              if (event.button || !event.isPrimary) return;
              // La carte peut changer de colonne pendant le geste : c’est la vue qui le suit.
              root.current!.setPointerCapture(event.pointerId);
              hold({ row, seen: text, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, dx: 0, dy: 0 });
            } : undefined} onKeyDown={event => press(event, row, value)}>
            <strong>{title}</strong>{details.length > 0 && <span>{details.join(' · ')}</span>}
          </div></li>;
        })}
      </ul>
      {editable && <button type="button" className="table-lanes__add" tabIndex={tab} aria-label={t('Ajouter une ligne dans « {label} »', { label })} onClick={() => add(value)}><Plus aria-hidden="true"/>{t('Ajouter')}</button>}
    </section>)}
  </div>;
}
