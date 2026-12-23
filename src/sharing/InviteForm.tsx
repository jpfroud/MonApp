import { Mail } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { Icon, IconButton } from '../ui';
import { grantedRoles, invitationMail, roleRights, typedAddresses, type GrantedRole } from './access';
import { cancelInvitations, invitationUrl, type Invitation } from './invitations';

const mostAddresses = 20;
export const roleOptions = grantedRoles.map(role => <option key={role} value={role}>{roleRights[role]}</option>);

export function RoleSelect({ value, disabled, onChange, ...naming }: {
  value: GrantedRole; disabled?: boolean; onChange: (role: GrantedRole) => void; name?: string; 'aria-label': string;
}) {
  return <select {...naming} value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value as GrantedRole)}>
    {roleOptions}
  </select>;
}

/** Ajout direct quand l’instance l’accepte ; sinon, une invitation à usage unique par adresse, à transmettre soi-même. */
export function InviteForm({ boardId, boardName, accountId, request, directGrants, invitations, setInvitations, onMembers, notify }: {
  boardId: string; boardName: string; accountId: string; request: ApiRequest; directGrants: boolean;
  invitations: Invitation[]; setInvitations: (change: (current: Invitation[]) => Invitation[]) => void;
  onMembers: (members: Member[]) => void; notify: (message: string) => void;
}) {
  const hint = useId();
  const field = useRef<HTMLInputElement>(null);
  const [addresses, setAddresses] = useState('');
  const [role, setRole] = useState<GrantedRole>('editor');
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState<string[]>([]);
  const path = `/boards/${encodeURIComponent(boardId)}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const emails = typedAddresses(addresses);
    if (!emails.length) return;
    if (emails.length > mostAddresses) { setError(`${mostAddresses} adresses au plus à la fois.`); return; }
    setBusy(true);
    setError('');
    const left = [...emails];
    const refused: string[] = [];
    const used: string[] = [];
    let reason = '';
    const headers = { 'X-MonApp-Account': accountId };
    for (const email of emails) {
      try {
        if (directGrants) {
          const { members } = await request<{ members: Member[] }>(`${path}/share`, 'POST', { email, role }, undefined, headers);
          onMembers(members);
        } else {
          // Inviter de nouveau remplace : l’ancien lien, peut-être plus permissif, ne reste pas valable à côté du nouveau.
          const former = invitations.find(item => item.email.toLowerCase() === email.toLowerCase());
          if (former) {
            if (!await cancelInvitations(request, { boardId, accountId }, former.token)) used.push(email);
            setInvitations(current => current.filter(item => item !== former));
          }
          const { token } = await request<{ token: string }>(`${path}/invite`, 'POST', { role }, undefined, headers);
          setInvitations(current => [...current, { email, role, token, message: message ?? '' }]);
        }
        left.splice(left.indexOf(email), 1);
      } catch (failure) {
        refused.push(email);
        reason = errorText(failure);
        // Seule une adresse inconnue laisse une chance aux suivantes.
        if (!(typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 404)) break;
      }
    }
    setAddresses(left.join(', '));
    setError(refused.length ? emails.length > 1 ? `Non ajoutée : ${refused.join(', ')}. ${reason}` : reason : '');
    setJoined(used);
    if (left.length < emails.length) notify(directGrants ? 'Accès mis à jour.' : 'Invitation prête à envoyer.');
    setBusy(false);
  }

  async function cancel(invitation: Invitation) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const cancelled = await cancelInvitations(request, { boardId, accountId }, invitation.token);
      setInvitations(current => current.filter(item => item !== invitation));
      notify(cancelled ? 'Invitation annulée.' : 'Cette invitation a déjà servi ou expiré.');
      field.current?.focus();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function copy({ email, token }: Invitation) {
    try { await navigator.clipboard.writeText(invitationUrl(token)); setCopied(email); }
    catch { setCopied(''); setError('La copie a été refusée par le navigateur. Ouvrez plutôt le message préparé.'); }
  }

  return <section className="share-invite" aria-label="Inviter des personnes">
    <form onSubmit={submit}>
      <input ref={field} name="email" type="email" multiple required autoComplete="off" aria-label="Adresse e-mail" aria-describedby={hint} readOnly={busy}
        placeholder="Adresses séparées par des virgules" value={addresses} onChange={event => setAddresses(event.currentTarget.value)}/>
      <RoleSelect name="role" aria-label="Rôle" value={role} onChange={setRole} disabled={busy}/>
      <button className="button button-primary" aria-disabled={busy || undefined}>Inviter</button>
    </form>
    {directGrants ? <p id={hint} className="field-hint">Chaque personne doit avoir un compte Canevif.</p> : <>
      {message === null ? <button type="button" className="text-button" onClick={() => setMessage('')}>Ajouter un message</button>
        : <textarea aria-label="Message de l’invitation" rows={2} maxLength={500} placeholder="Message de l’invitation (facultatif)" value={message} autoFocus onChange={event => setMessage(event.currentTarget.value)}/>}
      <p id={hint} className="field-hint">Canevif n’envoie pas de courrier : il prépare une invitation, que vous transmettez.</p>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {joined.length > 0 && <p className="field-hint" role="status">L’invitation précédente de {joined.join(', ')} avait déjà servi ou expiré.
      Si cette personne est déjà dans la liste, changez son droit ci-dessous.</p>}
    {invitations.length > 0 && <div className="share-prepared" role="group" aria-label="Invitations prêtes">
      <ul>{invitations.map(invitation => <li key={invitation.email}>
        <span><strong>{invitation.email}</strong><small>{roleRights[invitation.role]}</small></span>
        <a className="button button-secondary" href={invitationMail({ ...invitation, url: invitationUrl(invitation.token), boardName })}><Mail size={15} aria-hidden="true"/> Écrire<span className="sr-only"> à {invitation.email}</span></a>
        <button type="button" className="button button-secondary" onClick={() => void copy(invitation)}><Icon name={copied === invitation.email ? 'check' : 'copy'} size={15}/>{copied === invitation.email ? 'Copiée' : 'Copier'}<span className="sr-only"> l’invitation de {invitation.email}</span></button>
        <IconButton icon="trash" label={`Annuler l’invitation de ${invitation.email}`} disabled={busy} onClick={() => void cancel(invitation)}/>
      </li>)}</ul>
      <p className="field-hint">Chaque lien sert une seule fois, dans les 24 heures, à la première personne qui l’ouvre.</p>
    </div>}
  </section>;
}
