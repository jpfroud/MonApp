import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { canonicalFillColor, colorInput } from './canvas-object-style';
import type { BoardObject } from './model';

type ShapeAppearancePatch = Partial<Pick<BoardObject, 'stroke' | 'strokeWidth' | 'opacity'>>;
const title = 'Contour et opacité de la forme';

export function ShapeAppearance({ shape, change, open, setOpen, showColor = true }: {
  shape: BoardObject;
  change: (patch: ShapeAppearancePatch) => boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  showColor?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancelDraft = useRef(false);
  const stroke = colorInput(canonicalFillColor(shape.stroke ?? shape.color ?? '#8065e9'), '#8065e9');
  const label = showColor ? title : 'Épaisseur du contour et opacité';

  useLayoutEffect(() => {
    if (!open) return;
    cancelDraft.current = false;
    panel.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    cancelDraft.current = true;
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleKeys(event: KeyboardEvent) {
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
    <button ref={trigger} type="button" className="shape-style-trigger" aria-label={label} title={label}
      aria-expanded={open} aria-controls={open ? id : undefined} onKeyDown={handleKeys}
      onClick={() => open ? close() : setOpen(true)}><SlidersHorizontal size={16} aria-hidden="true"/></button>
    {open && <div ref={panel} id={id} role="group" aria-label={label} className="shape-style-panel" onKeyDown={handleKeys}>
      {showColor && <label>Couleur du contour<input type="color" value={stroke} onChange={event => {
        const input = event.currentTarget;
        if (input.isConnected && !cancelDraft.current && input.value !== stroke) change({ stroke: input.value });
      }}/></label>}
      <AppearanceNumber label="Épaisseur du contour" value={shape.strokeWidth ?? 1.8} max={32} step={0.1}
        cancelled={cancelDraft} change={strokeWidth => change({ strokeWidth })}/>
      <AppearanceNumber label="Opacité (%)" value={Math.round((shape.opacity ?? 1) * 100)} max={100} step={1}
        cancelled={cancelDraft} change={opacity => change({ opacity: opacity / 100 })}/>
    </div>}
  </>;
}

export function AppearanceNumber({ label, value, min = 0, max, step, cancelled, change }: {
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  cancelled: { current: boolean };
  change: (value: number) => boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const submitted = useRef<number | null>(null);

  useLayoutEffect(() => {
    submitted.current = null;
    if (input.current) input.current.value = String(value);
  }, [value]);

  function commit(field: HTMLInputElement) {
    if (cancelled.current || !field.isConnected) return;
    const next = field.valueAsNumber;
    // Enter and the following blur can precede publication of the local scene.
    if (next === submitted.current) return;
    if (field.validity.valid && Number.isFinite(next) && next !== value && change(next)) {
      submitted.current = next;
      return;
    }
    field.value = String(value);
  }

  return <label>{label}<input ref={input} type="number" min={min} max={max} step={step} defaultValue={value}
    onBlur={event => commit(event.currentTarget)} onKeyDown={event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      commit(event.currentTarget);
    }}/></label>;
}
