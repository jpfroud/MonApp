import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { canonicalFillColor } from './canvas-object-style';
import { gridColorName } from './color-grid';
import ColorPanel from './object-bar/ColorPanel';
import { t } from './i18n/text.ts';

export const boardColorSwatches = [
  { value: '#bde9e1', label: t('Menthe') }, { value: '#f9e1a9', label: t('Sable') },
  { value: '#d8d2fc', label: t('Lilas') }, { value: '#f5c8d3', label: t('Rose') },
  { value: '#cbdcfa', label: t('Bleu') }, { value: '#e1ecb3', label: t('Citron') },
  { value: '#ffffff', label: t('Blanc') }, { value: '#c9d3e1', label: t('Gris') },
];

// Additional standard swatches shared by members and contributors.
export const extendedBoardColorSwatches = [
  { value: '#fff1a5', label: t('Jaune') }, { value: '#ffc89b', label: t('Abricot') },
  { value: '#f6a99d', label: t('Corail') }, { value: '#efa9c4', label: t('Framboise') },
  { value: '#ffe0cf', label: t('Pêche') }, { value: '#f5b5e3', label: t('Pivoine') },
  { value: '#e9c4f4', label: t('Lavande') }, { value: '#b7c2ef', label: t('Iris') },
  { value: '#b7e5f4', label: t('Glacier') }, { value: '#9eddd7', label: t('Turquoise') },
  { value: '#bde4ae', label: t('Pistache') }, { value: '#c5d6b7', label: t('Sauge') },
  { value: '#e3dc9b', label: t('Olive claire') }, { value: '#f5d18c', label: t('Ocre clair') },
  { value: '#e7c7af', label: t('Argile') }, { value: '#efe8d6', label: t('Lin') },
  { value: '#33404b', label: t('Ardoise') },
];

function focusColorControl(control: HTMLElement | null | undefined, preventScroll: boolean) {
  if (!control) return;
  const toolbar = control.closest<HTMLElement>('.selection-formatting--member, .canevif-canvas__rich-toolbar > .canevif-rich-text-toolbar');
  control.focus({ preventScroll: Boolean(toolbar) || preventScroll });
  if (toolbar && toolbar.scrollHeight > toolbar.clientHeight) {
    const visible = toolbar.getBoundingClientRect();
    const target = control.getBoundingClientRect();
    if (target.bottom > visible.bottom) toolbar.scrollTop += target.bottom - visible.bottom;
    else if (target.top < visible.top) toolbar.scrollTop -= visible.top - target.top;
  }
}

/** Couleur d’un objet hors de sa barre : même palette, dans le volet Propriétés ou sous le texte d’une cellule. */
export function StickyColorControl({ activeColor, onChoose, disabled, open, setOpen, target, propertyValue, externalTrigger, panelId, label }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
  target?: 'text' | 'stroke';
  label?: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  propertyValue?: string;
  externalTrigger?: RefObject<HTMLElement | null>;
  panelId?: string;
}) {
  const preventScroll = propertyValue === undefined && !externalTrigger;
  const title = label ?? (target === 'text' ? t('Couleur du texte') : target === 'stroke' ? t('Couleur du contour') : t('Couleur'));
  const generatedId = useId();
  const id = panelId ?? generatedId;
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || disabled) return;
    const target = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    focusColorControl(target, preventScroll);
  }, [open, disabled, preventScroll]);

  function close() {
    setOpen(false);
    focusColorControl(externalTrigger?.current ?? button.current, preventScroll);
  }

  function handleKeys(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Tab') {
      // Check after native tab navigation. Pointer presses on neighbouring controls
      // must complete before an expanded palette changes the toolbar position.
      const trigger = externalTrigger?.current ?? button.current;
      requestAnimationFrame(() => {
        if (!trigger?.isConnected) return;
        const active = trigger.ownerDocument.activeElement;
        if (active !== trigger && !panel.current?.contains(active)) setOpen(false);
      });
      return;
    }
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    event.preventDefault();
    close();
  }

  return <>
    {!externalTrigger && <button ref={button} type="button" className="sticky-color-trigger button button-secondary"
      aria-label={title} aria-description={t('Couleur actuelle {color}.', { color: propertyValue?.toLowerCase() ?? '' })} title={title}
      aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled}
      onClick={() => { if (open) close(); else setOpen(true); }} onKeyDown={handleKeys}>
      {activeColor && <span className={`sticky-color-chip${target === 'stroke' ? ' sticky-color-chip--stroke' : ''}`}
        style={target === 'stroke' ? { borderColor: activeColor } : { backgroundColor: activeColor }} aria-hidden="true"/>}
      <span>{title}</span><span className="property-color-value">{propertyValue}</span>
      {!disabled && <ChevronDown size={12} aria-hidden="true"/>}
    </button>}
    {open && <div ref={panel} id={id} className="sticky-colors-panel" role="group" aria-label={title} onKeyDown={handleKeys}>
      <ColorPanel value={activeColor} disabled={disabled} choose={value => { onChoose(value); close(); }}/>
    </div>}
  </>;
}

