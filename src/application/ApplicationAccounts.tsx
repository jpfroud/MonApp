import { useState } from 'react';
import SettingsBlock, { accountRequest, Feedback, useAction, useRead } from '../admin/shared';
import { count, dateTime, ListSearch, Pages, root, useListPath } from './shared';

type State = { managed: boolean; suspended: boolean; directorySuspended: boolean; administrator: boolean };
type Account = State & { id: string; name: string; email: string; lastSession: number | null; spaces: number };
type AccountDetails = State & { id: string; name: string; email: string; memberships: { id: string; name: string; role: string }[] };

const suspendedState = (account: State) => account.suspended || account.directorySuspended;

function Details({ account, accountId, done, cancel }: { account: Account; accountId: string; done: (message: string) => void; cancel: () => void }) {
  const path = `${root}/accounts/${encodeURIComponent(account.id)}`;
  const { data, failure, refresh } = useRead<AccountDetails>(path, 'account', accountId, true);
  const [confirming, setConfirming] = useState(false);
  const action = useAction();
  const own = account.id === accountId;
  const owned = data?.memberships.filter(({ role }) => role === 'owner') ?? [];
  const reason = !data ? '' : own ? 'C’est votre compte : il se gère depuis « Mon compte ».'
    : data.administrator ? 'Cette personne administre Canevif. La personne qui l’exploite doit d’abord lui retirer ce rôle.'
      : data.managed && !data.suspended ? 'Ce compte est géré par l’annuaire de l’organisation : il se lit ici et se change dans l’annuaire.' : '';
  const suspend = (suspended: boolean) => action.run(signal => accountRequest(accountId)(`${path}/suspension`, signal, 'PUT', { suspended }),
    () => done(suspended ? `Le compte de ${account.name} est suspendu.` : `Le compte de ${account.name} est réactivé.`)).then(() => setConfirming(false));
  return <SettingsBlock title={account.name} className="application-panel">
    <Feedback error={action.error || (failure?.message ?? '')} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">Chargement…</p>}
    {data && <>
      <p className="workspace-help">{data.email}</p>
      <h3>Espaces</h3>
      {data.memberships.length ? <ul className="application-memberships">{data.memberships.map(({ id, name, role }) => <li key={id}>{name}{role === 'owner' ? ', propriétaire' : ''}</li>)}</ul>
        : <p className="workspace-help">Aucun espace.</p>}
      {reason && <p className="workspace-help">{reason}</p>}
      {confirming && <div className="share-confirm" role="group" aria-label="Confirmer la suspension">
        <p>Le compte de {account.name} sera déconnecté partout, et cette personne ne pourra plus entrer. Ses liens visiteurs, invitations, jetons et intégrations seront retirés, et la réactivation ne les rendra pas. Ses tableaux restent ouverts aux autres.
          {owned.length > 0 && ` Cette personne possède ${count(owned.length, 'espace')} , à confier à quelqu’un d’autre dans sept jours au plus tôt.`}</p>
        <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(false)}>Annuler</button>
          <button type="button" className="button button-danger" autoFocus disabled={action.busy} onClick={() => void suspend(true)}>Suspendre le compte</button></div>
      </div>}
      <div className="button-row"><button type="button" className="button button-secondary" disabled={action.busy} onClick={cancel}>Fermer</button>
        {!reason && !confirming && (data.suspended ? <button type="button" className="button button-primary" disabled={action.busy} onClick={() => void suspend(false)}>Réactiver</button> : <>
          <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => void action.run(signal => accountRequest(accountId)<{ endedCount: number }>(`${path}/sessions`, signal, 'DELETE'),
            ({ endedCount }) => done(endedCount ? `${count(endedCount, 'session fermée', 'sessions fermées')} pour ${account.name}.` : `${account.name} n’avait aucune session ouverte.`))}>Fermer ses sessions</button>
          <button type="button" className="button button-secondary" disabled={action.busy} onClick={() => setConfirming(true)}>Suspendre…</button></>)}</div>
    </>}
  </SettingsBlock>;
}

export default function ApplicationAccounts({ accountId }: { accountId: string }) {
  const list = useListPath('accounts');
  const { data, failure, refresh } = useRead<Account[]>(list.path, 'accounts', accountId, true);
  const [open, setOpen] = useState<Account | null>(null);
  const [notice, setNotice] = useState('');
  return <>
    <ListSearch label="Chercher un nom ou une adresse" value={list.text} change={list.setText}/>
    <p className={notice ? 'workspace-help' : 'sr-only'} role="status">{notice}</p>
    {open && <Details key={open.id} account={open} accountId={accountId} cancel={() => setOpen(null)} done={message => { setOpen(null); setNotice(message); refresh(); }}/>}
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    {!data && !failure && <p className="workspace-help" role="status">Chargement…</p>}
    {data && (data.length ? <ul className="application-list" aria-label="Comptes">{data.map(account => <li key={account.id}>
      <div><strong>{account.name}</strong><span className="admin-status" data-suspended={suspendedState(account) || undefined}>{suspendedState(account) ? 'Suspendu' : 'Actif'}</span>
        {account.managed && <span className="admin-status">Annuaire</span>}{account.administrator && <span className="admin-status">Administration générale</span>}
        <span>{account.email}</span>
        <small>{count(account.spaces, 'espace')} · {account.lastSession ? `Dernière connexion encore ouverte : ${dateTime.format(new Date(account.lastSession))}` : 'Aucune session ouverte'}</small></div>
      <div className="button-row"><button type="button" className="button button-secondary" onClick={() => { setNotice(''); setOpen(account); }}>Voir<span className="sr-only"> {account.name}</span></button></div>
    </li>)}</ul> : <p className="admin-empty">Aucun compte ne correspond.</p>)}
    <Pages page={list.page} more={(data?.length ?? 0) >= 50} go={list.setPage}/>
  </>;
}
