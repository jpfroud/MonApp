import { Mail } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Organization } from '../home/home-data';
import { ApiError, organizationsPath, request } from '../home/workspace-api';
import { invitationMessage, isAddress, mailTo, typedAddresses } from '../sharing/access';
import { useFocusOnceDrawn } from '../keyboard/use-focus-once-drawn';
import { Dialog } from '../ui';
import { useUnsavedWriting } from '../unsaved-writing';
import { useHeldAddress } from './admin-place';
import './admin.css';
import { Feedback, useAction } from './shared';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Invitation = { token: string; expiresAt: string };
type Prepared = Invitation & { email: string; role: 'member' | 'guest' };
const mostAddresses = 20;
/** Un refus qui ne dépend pas de l’adresse vaut aussi pour les suivantes : la boucle s’arrête, et ce qui n’est pas fait reste dans le champ. */
const failureText = (failure: unknown) => failure instanceof ApiError ? failure.message : t('La réponse du serveur est indisponible.');

function invitationLink(token: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = new URLSearchParams({ 'organization-invite': token }).toString();
  return url.href;
}

/** Inviter dans l’espace : un lien à copier, ou un lien par adresse, à copier d’un coup ou à envoyer de sa messagerie. Canevif n’envoie rien et ne garde pas les adresses. */
export default function InviteDialog({ organization, accountId, restoreFocus, close }: {
  organization: Organization; accountId: string; restoreFocus?: HTMLElement | null; close: () => void;
}) {
  const action = useAction();
  const [role, setRole] = useState<'member' | 'guest'>('member');
  const kind = useId();
  useHeldAddress(action.busy);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  /** Liens préparés déjà copiés ou envoyés : les autres ne se reverraient plus une fois la fenêtre fermée. */
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const focusOnceDrawn = useFocusOnceDrawn();
  const [addresses, setAddresses] = useState('');
  const [message, setMessage] = useState('');
  const [prepared, setPrepared] = useState<Prepared[]>([]);
  const [refusal, setRefusal] = useState('');
  const emails = typedAddresses(addresses.replace(/[\n;]+/gu, ','));
  const writing = useUnsavedWriting([addresses.includes('@') ? addresses : '', emails.length ? message : ''].filter(text => text.trim()).join('\n\n'));
  const textFor = ({ token, expiresAt }: Invitation) => invitationMessage({ message, expiresAt, opening: t('Rejoindre l’espace « {name} » dans Canevif :\n{url}', { name: organization.name, url: invitationLink(token) }) });
  const link = invitation ? invitationLink(invitation.token) : '';
  useEffect(() => { if (link) copy.current?.focus(); }, [link]);

  const issue = (signal: AbortSignal) => request<Invitation>(`${organizationsPath}/${encodeURIComponent(organization.id)}/invites`, signal, 'POST', role === 'guest' ? { role } : {}, { 'X-Canevif-Account': accountId });

  async function prepare() {
    setRefusal('');
    setCopyStatus('');
    if (emails.length > mostAddresses) { setRefusal(t('{mostAddresses} adresses au plus à la fois.', { mostAddresses })); return; }
    const wrong = emails.find(email => !isAddress(email));
    if (wrong) { setRefusal(t('« {wrong} » n’est pas une adresse e-mail complète.', { wrong })); return; }
    await action.run(async signal => {
      const left = [...emails];
      let reason = '';
      while (left.length && !reason) {
        try {
          const made = await issue(signal);
          const email = left.shift()!;
          setPrepared(current => [...current, { ...made, email, role }]);
        } catch (failure) {
          if (signal.aborted) throw failure;
          reason = failureText(failure);
        }
      }
      return { left, reason };
    }, ({ left, reason }) => {
      setAddresses(left.join(', '));
      setRefusal(reason);
      if (!left.length) focusOnceDrawn(() => copy.current);
    });
  }

  /** Copié à la main ou par un bouton : ce lien peut disparaître avec la fenêtre. */
  const keep = (token: string) => setKept(current => new Set([...current, token]));

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(prepared.map(item => [item.email, ...(organization.administrators ? [item.role === 'guest' ? t('Invité') : t('Membre')] : []), invitationLink(item.token)].join('\t')).join('\n'));
      setKept(new Set(prepared.map(({ token }) => token)));
      setCopyStatus(plural(prepared.length, 'Lien copié avec son adresse.', '{count} liens copiés, chacun avec son adresse.', { count: prepared.length }));
    } catch { setCopyStatus(t('La copie a été refusée par le navigateur. Copiez les liens depuis la liste.')); }
  }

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

  return <Dialog writing={writing} unsaved={prepared.some(({ token }) => !kept.has(token))} title={t('Inviter dans {name}', { name: organization.name })} icon="people" initialFocus={create} restoreFocus={restoreFocus} dismissible={!action.busy} onClose={close}>
    <div className="stack-form">
      <p className="dialog-subtitle">{organization.administrators ? t('Chaque lien ajoute une seule personne. Vous choisirez ensuite ses salons.')
        : t('Chaque lien ajoute une seule personne, comme membre de l’espace. Vous choisirez ensuite ses salons.')}</p>
      {organization.administrators && <fieldset className="admin-invite-kind" disabled={action.busy}><legend>{t('Cette personne sera')}</legend>
        {([['member', t('Membre'), t('Crée des tableaux dans ses salons et les partage.')], ['guest', t('Invité'), t('Travaille dans les tableaux de ses salons, sans en créer ni inviter.')]] as const)
          .map(([value, label, hint]) => <label key={value}><input type="radio" name={kind} value={value} checked={role === value}
            onChange={() => { setRole(value); setInvitation(null); setCopyStatus(''); }}/><span><strong>{label}</strong><small>{hint}</small></span></label>)}
      </fieldset>}
      <label>{t('Adresses e-mail (facultatif)')}<textarea rows={2} value={addresses} readOnly={action.busy} spellCheck={false} autoCapitalize="none" placeholder={t('Séparées par des virgules ou des retours à la ligne')}
        onChange={event => { setAddresses(event.currentTarget.value); setRefusal(''); }}/></label>
      {(emails.length > 0 || prepared.length > 0) && <label>{t('Message (facultatif)')}<textarea rows={2} maxLength={500} value={message} readOnly={action.busy} onChange={event => setMessage(event.currentTarget.value)}/></label>}
      {emails.length > 0 && <p className="field-hint">{t('Canevif prépare un lien par adresse, à envoyer vous-même : aucun courriel ne part d’ici et les adresses ne sont pas gardées.')}</p>}
      {prepared.length > 0 && <>
        <ul className="admin-prepared" aria-label={t('Liens préparés')}>{prepared.map(item => <li key={item.token}>
          <span><strong><bdi>{item.email}</bdi>{organization.administrators && ` · ${item.role === 'guest' ? t('Invité') : t('Membre')}`}</strong><input aria-label={t('Lien pour {email}', { email: item.email })} value={invitationLink(item.token)} readOnly onCopy={() => keep(item.token)} onFocus={event => event.currentTarget.select()}/></span>
          <a className="button button-secondary" aria-label={t('Écrire à {email}', { email: item.email })} onClick={() => keep(item.token)} href={mailTo(item.email, t('Invitation dans l’espace « {name} »', { name: organization.name }), textFor(item))}><Mail size={16} aria-hidden="true"/>{' '}{t('Écrire')}</a>
        </li>)}</ul>
        <p className="field-hint">{rich('Valables jusqu’au {date}. Ces liens ne seront plus affichés après la fermeture ; « Invitations » permet de les révoquer.', {
          date: <time dateTime={prepared[0].expiresAt}>{new Date(prepared[0].expiresAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</time> })}</p>
      </>}
      {invitation && !prepared.length && <>
        <label>{t('Lien d’invitation à usage unique')}<input ref={input} value={link} readOnly onFocus={event => event.currentTarget.select()}/></label>
        <p className="field-hint">{rich('Valable jusqu’au {date}. Ce lien ne sera plus affiché après la fermeture.', {
          date: <time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</time> })}</p>
      </>}
      <p className={copyStatus ? 'field-hint' : 'sr-only'} role="status">{copyStatus}</p>
      <Feedback error={refusal || action.error}/>
    </div>
    <div className="dialog-actions">
      {emails.length > 0 ? <button ref={create} type="button" className="button button-primary" disabled={action.busy} onClick={() => void prepare()}>
        {action.busy ? t('Préparation…') : plural(emails.length, 'Préparer 1 lien', 'Préparer {count} liens', { count: emails.length })}</button>
        : prepared.length > 0 ? <button ref={copy} type="button" className="button button-primary" onClick={() => void copyAll()}>{plural(prepared.length, 'Copier le lien', 'Copier les {count} liens', { count: prepared.length })}</button>
          : <>
            <button ref={create} type="button" className={`button ${invitation ? 'button-secondary' : 'button-primary'}`} disabled={action.busy} onClick={() => void action.run(issue,
              result => { setInvitation(result); setCopyStatus(''); },
            )}>{invitation ? t('Créer un autre lien') : t('Créer un lien d’invitation')}</button>
            {invitation && <button ref={copy} type="button" className="button button-primary" onClick={() => void copyLink()}>{t('Copier le lien')}</button>}
          </>}
    </div>
  </Dialog>;
}
