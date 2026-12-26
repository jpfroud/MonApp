import { useEffect, useRef, useState } from 'react';
import { errorText } from '../error-text';
import { Icon } from '../ui';
import { roleRights, type GrantedRole } from './access';
import { DurationSelect, RoleSelect } from './InviteForm';
import { invitationUrl, type InvitationHours, type InvitationsState } from './invitations';
import { plural, t } from '../i18n/text.ts';

/** Lien d’invitation à remettre soi-même, sans connaître l’adresse de la personne. */
export function SingleUseInvitation({ invitations }: { invitations: InvitationsState }) {
  const [role, setRole] = useState<GrantedRole>('editor');
  const [hours, setHours] = useState<InvitationHours>(24);
  const [invitation, setInvitation] = useState<{ id: string; url: string; role: GrantedRole } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  // Annulée depuis la liste, elle ne se copie plus.
  const shown = invitation && invitations.invitations.some(item => item.id === invitation.id);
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
      const cancelled = await invitations.cancel();
      setInvitation(null);
      setStatus(cancelled ? plural(cancelled, '1 invitation annulée.', '{cancelled} invitations annulées.', { cancelled }) : t('Aucune invitation en attente.'));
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
      const { id, token } = await invitations.create({ role, hours });
      setInvitation({ id, url: invitationUrl(token), role });
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!invitation) return;
    try { await navigator.clipboard.writeText(invitation.url); setCopied(true); }
    catch { output.current?.select(); setError(t('Sélectionnez et copiez le lien affiché.')); }
  }

  return <section className="share-single-use" aria-label={t('Invitation à usage unique')}>
    <h3>{t('Invitation à usage unique')}</h3>
    <p className="field-hint">{t('La personne obtient le rôle sélectionné en utilisant ce lien une seule fois, dans le délai choisi.')}</p>
    <div className="share-link-options">
      <label>{t('Rôle de l’invitation')}<RoleSelect aria-label={t('Rôle de l’invitation')} value={role} onChange={setRole} disabled={busy}/></label>
      <label>{t('Durée de l’invitation')}<DurationSelect value={hours} onChange={setHours} disabled={busy}/></label>
      <button ref={trigger} type="button" className="button button-secondary" aria-disabled={busy} onClick={() => void create()}><Icon name="link" size={15}/>{' '}{t('Créer un lien d’invitation')}</button>
    </div>
    {shown && invitation && <div className="invitation-output"><label>{t('Invitation · {roleRights}', { roleRights: roleRights[invitation.role] })}<input ref={output} readOnly data-testid="invite-link-output" value={invitation.url} onFocus={event => event.target.select()}/></label>
      <button type="button" className="button button-primary" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={15}/>{copied ? t('Invitation copiée') : t('Copier l’invitation')}</button></div>}
    <button type="button" className="text-button" aria-disabled={busy} onClick={() => void cancelAll()}>{t('Annuler les invitations en attente')}</button>
    {status && <p className="field-hint" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
