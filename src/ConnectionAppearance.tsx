import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { SlidersHorizontal, TextCursorInput } from 'lucide-react';
import { useAppearanceButton } from './appearance-button';
import { connectionLabelStyle, connectionStyle } from './connection-line';
import { AppearanceNumber } from './ShapeAppearance';
import type { BoardObject, LineArrow, LinePattern, LineRoute } from './model';

export type ConnectionAppearancePatch = Partial<Pick<BoardObject, 'stroke' | 'strokeWidth' | 'lineRoute' | 'linePattern'
  | 'lineStartArrow' | 'lineEndArrow' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textColor'>>;

export function ConnectionAppearance({ line, mode, change, editLabel, open, setOpen, branchReset }: {
  line: BoardObject;
  mode: 'line' | 'label';
  change: (patch: ConnectionAppearancePatch) => boolean;
  editLabel: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  branchReset?: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const { bind: activate, reset } = useAppearanceButton();
  const isLabel = mode === 'label';
  const title = isLabel ? 'Format du libellé' : branchReset ? 'Apparence de la liaison de carte mentale' : 'Apparence du connecteur';
  const style = connectionStyle(line);
  const label = connectionLabelStyle(line);

  useLayoutEffect(() => {
    if (!open) return;
    cancelled.current = false;
    const first = panel.current?.querySelector<HTMLElement>('button, select, input');
    const toolbar = first?.closest<HTMLElement>('.selection-formatting--member');
    first?.focus({ preventScroll: true });
    if (first && toolbar && toolbar.scrollHeight > toolbar.clientHeight) {
      const visible = toolbar.getBoundingClientRect();
      const field = first.getBoundingClientRect();
      if (field.bottom > visible.bottom) toolbar.scrollTop += field.bottom - visible.bottom;
      else if (field.top < visible.top) toolbar.scrollTop -= visible.top - field.top;
    }
  }, [open]);

  function close() {
    cancelled.current = true;
    reset();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function keys(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const button = trigger.current;
      requestAnimationFrame(() => {
        if (!button?.isConnected) return;
        const active = button.ownerDocument.activeElement;
        if (active !== button && !panel.current?.contains(active)) setOpen(false);
      });
    }
  }

  return <>
    <button ref={trigger} type="button" className="shape-style-trigger" aria-label={title} title={title}
      aria-expanded={open} aria-controls={open ? id : undefined} onKeyDown={keys}
      onClick={() => open ? close() : setOpen(true)}>
      {isLabel ? <TextCursorInput size={16} aria-hidden="true"/> : <SlidersHorizontal size={16} aria-hidden="true"/>}
    </button>
    {open && <div ref={panel} id={id} role="group" aria-label={title} className="shape-style-panel connection-style-panel" onKeyDown={keys}>
      {isLabel ? <>
        <button type="button" className="connection-edit-label" onClick={() => { setOpen(false); editLabel(); }}>Modifier le libellé</button>
        <AppearanceNumber label="Taille du texte" value={label.size} min={8} max={128} step={1}
          cancelled={cancelled} change={fontSize => change({ fontSize })}/>
        <button type="button" aria-label="Gras" aria-pressed={line.fontWeight === 'bold'}
          {...activate(() => change({ fontWeight: line.fontWeight === 'bold' ? 'normal' : 'bold' }))}><strong>G</strong></button>
        <button type="button" aria-label="Italique" aria-pressed={line.fontStyle === 'italic'}
          {...activate(() => change({ fontStyle: line.fontStyle === 'italic' ? 'normal' : 'italic' }))}><em>I</em></button>
      </> : <>
        {!branchReset && (!line.fromId || line.fromId !== line.toId) && <label>Trajet<select value={style.lineRoute}
          onChange={event => change({ lineRoute: event.currentTarget.value as LineRoute })}>
          <option value="straight">Direct</option><option value="elbow">À angle droit</option><option value="curve">Courbe</option>
        </select></label>}
        <label>Trait<select value={style.linePattern} onChange={event => change({ linePattern: event.currentTarget.value as LinePattern })}>
          <option value="solid">Continu</option><option value="dashed">Tirets</option><option value="dotted">Pointillé</option>
        </select></label>
        <label>Flèche au départ<select value={style.lineStartArrow} onChange={event => change({ lineStartArrow: event.currentTarget.value as LineArrow })}>
          <option value="none">Aucune</option><option value="arrow">Flèche</option>
        </select></label>
        <label>Flèche à l’arrivée<select value={style.lineEndArrow} onChange={event => change({ lineEndArrow: event.currentTarget.value as LineArrow })}>
          <option value="none">Aucune</option><option value="arrow">Flèche</option>
        </select></label>
        <AppearanceNumber label="Épaisseur du trait" value={line.strokeWidth ?? 2.5} max={32} step={0.1}
          cancelled={cancelled} change={strokeWidth => change({ strokeWidth })}/>
        {branchReset && <button type="button" className="button button-secondary" onClick={branchReset}>Réinitialiser la liaison</button>}
      </>}
    </div>}
  </>;
}
