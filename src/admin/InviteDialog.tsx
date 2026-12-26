import { useEffect, useId, useRef, useState } from 'react';
import type { Organization } from '../home/home-data';
import { organizationsPath, request } from '../home/workspace-api';
import { Dialog } from '../ui';
import { useHeldAddress } from './admin-place';
import { Feedback, useAction } from './shared';
import { locale, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Invitation = { token: string; expiresAt: string };

function invitationLink(token: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = new URLSearchParams({ 'organization-invite': token }).toString();
  return url.href;
}

/** Inviter dans l’espace : créer un lien, puis le copier. */
export default function InviteDialog({ organization, accountId, restoreFocus, close }: {
  organization: Organization; accountId: string; restoreFocus?: HTMLElement | null; close: () => void;
}) {
  const action = useAction();
  const [role, setRole] = useState<'member' | 'guest'>('member');
  const kind = useId();
  useHeldAddress(action.busy);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const link = invitation ? invitationLink(invitation.token) : '';
  useEffect(() => { if (link) copy.current?.focus(); }, [link]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus(t('Lien copié.'));
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopyStatus(t('Le lien est sélectionné. Copiez-le depuis le champ.'));
    }
  }

  return <Dialog title={t('Inviter dans {name}', { name: organization.name })} icon="people" initialFocus={create} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <div className="stack-form">
      <p className="dialog-subtitle">{organization.administrators ? t('Le lien ajoute une seule personne. Vous choisirez ensuite ses salons.')
        : t('Le lien ajoute une seule personne, comme membre de l’espace. Vous choisirez ensuite ses salons.')}</p>
      {organization.administrators && <fieldset className="admin-invite-kind" disabled={action.busy}><legend>{t('Cette personne sera')}</legend>
        {([['member', t('Membre'), t('Crée des tableaux dans ses salons et les partage.')], ['guest', t('Invité'), t('Travaille dans les tableaux de ses salons, sans en créer ni inviter.')]] as const)
          .map(([value, label, hint]) => <label key={value}><input type="radio" name={kind} value={value} checked={role === value}
            onChange={() => { setRole(value); setInvitation(null); setCopyStatus(''); }}/><span><strong>{label}</strong><small>{hint}</small></span></label>)}
      </fieldset>}
      {invitation && <>
        <label>{t('Lien d’invitation à usage unique')}<input ref={input} value={link} readOnly onFocus={event => event.currentTarget.select()}/></label>
        <p className="field-hint">{rich('Valable jusqu’au {date}. Ce lien ne sera plus affiché après la fermeture.', {
          date: <time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</time> })}</p>
      </>}
      <p className={copyStatus ? 'field-hint' : 'sr-only'} role="status">{copyStatus}</p>
      <Feedback error={action.error}/>
    </div>
    <div className="dialog-actions">
      <button ref={create} type="button" className={`button ${invitation ? 'button-secondary' : 'button-primary'}`} disabled={action.busy} onClick={() => void action.run(
        signal => request<Invitation>(`${organizationsPath}/${encodeURIComponent(organization.id)}/invites`, signal, 'POST', role === 'guest' ? { role } : {}, { 'X-Canevif-Account': accountId }),
        result => { setInvitation(result); setCopyStatus(''); },
      )}>{invitation ? t('Créer un autre lien') : t('Créer un lien d’invitation')}</button>
      {invitation && <button ref={copy} type="button" className="button button-primary" onClick={() => void copyLink()}>{t('Copier le lien')}</button>}
    </div>
  </Dialog>;
}
