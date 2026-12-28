import { FileText, MessageSquareText, StickyNote } from 'lucide-react';
import { useEffect, useState } from 'react';
import { boardStatusLabels } from '../board-status';
import type { ApiRequest, BoardStatus } from '../model';
import { t } from '../i18n/text.ts';

export interface SearchResult {
  kind: 'board' | 'object' | 'comment';
  boardId: string;
  boardName: string;
  boardStatus?: BoardStatus;
  sourceId: string;
  excerpt: string;
}

const kinds = { board: { label: t('Tableau'), Icon: FileText }, object: { label: t('Objet'), Icon: StickyNote }, comment: { label: t('Commentaire'), Icon: MessageSquareText } };

/** Ce que la page resserre : un espace de travail, '' pour ce qui n’en a pas, un propriétaire ou tous les autres. */
export type SearchFilter = { space?: string; owner?: string; except?: string };

/** Textes et commentaires trouvés à l’intérieur des tableaux accessibles. */
export default function ContentResults({ accountId, query, filter, request, open }: {
  accountId: string; query: string; filter: SearchFilter; request: ApiRequest; open: (result: SearchResult) => void;
}) {
  const [reading, setReading] = useState<{ asked: string; results?: SearchResult[]; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const short = query.length < 2;
  const asked = JSON.stringify({ query, ...filter });
  useEffect(() => {
    if (short) return;
    const controller = new AbortController();
    setReading({ asked });
    void request<{ results: SearchResult[] }>('/search', 'POST', JSON.parse(asked), AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      { 'X-Canevif-Account': accountId }).then(({ results }) => {
      if (!controller.signal.aborted) setReading({ asked, results });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setReading({ asked, error: failure instanceof Error && failure.name !== 'TimeoutError'
        ? failure.message : t('La recherche est indisponible. Réessayez.') });
    });
    return () => controller.abort();
  }, [accountId, asked, attempt, request, short]);
  const { results, error } = reading?.asked === asked ? reading : {};

  return <section className="home-section library-content-search" aria-label={t('Dans les contenus')}>
    <h2>{t('Dans les contenus')}</h2>
    {short ? <p className="muted">{t('Écrivez au moins deux caractères pour chercher dans les contenus.')}</p>
      : error ? <p className="error-banner" role="alert">{error} <button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>{t('Réessayer')}</button></p>
        : !results ? <p className="muted" role="status">{t('Recherche en cours…')}</p>
          : !results.length ? <p className="muted" role="status">{Object.keys(filter).length ? t('Aucun résultat avec ces filtres.') : t('Aucun résultat dans les tableaux accessibles.')}</p>
            : <ul className="library-content-results" aria-label={t('Résultats de recherche')}>{results.map(result => {
              const { label, Icon } = kinds[result.kind];
              return <li key={`${result.boardId}/${result.kind}/${result.sourceId}`}><button type="button" onClick={() => open(result)}>
                <Icon size={18} aria-hidden="true"/>
                <span><strong>{result.boardName}</strong> <small>{label}</small>{result.boardStatus
                  && <span className="board-status" data-status={result.boardStatus}>{boardStatusLabels[result.boardStatus]}</span>}</span>
                {result.excerpt && (result.kind !== 'board' || result.excerpt !== result.boardName) && <span className="library-search-excerpt">{result.excerpt}</span>}
              </button></li>;
            })}</ul>}
  </section>;
}
