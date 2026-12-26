import { useEffect, useRef, useState } from 'react';
import type { IdentityInvitation } from '../identity-verification-intent';
import type { ApiRequest, Role, User } from '../model';
import { roleNames } from './access';
import './invitation-consent.css';
import { t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Preview = { name: string; role: string; member: boolean };
const spaceRoles: Record<string, string> = { owner: t('Propriétaire'), administrator: t('Administrateur'), member: t('Membre'), guest: t('Invité') };

/** Ce que l’invitation ouvre, à quel compte, et l’accord de la personne. Rien n’est accepté avant « Rejoindre ». */
export default function InvitationConsent({ invitation, user, request, refused, onAccept, onCancel, onSwitchAccount }: {
  invitation: IdentityInvitation; user: User; request: ApiRequest;
  /** Rend vrai quand la page prend le relais : session finie, preuve d’identité, invitation périmée. */
  refused: (error: unknown) => boolean;
  onAccept: () => void; onCancel: () => void; onSwitchAccount: () => Promise<void>;
}) {
  const { kind, token } = invitation;
  const [preview, setPreview] = useState<Preview>();
  const [mismatch, setMismatch] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const handler = useRef(refused);
  handler.current = refused;

  useEffect(() => {
    const controller = new AbortController();
    setInterrupted(false);
    void request<{ invitation: Preview }>(kind === 'board' ? '/invites/preview' : '/organization-invites/preview', 'POST', { token },
      AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-Canevif-Account': user.id }).then(result => {
      if (!controller.signal.aborted) setPreview(result.invitation);
    }, failure => {
      if (controller.signal.aborted || handler.current(failure)) return;
      const details: unknown = failure?.details;
      if (details && typeof details === 'object' && 'code' in details && details.code === 'invite_account_mismatch') setMismatch(failure.message);
      else setInterrupted(true);
    });
    return () => controller.abort();
  }, [kind, token, user.id, request, attempt]);

  const ready = !!preview || !!mismatch || interrupted;
  useEffect(() => { if (ready) title.current?.focus(); }, [ready]);

  async function switchAccount() {
    if (leaving) return;
    setLeaving(true);
    setError('');
    try { await onSwitchAccount(); }
    catch { setError(t('La déconnexion n’a pas abouti. Réessayez.')); setLeaving(false); }
  }

  if (!ready) return <p role="status">{t('Lecture de l’invitation…')}</p>;
  const role = preview && (kind === 'board' ? roleNames[preview.role as Role] : spaceRoles[preview.role]);
  return <div className="invitation-consent">
    <h1 id="auth-title" ref={title} tabIndex={-1}>{preview ? preview.member ? t('Vous avez déjà accès') : t('Votre invitation') : mismatch ? t('Invitation pour un autre compte') : t('Invitation en attente')}</h1>
    {preview && <dl>
      <div><dt>{kind === 'board' ? t('Tableau') : t('Espace de travail')}</dt><dd><bdi>{preview.name}</bdi></dd></div>
      <div><dt>{t('Votre rôle')}</dt><dd>{role ?? preview.role}</dd></div>
    </dl>}
    {mismatch && <p role="alert">{t('{mismatch} Utilisez le compte invité, ou demandez à rejoindre l’espace.', { mismatch })}</p>}
    {interrupted && <p role="alert">{t('L’invitation n’a pas pu être lue. Elle n’a pas été utilisée.')}</p>}
    <p className="invitation-account">{user.email.endsWith('@oidc.invalid') ? rich('Compte utilisé : {name}.', { name: <strong><bdi>{user.name}</bdi></strong> })
      : rich('Compte utilisé : {name} ({email}).', { name: <strong><bdi>{user.name}</bdi></strong>, email: <bdi>{user.email}</bdi> })}{' '}
      <button type="button" className="text-button" disabled={leaving} onClick={() => void switchAccount()}>{t('Utiliser un autre compte')}</button></p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="invitation-actions">
      {preview && <button type="button" className="button button-primary" disabled={leaving} onClick={onAccept}>{kind === 'board' ? preview.member ? t('Ouvrir ce tableau') : t('Rejoindre ce tableau')
        : preview.member ? t('Ouvrir cet espace de travail') : t('Rejoindre cet espace de travail')}</button>}
      {interrupted && <button type="button" className="button button-primary" disabled={leaving} onClick={() => setAttempt(value => value + 1)}>{t('Réessayer')}</button>}
      <button type="button" className="button button-secondary" disabled={leaving} onClick={onCancel}>{preview ? t('Pas maintenant') : t('Mes tableaux')}</button>
    </div>
  </div>;
}
