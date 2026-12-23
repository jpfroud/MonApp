import { UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Organization } from '../home/home-data';
import { organizationsPath } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import InviteDialog from './InviteDialog';
import { accountRequest, Feedback, useAction, useRead } from './shared';

/** Une invitation plus ancienne que cette liste n’a ni auteur ni date de création. */
type Invitation = { id: string; expiresAt: string; createdAt?: string; createdBy?: string; role?: 'guest' };
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

/** Les liens encore valables : le lien lui-même n’est gardé nulle part, il se révoque donc sans être montré. */
export default function AdminInvitations({ organization, accountId }: { organization: Organization; accountId: string }) {
  const path = `${organizationsPath}/${encodeURIComponent(organization.id)}/invites`;
  const { data: invites, failure, refresh } = useRead<Invitation[]>(path, 'invites', accountId, true);
  const [inviting, setInviting] = useState<HTMLButtonElement | null>(null);
  const [revoking, setRevoking] = useState<{ invite: Invitation; trigger: HTMLButtonElement } | null>(null);
  const [notice, setNotice] = useState('');
  const summary = useRef<HTMLParagraphElement>(null);

  return <>
    <div className="admin-toolbar"><button type="button" className="button button-primary" onClick={event => { setNotice(''); setInviting(event.currentTarget); }}>
      <UserPlus size={17} aria-hidden="true"/> Inviter</button></div>
    <Feedback error={failure?.message ?? ''} refresh={refresh}/>
    <p ref={summary} className="admin-summary" role="status" tabIndex={-1}>{notice && <>{notice} </>}{!invites ? !failure && 'Chargement des invitations…'
      : invites.length === 1 ? '1 invitation en attente' : invites.length ? `${invites.length} invitations en attente` : 'Aucune invitation en attente.'}</p>
    {!!invites?.length && <>
      <ul className="admin-invites" aria-label="Invitations en attente">{invites.map(invite => {
        const name = invite.id.slice(0, 8);
        return <li key={invite.id}>
          <div><strong>{invite.role === 'guest' ? 'Invitation d’invité' : 'Invitation'} {name}</strong>
            <span>{invite.createdAt ? <>Créée par <bdi>{invite.createdBy}</bdi> le <time dateTime={invite.createdAt}>{date.format(new Date(invite.createdAt))}</time></> : 'Auteur et date de création inconnus'}</span>
            <span>Valable jusqu’au <time dateTime={invite.expiresAt}>{date.format(new Date(invite.expiresAt))}</time></span></div>
          <button type="button" className="button button-secondary" aria-label={`Révoquer l’invitation ${name}`}
            onClick={event => { setNotice(''); setRevoking({ invite, trigger: event.currentTarget }); }}>Révoquer</button>
        </li>;
      })}</ul>
      <p className="field-hint">Chaque lien fait entrer une seule personne. Canevif ne garde pas le lien : pour le renvoyer, révoquez-le puis créez-en un autre.</p>
    </>}
    {revoking && <RevokeDialog invite={revoking.invite} path={path} accountId={accountId} restoreFocus={revoking.trigger} close={() => setRevoking(null)} refused={refresh}
      revoked={() => {
        // La boîte rend d’abord le focus au bouton d’une ligne qui va disparaître : le résumé le reçoit ensuite.
        flushSync(() => { setRevoking(null); setNotice('Invitation révoquée.'); });
        refresh();
        summary.current?.focus({ preventScroll: true });
      }}/>}
    {inviting && <InviteDialog organization={organization} accountId={accountId} restoreFocus={inviting} close={() => { setInviting(null); refresh(); }}/>}
  </>;
}

function RevokeDialog({ invite, path, accountId, restoreFocus, close, refused, revoked }: {
  invite: Invitation; path: string; accountId: string; restoreFocus: HTMLElement; close: () => void; refused: () => void; revoked: () => void;
}) {
  const action = useAction();
  useHeldAddress(action.busy);
  const cancel = useRef<HTMLButtonElement>(null);
  const revoke = async () => { if (!await action.run(signal => accountRequest(accountId)(`${path}/${invite.id}`, signal, 'DELETE'), revoked)) refused(); };
  return <Dialog title={"Révoquer cette invitation\u00a0?"} icon="people" initialFocus={cancel} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <p className="dialog-subtitle">Le lien de l’invitation {invite.id.slice(0, 8)} ne fera plus entrer personne. Les personnes déjà membres gardent leur accès.</p>
    <Feedback error={action.error}/>
    <div className="dialog-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={action.busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-danger" disabled={action.busy} onClick={() => void revoke()}>{action.busy ? 'Révocation…' : 'Révoquer'}</button></div>
  </Dialog>;
}
