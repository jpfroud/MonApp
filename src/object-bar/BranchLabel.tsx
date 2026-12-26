import { useEffect, useRef, useState } from 'react';
import { mindMapLabelLength } from '../mind-map-tools/link-operations';
import './image-caption.css';
import { t } from '../i18n/text.ts';

/** Étiquette d’une liaison de carte mentale : Entrée ou un clic dehors enregistre, Échap abandonne, un champ vide la retire. */
export default function BranchLabel({ text, save, close }: { text: string; save: (text: string) => void; close: () => void }) {
  const [draft, setDraft] = useState(text);
  const latest = useRef({ draft, save, opened: text });
  latest.current = { ...latest.current, draft, save };
  const abandoned = useRef(false);
  // La barre ferme le panneau dès la capture sur le document : l’abandon doit être connu avant.
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.isComposing) abandoned.current = true; };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, []);
  useEffect(() => () => {
    const { draft: next, save: write, opened } = latest.current;
    if (!abandoned.current && next.trim() !== opened) write(next);
  }, []);
  return <form className="image-caption-form" onSubmit={event => { event.preventDefault(); close(); }}>
    <label>{t('Étiquette de la liaison')}<input data-autofocus type="text" autoComplete="off" maxLength={mindMapLabelLength} placeholder={t('Par exemple : car, donc, si…')}
      value={draft} onChange={event => setDraft(event.currentTarget.value)}/></label>
    <button type="submit" className="sr-only">{t('Enregistrer l’étiquette')}</button>
  </form>;
}
