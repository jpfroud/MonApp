import { useEffect, useId, useRef, useState, type ComponentType, type FormEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { imageCropAfterDrag, isImageCropRect, type ImageCropHandle, type ImageCropRect } from './image-crop-geometry';
import './image-crop-dialog.css';

export type { ImageCropRect } from './image-crop-geometry';

const fields = [['left', 'Gauche'], ['top', 'Haut'], ['width', 'Largeur'], ['height', 'Hauteur']] as const;
const handles: ImageCropHandle[] = ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se'];
type Draft = Record<keyof ImageCropRect, string>;
type Gesture = { id: number; handle: ImageCropHandle; crop: ImageCropRect; clientX: number; clientY: number;
  pixelsPerX: number; pixelsPerY: number };
type DialogProps = { title: string; onClose: () => void; dismissible?: boolean; wide?: boolean; children: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>; restoreFocus?: HTMLElement | null };

interface Props {
  DialogComponent: ComponentType<DialogProps>;
  restoreFocus?: HTMLElement | null;
  sourceUrl: string;
  pixelWidth: number;
  pixelHeight: number;
  initialCrop: ImageCropRect;
  onConfirm(crop: ImageCropRect): Promise<void>;
  onClose(): void;
}

function draftFrom({ left, top, width, height }: ImageCropRect): Draft {
  return { left: String(left), top: String(top), width: String(width), height: String(height) };
}

function readCrop({ left, top, width, height }: Draft): ImageCropRect {
  const numeric = (value: string) => value === '' ? NaN : Number(value);
  return { left: numeric(left), top: numeric(top), width: numeric(width), height: numeric(height) };
}

export function ImageCropDialog({ DialogComponent, restoreFocus, sourceUrl, pixelWidth, pixelHeight, initialCrop, onConfirm, onClose }: Props) {
  const full = { left: 0, top: 0, width: pixelWidth, height: pixelHeight };
  const [preview, setPreview] = useState(initialCrop);
  const [draft, setDraft] = useState(() => draftFrom(initialCrop));
  const [loaded, setLoaded] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const pendingRef = useRef(false);
  const mounted = useRef(true);
  const gesture = useRef<Gesture | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const help = useId();
  const invalidMessage = useId();
  const validSource = isImageCropRect(full, full);
  const entered = readCrop(draft);
  const valid = isImageCropRect(entered, full);
  const canInteract = validSource && loaded === 'ready' && !pending;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function apply(crop: ImageCropRect) {
    setPreview(crop);
    setDraft(draftFrom(crop));
    setError('');
  }

  function changeField(field: keyof ImageCropRect, value: string) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    setError('');
    const crop = readCrop(next);
    if (isImageCropRect(crop, full)) setPreview(crop);
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!canInteract || gesture.current || event.button !== 0 || !event.isPrimary
      || !(event.target instanceof Element) || !isImageCropRect(preview, full)) return;
    const target = event.target.closest<HTMLElement>('[data-crop-handle]');
    const handle = target?.getAttribute('data-crop-handle') as ImageCropHandle | undefined;
    if (!handle) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id: event.pointerId, handle, crop: preview, clientX: event.clientX, clientY: event.clientY,
      pixelsPerX: pixelWidth / bounds.width, pixelsPerY: pixelHeight / bounds.height };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    apply(imageCropAfterDrag(current.crop, full, current.handle, (event.clientX - current.clientX) * current.pixelsPerX,
      (event.clientY - current.clientY) * current.pixelsPerY, event.shiftKey));
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    moveDrag(event);
    gesture.current = null;
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    apply(current.crop);
  }

  function close() {
    if (!pendingRef.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canInteract || !valid || pendingRef.current || gesture.current) return;
    pendingRef.current = true;
    setPending(true);
    setError('');
    try {
      await onConfirm(entered);
      if (mounted.current) onClose();
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error && failure.message || 'Le recadrage n’a pas pu être enregistré.');
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  }

  const invalidSource = !validSource || loaded === 'failed';
  const visible = isImageCropRect(preview, full);
  return <DialogComponent title="Recadrer l’image" wide dismissible={!pending} onClose={close}
    initialFocus={firstField} restoreFocus={restoreFocus}>
    <form className="image-crop-form" noValidate onSubmit={submit} aria-busy={pending}>
      <p className="field-hint" id={help}>Glissez la sélection, un bord ou un angle. Maintenez Maj pour garder les proportions.</p>
      {validSource && <div className="image-crop-stage" data-testid="image-crop-preview" aria-hidden="true"
        style={{ aspectRatio: pixelWidth / pixelHeight, maxWidth: 'min(100%, calc(' + (pixelWidth / pixelHeight) + ' * min(46dvh, 29rem)))' }}
        onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={finishDrag}
        onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
        <img src={sourceUrl} alt="" draggable={false} referrerPolicy="no-referrer"
          onLoad={event => {
            const image = event.currentTarget;
            setLoaded(image.naturalWidth === pixelWidth && image.naturalHeight === pixelHeight ? 'ready' : 'failed');
          }} onError={() => setLoaded('failed')}/>
        {loaded === 'ready' && visible && <div className="image-crop-selection" data-crop-handle={pending ? undefined : 'move'}
          style={{ left: (preview.left / pixelWidth) * 100 + '%', top: (preview.top / pixelHeight) * 100 + '%',
            width: (preview.width / pixelWidth) * 100 + '%', height: (preview.height / pixelHeight) * 100 + '%' }}>
          {!pending && handles.map(handle => <span className="image-crop-handle" data-crop-handle={handle} key={handle}/>)}
        </div>}
      </div>}
      <fieldset className="image-crop-fields" aria-describedby={valid ? help : invalidMessage}>
        <legend>Zone conservée, en pixels</legend>
        {fields.map(([field, label], index) => <label key={field}>{label}
          <input ref={index === 0 ? firstField : undefined} type="number" step={1} min={index < 2 ? 0 : 1}
            max={field === 'width' || field === 'left' ? pixelWidth : pixelHeight} value={draft[field]}
            readOnly={pending} aria-invalid={!valid || undefined} onChange={event => changeField(field, event.currentTarget.value)}/>
        </label>)}
      </fieldset>
      {!valid && <p className="form-error" id={invalidMessage}>Saisissez des nombres entiers qui gardent la zone dans l’image.</p>}
      {invalidSource && <p className="form-error" role="alert">L’image originale n’a pas pu être affichée.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions image-crop-actions">
        <button type="button" className="button button-secondary image-crop-reset" disabled={!canInteract}
          onClick={() => apply(full)}>Restaurer l’image entière</button>
        <button type="button" className="button button-secondary" disabled={pending} onClick={close}>Annuler</button>
        <button type="submit" className="button button-primary" aria-disabled={!canInteract || !valid}>
          {pending ? 'Enregistrement…' : 'Appliquer le recadrage'}
        </button>
      </div>
    </form>
  </DialogComponent>;
}
