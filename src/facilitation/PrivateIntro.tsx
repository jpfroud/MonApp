import { useEffect, useRef } from 'react';
import { VenetianMask } from 'lucide-react';
import { useTypingPause } from './use-typing-pause';
import { t } from '../i18n/text.ts';

const settleDelay = 700;

/**
 * Explique le mode privé à chaque personne qui y écrit, au départ de la manche. Une saisie en cours continue sans être
 * coupée : la fenêtre attend qu’elle se termine, et ne vient plus si la personne a déjà posé une note privée.
 */
export default function PrivateIntro({ anonymous, done }: { anonymous: boolean; done: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = useTypingPause(settleDelay);
  useEffect(() => {
    const element = dialog.current;
    if (!ready || !element) return;
    element.showModal();
    element.focus({ preventScroll: true });
    return () => element.close();
  }, [ready]);
  if (!ready) return null;
  return <dialog ref={dialog} tabIndex={-1} className="voting-invitation" aria-labelledby="private-intro-title" aria-describedby="private-intro-text"
    onCancel={event => { event.preventDefault(); done(); }} onKeyDown={event => event.stopPropagation()}>
    <VenetianMask size={28} aria-hidden="true"/>
    <h2 id="private-intro-title">{t('Mode privé')}</h2>
    <div id="private-intro-text">
      <p>{t('Posez vos post-it, textes, formes, traits, images et tableaux : personne d’autre ne les voit avant la fin.')}</p>
      <p className="field-hint">{t('Ce qui était déjà là reste commun.')}{' '}{anonymous ? t('Les auteurs ne seront pas affichés.') : t('Le nom de chaque auteur sera affiché.')}</p>
    </div>
    <div className="voting-invitation__actions"><button type="button" className="button button-primary" onClick={done}>{t('J’ai compris')}</button></div>
  </dialog>;
}