function normalizedHexFill(draft: string) {
  const hex = draft.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${hex.replace(/./g, digit => digit + digit)}`;
  return '';
}

function CustomFillEditor({ id, activeColor, choose }: {
  id: string;
  activeColor: string | null;
  choose: (value: string) => void;
}) {
  const initialHex = normalizedHexFill(activeColor ?? boardColorSwatches[0].value);
  const [draft, setDraft] = useState(initialHex);
  const [sample, setSample] = useState(initialHex || boardColorSwatches[0].value);
  const hexInput = useRef<HTMLInputElement>(null);
  const value = normalizedHexFill(draft);
  useLayoutEffect(() => {
    focusColorControl(hexInput.current, true);
    hexInput.current?.select();
  }, []);

  function changeDraft(next: string) {
    setDraft(next);
    const color = normalizedHexFill(next);
    if (color) setSample(color);
  }

  return <form id={id} className="sticky-color-custom-form" onSubmit={event => {
    event.preventDefault();
    if (value) choose(value);
  }}>
    <label>{t('Hexadécimal')}<input ref={hexInput} value={draft} placeholder="#112233" maxLength={16}
      spellCheck={false} autoComplete="off" aria-invalid={Boolean(draft && !value)} onChange={event => changeDraft(event.currentTarget.value)}/></label>
    <input type="color" aria-label={t('Sélecteur de couleur')} value={sample} onChange={event => changeDraft(event.currentTarget.value)}/>
    <button type="submit" className="button button-primary sticky-color-custom-action" disabled={!value}>{t('Appliquer')}</button>
  </form>;
}

export function PropertyColorControl({ color, target, label, disabled, onChoose, captureChoice = false }: {
  color: string;
  target?: 'text' | 'stroke';
  label?: string;
  disabled: boolean;
  onChoose: (color: string) => void;
  captureChoice?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const observedChoice = useRef(onChoose);
  const activeColor = canonicalFillColor(color);
  const value = gridColorName(activeColor) ?? activeColor;
  return <div className="property-color">
    <StickyColorControl activeColor={activeColor} target={target} label={label} disabled={disabled} open={open && !disabled} setOpen={next => {
      if (next) observedChoice.current = onChoose;
      setOpen(next);
    }} propertyValue={value} onChoose={captureChoice ? observedChoice.current : onChoose}/>
  </div>;
}

export default function SelectionColorSwatches({ activeColor, onChoose, disabled, swatches = boardColorSwatches }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
  swatches?: ReadonlyArray<{ value: string; label: string }>;
}) {
  return <div className="selection-formatting__colors">
    {swatches.map(({ value, label }) => <button key={value} type="button" className="selection-formatting__color"
      title={label} aria-label={t('Appliquer la couleur {label}', { label })} aria-pressed={activeColor === value}
      style={{ '--selection-swatch': value } as CSSProperties} disabled={disabled} onClick={() => onChoose(value)}/>)}
  </div>;
}
