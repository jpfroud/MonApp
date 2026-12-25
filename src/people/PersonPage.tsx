import { useEffect, useState, type ReactNode } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, BoardSummary } from '../model';
import { Avatar } from '../ui';
import './person.css';
import { t } from '../i18n/text.ts';

type Page = { person: { id: string; name: string }; boardIds: string[]; total: number };

/** Page d’une personne : les tableaux que vous avez en commun. Les vôtres, et votre profil, sur la vôtre. */
export default function PersonPage({ personId, accountId, request, boards, tiles, editProfile }: {
  personId: string; accountId: string; request: ApiRequest; boards: readonly BoardSummary[] | null;
  tiles: (boards: readonly BoardSummary[], label: string) => ReactNode; editProfile: () => void;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  // Un accès donné ou retiré change la liste des tableaux : la page se relit avec elle.
  useEffect(() => {
    const reading = new AbortController();
    void request<Page>(`/people/${encodeURIComponent(personId)}`, 'GET', undefined, AbortSignal.any([reading.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': accountId })
      .then(value => { if (!reading.signal.aborted) { setPage(value); setError(''); } })
      .catch(reason => {
        if (reading.signal.aborted) return;
        setPage(null);
        setError((reason as { status?: unknown } | null)?.status === 404 ? t('Vous n’avez aucun tableau en commun avec cette personne.') : errorText(reason));
      });
    return () => reading.abort();
  }, [accountId, boards, personId, request]);

  if (error) return <p className="muted" role="alert">{error}</p>;
  if (!page || !boards) return <p className="muted" role="status">{t('Chargement…')}</p>;
  const own = page.person.id === accountId;
  const shown = page.boardIds.flatMap(id => boards.find(board => board.id === id) ?? []);
  const title = own ? t('Vos tableaux récents') : t('Tableaux récents en commun');
  return <div className="person-page">
    <header className="person-page__head">
      <Avatar name={page.person.name} decorative/>
      <h2>{own ? t('{name} (vous)', { name: page.person.name }) : page.person.name}</h2>
      {own && <button type="button" className="button button-secondary" onClick={editProfile}>{t('Modifier le profil')}</button>}
    </header>
    <section className="home-section" aria-label={title}>
      <h2>{title}</h2>
      {shown.length ? tiles(shown, title) : <p className="muted">{t('Aucun tableau pour le moment.')}</p>}
      {page.total > page.boardIds.length && <p className="muted">{t('Les {count} derniers modifiés, sur {total}.', { count: page.boardIds.length, total: page.total })}</p>}
    </section>
  </div>;
}
