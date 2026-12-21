import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { frameAppearance, type FrameAppearance as FrameStyle } from '../server/frame-appearance.mjs';
import { useAppearanceButton } from './appearance-button';
import { canonicalFillColor, colorInput } from './canvas-object-style';
import { StickyColorControl } from './SelectionColorSwatches';
import type { BoardObject } from './model';

const transparent = '#00000000';
const borderWidths = [0, 1, 2, 4, 8];

export function FrameAppearance({ frame, icon, change, busy }: {
  frame: BoardObject;
  icon: ReactNode;
  change: (patch: Partial<FrameStyle>) => void;
  busy: boolean;
}) {
  const controls = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const { bind, reset } = useAppearanceButton();
  const nativeChanges = useRef(new WeakMap<HTMLElement, typeof change>());
  const [details, setDetails] = useState<'fill' | 'stroke' | 'style'>();
  const colorChange = useRef(change);
  const open = details === 'style';
  const style = frameAppearance(frame);
  const widths = borderWidths.includes(style.strokeWidth) ? borderWidths : [...borderWidths, style.strokeWidth].sort((a, b) => a - b);
  function showColor(kind: 'fill' | 'stroke', next: boolean) {
    if (next) colorChange.current = change;
    setDetails(current => next ? kind : current === kind ? undefined : current);
  }
  useEffect(() => {
    if (!details) return;
    function closeOutside(event: MouseEvent) {
      if (event.target instanceof Node && !trigger.current?.closest('.selection-formatting')?.contains(event.target)) setDetails(undefined);
    }
    document.addEventListener('click', closeOutside, true);
    return () => document.removeEventListener('click', closeOutside, true);
  }, [details]);
  function bindValue(patch: (value: string) => Partial<FrameStyle>) {
    function observe(event: SyntheticEvent<HTMLInputElement | HTMLSelectElement>) {
      nativeChanges.current.set(event.currentTarget, change);
    }
    return {
      onFocus: observe,
      onPointerDown: observe,
      onChange(event: SyntheticEvent<HTMLInputElement | HTMLSelectElement>) {
        const target = event.currentTarget;
        const commit = nativeChanges.current.get(target) ?? change;
        nativeChanges.current.delete(target);
        commit(patch(target.value));
      },
    };
  }
  return <>
    <StickyColorControl target="shape" label="Couleur du fond de la zone" activeColor={canonicalFillColor(style.fill)} disabled={busy} allowTransparent keepTriggerFocusable
      open={details === 'fill'} setOpen={next => showColor('fill', next)} onChoose={fill => {
        if (canonicalFillColor(fill) !== canonicalFillColor(style.fill)) colorChange.current({ fill });
      }}/>
    <StickyColorControl target="stroke" label="Couleur du contour de la zone" activeColor={canonicalFillColor(style.stroke)} disabled={busy} allowTransparent keepTriggerFocusable
      open={details === 'stroke'} setOpen={next => showColor('stroke', next)} onChoose={stroke => {
        if (canonicalFillColor(stroke) !== canonicalFillColor(style.stroke)) colorChange.current({ stroke });
      }}/>
    <div className="frame-appearance__title" role="group" aria-label="Taille du titre">
      <button type="button" aria-disabled={busy || style.fontSize <= 8} aria-label="Réduire la taille du titre" title="Réduire la taille du titre"
        {...bind(() => { if (!busy && style.fontSize > 8) { setDetails(undefined); change({ fontSize: Math.max(8, style.fontSize - 2) }); } })}>A−</button>
      <button type="button" aria-disabled={busy || style.fontSize >= 96} aria-label="Augmenter la taille du titre" title="Augmenter la taille du titre"
        {...bind(() => { if (!busy && style.fontSize < 96) { setDetails(undefined); change({ fontSize: Math.min(96, style.fontSize + 2) }); } })}>A+</button>
    </div>
    <button className="frame-title-visibility" type="button" aria-label="Afficher le titre" title="Afficher ou masquer le titre"
      aria-pressed={!style.frameTitleHidden} aria-disabled={busy}
      {...bind(() => { if (!busy) { setDetails(undefined); change({ frameTitleHidden: !style.frameTitleHidden }); } })}>
      {style.frameTitleHidden ? <EyeOff size={17} aria-hidden="true"/> : <Eye size={17} aria-hidden="true"/>}
    </button>
    <button ref={trigger} type="button" className="frame-appearance-trigger" aria-label="Apparence de la zone"
      title="Apparence de la zone" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={() => setDetails(current => current === 'style' ? undefined : 'style')}>{icon}</button>
    {open && <div id={controls} className="frame-appearance" role="group" aria-label="Apparence de la zone" onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      reset();
      setDetails(undefined);
      trigger.current?.focus({ preventScroll: true });
    }}>
      <div className="frame-appearance__row">
        <label>Couleur du fond <input type="color" value={colorInput(style.fill, '#ffffff')} disabled={busy}
          {...bindValue(fill => ({ fill }))}/></label>
        <button type="button" aria-pressed={style.fill === transparent} disabled={busy}
          {...bind(() => change({ fill: style.fill === transparent ? '#ffffff' : transparent }))}>Fond transparent</button>
      </div>
      <div className="frame-appearance__row">
        <label>Couleur du contour <input type="color" value={colorInput(style.stroke, '#cfd2e4')} disabled={busy}
          {...bindValue(stroke => ({ stroke }))}/></label>
        <button type="button" aria-pressed={style.stroke === transparent} disabled={busy}
          {...bind(() => change({ stroke: style.stroke === transparent ? frameAppearance({ ...frame, stroke: undefined }).stroke : transparent }))}>
          Contour transparent
        </button>
      </div>
      <div className="frame-appearance__row">
        <label>Trait du contour <select value={style.linePattern} disabled={busy}
          {...bindValue(linePattern => ({ linePattern: linePattern as FrameStyle['linePattern'] }))}>
          <option value="solid">Continu</option>
          <option value="dashed">Tirets</option>
          <option value="dotted">Points</option>
        </select></label>
        <label>Épaisseur du contour <select value={style.strokeWidth} disabled={busy}
          {...bindValue(value => ({ strokeWidth: Number(value) }))}>
          {widths.map(width => <option key={width} value={width}>{width ? `${width} px` : 'Aucune'}</option>)}
        </select></label>
      </div>
    </div>}
  </>;
}
