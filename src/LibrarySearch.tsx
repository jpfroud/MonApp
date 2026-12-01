import { useEffect, useRef, useState, type FormEvent } from 'react';
import { boardStatusLabels } from './board-status';
import type { ApiRequest, BoardStatus } from './model';

export interface SearchResult {
  kind: 'board' | 'object' | 'comment';
  boardId: string;
  boardName: string;
  boardStatus?: BoardStatus;
  sourceId: string;
  excerpt: string;
}

const labels: Record<SearchResult['kind'], string> = { board: 'Tableau', object: 'Objet', comment: 'Commentaire' };

export default function LibrarySearch({ accountId, request, open }: { accountId: string; request: ApiRequest; open: (result: SearchResult) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const read = useRef<AbortController | null>(null);
  useEffect(() => () => read.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    if (text.length < 2) return;
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setLoading(true);
    setError('');
    setResults(null);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      const { results } = await request<{ results: SearchResult[] }>('/search', 'POST', { query: text }, signal, { 'X-MonApp-Account': accountId });
      if (!controller.signal.aborted) setResults(results);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error && failure.name !== 'TimeoutError'
        ? failure.message : 'La recherche est indisponible. Réessayez.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <div className="library-content-search">
    <form className="stack-form" onSubmit={search}>
      <label>Mots à rechercher<input type="search" value={query} autoFocus maxLength={80} required onChange={event => setQuery(event.currentTarget.value)}/></label>
      <button className="button button-primary" type="submit" disabled={loading || query.trim().length < 2}>Rechercher</button>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading && <p className="dialog-subtitle" role="status">Recherche en cours…</p>}
    {results?.length === 0 && <p className="dialog-subtitle" role="status">Aucun résultat dans les tableaux accessibles.</p>}
    {!!results?.length && <ul className="library-content-results" aria-label="Résultats de recherche">{results.map(result => <li key={`${result.boardId}/${result.kind}/${result.sourceId}`}>
      <button type="button" onClick={() => open(result)}>
        <span><strong>{result.boardName}</strong> <small>{labels[result.kind]}</small>{result.boardStatus && <span className="board-status" data-status={result.boardStatus}>{boardStatusLabels[result.boardStatus]}</span>}</span>
        {result.excerpt && (result.kind !== 'board' || result.excerpt !== result.boardName) && <span className="library-search-excerpt">{result.excerpt}</span>}
      </button>
    </li>)}</ul>}
  </div>;
}
