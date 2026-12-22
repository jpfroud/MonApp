import { ChevronDown, Type } from 'lucide-react';
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { stickyLabelFontSize } from './board-rich-text-canvas';
import { canvasInk, canonicalFillColor, colorInput, textStyle } from './canvas-object-style';
import type { BoardObject } from './model';
import { gridColorName } from './color-grid';
import { VisitorColorPalette } from './SelectionColorSwatches';
import type { VisitorNoteTextStyleChange } from './visitor-board-api';

const alignmentOptions = [['left', 'À gauche'], ['center', 'Centré'], ['right', 'À droite']] as const;
type TextAlign = typeof alignmentOptions[number][0];

export default function VisitorNoteTextStyle({ note, format, disabled, open, onOpen, openFromMenu, epoch, update, restoreFocus, effectiveInk }: {
  note: BoardObject;
  format?: BoardLabelTextFormat;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  openFromMenu: Ref<() => void>;
  epoch: symbol;
  effectiveInk?: string;
  update: (change: VisitorNoteTextStyleChange) => boolean;
  restoreFocus: (button: HTMLButtonElement) => void;
}) {
  const id = useId();
  const colorId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const colorTrigger = useRef<HTMLButtonElement>(null);
  const mode = useRef<HTMLSelectElement>(null);
  const [sizeDraft, setSizeDraft] = useState<{ value: string; before: number | null }>();
  const [message, setMessage] = useState('');
  const [colorSource, setColorSource] = useState<{ value: string; epoch: symbol; before: string | null;
    update: (change: VisitorNoteTextStyleChange) => boolean }>();
  const [colorFeedback, setColorFeedback] = useState('');
  const sticky = note.type === 'sticky';
  const title = sticky ? 'Format du texte du post-it' : 'Format du texte autonome';
  const activeColor = canonicalFillColor(effectiveInk ?? textStyle(note).textColor);
  const paletteOpen = open && !disabled && colorSource?.epoch === epoch;

  useLayoutEffect(() => {
    if (open) mode.current?.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    if (colorSource && !paletteOpen) {
      setColorSource(undefined);
      if (open && colorTrigger.current) restoreFocus(colorTrigger.current);
    }
  }, [colorSource, paletteOpen, open, restoreFocus]);

  function show() {
    if (disabled) return;
    if (open) {
      mode.current?.focus({ preventScroll: true });
      return;
    }
    setSizeDraft(undefined);
    setMessage('');
    onOpen(true);
  }

  useImperativeHandle(openFromMenu, () => show);

  function close() {
    setColorSource(undefined);
    if (trigger.current) restoreFocus(trigger.current);
    onOpen(false);
  }

  function closeColor() {
    if (colorTrigger.current) restoreFocus(colorTrigger.current);
    setColorSource(undefined);
  }

  function apply(change: VisitorNoteTextStyleChange) {
    if (disabled) return false;
    const changed = update(change);
    setMessage(changed ? '' : 'Le format a changé. Vérifiez la valeur, puis réessayez.');
    return changed;
  }

  function setMode(value: string) {
    setSizeDraft(undefined);
    const after = value === 'auto' ? null : Math.max(8, Math.min(128, stickyLabelFontSize(note, format)));
    apply({ field: 'fontSize', before: note.fontSize ?? null, after });
  }

  function submitSize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sizeDraft || disabled) return;
    const value = Number(sizeDraft.value);
    if (!sizeDraft.value.trim() || !Number.isFinite(value) || value < 8 || value > 128) {
      setMessage('Saisissez une taille de texte entre 8 et 128.');
      return;
    }
    if (apply({ field: 'fontSize', before: sizeDraft.before, after: value })) setSizeDraft(undefined);
    else setSizeDraft({ ...sizeDraft, before: note.fontSize ?? null });
  }

  const bold = note.fontWeight === 'bold';
  const italic = note.fontStyle === 'italic';
  const fontSize = note.fontSize;
  const effectiveSize = fontSize ?? (open && sticky ? Math.round(stickyLabelFontSize(note, format)) : textStyle(note).fontSize);
  return <div className="visitor-note-text-style" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }}>
    <button ref={trigger} type="button" className="visitor-note-text-style__toggle" title={title}
      aria-label={title} aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled}
      onClick={open ? close : show}><Type size={16} aria-hidden="true"/></button>
    {open && <div id={id} className="visitor-note-text-style__panel" role="group" aria-label="Format du texte"
      onFocusCapture={event => {
        // Keep focused controls inside this panel without scrolling the surrounding canvas.
        const panel = event.currentTarget;
        const top = panel.getBoundingClientRect().top + panel.clientTop;
        const target = event.target.getBoundingClientRect();
        if (target.top < top) panel.scrollTop += target.top - top;
        else if (target.bottom > top + panel.clientHeight) panel.scrollTop += target.bottom - top - panel.clientHeight;
      }}>
      {sticky && <label>Mode de taille du texte<select ref={mode} value={fontSize == null ? 'auto' : 'manual'}
        disabled={disabled} onChange={event => setMode(event.currentTarget.value)}>
        <option value="auto">Automatique</option><option value="manual">Manuelle</option>
      </select></label>}
      {sticky && <div className="visitor-note-text-style__quick-size" role="group" aria-label="Taille rapide du texte">
        {([-2, 2] as const).map(step => {
          const label = step > 0 ? 'Augmenter la taille du texte' : 'Réduire la taille du texte';
          const next = Math.max(8, Math.min(128, effectiveSize + step));
          return <button key={step} type="button" aria-label={label} title={label}
            disabled={disabled || (step < 0 ? next >= effectiveSize : next <= effectiveSize)}
            onClick={() => {
              if (apply({ field: 'fontSize', before: fontSize ?? null, after: next })) setSizeDraft(undefined);
            }}>A{step > 0 ? '+' : '−'}</button>;
        })}
        <button type="button" aria-label="Ajuster automatiquement la taille du texte" title="Ajuster automatiquement la taille du texte"
          aria-pressed={fontSize === undefined} disabled={disabled} onClick={() => {
            if (fontSize !== undefined && apply({ field: 'fontSize', before: fontSize, after: null })) setSizeDraft(undefined);
          }}>Auto</button>
      </div>}
      <label>Alignement<select ref={sticky ? undefined : mode} value={note.textAlign ?? (sticky ? 'center' : 'left')} disabled={disabled} onChange={event =>
        apply({ field: 'textAlign', before: note.textAlign ?? null, after: event.currentTarget.value as TextAlign })}>
        {alignmentOptions.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      {(!sticky || fontSize != null) && <form className="visitor-note-text-style__manual" onSubmit={submitSize} noValidate>
        <label>Taille du texte<input type="number" min="8" max="128" step="any" inputMode="decimal" disabled={disabled}
          value={sizeDraft?.value ?? fontSize ?? textStyle(note).fontSize} onChange={event =>
            setSizeDraft({ value: event.currentTarget.value, before: sizeDraft ? sizeDraft.before : fontSize ?? null })}/></label>
        <button type="submit" disabled={disabled || !sizeDraft}>Appliquer</button>
        {!sticky && fontSize != null && <button type="button" disabled={disabled} onClick={() => {
          if (apply({ field: 'fontSize', before: fontSize, after: null })) setSizeDraft(undefined);
        }}>Taille par défaut</button>}
      </form>}
      <div className="visitor-note-text-style__decorations">
        <button type="button" className="selection-formatting__bold" title="Gras" aria-label="Gras" aria-pressed={bold} disabled={disabled}
          onClick={() => apply({ field: 'fontWeight', before: note.fontWeight ?? null, after: bold ? 'normal' : 'bold' })}>G</button>
        <button type="button" className="selection-formatting__italic" title="Italique" aria-label="Italique" aria-pressed={italic} disabled={disabled}
          onClick={() => apply({ field: 'fontStyle', before: note.fontStyle ?? null, after: italic ? 'normal' : 'italic' })}>I</button>
      </div>
      <button ref={colorTrigger} type="button" className="visitor-note-text-style__color" disabled={disabled}
        aria-label="Couleur du texte" aria-description={`Couleur actuelle ${(gridColorName(activeColor) ?? activeColor).toLowerCase()}.`}
        aria-expanded={paletteOpen} aria-controls={paletteOpen ? colorId : undefined} onClick={() => {
          if (paletteOpen) closeColor();
          else {
            setColorFeedback('');
            setColorSource({ value: activeColor, epoch, before: note.textColor ?? null, update });
          }
        }}>
        <span className="sticky-color-chip" style={{ backgroundColor: activeColor }} aria-hidden="true"/>
        Couleur du texte <ChevronDown size={12} aria-hidden="true"/>
      </button>
      {paletteOpen && colorSource && <VisitorColorPalette id={colorId} title="Palette de couleur du texte"
        activeColor={colorSource.value} sampleColor={colorInput(colorSource.value, canvasInk)} disabled={disabled}
        requestFocus={restoreFocus} close={closeColor} feedback={colorFeedback} choose={color => {
          if (colorSource.update({ field: 'textColor', before: colorSource.before, after: color })) closeColor();
          else setColorFeedback('La couleur a changé. Fermez puis rouvrez la palette.');
        }}/>}
      {message && <p className="form-error" role="alert">{message}</p>}
    </div>}
  </div>;
}
