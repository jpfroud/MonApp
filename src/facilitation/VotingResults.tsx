import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, Eye, Trash2, X } from 'lucide-react';
import { downloadFile } from '../board-files';
import { requestVoting, VotingRequestError, type VotingAccess, type VotingResults as Results, type VotingSummary } from './voting-api';
import { fewVoters, fewVotersWarning, ranked, voteCount, voteKindLabels, voterCount, votingCsv } from './voting-text';
import './voting.css';

const dates = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' });
const failureText = (error: unknown) => error instanceof VotingRequestError ? error.message : 'Les résultats n’ont pas pu être lus. Réessayez.';

/** Résultats en plein écran : les sessions, puis leurs objets classés. */
export default function VotingResults({ access, initialId, canManage, voteOpen, exists, close, show, locate, remove }: {
  access: VotingAccess; initialId?: string; canManage: boolean;
  /** Un vote en cours cache les totaux des précédents sur le tableau. */
  voteOpen: boolean;
  exists: (objectId: string) => boolean;
  close: () => void; show: (results: Results) => void; locate: (objectId: string) => void;
  remove: (id: string) => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sessions, setSessions] = useState<VotingSummary[]>();
  const [selected, setSelected] = useState(initialId);
  const [results, setResults] = useState<Results>();
  const [failure, setFailure] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setFailure('');
    requestVoting<{ sessions: VotingSummary[] }>({ ...access, path: `${access.path}/history` }, controller.signal).then(({ sessions: found }) => {
      setSessions(found);
      setSelected(current => found.some(session => session.id === current) ? current : found[0]?.id);
    }, error => { if (!controller.signal.aborted) setFailure(failureText(error)); });
    return () => controller.abort();
  }, [access, attempt]);

  useEffect(() => {
    setResults(undefined);
    setConfirming(false);
    if (!selected || !sessions) return;
    const controller = new AbortController();
    requestVoting<{ session: Results }>({ ...access, path: `${access.path}/${selected}` }, controller.signal)
      .then(({ session }) => setResults(session), error => { if (!controller.signal.aborted) setFailure(failureText(error)); });
    return () => controller.abort();
  }, [access, selected, sessions]);

  async function removeSelected() {
    if (!selected) return;
    setBusy(true);
    const removed = await remove(selected);
    setBusy(false);
    setConfirming(false);
    if (removed) setAttempt(value => value + 1);
    else setFailure('Ce vote n’a pas pu être supprimé. Réessayez.');
  }

  const entries = results?.entries ? ranked(results.entries) : [];
  const highest = entries[0]?.count ?? 1;
  return <dialog ref={dialog} className="voting-results" aria-labelledby="voting-results-title" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="voting-results-title">Résultats des votes</h2>
      <button type="button" className="facilitation-icon" aria-label="Fermer" onClick={close}><X size={20} aria-hidden="true"/></button></header>
    {failure && <p className="form-error" role="alert">{failure} <button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>Réessayer</button></p>}
    {!sessions ? !failure && <p className="voting-results__empty" role="status">Lecture des votes…</p>
      : !sessions.length ? <div className="voting-results__empty"><h3>Aucun vote terminé</h3><p>{canManage ? 'Lancez un vote depuis le menu Animer ; son classement apparaîtra ici.' : 'Le classement apparaîtra ici à la fin du premier vote.'}</p></div>
      : <div className="voting-results__body">
        <nav aria-label="Votes terminés"><ul>{sessions.map(session => <li key={session.id}>
          <button type="button" aria-current={session.id === selected || undefined} onClick={() => { setFailure(''); setSelected(session.id); }}><strong>{session.name}</strong>
            <span>{dates.format(session.closedAt)}</span></button></li>)}</ul></nav>
        <section aria-label="Classement" aria-busy={!results}>
          {results && <>
            <div className="voting-results__heading"><div><h3>{results.name}</h3>
              <p>{results.withheld ? voterCount(results.voters ?? 0) : results.entries ? `${voteCount(results.voteCount ?? 0)} · ${voterCount(results.voters ?? 0)} · ${results.votes} par personne` : 'Résultat indisponible'}</p>
              {entries.length > 0 && fewVoters(results.voters ?? 0) && <p>{fewVotersWarning}</p>}</div>
              <div className="voting-results__actions">
                {results.entries && results.entries.length > 0 && <>
                  <button type="button" className="button button-secondary" disabled={voteOpen} title={voteOpen ? 'Possible après le vote en cours' : undefined} onClick={() => show(results)}><Eye size={16} aria-hidden="true"/>Afficher sur le tableau</button>
                  <button type="button" className="button button-secondary" onClick={() => downloadFile(new Blob([votingCsv(results)], { type: 'text/csv;charset=utf-8' }), `${results.name} - votes.csv`)}><Download size={16} aria-hidden="true"/>Exporter en CSV</button></>}
                {canManage && (confirming ? <span className="voting-results__confirm" role="group" aria-label="Supprimer ce vote ?">
                  <button type="button" className="button button-secondary" disabled={busy} onClick={() => setConfirming(false)}>Garder</button>
                  <button type="button" className="button button-danger" disabled={busy} autoFocus onClick={() => void removeSelected()}>Supprimer ce vote</button></span>
                  : <button type="button" className="facilitation-icon" aria-label="Supprimer ce vote" title="Supprimer ce vote" onClick={() => setConfirming(true)}><Trash2 size={18} aria-hidden="true"/></button>)}
              </div></div>
            {!results.entries ? <p className="voting-results__empty">Ce vote a été clos pendant une mise à jour de Canevif. Ses totaux ne peuvent pas être affichés.</p>
              : results.withheld ? <p className="voting-results__empty">Moins de 3 personnes ont voté. Le classement révélerait leur choix : il n’a pas été conservé.</p>
              : !entries.length ? <p className="voting-results__empty">Personne n’a voté pendant cette session.</p>
              : <table><thead><tr><th scope="col">Rang</th><th scope="col">Objet</th><th scope="col">Votes</th><th scope="col">Votants</th></tr></thead>
                <tbody>{entries.map(entry => <tr key={entry.objectId}><td>{entry.rank}</td>
                  <td><span className="voting-results__kind">{voteKindLabels[entry.kind]}</span>
                    {exists(entry.objectId) ? <button type="button" className="voting-results__object" title="Montrer sur le tableau" onClick={() => locate(entry.objectId)}>{entry.label}</button>
                      : <span className="voting-results__object">{entry.label}<em>Objet supprimé</em></span>}
                    <span className="voting-results__bar" aria-hidden="true" style={{ width: `${Math.max(2, 100 * entry.count / highest)}%` }}/></td>
                  <td><strong>{entry.count}</strong></td><td>{entry.voters}</td></tr>)}</tbody></table>}
            {results.omitted > 0 && <p className="field-hint">Les 100 premiers objets sont classés ; {results.omitted} autres ont reçu des votes.</p>}
          </>}
        </section>
      </div>}
  </dialog>;
}
