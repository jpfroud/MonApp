import { useEffect, useState } from 'react';
import { RequestBoardAccess } from '../AccessRequests';
import { t } from '../i18n/text.ts';
import { Dialog } from '../ui';
import { memberAddress, openAccount, type VisitorAccount } from './member-entry';

/** Demander à modifier depuis un lien en lecture. La demande part d’un compte : c’est à lui que le propriétaire donnera l’accès. */
export default function VisitorRequestDialog({ boardId, close }: { boardId: string; close: () => void }) {
  const [account, setAccount] = useState<VisitorAccount | null | 'failed'>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void openAccount(AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)])).catch(() => 'failed' as const)
      .then(found => { if (!controller.signal.aborted) setAccount(found); });
    return () => controller.abort();
  }, [attempt]);
  return <Dialog title={t('Demander à modifier')} icon="people" onClose={close}>
    {account === undefined ? <p className="dialog-subtitle" role="status">{t('Lecture de votre compte…')}</p> : account === 'failed'
      ? <p className="form-error" role="alert">{t('La réponse du serveur est indisponible.')} <button type="button" className="text-button" onClick={() => { setAccount(undefined); setAttempt(value => value + 1); }}>{t('Réessayer')}</button></p> : account ? <>
      <p className="dialog-subtitle">{t('La demande part du compte « {name} ». Le propriétaire du tableau verra son nom et son adresse.', { name: account.name })}</p>
      <RequestBoardAccess boardId={boardId} accountId={account.id} currentRole="viewer"/>
      <p className="field-hint">{t('Une fois la demande acceptée, le tableau paraîtra dans « Mes tableaux ».')}</p>
    </> : <>
      <p className="dialog-subtitle">{t('Modifier ce tableau demande un compte Canevif. Connectez-vous, puis demandez un accès au propriétaire.')}</p>
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>{t('Rester en visiteur')}</button>
        <a className="button button-primary" href={memberAddress(boardId)}>{t('Se connecter')}</a></div>
    </>}
  </Dialog>;
}
