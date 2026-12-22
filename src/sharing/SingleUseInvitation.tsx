import { useEffect, useRef, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest } from '../model';
import { Icon } from '../ui';
import { roleRights, type GrantedRole } from './access';
import { RoleSelect } from './InviteForm';
import { cancelInvitations, invitationUrl } from './invitations';

/** Lien d’invitation à remettre soi-même, sans connaître l’adresse de la personne. */
export function SingleUseInvitation({ boardId, accountId, request, onCancelAll }: {
  boardId: string; accountId: string; request: ApiRequest; onCancelAll: () => void;
}) {
  const [role, setRole] = useState<GrantedRole>('editor');
  const [invitation, setInvitation] = useState<{ url: string; role: GrantedRole } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const output = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (invitation && document.activeElement === trigger.current) output.current?.focus();
  }, [invitation]);

  /** Une adresse déjà transmise ne se retrouve pas une par une : le service ne garde que son empreinte. */
  async function cancelAll() {
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      const cancelled = await cancelInvitations(request, { boardId, accountId });
      setInvitation(null);
      onCancelAll();
      setStatus(cancelled ? cancelled === 1 ? '1 invitation annulée.' : `${cancelled} invitations annulées.` : 'Aucune invitation en attente.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function create() {
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    setCopied(false);
    try {
      const { token } = await request<{ token: string }>(`/boards/${encodeURIComponent(boardId)}/invite`, 'POST', { role }, undefined, { 'X-MonApp-Account': accountId });
      setInvitation({ url: invitationUrl(token), role });
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!invitation) return;
    try { await navigator.clipboard.writeText(invitation.url); setCopied(true); }
    catch { output.current?.select(); setError('Sélectionnez et copiez le lien affiché.'); }
  }

  return <section className="share-single-use" aria-label="Invitation à usage unique">
    <h3>Invitation à usage unique</h3>
    <p className="field-hint">La personne obtient le rôle sélectionné en utilisant ce lien dans les 24 h.</p>
    <div className="share-link-options">
      <label>Rôle de l’invitation<RoleSelect aria-label="Rôle de l’invitation" value={role} onChange={setRole} disabled={busy}/></label>
      <button ref={trigger} type="button" className="button button-secondary" aria-disabled={busy} onClick={() => void create()}><Icon name="link" size={15}/> Créer un lien d’invitation</button>
    </div>
    {invitation && <div className="invitation-output"><label>Invitation · {roleRights[invitation.role]}<input ref={output} readOnly data-testid="invite-link-output" value={invitation.url} onFocus={event => event.target.select()}/></label>
      <button type="button" className="button button-primary" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={15}/>{copied ? 'Invitation copiée' : 'Copier l’invitation'}</button></div>}
    <button type="button" className="text-button" aria-disabled={busy} onClick={() => void cancelAll()}>Annuler les invitations en attente</button>
    {status && <p className="field-hint" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
