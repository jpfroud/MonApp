import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { imageCaptionHidden } from '../image-caption';
import type { BoardObject } from '../model';
import { onPlacedIcons, sharpSource } from '../icon-library/placed-icons';
import { movingGif, stillImage } from './gif';
import { isGifStopped } from './moving-images';
import './images.css';
import { t } from '../i18n/text.ts';

/** Agrandir davantage une petite image ne montrerait que ses pixels. Une icône, tracée, remplit l’écran. */
const largestScale = 3;

export const canViewImage = (object: BoardObject | undefined): object is BoardObject & { url: string } =>
  object?.type === 'image' && Boolean(object.url) && object.opacity !== 0;

/** Une image du tableau, seule et en grand. Échap, la croix ou un clic à côté la referme. */
export default function ImageViewer({ image, close, restoreFocus }: { image: BoardObject; close: () => void; restoreFocus: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const moves = useMemo(() => movingGif(image.url) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches, [image.url]);
  // Un GIF arrêté sur le tableau reste arrêté ici.
  const [paused, setPaused] = useState(() => isGifStopped(image.id));
  const sharp = useSyncExternalStore(onPlacedIcons, () => sharpSource(image.url ?? ''));
  const source = useMemo(() => moves && !paused ? image.url : stillImage(sharp), [image.url, moves, paused, sharp]);
  const scale = sharp === image.url ? largestScale : 1_000;
  const leave = useRef(restoreFocus);
  leave.current = restoreFocus;
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      leave.current();
    };
  }, []);
  const caption = imageCaptionHidden(image) ? '' : image.text?.trim();
  return <dialog ref={dialog} className="image-viewer" aria-label={t('Image en grand')} onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (!(event.target instanceof Element && event.target.closest('img,p'))) close(); }}>
    <img src={source} alt={image.imageAlt || caption || t('Image du tableau')} referrerPolicy="no-referrer" draggable={false}
      style={size && { width: `min(100vw - 48px, ${size.width * scale}px, (100vh - ${caption ? 150 : 80}px) * ${size.width / size.height})`, aspectRatio: `${size.width} / ${size.height}` }}
      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => setSize({ width, height })}/>
    {caption && <p>{caption}</p>}
    {moves && <button type="button" className="image-viewer__motion" aria-label={paused ? t('Relancer l’animation') : t('Arrêter l’animation')}
      title={paused ? t('Relancer l’animation') : t('Arrêter l’animation')} onClick={event => { event.stopPropagation(); setPaused(value => !value); }}>
      {paused ? <Play size={20} aria-hidden="true"/> : <Pause size={20} aria-hidden="true"/>}</button>}
    <button type="button" aria-label={t('Fermer')} title={t('Fermer')} onClick={close}><X size={22} aria-hidden="true"/></button>
  </dialog>;
}
