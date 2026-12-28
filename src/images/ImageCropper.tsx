import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Crop } from 'lucide-react';
import { imageCropAfterDrag, isImageCropRect, type ImageCropHandle, type ImageCropRect } from '../image-crop-geometry';
import { onPlacedIcons, sharpSource } from '../icon-library/placed-icons';
import type { BoardObject } from '../model';
import './images.css';
import { isReturnedTouch } from '../touch/pinch-handover';
import { t, tc } from '../i18n/text.ts';

const handles: Record<Exclude<ImageCropHandle, 'move'>, string> = {
  nw: t('Angle haut gauche'), n: t('Bord haut'), ne: t('Angle haut droit'), e: t('Bord droit'),
  se: t('Angle bas droit'), s: t('Bord bas'), sw: t('Angle bas gauche'), w: t('Bord gauche'),
};
const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
type Gesture = { id: number; handle: ImageCropHandle; crop: ImageCropRect; x: number; y: number; ratio: number };

/** Ce qui se passe pendant un recadrage, et comment en sortir. Il se tient hors de l’image, qui peut dépasser l’écran. */
export function CropBar({ status, error, whole, cancel, apply }: {
  status: string; error?: string; whole?: () => void; cancel: () => void; apply?: () => void;
}) {
  const leave = useRef(cancel);
  leave.current = cancel;
  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.target instanceof Element && event.target.closest('dialog,[role="menu"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      leave.current();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, []);
  return <div className="board-attention image-crop-bar" role="group" aria-label={t('Recadrage')}>
    <Crop size={16} aria-hidden="true"/>
    {error ? <span role="alert">{error}</span> : <span role="status">{status}</span>}
    {whole && <button type="button" className="button button-secondary" onClick={whole}>{t('Image entière')}</button>}
    <button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler')}</button>
    {apply && <button type="button" className="button button-primary" onClick={apply}>{tc('recadrage', 'Valider')}</button>}
  </div>;
}

/**
 * Recadrage sur l’image même, dans le repère du tableau : la partie retirée reste visible, pâlie.
 * Entrée ou un clic dehors valide, Échap annule. La molette et les boutons de zoom gardent leur effet.
 */
export default function ImageCropper({ image, sourceUrl, pixelWidth, pixelHeight, initialCrop, bar, surface, onConfirm, onClose }: {
  image: BoardObject;
  sourceUrl: string;
  pixelWidth: number;
  pixelHeight: number;
  initialCrop: ImageCropRect;
  /** Où placer les commandes. */
  bar: HTMLElement | null;
  surface: () => HTMLCanvasElement | null | undefined;
  onConfirm: (crop: ImageCropRect) => Promise<void>;
  onClose: () => void;
}) {
  const full = { left: 0, top: 0, width: pixelWidth, height: pixelHeight };
  const [crop, setCrop] = useState(initialCrop);
  const [loaded, setLoaded] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const kept = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const live = useRef(true);
  // Une icône ou un émoji se montre par son tracé ; la taille vient toujours de l’image enregistrée.
  const shown = useSyncExternalStore(onPlacedIcons, () => sharpSource(sourceUrl));
  const ready = loaded === 'ready' && !pending;
  // L’image du tableau est centrée dans son cadre : le serveur place le résultat de la même façon.
  const scale = Math.min(image.w / initialCrop.width, image.h / initialCrop.height);
  const place = { left: image.x + (image.w - initialCrop.width * scale) / 2 - initialCrop.left * scale,
    top: image.y + (image.h - initialCrop.height * scale) / 2 - initialCrop.top * scale,
    width: pixelWidth * scale, height: pixelHeight * scale };

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  useEffect(() => {
    const source = new Image();
    let current = true;
    source.onload = () => { if (current) setLoaded(source.naturalWidth === pixelWidth && source.naturalHeight === pixelHeight ? 'ready' : 'failed'); };
    source.onerror = () => { if (current) setLoaded('failed'); };
    source.src = sourceUrl;
    return () => { current = false; };
  }, [pixelHeight, pixelWidth, sourceUrl]);
  useEffect(() => { if (loaded === 'ready') kept.current?.focus({ preventScroll: true }); }, [loaded]);

  function change(next: ImageCropRect) {
    if (!isImageCropRect(next, full)) return;
    setCrop(next);
    setError('');
  }

  async function apply() {
    if (pending || gesture.current) return;
    if (loaded !== 'ready') { onClose(); return; }
    setPending(true);
    setError('');
    try {
      await onConfirm(crop);
      if (live.current) onClose();
    } catch (failure) {
      if (!live.current) return;
      setError(failure instanceof Error && failure.message || t('Le recadrage n’a pas pu être enregistré.'));
      setPending(false);
    }
  }
  function cancel() { if (!pending) onClose(); }

  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    // Le clic qui valide ne fait rien d’autre : il ne choisit pas un objet et n’arme pas un outil.
    let swallowed = false;
    const ours = (target: EventTarget | null) => target instanceof Element && (root.current?.contains(target) || target.closest('.image-crop-bar'));
    const press = (event: globalThis.PointerEvent) => {
      swallowed = false;
      if (event.button !== 0 || !event.isPrimary || isReturnedTouch(event) || ours(event.target) || event.target instanceof Element && event.target.closest('.board-navigation-area,[role="menu"],dialog')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      swallowed = true;
      void latest.current();
    };
    const click = (event: MouseEvent) => {
      if (!swallowed) return;
      swallowed = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Enter' || event.isComposing || event.target instanceof Element
        && event.target.closest('dialog,[role="menu"],.image-crop-bar button,.board-navigation-area')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void latest.current();
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('click', click, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key, true);
      // Le recadrage peut finir entre l’appui et le clic : celui-ci reste sans effet.
      window.setTimeout(() => window.removeEventListener('click', click, true));
    };
  }, []);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const forward = (event: WheelEvent) => {
      event.preventDefault();
      surface()?.dispatchEvent(new WheelEvent('wheel', event));
    };
    element.addEventListener('wheel', forward, { passive: false });
    return () => element.removeEventListener('wheel', forward);
  }, [surface]);

  function begin(event: PointerEvent<HTMLDivElement>) {
    const handle = event.target instanceof Element && event.target.closest<HTMLElement>('[data-crop-handle]');
    const width = root.current?.getBoundingClientRect().width;
    if (!ready || gesture.current || event.button !== 0 || !event.isPrimary || !handle || !width) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id: event.pointerId, handle: handle.dataset.cropHandle as ImageCropHandle, crop, x: event.clientX, y: event.clientY, ratio: pixelWidth / width };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (current?.id !== event.pointerId) return;
    change(imageCropAfterDrag(current.crop, full, current.handle, (event.clientX - current.x) * current.ratio, (event.clientY - current.y) * current.ratio, event.shiftKey));
  }
  function finish(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    move(event);
    gesture.current = null;
  }
  function interrupt(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    setCrop(gesture.current.crop);
    gesture.current = null;
  }
  function nudge(event: KeyboardEvent<HTMLDivElement>) {
    const arrow = arrows[event.key];
    const handle = event.target instanceof Element && event.target.closest<HTMLElement>('[data-crop-handle]')?.dataset.cropHandle as ImageCropHandle | undefined;
    if (!arrow || !handle || !ready || gesture.current || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    change(imageCropAfterDrag(crop, full, handle, arrow[0] * step, arrow[1] * step));
  }

  const size = t('{width} × {height} pixels gardés sur {pixelWidth} × {pixelHeight}', { width: crop.width, height: crop.height, pixelWidth, pixelHeight });
  const whole = crop.width === pixelWidth && crop.height === pixelHeight;
  return <div ref={root} className="image-cropper" data-yields-pinch="" data-testid="image-cropper" data-block-canvas-shortcuts="" style={place} aria-busy={pending || undefined}
    onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={interrupt} onLostPointerCapture={interrupt} onKeyDown={nudge}>
    <img className="image-cropper__removed" src={shown} alt="" draggable={false} referrerPolicy="no-referrer"/>
    <div ref={kept} className="image-cropper__kept" data-crop-handle="move" tabIndex={0} role="group" aria-label={t('Partie gardée de l’image')} aria-description={size}
      style={{ left: `${crop.left / pixelWidth * 100}%`, top: `${crop.top / pixelHeight * 100}%`, width: `${crop.width / pixelWidth * 100}%`, height: `${crop.height / pixelHeight * 100}%` }}>
      <div className="image-cropper__window"><img src={shown} alt="" draggable={false} referrerPolicy="no-referrer"
        style={{ left: `${-crop.left / crop.width * 100}%`, top: `${-crop.top / crop.height * 100}%`, width: `${pixelWidth / crop.width * 100}%`, height: `${pixelHeight / crop.height * 100}%` }}/></div>
      {ready && Object.entries(handles).map(([handle, label]) => <button key={handle} type="button" className="image-cropper__handle" data-crop-handle={handle} aria-label={label}/>)}
    </div>
    {bar && createPortal(<CropBar status={pending ? t('Enregistrement…') : `${crop.width} × ${crop.height} px`} cancel={cancel}
      error={loaded === 'failed' ? t('L’image originale n’a pas pu être affichée.') : error}
      whole={ready && !whole ? () => change(full) : undefined} apply={ready ? () => void apply() : undefined}/>, bar)}
  </div>;
}
