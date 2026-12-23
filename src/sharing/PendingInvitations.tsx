import { Mail } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorText } from '../error-text';
import { Icon, IconButton } from '../ui';
import { invitationMail, roleRights, untilText } from './access';
import { invitationUrl, type Invitation, type InvitationsState } from './invitations';

/** Ce qui a été préparé et n’a pas encore servi, avec de quoi l’envoyer tant que cet onglet connaît le lien. `only` : seulement celles-ci. */
export function PendingInvitations({ state, boardName, only, notify }: { state: InvitationsState; boardName: string; only?: ReadonlySet<string>; notify: (message: string) => void }) {
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const section = useRef<HTMLElement>(null);
  const invitations = only ? state.invitations.filter(({ id }) => only.has(id)) : state.invitations;
  if (!invitations.length && !error) return state.failed && !only ? <p className="field-hint" role="status">Les invitations en attente n’ont pas pu être lues. <button type="button" className="text-button" onClick={state.refresh}>Réessayer</button></p> : null;

  async function cancel(invitation: Invitation) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const cancelled = await state.cancel(invitation);
      notify(cancelled ? 'Invitation annulée.' : 'Cette invitation a déjà servi ou expiré.');
      section.current?.closest('.share-view')?.querySelector<HTMLElement>('input, button')?.focus();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function copy({ id, token }: Invitation) {
    if (!token) return;
    try { await navigator.clipboard.writeText(invitationUrl(token)); setCopied(id); setError(''); }
    catch { setCopied(''); setError('La copie a été refusée par le navigateur. Ouvrez plutôt le message préparé.'); }
  }

  return <section ref={section} className="share-prepared" role="group" aria-label="Invitations en attente">
    <h3>Invitations en attente</h3>
    <ul>{invitations.map(invitation => {
      const until = untilText(invitation.expiresAt);
      const whom = invitation.email ? `de ${invitation.email}` : `« ${roleRights[invitation.role]} », ${until}`;
      return <li key={invitation.id}>
        <span><strong>{invitation.email ?? 'Lien d’invitation'}</strong><small>{roleRights[invitation.role]} · {until}</small></span>
        {invitation.token && <>
          <a className="button button-secondary" href={invitationMail({ ...invitation, url: invitationUrl(invitation.token), boardName })}><Mail size={15} aria-hidden="true"/> Écrire<span className="sr-only">{invitation.email ? ` à ${invitation.email}` : ' un courriel avec ce lien'}</span></a>
          <button type="button" className="button button-secondary" onClick={() => void copy(invitation)}><Icon name={copied === invitation.id ? 'check' : 'copy'} size={15}/>{copied === invitation.id ? 'Copiée' : 'Copier'}<span className="sr-only"> l’invitation {whom}</span></button>
        </>}
        <IconButton icon="trash" label={`Annuler l’invitation ${whom}`} disabled={busy} onClick={() => void cancel(invitation)}/>
      </li>;
    })}</ul>
    {invitations.length > 0 && <p className="field-hint">Chaque lien sert une seule fois, à la première personne qui l’ouvre.{invitations.some(item => !item.token)
      ? ' Un lien ne s’affiche qu’à sa création : s’il est perdu, annulez-le et invitez de nouveau.' : ''}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
