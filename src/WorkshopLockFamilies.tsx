import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { stickyLockBatchLimit } from '../server/sticky-lock-batch.mjs';
import type { BoardObject } from './model';
import './workshop-lock-families.css';

const families = [
  ['sticky', 'Post-it'], ['text', 'Textes'], ['rect', 'Rectangles et formes'], ['ellipse', 'Ellipses'],
] as const;
type Family = typeof families[number][0];
export type LockFamiliesProps = {
  read: () => BoardObject[];
  selected: BoardObject[];
  select: (objects: BoardObject[]) => void;
  protect?: (filter: (object: BoardObject) => boolean) => void;
  apply: (objects: BoardObject[], locked: boolean) => void;
};

function matches(items: BoardObject[], others: BoardObject[]) {
  return items.length === others.length && items.every((object, index) => object === others[index]);
}
function quantity(count: number) {
  return count + (count === 1 ? ' objet' : ' objets');
}

function LockForm({ read, selected, select, apply, protect }: LockFamiliesProps) {
  const [checked, setChecked] = useState<Family[]>(() => families.map(([type]) => type));
  const [prepared, setPrepared] = useState<BoardObject[]>();
  // Return keyboard focus to a live control if an acknowledgement or a peer retires the active action.
  const form = useRef<HTMLFieldSetElement>(null);
  const transferFocus = useRef(false);
  const pressed = useRef<BoardObject[] | null>(null);
  const actionRef = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => { if (document.activeElement === button) transferFocus.current = true; };
  }, []);
  useLayoutEffect(() => {
    if (!transferFocus.current) return;
    transferFocus.current = false;
    const control = form.current?.querySelector<HTMLButtonElement>('button:enabled') ?? form.current?.querySelector('input');
    control?.focus({ preventScroll: true });
  });
  const eligible = read();
  const filter = (object: BoardObject) => checked.some(type => object.type === type);
  const items = eligible.filter(filter);
  const active = prepared && matches(prepared, selected) && matches(prepared, items);
  if (prepared && !active) setPrepared(undefined);
  const locked = items.filter(object => object.locked).length;
  const free = items.length - locked;
  const tooMany = items.length > stickyLockBatchLimit;
  function change(type: Family, enabled: boolean) {
    setPrepared(undefined);
    setChecked(current => enabled ? [...current, type] : current.filter(value => value !== type));
  }
  function submit(value: boolean) {
    if (!active || !prepared || !matches(prepared, read().filter(filter))) return;
    setPrepared(undefined);
    apply(prepared, value);
  }

  return <fieldset className="workshop-lock-families" ref={form} onMouseDown={event => {
    if (event.button === 0 && event.target instanceof HTMLButtonElement) {
      event.preventDefault();
      event.target.focus({ preventScroll: true });
    }
  }}>
    <legend>Objets à sélectionner</legend>
    {families.map(([type, label]) => {
      const count = eligible.filter(object => object.type === type).length;
      return <label key={type}>
        <input type="checkbox" checked={checked.includes(type)} aria-label={label}
          onChange={event => change(type, event.target.checked)}/>
        {label}<span>{count}</span>
      </label>;
    })}
    <p className="field-hint">Objets autonomes et visibles du tableau. Les groupes et le contenu des cadres sont exclus.</p>
    {tooMany && <p className="field-hint" role="status">{stickyLockBatchLimit} objets maximum. Affinez le choix des types.</p>}
    {active && prepared ? <div className="workshop-lock-families__actions">
      <p className="field-hint" role="status">{quantity(items.length)} dans la sélection. Tout membre éditeur peut retirer un verrou ordinaire.</p>
      {free > 0 && <button ref={actionRef} type="button" className="button button-primary" onClick={() => submit(true)}>Verrouiller {quantity(free)}</button>}
      {locked > 0 && <button ref={actionRef} type="button" className="button button-secondary" onClick={() => submit(false)}>Déverrouiller {quantity(locked)}</button>}
      {protect ? <button ref={actionRef} type="button" className="button button-secondary"
        onClick={() => { if (matches(prepared, read().filter(filter))) protect(filter); }}>Verrou d’animation</button>
        : <p className="field-hint">Un verrou d’animation empêche de modifier le lot entier.</p>}
    </div> : <button ref={actionRef} type="button" className="button button-secondary" disabled={!items.length || tooMany}
      onPointerDown={() => { pressed.current = items; }}
      onPointerCancel={() => { pressed.current = null; }}
      onBlur={() => { pressed.current = null; }}
      onKeyDown={event => {
        if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) pressed.current = items;
      }}
      onClick={() => {
        const intended = pressed.current ?? items;
        pressed.current = null;
        if (!items.length || tooMany || !matches(intended, read().filter(filter))) return;
        if (items.length > 1) setPrepared(items);
        select(items);
      }}>Sélectionner {quantity(items.length)}</button>}
  </fieldset>;
}

export default function WorkshopLockFamilies(props: LockFamiliesProps) {
  const [open, setOpen] = useState(false);
  return <details className="workshop-tool-options" onToggle={event => setOpen(event.currentTarget.open)}
    onCopy={event => event.stopPropagation()} onCut={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Delete' || event.key === 'Backspace') event.preventDefault();
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }
    }}>
    <summary>Verrouillage par type</summary>
    {open && <LockForm {...props}/>}
  </details>;
}
