import { useEffect, useRef, useState, type FormEvent } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, User } from '../model';
import { Avatar, Dialog } from '../ui';
import { accountHref } from './account-place';
import './account.css';
import { locale, plural, t } from '../i18n/text.ts';

const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });

interface Profile { name: string; email: string; canRename: boolean; canChangePassword: boolean;
  identities: { provider: string; linkedAt: string }[]; identityRemoval: 'password' | 'verification' | 'operator' | null }

type ProfileProps = { user: User; request: ApiRequest; onUser: (user: User) => void };

/** Le compte de la personne : son nom, visible de tous ses collègues, son adresse, son mot de passe et l’identité d’organisation associée. */
export function ProfileSettings({ user, request, onUser }: ProfileProps) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState<'name' | 'password' | 'identity' | null>(null);
  const [error, setError] = useState<{ about: 'load' | 'name' | 'password' | 'identity'; text: string } | null>(null);
  const [status, setStatus] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const headers = { 'X-Canevif-Account': user.id };

  useEffect(() => {
    const controller = new AbortController();
    void request<Profile>('/auth/profile', 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': user.id })
      .then(value => { if (!controller.signal.aborted) { setProfile(value); setName(value.name); } })
      .catch(failure => { if (!controller.signal.aborted) setError({ about: 'load', text: errorText(failure) }); });
    return () => controller.abort();
  }, [request, user.id]);

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy('name'); setError(null); setStatus('');
    try {
      const result = await request<{ user: User }>('/auth/profile', 'PATCH', { name }, AbortSignal.timeout(8000), headers);
      onUser(result.user);
      setName(result.user.name);
      setStatus(t('Nom enregistré.'));
    } catch (failure) { setError({ about: 'name', text: errorText(failure) }); }
    finally { setBusy(null); }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const [currentPassword, newPassword, repeated] = ['current', 'next', 'again'].map(field => String(data.get(field) ?? ''));
    setStatus('');
    if (newPassword.length < 8) { setError({ about: 'password', text: t('Le nouveau mot de passe doit contenir au moins 8 caractères.') }); return; }
    if (newPassword !== repeated) { setError({ about: 'password', text: t('Les deux saisies du nouveau mot de passe diffèrent.') }); return; }
    const removeIdentity = data.has('remove-identity');
    setBusy('password'); setError(null);
    try {
      const { endedCount } = await request<{ endedCount: number }>('/auth/password', 'PUT', { currentPassword, newPassword, ...(removeIdentity && { removeIdentity }) }, AbortSignal.timeout(15_000), headers);
      form.current?.reset();
      if (removeIdentity) forgetIdentities();
      setStatus([t('Mot de passe changé.'), removeIdentity && t('Identité retirée.'), closedSessions(endedCount)].filter(Boolean).join(' '));
    } catch (failure) { setError({ about: 'password', text: errorText(failure) }); }
    finally { setBusy(null); }
  }

  async function removeIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    setBusy('identity'); setError(null); setStatus('');
    try {
      const { endedCount } = await request<{ endedCount: number }>('/auth/oidc/unlink', 'POST', { password }, AbortSignal.timeout(15_000), headers);
      forgetIdentities();
      setStatus([t('Identité retirée.'), closedSessions(endedCount)].filter(Boolean).join(' '));
    } catch (failure) { setError({ about: 'identity', text: errorText(failure) }); }
    finally { setBusy(null); }
  }

  const forgetIdentities = () => setProfile(current => current && { ...current, identities: [] });
  const closedSessions = (endedCount: number) => endedCount
    ? plural(endedCount, 'Votre autre session est fermée.', 'Vos {endedCount} autres sessions sont fermées.', { endedCount }) : '';
  const linked = profile?.identities.length ? profile.identities : null;
  const alert = (about: string) => error?.about === about && <p className="form-error" role="alert">{error.text}</p>;
  return <div className="account-profile">
    <div className="account-profile-card"><Avatar name={user.name} decorative/><div><strong>{user.name}</strong><span>{user.email}</span></div></div>
    {alert('load')}
    {!profile && !error && <p className="muted" role="status">{t('Chargement du profil…')}</p>}
    {profile && !profile.canRename && <p className="field-hint">{t('Votre compte est géré par l’annuaire de votre organisation : le nom et la connexion se changent là-bas.')}</p>}
    {profile?.canRename && <form className="stack-form" onSubmit={rename}>
      <label>{t('Nom')}<input value={name} maxLength={100} required autoComplete="name" readOnly={busy === 'name'} onChange={event => setName(event.currentTarget.value)}/></label>
      <p className="field-hint">{t('Vos collègues le voient sur les tableaux, dans Partager et dans les commentaires.')}</p>
      {alert('name')}
      <button className="button button-primary" disabled={busy !== null || !name.trim() || name.trim() === user.name}>{t('Enregistrer le nom')}</button>
    </form>}
    {profile?.canChangePassword ? <form ref={form} className="stack-form" onSubmit={changePassword} aria-labelledby="account-password">
      <h3 id="account-password">{t('Mot de passe')}</h3>
      <input type="text" autoComplete="username" value={user.email} readOnly hidden/>
      <label>{t('Mot de passe actuel')}<input name="current" type="password" required maxLength={256} autoComplete="current-password"/></label>
      <label>{t('Nouveau mot de passe')}<input name="next" type="password" required maxLength={256} autoComplete="new-password"/></label>
      <label>{t('Répétez le nouveau')}<input name="again" type="password" required maxLength={256} autoComplete="new-password"/></label>
      <p className="field-hint">{t('Au moins 8 caractères. Vos autres sessions se fermeront.')}</p>
      {linked && profile.identityRemoval === 'password' && <label className="account-check"><input name="remove-identity" type="checkbox" defaultChecked/>
        <span>{t('Retirer aussi l’identité d’organisation associée')}<small>{t('Conseillé si une autre personne a pu entrer dans votre compte. Vous pourrez l’associer de nouveau.')}</small></span></label>}
      {alert('password')}
      <button className="button button-secondary" disabled={busy !== null}>{busy === 'password' ? t('Vérification…') : t('Changer le mot de passe')}</button>
    </form> : profile?.canRename && <p className="field-hint">{t('Ce compte se connecte par votre organisation : il n’a pas de mot de passe Canevif.')}</p>}
    {linked && <section className="stack-form" aria-labelledby="account-identity">
      <h3 id="account-identity">{t('Identité d’organisation associée')}</h3>
      <ul className="account-identities">{linked.map(({ provider, linkedAt }) => <li key={provider}>
        <strong>{provider}</strong> <span>{t('associée le {date}', { date: day.format(new Date(linkedAt)) })}</span></li>)}</ul>
      {profile?.identityRemoval === 'password' && <form className="stack-form" onSubmit={removeIdentity} aria-labelledby="account-identity">
        <p className="field-hint">{t('Elle ouvre votre compte sans mot de passe. Si vous ne la reconnaissez pas, retirez-la et changez votre mot de passe.')}</p>
        <label>{t('Votre mot de passe, pour la retirer')}<input name="password" type="password" required maxLength={256} autoComplete="current-password"/></label>
        {alert('identity')}
        <button className="button button-secondary" disabled={busy !== null}>{busy === 'identity' ? t('Vérification…') : t('Retirer cette identité')}</button>
      </form>}
      {profile?.identityRemoval === 'verification' && <p className="field-hint">{t('Un de vos espaces exige la connexion de l’organisation. Pour retirer cette identité, vérifiez-la d’abord depuis cet espace, puis revenez ici dans les cinq minutes. Si ce n’est pas la vôtre, prévenez la personne qui exploite Canevif.')}</p>}
      {profile?.identityRemoval === 'operator' && <p className="field-hint">{t('Vous possédez un espace qui exige cette identité : seule la personne qui exploite Canevif peut la retirer.')}</p>}
    </section>}
    <p className={status ? 'field-hint' : 'sr-only'} role="status">{status}</p>
  </div>;
}

/** Le profil sans quitter le tableau ouvert ; les autres réglages ont leur page, dans un autre onglet. */
export default function AccountProfile({ restoreFocus, close, ...profile }: ProfileProps & { restoreFocus?: HTMLElement | null; close: () => void }) {
  return <Dialog title={t('Mon profil')} icon="settings" restoreFocus={restoreFocus} onClose={close}>
    <ProfileSettings {...profile}/>
    <p className="account-more"><a href={`/${accountHref()}`} target="_blank" rel="noopener">{t('Tous les réglages du compte')}</a></p>
  </Dialog>;
}
