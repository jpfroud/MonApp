import { useEffect, useRef, useState } from 'react';
import type { IdentityInvitation } from '../identity-verification-intent';
import type { ApiRequest, Role, User } from '../model';
import { roleNames } from './access';
import './invitation-consent.css';

type Preview = { name: string; role: string; member: boolean };
const spaceRoles: Record<string, string> = { owner: 'Propriétaire', administrator: 'Administrateur', member: 'Membre', guest: 'Invité' };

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
      AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-MonApp-Account': user.id }).then(result => {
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
    catch { setError('La déconnexion n’a pas abouti. Réessayez.'); setLeaving(false); }
  }

  if (!ready) return <p role="status">Lecture de l’invitation…</p>;
  const what = kind === 'board' ? 'ce tableau' : 'cet espace de travail';
  const role = preview && (kind === 'board' ? roleNames[preview.role as Role] : spaceRoles[preview.role]);
  return <div className="invitation-consent">
    <h1 id="auth-title" ref={title} tabIndex={-1}>{preview ? preview.member ? 'Vous avez déjà accès' : 'Votre invitation' : mismatch ? 'Invitation pour un autre compte' : 'Invitation en attente'}</h1>
    {preview && <dl>
      <div><dt>{kind === 'board' ? 'Tableau' : 'Espace de travail'}</dt><dd><bdi>{preview.name}</bdi></dd></div>
      <div><dt>Votre rôle</dt><dd>{role ?? preview.role}</dd></div>
    </dl>}
    {mismatch && <p role="alert">{mismatch} Utilisez le compte invité, ou demandez à rejoindre l’espace.</p>}
    {interrupted && <p role="alert">L’invitation n’a pas pu être lue. Elle n’a pas été utilisée.</p>}
    <p className="invitation-account">Compte utilisé : <strong><bdi>{user.name}</bdi></strong>{!user.email.endsWith('@oidc.invalid') && <> (<bdi>{user.email}</bdi>)</>}.{' '}
      <button type="button" className="text-button" disabled={leaving} onClick={() => void switchAccount()}>Utiliser un autre compte</button></p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="invitation-actions">
      {preview && <button type="button" className="button button-primary" disabled={leaving} onClick={onAccept}>{preview.member ? 'Ouvrir' : 'Rejoindre'} {what}</button>}
      {interrupted && <button type="button" className="button button-primary" disabled={leaving} onClick={() => setAttempt(value => value + 1)}>Réessayer</button>}
      <button type="button" className="button button-secondary" disabled={leaving} onClick={onCancel}>{preview ? 'Pas maintenant' : 'Mes tableaux'}</button>
    </div>
  </div>;
}
