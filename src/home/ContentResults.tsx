import { FileText, MessageSquareText, StickyNote } from 'lucide-react';
import { useEffect, useState } from 'react';
import { boardStatusLabels } from '../board-status';
import type { ApiRequest, BoardStatus } from '../model';

export interface SearchResult {
  kind: 'board' | 'object' | 'comment';
  boardId: string;
  boardName: string;
  boardStatus?: BoardStatus;
  sourceId: string;
  excerpt: string;
}

const kinds = { board: { label: 'Tableau', Icon: FileText }, object: { label: 'Objet', Icon: StickyNote }, comment: { label: 'Commentaire', Icon: MessageSquareText } };

/** Textes et commentaires trouvés à l’intérieur des tableaux accessibles. */
export default function ContentResults({ accountId, query, request, open }: {
  accountId: string; query: string; request: ApiRequest; open: (result: SearchResult) => void;
}) {
  const [reading, setReading] = useState<{ query: string; results?: SearchResult[]; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const short = query.length < 2;
  useEffect(() => {
    if (short) return;
    const controller = new AbortController();
    setReading({ query });
    void request<{ results: SearchResult[] }>('/search', 'POST', { query }, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      { 'X-MonApp-Account': accountId }).then(({ results }) => {
      if (!controller.signal.aborted) setReading({ query, results });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setReading({ query, error: failure instanceof Error && failure.name !== 'TimeoutError'
        ? failure.message : 'La recherche est indisponible. Réessayez.' });
    });
    return () => controller.abort();
  }, [accountId, attempt, query, request, short]);
  const { results, error } = reading?.query === query ? reading : {};

  return <section className="home-section library-content-search" aria-label="Dans les contenus">
    <h2>Dans les contenus</h2>
    {short ? <p className="muted">Écrivez au moins deux caractères pour chercher dans les contenus.</p>
      : error ? <p className="error-banner" role="alert">{error} <button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>Réessayer</button></p>
        : !results ? <p className="muted" role="status">Recherche en cours…</p>
          : !results.length ? <p className="muted" role="status">Aucun résultat dans les tableaux accessibles.</p>
            : <ul className="library-content-results" aria-label="Résultats de recherche">{results.map(result => {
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
