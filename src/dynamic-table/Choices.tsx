import { Check } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';

export interface Choice { id: string; label: string; current?: boolean; danger?: boolean; /** Raison pour laquelle ce choix ne se prend pas. */ refused?: string; run: () => void }

/** Flèches, Début, Fin et Échap dans une liste de commandes. */
export function walkChoices(event: KeyboardEvent<HTMLElement>, close: () => void) {
  event.stopPropagation();
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input')];
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === 'Escape') { event.preventDefault(); close(); return; }
  if (event.target instanceof HTMLInputElement && event.key !== 'ArrowDown' && event.key !== 'ArrowUp' || event.target instanceof HTMLInputElement && event.target.type === 'date') return;
  const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : undefined;
  if (next === undefined) return;
  event.preventDefault();
  items[(next + items.length) % items.length]?.focus({ preventScroll: true });
}

/** `leave` : fermé par Échap, le menu rend le clavier à son bouton. */
export function ChoiceMenu({ label, choices, close, leave }: { label: string; choices: readonly Choice[]; close: () => void; leave: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    (list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector('button'))?.focus({ preventScroll: true });
    const press = (event: PointerEvent) => { if (!list.current?.parentElement?.contains(event.target as Node)) latest.current(); };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, []);
  return <div className="dynamic-table__menu" role="menu" aria-label={label} ref={list} onKeyDown={event => walkChoices(event, () => { close(); leave(); })}>
    {choices.map(({ id, label: name, current, danger, refused, run }) => <button type="button" key={id} role={current === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={current} aria-disabled={refused ? true : undefined} title={refused} data-danger={danger || undefined} onClick={() => { if (refused) return; close(); run(); }}><span>{name}{refused && <small>{refused}</small>}</span>{current && <Check aria-hidden="true"/>}</button>)}
  </div>;
}
