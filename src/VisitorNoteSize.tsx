import { MoveDiagonal } from 'lucide-react';
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import type { CanvasNoteGeometry } from './Canvas';
import type { StickyShapeGeometry } from './use-visitor-notes';
import { stickySize, stickySizeOptions, type StickyFormat } from './sticky-appearance';
import './visitor-note-size.css';

type SizeDraft = { before: CanvasNoteGeometry; format: StickyFormat; shape?: StickyShapeGeometry; width: string; height: string };

function readDimension(text: string, previous: number) {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 1e6 && (value >= 16 || value === previous) ? value : null;
}

export default function VisitorNoteSize({ geometry, format, shape, disabled, open, onOpen, openFromMenu, resize, changeFormat }: {
  geometry: CanvasNoteGeometry;
  format: StickyFormat;
  shape?: StickyShapeGeometry;
  changeFormat?: (before: StickyShapeGeometry, format: StickyFormat) => boolean;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  openFromMenu: Ref<(focusFormat?: boolean) => void>;
  resize: (before: CanvasNoteGeometry, after: CanvasNoteGeometry) => boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const widthField = useRef<HTMLInputElement>(null);
  const formatField = useRef<HTMLButtonElement>(null);
  const focusFormat = useRef(false);
  const [draft, setDraft] = useState<SizeDraft>();
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    if (open) (focusFormat.current ? formatField.current ?? widthField.current : widthField.current)?.focus({ preventScroll: true });
  }, [open]);

  function show(focusSelectedFormat = false) {
    if (disabled) return;
    if (open) {
      (focusSelectedFormat ? formatField.current ?? widthField.current : widthField.current)?.focus({ preventScroll: true });
      return;
    }
    setError('');
    focusFormat.current = focusSelectedFormat;
    setDraft({ before: geometry, format, shape, width: String(geometry.w), height: String(geometry.h) });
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
    applyDimensions(w, h);
  }

  function applyDimensions(w: number, h: number) {
    if (!draft || disabled) return;
    const { before } = draft;
    const stale = format !== draft.format || geometry.x !== before.x || geometry.y !== before.y
      || geometry.w !== before.w || geometry.h !== before.h;
    if (!stale && ((w === before.w && h === before.h) || resize(before, { ...before, w, h }))) close();
    else setError('La taille n’a pas pu être appliquée. Fermez puis rouvrez le réglage pour actualiser la note.');
  }

  return <div className="visitor-note-size" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }}>
    <button ref={trigger} type="button" className="visitor-note-size__toggle" title="Taille du post-it" aria-label="Taille du post-it" aria-expanded={open}
      aria-controls={open ? id : undefined} disabled={disabled} onClick={open ? close : () => show()}><MoveDiagonal size={16} aria-hidden="true"/></button>
    {open && draft && <form id={id} className="visitor-note-size__form" aria-label="Dimensions du post-it" onSubmit={submit}
      onFocusCapture={event => {
        const panel = event.currentTarget;
        const top = panel.getBoundingClientRect().top + panel.clientTop;
        const target = event.target.getBoundingClientRect();
        if (target.top < top) panel.scrollTop += target.top - top;
        else if (target.bottom > top + panel.clientHeight) panel.scrollTop += target.bottom - top - panel.clientHeight;
      }}>
      {draft.shape && changeFormat && <fieldset className="visitor-note-format">
        <legend>Forme du post-it</legend>
        {([['rectangle', 'Rectangle'], ['square', 'Carré'], ['round', 'Rond']] as const).map(([format, label], index) => {
          const selected = draft.shape?.shape === 'ellipse' ? 'round' : draft.shape?.w === draft.shape?.h ? 'square' : 'rectangle';
          return <button key={format} ref={index === 0 ? formatField : undefined} type="button" className="button button-secondary"
            aria-pressed={selected === format} disabled={disabled} onClick={() => {
              if (draft.shape && changeFormat(draft.shape, format)) close();
              else setError('Le format n’a pas pu être appliqué. Fermez puis rouvrez le réglage pour actualiser la note.');
            }}>{label}</button>;
        })}
      </fieldset>}
      <label>Largeur<input ref={widthField} type="number" step="any" value={draft.width}
        onChange={event => setDraft({ ...draft, width: event.currentTarget.value })}/></label>
      <label>Hauteur<input type="number" step="any" value={draft.height}
        onChange={event => setDraft({ ...draft, height: event.currentTarget.value })}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="visitor-note-size__apply" disabled={disabled}>Appliquer la taille</button>
      <div className="visitor-note-size__presets" role="group" aria-label="Tailles prédéfinies du post-it">
        {stickySizeOptions.map(([size, label]) => {
          const { w, h } = stickySize(draft.format, size);
          const matching = w === geometry.w && h === geometry.h;
          return <button key={size} type="button" aria-pressed={size === 'original' ? undefined : matching}
            disabled={disabled} onClick={() => applyDimensions(w, h)}>{label}</button>;
        })}
      </div>
    </form>}
  </div>;
}
