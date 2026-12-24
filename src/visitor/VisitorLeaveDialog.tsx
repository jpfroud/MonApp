import { useEffect } from 'react';
import { Dialog } from '../ui';
import { t } from '../i18n/text.ts';

/** Fermer la visite attend les derniers gestes. L’invité peut aussi partir sans eux. */
export default function VisitorLeaveDialog({ saving, leave, close }: { saving: boolean; leave: () => void; close: () => void }) {
  useEffect(() => { if (!saving) leave(); }, [saving]);
  return <Dialog title={t('Fermer la visite')} onClose={close}>
    <p>{t('Vos dernières modifications ne sont pas encore enregistrées. La visite se fermera dès qu’elles le seront.')}</p>
    <div className="dialog-actions visitor-leave-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Rester sur le tableau')}</button>
      <button type="button" className="button button-danger" onClick={leave}>{t('Fermer sans enregistrer')}</button>
    </div>
  </Dialog>;
}
