import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject, type ReactNode } from 'react';
import { ChevronDown, Palette } from 'lucide-react';
import { canonicalFillColor } from './canvas-object-style';
import { personalColorLimit, useAccountColorPalette } from './AccountColorPalette';

export const boardColorSwatches = [
  { value: '#bde9e1', label: 'Menthe' }, { value: '#f9e1a9', label: 'Sable' },
  { value: '#d8d2fc', label: 'Lilas' }, { value: '#f5c8d3', label: 'Rose' },
  { value: '#cbdcfa', label: 'Bleu' }, { value: '#e1ecb3', label: 'Citron' },
  { value: '#ffffff', label: 'Blanc' }, { value: '#c9d3e1', label: 'Gris' },
];

// Additional standard swatches shared by members and contributors.
export const extendedBoardColorSwatches = [
  { value: '#fff1a5', label: 'Jaune' }, { value: '#ffc89b', label: 'Abricot' },
  { value: '#f6a99d', label: 'Corail' }, { value: '#efa9c4', label: 'Framboise' },
  { value: '#ffe0cf', label: 'Pêche' }, { value: '#f5b5e3', label: 'Pivoine' },
  { value: '#e9c4f4', label: 'Lavande' }, { value: '#b7c2ef', label: 'Iris' },
  { value: '#b7e5f4', label: 'Glacier' }, { value: '#9eddd7', label: 'Turquoise' },
  { value: '#bde4ae', label: 'Pistache' }, { value: '#c5d6b7', label: 'Sauge' },
  { value: '#e3dc9b', label: 'Olive claire' }, { value: '#f5d18c', label: 'Ocre clair' },
  { value: '#e7c7af', label: 'Argile' }, { value: '#efe8d6', label: 'Lin' },
  { value: '#33404b', label: 'Ardoise' },
];

export function boardColorName(value: string) {
  const color = canonicalFillColor(value);
  return boardColorSwatches.find(swatch => swatch.value === color)?.label
    ?? extendedBoardColorSwatches.find(swatch => swatch.value === color)?.label;
}

function focusColorControl(control: HTMLElement | null | undefined, preventScroll: boolean) {
  if (!control) return;
  const toolbar = control.closest<HTMLElement>('.selection-formatting--member, .monapp-canvas__rich-toolbar > .monapp-rich-text-toolbar');
  control.focus({ preventScroll: Boolean(toolbar) || preventScroll });
  if (toolbar && toolbar.scrollHeight > toolbar.clientHeight) {
    const visible = toolbar.getBoundingClientRect();
    const target = control.getBoundingClientRect();
    if (target.bottom > visible.bottom) toolbar.scrollTop += target.bottom - visible.bottom;
    else if (target.top < visible.top) toolbar.scrollTop -= visible.top - target.top;
  }
}

