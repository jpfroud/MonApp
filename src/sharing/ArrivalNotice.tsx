import { useState } from 'react';
import './sharing.css';
import { t } from '../i18n/text.ts';

/** Dit à la personne qui vient d’entrer par le lien ce que les autres voient d’elle. Reste jusqu’à sa réponse. */
export function ArrivalNotice() {
  const [open, setOpen] = useState(true);
  return open ? <div className="share-arrival" role="status">
    <p>{t('Vous êtes maintenant membre de ce tableau. Les autres membres voient votre nom ; son propriétaire voit aussi votre adresse e-mail.')}</p>
    <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>{t('Compris')}</button>
  </div> : null;
}
