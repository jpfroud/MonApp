import { MoveDiagonal } from 'lucide-react';
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import type { CanvasNoteGeometry } from './Canvas';
import './visitor-note-size.css';

type SizeDraft = { before: CanvasNoteGeometry; width: string; height: string };

function readDimension(text: string, previous: number) {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 1e6 && (value >= 16 || value === previous) ? value : null;
}

export default function VisitorNoteSize({ geometry, disabled, open, onOpen, openFromMenu, resize }: {
  geometry: CanvasNoteGeometry;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  openFromMenu: Ref<() => void>;
  resize: (before: CanvasNoteGeometry, after: CanvasNoteGeometry) => boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const widthField = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<SizeDraft>();
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    if (open) widthField.current?.focus({ preventScroll: true });
  }, [open]);

  function show() {
    if (disabled) return;
    if (open) {
      widthField.current?.focus({ preventScroll: true });
      return;
    }
    setError('');
    setDraft({ before: geometry, width: String(geometry.w), height: String(geometry.h) });
    onOpen(true);
  }

  useImperativeHandle(openFromMenu, () => show);

  function close() {
    setDraft(undefined);
    onOpen(false);
    const button = trigger.current;
    const nextFocus = button?.disabled
      ? button.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]') : button;
    nextFocus?.focus({ preventScroll: true });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || disabled) return;
    const w = readDimension(draft.width, draft.before.w);
    const h = readDimension(draft.height, draft.before.h);
    if (w === null || h === null) {
      setError('Saisissez des dimensions entre 16 et 1 000 000.');
      return;
    }
    if ((w === draft.before.w && h === draft.before.h) || resize(draft.before, { ...draft.before, w, h })) close();
    else setError('La taille n’a pas pu être appliquée. Fermez puis rouvrez le réglage pour actualiser la note.');
  }

  return <div className="visitor-note-size" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }}>
    <button ref={trigger} type="button" className="visitor-note-size__toggle" title="Taille du post-it" aria-label="Taille du post-it" aria-expanded={open}
      aria-controls={open ? id : undefined} disabled={disabled} onClick={open ? close : show}><MoveDiagonal size={16} aria-hidden="true"/></button>
    {open && draft && <form id={id} className="visitor-note-size__form" aria-label="Dimensions du post-it" onSubmit={submit}>
      <label>Largeur<input ref={widthField} type="number" step="any" value={draft.width}
        onChange={event => setDraft({ ...draft, width: event.currentTarget.value })}/></label>
      <label>Hauteur<input type="number" step="any" value={draft.height}
        onChange={event => setDraft({ ...draft, height: event.currentTarget.value })}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="visitor-note-size__apply" disabled={disabled}>Appliquer la taille</button>
    </form>}
  </div>;
}