export function StickyColorControl({ activeColor, onChoose, disabled, open, setOpen, multiple = false, target, propertyValue, externalTrigger, panelId, label, unavailable, allowTransparent = false, keepTriggerFocusable = false }: {
  activeColor: string | null;
  onChoose: (color: string) => void;
  disabled?: boolean;
  multiple?: boolean;
  target?: 'shape' | 'text' | 'stroke';
  label?: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  propertyValue?: string;
  externalTrigger?: RefObject<HTMLElement | null>;
  panelId?: string;
  unavailable?: string;
  allowTransparent?: boolean;
  keepTriggerFocusable?: boolean;
}) {
  const inProperties = propertyValue !== undefined;
  const preventScroll = !inProperties && !externalTrigger;
  const title = label ?? (target === 'text' ? 'Couleur du texte' : target === 'stroke' ? 'Couleur du contour'
    : inProperties ? 'Couleur' : target === 'shape' ? 'Couleur de remplissage' : multiple ? 'Couleur des post-it' : 'Couleur du post-it');
  const generatedId = useId();
  const id = panelId ?? generatedId;
  const customId = useId();
  const moreId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const customButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const morePanel = useRef<HTMLDivElement>(null);
  const manageButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const [custom, setCustom] = useState(false);
  const [more, setMore] = useState(false);
  const [managing, setManaging] = useState(false);
  const [managedColor, setManagedColor] = useState<string>();
  const [editingColor, setEditingColor] = useState<string>();
  const { palette, busy, message, save } = useAccountColorPalette(open && !disabled);
  const colors = palette?.colors ?? [];
  const managed = managedColor && colors.includes(managedColor) ? managedColor : colors[0];
  const active = activeColor !== null ? boardColorName(activeColor) : undefined;
  const description = inProperties ? `Couleur actuelle ${propertyValue.toLowerCase()}.`
    : allowTransparent && activeColor === '#00000000' ? 'Couleur transparente.'
    : active ? `Couleur actuelle ${active.toLowerCase()}.`
    : (target === 'text' || target === 'stroke' || allowTransparent) && activeColor ? `Couleur actuelle ${activeColor}.`
    : activeColor === null ? 'Plusieurs couleurs sont sélectionnées.' : 'Couleur personnalisée.';
  useLayoutEffect(() => {
    if (!open || disabled) {
      setCustom(false);
      setMore(false);
      setManaging(false);
      setManagedColor(undefined);
      setEditingColor(undefined);
      return;
    }
    const target = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    focusColorControl(target, preventScroll);
  }, [open, disabled, preventScroll]);

  useLayoutEffect(() => {
    if (custom || !restoreEditFocus.current) return;
    restoreEditFocus.current = false;
    const activeElement = document.activeElement;
    if (!open || disabled || activeElement !== document.body && !panel.current?.contains(activeElement)) return;
    const target = editButton.current && !editButton.current.disabled ? editButton.current
      : manageButton.current && !manageButton.current.disabled ? manageButton.current : customButton.current;
    focusColorControl(target, preventScroll);
  }, [custom, open, disabled, preventScroll]);

  useLayoutEffect(() => {
    if (!open || disabled || !more) return;
    const target = morePanel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? morePanel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    focusColorControl(target, preventScroll);
  }, [open, disabled, more, preventScroll]);

  function closeMore() {
    setMore(false);
    focusColorControl(moreButton.current, preventScroll);
  }

  function close() {
    setOpen(false);
    focusColorControl(externalTrigger?.current ?? button.current, preventScroll);
  }

  function choose(value: string) {
    if (disabled) return;
    onChoose(value);
    close();
  }

  function closeCustom(restoreFocus = true) {
    restoreEditFocus.current = Boolean(editingColor) && restoreFocus;
    setCustom(false);
    setEditingColor(undefined);
    if (restoreFocus && !editingColor) focusColorControl(customButton.current, preventScroll);
  }

  async function remember(value: string) {
    if (!palette || busy || disabled || colors.includes(value)) return false;
    if (editingColor ? !colors.includes(editingColor) : colors.length >= personalColorLimit) return false;
    const next = editingColor ? colors.map(color => color === editingColor ? value : color) : [...colors, value];
    return save(next);
  }

  async function removeColor() {
    if (!managed || busy || disabled) return;
    const next = colors.filter(color => color !== managed);
    if (await save(next)) {
      setManagedColor(undefined);
      if (!next.length) {
        setManaging(false);
        if (document.activeElement === document.body) focusColorControl(customButton.current, preventScroll);
      } else if (document.activeElement === document.body) focusColorControl(manageButton.current, preventScroll);
    }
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
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    if (custom && event.currentTarget === panel.current) {
      closeCustom();
    } else if (more && event.currentTarget === panel.current) {
      closeMore();
    } else if (managing && manageButton.current && event.currentTarget === panel.current) {
      setManaging(false);
      focusColorControl(manageButton.current, preventScroll);
    } else close();
  }

  return <>
    {!externalTrigger && <button ref={button} type="button" className={inProperties ? 'sticky-color-trigger button button-secondary' : 'sticky-color-trigger'}
      aria-label={title} aria-description={unavailable ?? description}
      title={unavailable ? `${title} — ${unavailable}` : title} aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={!multiple && !keepTriggerFocusable && disabled} aria-disabled={(multiple || keepTriggerFocusable) && disabled || undefined}
      onClick={() => {
        if (disabled) return;
        if (open) close();
        else setOpen(true);
      }} onKeyDown={handleKeys}>
      {activeColor ? <span className={`sticky-color-chip${target === 'stroke' ? ' sticky-color-chip--stroke' : ''}${allowTransparent && activeColor === '#00000000' ? ' sticky-color-chip--transparent' : ''}`}
        style={target === 'stroke' ? { borderColor: activeColor } : { backgroundColor: activeColor }} aria-hidden="true"/>
        : <Palette size={16} aria-hidden="true"/>}
      {inProperties && <><span>{title}</span><span className="property-color-value">{propertyValue}</span></>}
      {(!inProperties || !disabled) && <ChevronDown size={12} aria-hidden="true"/>}
    </button>}
    {open && <div ref={panel} id={id} className="sticky-colors-panel" role="group" aria-label={title} onKeyDown={handleKeys}>
      <div className="sticky-color-options">
        {!custom && <>
          <SelectionColorSwatches activeColor={activeColor} disabled={disabled} onChoose={choose}/>
          {allowTransparent && <button type="button" className="button button-secondary sticky-color-custom-action" disabled={disabled}
            aria-pressed={activeColor === '#00000000'} onClick={() => choose('#00000000')}>Transparent</button>}
          <button ref={moreButton} type="button" className="button button-secondary sticky-color-custom-action sticky-color-more" disabled={disabled}
            aria-expanded={more} aria-controls={more ? moreId : undefined} onClick={() => {
              if (more) closeMore();
              else { setManaging(false); setMore(true); }
            }}>Plus de couleurs <ChevronDown size={12} aria-hidden="true"/></button>
        </>}
        <button ref={customButton} type="button" className="button button-secondary sticky-color-custom-action" disabled={disabled}
          aria-expanded={custom} aria-controls={custom ? customId : undefined} onClick={() => {
            if (custom) closeCustom();
            else { setEditingColor(undefined); setCustom(true); }
          }}>
          Couleur personnalisée
        </button>
        {!custom && more && <div ref={morePanel} id={moreId} className="extended-color-palette" role="group" aria-label="Couleurs supplémentaires">
          <SelectionColorSwatches swatches={extendedBoardColorSwatches} activeColor={activeColor} disabled={disabled} onChoose={choose}/>
        </div>}
        {!custom && colors.length > 0 && <div className="personal-color-palette" role="group" aria-label="Mes couleurs">
          <div className="personal-color-heading">
            <strong>Mes couleurs</strong>
            <button type="button" className="button button-secondary sticky-color-custom-action" ref={manageButton}
              aria-pressed={managing} disabled={disabled || busy} onClick={() => { setMore(false); setManaging(current => !current); }}>
              Gérer mes couleurs
            </button>
          </div>
          <div className="selection-formatting__colors personal-color-swatches">
            {colors.map(value => <button key={value} type="button" className="selection-formatting__color"
              title={value} aria-label={`${managing ? 'Sélectionner la couleur' : 'Appliquer ma couleur'} ${value}`}
              aria-pressed={(managing ? managed : activeColor) === value} disabled={disabled || managing && busy}
              style={{ '--selection-swatch': value } as CSSProperties} onClick={() => {
                if (managing) setManagedColor(value);
                else choose(value);
              }}/>)}
          </div>
          {managing && managed && <div className="personal-color-actions">
            <button type="button" className="button button-secondary sticky-color-custom-action" disabled={disabled || busy}
              aria-label={`Modifier la couleur ${managed}`} ref={editButton} onClick={() => {
                setEditingColor(managed);
                setCustom(true);
              }}>Modifier</button>
            <button type="button" className="button button-secondary sticky-color-custom-action" disabled={disabled || busy}
              aria-label={`Retirer la couleur ${managed}`} onClick={() => void removeColor()}>Retirer</button>
          </div>}
        </div>}
        {custom && !disabled && <CustomFillEditor key={editingColor ? 'edit' : 'custom'} id={customId} activeColor={editingColor ?? activeColor}
          inProperties={!preventScroll} choose={choose} editing={Boolean(editingColor)} busy={busy}
          remember={palette ? remember : undefined} remembered={(value, closeEditor, restoreFocus) => {
            setManagedColor(value);
            if (closeEditor) closeCustom(restoreFocus);
            else if (editingColor) setEditingColor(value);
          }} saveDisabled={value => colors.includes(value)
            || (editingColor ? !colors.includes(editingColor) : colors.length >= personalColorLimit)}/>}
        {message && <p className="personal-color-message" role="status">{message}</p>}
      </div>
    </div>}
  </>;
}

