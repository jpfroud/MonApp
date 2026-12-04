import { Type } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { stickyLabelFontSize } from './board-rich-text-canvas';
import { canvasInk, colorInput } from './canvas-object-style';
import type { BoardObject } from './model';
import type { VisitorNoteTextStyleChange } from './visitor-board-api';

const alignmentOptions = [['left', 'À gauche'], ['center', 'Centré'], ['right', 'À droite']] as const;
type TextAlign = typeof alignmentOptions[number][0];

export default function VisitorNoteTextStyle({ note, format, disabled, open, onOpen, update }: {
  note: BoardObject;
  format?: BoardLabelTextFormat;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  update: (change: VisitorNoteTextStyleChange) => boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const mode = useRef<HTMLSelectElement>(null);
  const returnFocus = useRef(false);
  const [sizeDraft, setSizeDraft] = useState<{ value: string; before: number }>();
  const [message, setMessage] = useState('');

  useLayoutEffect(() => {
    if (open) {
      mode.current?.focus({ preventScroll: true });
      return;
    }
    if (!returnFocus.current) return;
    returnFocus.current = false;
    const frame = requestAnimationFrame(() => {
      const button = trigger.current;
      if (!button) return;
      const next = button.disabled || getComputedStyle(button).visibility !== 'visible'
        ? button.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]') : button;
      next?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  function close() {
    returnFocus.current = true;
    onOpen(false);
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
    else setSizeDraft({ ...sizeDraft, before: note.fontSize ?? sizeDraft.before });
  }

  const bold = note.fontWeight === 'bold';
  const italic = note.fontStyle === 'italic';
  const fontSize = note.fontSize;
  return <div className="visitor-note-text-style" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }}>
    <button ref={trigger} type="button" className="visitor-note-text-style__toggle" title="Format du texte du post-it"
      aria-label="Format du texte du post-it" aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled}
      onClick={() => {
        if (open) close();
        else {
          setSizeDraft(undefined);
          setMessage('');
          onOpen(true);
        }
      }}><Type size={16} aria-hidden="true"/></button>
    {open && <div id={id} className="visitor-note-text-style__panel" role="group" aria-label="Format du texte">
      <label>Mode de taille du texte<select ref={mode} value={fontSize == null ? 'auto' : 'manual'}
        disabled={disabled} onChange={event => setMode(event.currentTarget.value)}>
        <option value="auto">Automatique</option><option value="manual">Manuelle</option>
      </select></label>
      <label>Alignement<select value={note.textAlign ?? 'center'} disabled={disabled} onChange={event =>
        apply({ field: 'textAlign', before: note.textAlign ?? null, after: event.currentTarget.value as TextAlign })}>
        {alignmentOptions.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      {fontSize != null && <form className="visitor-note-text-style__manual" onSubmit={submitSize} noValidate>
        <label>Taille du texte<input type="number" min="8" max="128" step="any" inputMode="decimal" disabled={disabled}
          value={sizeDraft?.value ?? fontSize} onChange={event =>
            setSizeDraft({ value: event.currentTarget.value, before: sizeDraft?.before ?? fontSize })}/></label>
        <button type="submit" disabled={disabled || !sizeDraft}>Appliquer</button>
      </form>}
      <div className="visitor-note-text-style__decorations">
        <button type="button" className="selection-formatting__bold" title="Gras" aria-label="Gras" aria-pressed={bold} disabled={disabled}
          onClick={() => apply({ field: 'fontWeight', before: note.fontWeight ?? null, after: bold ? 'normal' : 'bold' })}>G</button>
        <button type="button" className="selection-formatting__italic" title="Italique" aria-label="Italique" aria-pressed={italic} disabled={disabled}
          onClick={() => apply({ field: 'fontStyle', before: note.fontStyle ?? null, after: italic ? 'normal' : 'italic' })}>I</button>
      </div>
      <label>Couleur du texte<input type="color" disabled={disabled} value={colorInput(note.textColor, canvasInk)} onChange={event =>
        apply({ field: 'textColor', before: note.textColor ?? null, after: event.currentTarget.value })}/></label>
      {message && <p className="form-error" role="alert">{message}</p>}
    </div>}
  </div>;
}
