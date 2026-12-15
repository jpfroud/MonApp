import { useId, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { ChevronDown, Palette } from 'lucide-react';

export const boardColorSwatches = [
  { value: '#bde9e1', label: 'Menthe' }, { value: '#f9e1a9', label: 'Sable' },
  { value: '#d8d2fc', label: 'Lilas' }, { value: '#f5c8d3', label: 'Rose' },
  { value: '#cbdcfa', label: 'Bleu' }, { value: '#e1ecb3', label: 'Citron' },
  { value: '#ffffff', label: 'Blanc' }, { value: '#c9d3e1', label: 'Gris' },
];

export function StickyColorControl({ activeColor, onChoose, disabled, open, setOpen, multiple = false }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
  multiple?: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const title = multiple ? 'Couleur des post-it' : 'Couleur du post-it';
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const active = boardColorSwatches.find(swatch => swatch.value === activeColor);
  const description = active ? `Couleur actuelle ${active.label.toLowerCase()}.`
    : activeColor === null ? 'Plusieurs couleurs sont sélectionnées.' : 'Couleur personnalisée.';
  useLayoutEffect(() => {
    if (!open) return;
    const target = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus({ preventScroll: true });
  }, [open]);

  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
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
    <button ref={button} type="button" className="sticky-color-trigger" aria-label={title} aria-description={description}
      title={title} aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled}
      onClick={() => open ? close() : setOpen(true)} onKeyDown={handleKeys}>
      {activeColor ? <span className="sticky-color-chip" style={{ backgroundColor: activeColor }} aria-hidden="true"/>
        : <Palette size={16} aria-hidden="true"/>}
      <ChevronDown size={12} aria-hidden="true"/>
    </button>
    {open && <div ref={panel} id={id} className="sticky-colors-panel" role="group" aria-label={title} onKeyDown={handleKeys}>
      <SelectionColorSwatches activeColor={activeColor} disabled={disabled} onChoose={color => {
        onChoose(color);
        close();
      }}/>
    </div>}
  </>;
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
