import { useRef, useState } from 'react';
import type { User } from '../model';
import { proposedSpaceName, type Organization } from './home-data';
import { organizationsPath, request } from './workspace-api';
import { t } from '../i18n/text.ts';

const pendingKey = (accountId: string) => `canevif:welcome:${accountId}`;

/** Inscription réussie : l’accueil proposera l’espace de travail, une fois, même après un rechargement. */
export function expectWelcome(accountId: string) {
  try { window.localStorage.setItem(pendingKey(accountId), '1'); } catch { /* Sans stockage, l’accueil s’ouvre directement. */ }
}
export function welcomeExpected(accountId: string) {
  try { return window.localStorage.getItem(pendingKey(accountId)) === '1'; } catch { return false; }
}
export function welcomeDone(accountId: string) {
  try { window.localStorage.removeItem(pendingKey(accountId)); } catch { /* Rien à effacer. */ }
}

/** Adresse d’invitation de ce site, reçue d’un tableau ou d’un espace de travail. */
export function invitationAddress(value: string, origin: string) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return undefined; }
  const fragment = new URLSearchParams(url.hash.slice(1));
  return url.origin === origin && (fragment.has('invite') || fragment.has('organization-invite')) ? url.href : undefined;
}

/** Première arrivée, en un seul écran : créer son espace de travail, en rejoindre un, ou remettre à plus tard. */
export default function WelcomePanel({ user, created, later, join }: {
  user: User; created: (organization: Organization) => void; later: () => void; join: (address: string) => void;
}) {
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);

  async function create(name: string) {
    setBusy(true);
    setError('');
    try {
      const { organization } = await request<{ organization: Organization }>(organizationsPath, new AbortController().signal, 'POST', { name }, { 'X-Canevif-Account': user.id });
      created(organization);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Une erreur est survenue.'));
      setBusy(false);
    }
  }

  return <section className="home-welcome" aria-labelledby="home-welcome-title">
    <h2 id="home-welcome-title">{t('Votre espace de travail')}</h2>
    <p>{joining ? t('Collez le lien d’invitation que vous avez reçu.') : t('Il réunit vos salons, vos tableaux et les personnes avec qui vous travaillez.')}</p>
    <form key={String(joining)} className="stack-form" onSubmit={event => {
      event.preventDefault();
      const value = field.current?.value.trim() ?? '';
      if (busy || !value) return;
      if (!joining) { void create(value); return; }
      const address = invitationAddress(value, window.location.origin);
      if (address) join(address);
      else setError(t('Ce lien n’est pas une invitation de ce site.'));
    }}>
      {joining ? <label>{t('Lien d’invitation')}<input ref={field} type="url" required maxLength={2048} autoComplete="off" autoFocus/></label>
        : <label>{t('Nom de l’espace de travail')}<input ref={field} required maxLength={120} defaultValue={proposedSpaceName(user.name)} autoComplete="off" readOnly={busy}/></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" disabled={busy}>{joining ? t('Rejoindre') : busy ? t('Création…') : t('Créer mon espace de travail')}</button>
    </form>
    <div className="home-welcome-other">
      <button type="button" className="text-button" disabled={busy} onClick={() => { setError(''); setJoining(value => !value); }}>
        {joining ? t('Créer mon espace de travail') : t('Rejoindre avec un lien')}</button>
      <button type="button" className="text-button" disabled={busy} onClick={later}>{t('Plus tard')}</button>
    </div>
  </section>;
}
