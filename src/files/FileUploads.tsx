import { useCallback, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { X } from 'lucide-react';
import type { Point } from '../model';
import type { FileUpload } from './use-board-files';
import './files.css';
import { t } from '../i18n/text.ts';

/** Place des barres du tableau, en haut et en bas. */
const aboveBars = 72;
const belowBars = 124;

export type FileUploadsHandle = { refresh: () => void };

/** Fichiers en route, chacun à la place de sa future tuile ; un refus y reste jusqu’à ce qu’on le ferme. */
export default function FileUploads({ uploads, place, retry, dismiss, handle }: {
  uploads: readonly FileUpload[];
  /** Du tableau vers l’écran. */
  place: (point: Point) => Point;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
  handle: Ref<FileUploadsHandle>;
}) {
  const list = useRef<HTMLUListElement>(null);
  const position = useCallback(() => {
    const board = list.current;
    if (!board) return;
    const width = board.clientWidth;
    const height = board.clientHeight;
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const [index, card] of ([...board.children] as HTMLElement[]).entries()) {
      const upload = uploads[index];
      if (!upload) continue;
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const center = place({ x: upload.x + upload.w / 2, y: upload.y + upload.h / 2 });
      // Hors de la vue, la carte reste au bord : un refus ne doit pas passer inaperçu.
      const x = Math.max(8, Math.min(width - w - 8, center.x - w / 2));
      const lowest = height - h - belowBars;
      let y = Math.max(aboveBars, Math.min(lowest, center.y - h / 2));
      for (const other of placed) if (x < other.x + other.w && other.x < x + w && y < other.y + other.h && other.y < y + h) y = other.y + other.h + 8;
      if (y > lowest && placed.length) y = Math.max(aboveBars, Math.min(...placed.map(other => other.y)) - h - 8);
      placed.push({ x, y, w, h });
      card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }, [place, uploads]);
  useImperativeHandle(handle, () => ({ refresh: position }), [position]);
  useLayoutEffect(position);

  return <ul className="file-uploads" ref={list} aria-label={t('Fichiers en cours d’ajout')}>
    {uploads.map(({ id, name, state, progress, message }) => {
      const stopped = state === 'failed' || state === 'refused';
      const percent = Math.round(progress * 100);
      return <li key={id} className={stopped ? 'file-upload file-upload--stopped' : 'file-upload'}>
        <strong title={name}><bdi>{name}</bdi></strong>
        <button type="button" className="file-upload__close" aria-label={stopped ? t('Fermer {name}', { name }) : t('Annuler l’envoi de {name}', { name })} title={stopped ? t('Fermer') : t('Annuler l’envoi')} onClick={() => dismiss(id)}>
          <X size={16} aria-hidden="true"/></button>
        {stopped ? <p role="alert">{message}</p> : <>
          <progress max={100} value={state === 'waiting' ? 0 : percent} aria-label={t('Envoi de {name}', { name })}/>
          <p>{state === 'waiting' ? t('En attente') : percent < 100 ? t('Envoi · {percent} %', { percent }) : t('Enregistrement…')}</p>
        </>}
        {state === 'failed' && <button type="button" className="button button-secondary" onClick={() => retry(id)}>{t('Réessayer')}</button>}
      </li>;
    })}
  </ul>;
}
