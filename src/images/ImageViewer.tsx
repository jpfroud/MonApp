import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { imageCaptionHidden } from '../image-caption';
import type { BoardObject } from '../model';
import { stillImage } from './gif';
import './images.css';

/** Agrandir davantage une petite image ne montrerait que ses pixels. */
const largestScale = 3;

export const canViewImage = (object: BoardObject | undefined): object is BoardObject & { url: string } =>
  object?.type === 'image' && Boolean(object.url) && object.opacity !== 0;

/** Une image du tableau, seule et en grand. Échap, la croix ou un clic à côté la referme. */
export default function ImageViewer({ image, close, restoreFocus }: { image: BoardObject; close: () => void; restoreFocus: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const source = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? stillImage(image.url ?? '') : image.url, [image.url]);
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
  return <dialog ref={dialog} className="image-viewer" aria-label="Image en grand" onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (!(event.target instanceof Element && event.target.closest('img,p'))) close(); }}>
    <img src={source} alt={image.imageAlt || caption || 'Image du tableau'} referrerPolicy="no-referrer" draggable={false}
      style={size && { maxWidth: `min(100%, ${size.width * largestScale}px)`, maxHeight: size.height * largestScale }}
      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => setSize({ width, height })}/>
    {caption && <p>{caption}</p>}
    <button type="button" aria-label="Fermer" title="Fermer" onClick={close}><X size={22} aria-hidden="true"/></button>
  </dialog>;
}