function normalizedHexFill(draft: string) {
  const hex = draft.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${hex.replace(/./g, digit => digit + digit)}`;
  return '';
}

function CustomFillEditor({ id, activeColor, inProperties, choose, editing = false, remember, remembered, busy = false, saveDisabled = () => false }: {
  id: string;
  activeColor: string | null;
  inProperties: boolean;
  choose: (value: string) => void;
  editing?: boolean;
  remember?: (value: string) => Promise<boolean>;
  remembered?: (value: string, closeEditor: boolean, restoreFocus: boolean) => void;
  busy?: boolean;
  saveDisabled?: (value: string) => boolean;
}) {
  const initialHex = normalizedHexFill(activeColor ?? boardColorSwatches[0].value);
  const [draft, setDraft] = useState(initialHex);
  const [sample, setSample] = useState(initialHex || boardColorSwatches[0].value);
  const hexInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const draftGeneration = useRef(0);
  const value = normalizedHexFill(draft);
  useLayoutEffect(() => {
    focusColorControl(hexInput.current, !inProperties);
    hexInput.current?.select();
  }, [inProperties]);

  function changeDraft(next: string) {
    draftGeneration.current++;
    setDraft(next);
    const color = normalizedHexFill(next);
    if (color) setSample(color);
  }

  async function saveColor() {
    if (!remember || busy || !value || saveDisabled(value)) return;
    const generation = draftGeneration.current;
    const saved = await remember(value);
    if (!hexInput.current?.isConnected) return;
    if (saved) {
      const activeElement = document.activeElement;
      const restoreFocus = activeElement === document.body || Boolean(form.current?.contains(activeElement));
      remembered?.(value, generation === draftGeneration.current, restoreFocus);
    } else if (document.activeElement === document.body) focusColorControl(hexInput.current, !inProperties);
  }

  return <form ref={form} id={id} className="sticky-color-custom-form" onSubmit={event => {
    event.preventDefault();
    if (!value) return;
    if (!editing) choose(value);
    else void saveColor();
  }}>
    <label>Hexadécimal<input ref={hexInput} value={draft} placeholder="#112233" maxLength={16}
      spellCheck={false} autoComplete="off" aria-invalid={Boolean(draft && !value)} onChange={event => changeDraft(event.currentTarget.value)}/></label>
    <input type="color" aria-label="Sélecteur de couleur" value={sample} onChange={event => changeDraft(event.currentTarget.value)}/>
    {editing ? <button type="submit" className="button button-primary sticky-color-custom-action"
      disabled={!value || !remember || busy || saveDisabled(value)}>Enregistrer</button>
      : <><button type="submit" className="button button-primary sticky-color-custom-action" disabled={!value}>Appliquer</button>
        {remember && <button type="button" className="button button-secondary sticky-color-custom-action"
          disabled={!value || busy || saveDisabled(value)} onClick={() => void saveColor()}>Mémoriser dans mes couleurs</button>}</>}
  </form>;
}

// A visitor's choices are limited to the session and object. This component never opens the account palette.
export function VisitorColorPalette({ id, title, activeColor, sampleColor = activeColor, disabled, choose, close, requestFocus, feedback, additionalControls }: {
  id: string;
  title: string;
  activeColor: string;
  sampleColor?: string;
  disabled: boolean;
  choose: (value: string) => void;
  close: () => void;
  requestFocus: (button: HTMLButtonElement) => void;
  feedback?: string;
  additionalControls?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const morePanel = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const customButton = useRef<HTMLButtonElement>(null);
  const moreId = useId();
  const customId = useId();
  const [more, setMore] = useState(false);
  const [custom, setCustom] = useState(false);

  function firstColor(group: HTMLDivElement | null) {
    return group?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      ?? group?.querySelector<HTMLButtonElement>('button:not(:disabled)');
  }

  useLayoutEffect(() => {
    const first = firstColor(panel.current);
    if (!disabled && first) requestFocus(first);
  }, [disabled, requestFocus]);

  useLayoutEffect(() => {
    if (more && !custom && !disabled) firstColor(morePanel.current)?.focus({ preventScroll: true });
  }, [more, disabled]);

  function closeMore() {
    setMore(false);
    moreButton.current?.focus({ preventScroll: true });
  }

  function closeCustom() {
    setCustom(false);
    customButton.current?.focus({ preventScroll: true });
  }

  return <div ref={panel} id={id} role="group" aria-label={title} className="visitor-color-palette sticky-colors-panel"
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (custom) closeCustom();
      else if (more) closeMore();
      else close();
    }}>
    <div className="sticky-color-options">
      {!custom && <>
        <SelectionColorSwatches activeColor={activeColor} disabled={disabled} onChoose={choose}/>
        <button ref={moreButton} type="button" className="button button-secondary sticky-color-custom-action sticky-color-more"
          disabled={disabled} aria-expanded={more} aria-controls={more ? moreId : undefined}
          onClick={() => more ? closeMore() : setMore(true)}>Plus de couleurs <ChevronDown size={12} aria-hidden="true"/></button>
      </>}
      <button ref={customButton} type="button" className="button button-secondary sticky-color-custom-action"
        disabled={disabled} aria-expanded={custom} aria-controls={custom ? customId : undefined}
        onClick={() => custom ? closeCustom() : setCustom(true)}>Couleur personnalisée</button>
      {!custom && more && <div ref={morePanel} id={moreId} className="extended-color-palette" role="group" aria-label="Couleurs supplémentaires">
        <SelectionColorSwatches swatches={extendedBoardColorSwatches} activeColor={activeColor} disabled={disabled} onChoose={choose}/>
      </div>}
      {custom && !disabled && <CustomFillEditor id={customId} activeColor={sampleColor} inProperties={false} choose={choose}/>}
      {feedback && <p className="form-error" role="alert">{feedback}</p>}
    </div>
    {additionalControls}
  </div>;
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
  const value = boardColorName(activeColor) ?? activeColor;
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
      title={label} aria-label={`Appliquer la couleur ${label}`} aria-pressed={activeColor === value}
      style={{ '--selection-swatch': value } as CSSProperties} disabled={disabled} onClick={() => onChoose(value)}/>)}
  </div>;
}
