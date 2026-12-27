import { useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { dateTime, ListSearch, more, Pages, root, useListPath, usePanel } from './shared';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type State = { managed: boolean; suspended: boolean; directorySuspended: boolean; administrator: boolean };
type Account = State & { id: string; name: string; email: string; lastSession: number | null; spaces: number };
type AccountDetails = State & { id: string; name: string; email: string; memberships: { id: string; name: string; role: string }[] };

const suspendedState = (account: State) => account.suspended || account.directorySuspended;

function Details({ account, accountId, done, cancel }: { account: Account; accountId: string; done: (message: string) => void; cancel: () => void }) {
  const path = `${root}/accounts/${encodeURIComponent(account.id)}`;
  const { data, failure, refresh } = useRead<AccountDetails>(path, 'account', accountId, true);
  const { title, leave } = usePanel();
  const [confirming, setConfirming] = useState(false);
  const action = useAction();
  const own = account.id === accountId;
  const owned = data?.memberships.filter(({ role }) => role === 'owner') ?? [];
  const reason = !data ? '' : own ? t('C’est votre compte : il se gère depuis « Mon compte ».')
    : data.administrator ? t('Cette personne administre Canevif. La personne qui l’exploite doit d’abord lui retirer ce rôle.')
      : data.managed && !data.suspended ? t('Ce compte est géré par l’annuaire de l’organisation : il se lit ici et se change dans l’annuaire.') : '';
  const suspend = (suspended: boolean) => action.run(signal => accountRequest(accountId)(`${path}/suspension`, signal, 'PUT', { suspended }),
    () => done(suspended ? t('Le compte de {name} est suspendu.', { name: account.name }) : t('Le compte de {name} est réactivé.', { name: account.name }))).then(() => setConfirming(false));
  return <SettingsBlock title={account.name} titleRef={title} className="application-panel">
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {data && <>
      <p className="workspace-help">{data.email}</p>
      <h3>{t('Espaces')}</h3>
      {data.memberships.length ? <ul className="application-memberships">{data.memberships.map(({ id, name, role }) => <li key={id}>{role === 'owner' ? t('{name}, propriétaire', { name }) : name}</li>)}</ul>
        : <p className="workspace-help">{t('Aucun espace.')}</p>}
      {reason && <p className="workspace-help">{reason}</p>}
      {confirming && <div className="share-confirm" role="group" aria-label={t('Confirmer la suspension')}>
        <p>{t('Le compte de {name} sera déconnecté partout, et cette personne ne pourra plus entrer. Ses liens visiteurs, invitations, jetons et intégrations seront retirés, et la réactivation ne les rendra pas. Ses tableaux restent ouverts aux autres.', { name: account.name })}
          {owned.length > 0 && <>{' '}{plural(owned.length, 'Cette personne possède {count} espace, à confier à quelqu’un d’autre dans sept jours au plus tôt.', 'Cette personne possède {count} espaces, à confier à quelqu’un d’autre dans sept jours au plus tôt.', { count: owned.length })}</>}</p>
        <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(false)}>{t('Annuler')}</button>
          <button type="button" className="button button-danger" autoFocus disabled={action.busy} onClick={() => void suspend(true)}>{t('Suspendre le compte')}</button></div>
      </div>}
      <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => { cancel(); leave(); }}>{t('Fermer')}</button>
        {!reason && !confirming && (data.suspended ? <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void suspend(false)}>{t('Réactiver')}</button> : <>
          <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => void action.run(signal => accountRequest(accountId)<{ endedCount: number }>(`${path}/sessions`, signal, 'DELETE'),
            ({ endedCount }) => done(endedCount ? plural(endedCount, '{count} session fermée pour {name}.', '{count} sessions fermées pour {name}.', { count: endedCount, name: account.name }) : t('{name} n’avait aucune session ouverte.', { name: account.name })))}>{t('Fermer ses sessions')}</button>
          <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(true)}>{t('Suspendre…')}</button></>)}</div>
    </>}
  </SettingsBlock>;
}

export default function ApplicationAccounts({ accountId }: { accountId: string }) {
  const list = useListPath('accounts');
  const { data, failure, refresh } = useRead<Account[]>(list.path, 'accounts', accountId, true);
  const [open, setOpen] = useState<Account | null>(null);
  const [notice, setNotice] = useState('');
  return <>
    <ListSearch label={t('Chercher un nom ou une adresse')} value={list.text} change={list.setText}/>
    <p className={notice ? 'workspace-help' : 'sr-only'} role="status">{notice}</p>
    {open && <Details key={open.id} account={open} accountId={accountId} cancel={() => setOpen(null)} done={message => { setOpen(null); setNotice(message); refresh(); }}/>}
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">{t('Chargement…')}</p>}
    {data && (data.length ? <ul className="application-list" aria-label={t('Comptes')}>{data.map(account => <li key={account.id}>
      <div><strong>{account.name}</strong><span className="admin-status" data-suspended={suspendedState(account) || undefined}>{suspendedState(account) ? t('Suspendu') : t('Actif')}</span>
        {account.managed && <span className="admin-status">{t('Annuaire')}</span>}{account.administrator && <span className="admin-status">{t('Administration générale')}</span>}
        <span>{account.email}</span>
        <small>{plural(account.spaces, '{count} espace', '{count} espaces', { count: account.spaces })} · {account.lastSession ? t('Dernière connexion encore ouverte : {value}', { value: dateTime.format(new Date(account.lastSession)) }) : t('Aucune session ouverte')}</small></div>
      <div className="button-row"><button type="button" className="button button-secondary" onClick={() => { setNotice(''); setOpen(account); }}>{rich('Voir<more> {name}</more>', { name: account.name, more })}</button></div>
    </li>)}</ul> : <p className="admin-empty">{t('Aucun compte ne correspond.')}</p>)}
    <Pages page={list.page} more={(data?.length ?? 0) >= 50} go={list.setPage}/>
  </>;
}
