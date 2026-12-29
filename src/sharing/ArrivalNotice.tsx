import { useState } from 'react';
import './sharing.css';
import { t } from '../i18n/text.ts';

/** Dit à la personne qui vient d’entrer par le lien ce que les autres voient d’elle ; au propriétaire qui essaie son lien (`kept`), qu’il n’a pas servi. Reste jusqu’à sa réponse. */
export function ArrivalNotice({ kept, onClose }: { kept?: 'board' | 'organization'; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  return open ? <div className="share-arrival" role="status">
    <p>{kept ? kept === 'board' ? t('Vous avez déjà accès à ce tableau. L’invitation reste valable pour une autre personne.')
      : t('Vous êtes déjà dans cet espace de travail. L’invitation reste valable pour une autre personne.')
      : t('Vous êtes maintenant membre de ce tableau. Les autres membres voient votre nom ; son propriétaire voit aussi votre adresse e-mail.')}</p>
    <button type="button" className="button button-secondary" onClick={() => { setOpen(false); onClose?.(); }}>{t('Compris')}</button>
  </div> : null;
}
