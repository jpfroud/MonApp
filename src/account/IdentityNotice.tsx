import { useEffect, useState } from 'react';
import type { ApiRequest } from '../model';
import { accountHref } from './account-place';
import { locale, t } from '../i18n/text.ts';

interface Linked { provider: string; linkedAt: string }

const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });
const seenKey = (userId: string) => `canevif-identity-seen:${userId}`;

/** Une identité associée depuis peu se signale sur chaque appareil, jusqu’à ce que la personne dise l’avoir vue. */
export function IdentityNotice({ userId, request }: { userId: string; request: ApiRequest }) {
  const [linked, setLinked] = useState<Linked | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void request<{ user: { id: string } | null; identityLinked?: Linked }>('/auth/me', 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      .then(answer => {
        if (controller.signal.aborted || answer.user?.id !== userId || !answer.identityLinked) return;
        let seen: string | null = null;
        try { seen = window.localStorage.getItem(seenKey(userId)); } catch {}
        if (seen !== answer.identityLinked.linkedAt) setLinked(answer.identityLinked);
      }).catch(() => {}); // Un signalement manqué revient au prochain chargement.
    return () => controller.abort();
  }, [request, userId]);
  if (!linked) return null;
  function dismiss() {
    if (linked) try { window.localStorage.setItem(seenKey(userId), linked.linkedAt); } catch {}
    setLinked(null);
  }
  return <div className="identity-notice" role="status">
    <p>{t('Une identité d’organisation ({provider}) a été associée à votre compte le {date}. Si ce n’est pas vous, changez votre mot de passe et retirez-la.', { provider: linked.provider, date: day.format(new Date(linked.linkedAt)) })}</p>
    <a className="button button-secondary" href={`/${accountHref()}`}>{t('Voir mon compte')}</a>
    <button type="button" className="button button-secondary" onClick={dismiss}>{t('C’est bien moi')}</button>
  </div>;
}
