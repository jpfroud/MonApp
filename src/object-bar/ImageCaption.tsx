import { useEffect, useRef, useState } from 'react';
import type { BoardObject } from '../model';
import { imageCaptionLimit } from '../image-caption';
import './image-caption.css';
import { t } from '../i18n/text.ts';

export type ImageCaptionText = { caption: string; description: string };

/** Légende et description d’une image : Entrée ou un clic dehors enregistre, Échap abandonne. */
export default function ImageCaption({ image, save, close }: {
  image: BoardObject;
  /** `opened` est l’image lue à l’ouverture : une légende changée entre-temps est refusée, pas écrasée. */
  save: (opened: BoardObject, next: ImageCaptionText) => void;
  close: () => void;
}) {
  const [opened] = useState(image);
  const [draft, setDraft] = useState<ImageCaptionText>({ caption: opened.text ?? '', description: opened.imageAlt ?? '' });
  const latest = useRef({ draft, save });
  latest.current = { draft, save };
  const abandoned = useRef(false);
  // La barre ferme le panneau dès la capture sur le document : l’abandon doit être connu avant.
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.isComposing) abandoned.current = true; };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, []);
  useEffect(() => () => {
    const { draft: next, save: write } = latest.current;
    if (!abandoned.current) write(opened, next);
  }, [opened]);
  return <form className="image-caption-form" onSubmit={event => { event.preventDefault(); close(); }}>
    <label>{t('Légende')}<input data-autofocus type="text" autoComplete="off" maxLength={imageCaptionLimit} placeholder={t('Ajouter une légende')}
      value={draft.caption} onChange={event => { const caption = event.currentTarget.value; setDraft(current => ({ ...current, caption })); }}/></label>
    <label>{t('Description')}<input type="text" autoComplete="off" maxLength={240} placeholder={t('Facultatif, lue par les lecteurs d’écran')}
      value={draft.description} onChange={event => { const description = event.currentTarget.value; setDraft(current => ({ ...current, description })); }}/></label>
    <button type="submit" className="sr-only">{t('Enregistrer la légende')}</button>
  </form>;
}
