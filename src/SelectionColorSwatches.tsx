import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ChevronDown, Palette } from 'lucide-react';

export const boardColorSwatches = [
  { value: '#bde9e1', label: 'Menthe' }, { value: '#f9e1a9', label: 'Sable' },
  { value: '#d8d2fc', label: 'Lilas' }, { value: '#f5c8d3', label: 'Rose' },
  { value: '#cbdcfa', label: 'Bleu' }, { value: '#e1ecb3', label: 'Citron' },
  { value: '#ffffff', label: 'Blanc' }, { value: '#c9d3e1', label: 'Gris' },
];

export function StickyColorControl({ activeColor, onChoose, disabled, open, setOpen, multiple = false, propertyValue }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
  multiple?: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  propertyValue?: string;
}) {
  const inProperties = propertyValue !== undefined;
  const title = inProperties ? 'Couleur' : multiple ? 'Couleur des post-it' : 'Couleur du post-it';
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const active = boardColorSwatches.find(swatch => swatch.value === activeColor);
  const description = inProperties ? `Couleur actuelle ${propertyValue.toLowerCase()}.`
    : active ? `Couleur actuelle ${active.label.toLowerCase()}.`
    : activeColor === null ? 'Plusieurs couleurs sont sélectionnées.' : 'Couleur personnalisée.';
  useLayoutEffect(() => {
    if (!open) return;
    const target = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus({ preventScroll: !inProperties });
  }, [open, inProperties]);

  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: !inProperties });
  }

  function handleKeys(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Tab') {
      // Check after native tab navigation. Pointer presses on neighbouring controls
      // must complete before an expanded palette changes the toolbar position.
      const trigger = button.current;
      requestAnimationFrame(() => {
        if (!trigger?.isConnected) return;
        const active = trigger.ownerDocument.activeElement;
        if (active !== trigger && !panel.current?.contains(active)) setOpen(false);
      });
      return;
    }
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    close();
  }

  return <>
    <button ref={button} type="button" className={inProperties ? 'sticky-color-trigger button button-secondary' : 'sticky-color-trigger'}
      aria-label={title} aria-description={description}
      title={title} aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled}
      onClick={() => open ? close() : setOpen(true)} onKeyDown={handleKeys}>
      {activeColor ? <span className="sticky-color-chip" style={{ backgroundColor: activeColor }} aria-hidden="true"/>
        : <Palette size={16} aria-hidden="true"/>}
      {inProperties && <><span>Couleur</span><span className="property-color-value">{propertyValue}</span></>}
      {(!inProperties || !disabled) && <ChevronDown size={12} aria-hidden="true"/>}
    </button>
    {open && <div ref={panel} id={id} className="sticky-colors-panel" role="group" aria-label={title} onKeyDown={handleKeys}>
      <SelectionColorSwatches activeColor={activeColor} disabled={disabled} onChoose={color => {
        onChoose(color);
        close();
      }}/>
    </div>}
  </>;
}

export function PropertyColorControl({ fill, disabled, onChoose }: {
  fill: string;
  disabled: boolean;
  onChoose: (color: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const color = fill.trim().toLowerCase();
  const activeColor = color === '#fff' ? '#ffffff' : color;
  const value = boardColorSwatches.find(swatch => swatch.value === activeColor)?.label
    ?? (activeColor === '#fff1a5' ? 'Jaune' : activeColor);
  return <div className="property-color">
    <StickyColorControl activeColor={activeColor} disabled={disabled} open={open && !disabled} setOpen={setOpen}
      propertyValue={value} onChoose={onChoose}/>
  </div>;
}

export default function SelectionColorSwatches({ activeColor, onChoose, disabled }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
}) {
  return <div className="selection-formatting__colors">
    {boardColorSwatches.map(({ value, label }) => <button key={value} type="button" className="selection-formatting__color"
      title={label} aria-label={`Appliquer la couleur ${label}`} aria-pressed={activeColor === value}
      style={{ '--selection-swatch': value } as CSSProperties} disabled={disabled} onClick={() => onChoose(value)}/>)}
  </div>;
}
