import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, Eye, Trash2, X } from 'lucide-react';
import { downloadFile } from '../board-files';
import { requestVoting, VotingRequestError, type VotingAccess, type VotingResults as Results, type VotingSummary } from './voting-api';
import { fewVoters, fewVotersWarning, ranked, shownLabel, voteCount, voteKindLabels, voterCount, votingCsv } from './voting-text';
import './voting.css';
import { locale, plural, t } from '../i18n/text.ts';

const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const failureText = (error: unknown) => error instanceof VotingRequestError ? error.message : t('Les résultats n’ont pas pu être lus. Réessayez.');

/** Objet tel qu’il est sur le tableau. Dessiné quand sa ligne approche de l’écran : un classement en compte jusqu’à cent. */
function Picture({ id, draw }: { id: string; draw: (objectId: string) => Promise<Blob> | undefined }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let gone = false;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      // Sans image, le texte de l’objet suffit.
      draw(id)?.then(image => { if (!gone) setUrl(made = URL.createObjectURL(image)); }, () => {});
    }, { rootMargin: '300px' });
    observer.observe(frame.current!);
    return () => { gone = true; observer.disconnect(); if (made) URL.revokeObjectURL(made); };
    // L’image montre l’objet au moment où la page s’ouvre.
  }, [id]);
  return <span ref={frame} className="voting-results__picture">{url && <img src={url} alt=""/>}</span>;
}

/** Résultats en plein écran : les sessions, puis leurs objets classés. */
export default function VotingResults({ access, changes, initialId, canManage, textOf, voteOpen, exists, covered: coveredNow, linked, shownText, picture, removing, close, show, locate, remove }: {
  access: VotingAccess;
  /** Augmente à chaque début, fin ou effacement : ce qui est affiché se relit. */
  changes: number;
  initialId?: string; canManage: boolean;
  /** Visiteur : le serveur ne donne pas le texte des objets, la page lit celui des objets qu’elle a reçus. L’export reste aux membres. */
  textOf?: (objectId: string) => string;
  /** Un vote en cours cache les totaux des précédents sur le tableau. */
  voteOpen: boolean;
  exists: (objectId: string) => boolean;
  /** Membre : cet objet est dans une étape masquée, son texte ne se montre pas. Un visiteur ne reçoit pas ces lignes. */
  covered?: (objectId: string) => boolean;
  /** Image d’un objet, dessiné comme sur le tableau. */
  picture: (objectId: string) => Promise<Blob> | undefined;
  /** Ouverte pour supprimer : chaque vote se coche. */
  removing?: boolean;
  close: () => void; show: (results: Results) => void; locate: (objectId: string) => void;
  remove?: (id: string) => Promise<boolean>;
  /** Copie liée : son contenu vient d’un autre tableau, et le vote ne l’a pas gardé. */
  linked?: (id: string) => boolean;
  /** Texte actuel d’un objet : une étape masquée pendant le vote, puis montrée, retrouve le sien. */
  shownText?: (id: string) => string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const veiled = useRef(new Set<string>());
  const [sessions, setSessions] = useState<VotingSummary[]>();
  const [selected, setSelected] = useState(initialId);
  const [results, setResults] = useState<Results>();
  const [failure, setFailure] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    requestVoting<{ sessions: VotingSummary[] }>({ ...access, path: `${access.path}/history` }, controller.signal).then(({ sessions: found }) => {
      setSessions(found);
      setSelected(current => found.some(session => session.id === current) ? current : found[0]?.id);
    }, error => {
      if (controller.signal.aborted) return;
      // Sans la liste à jour, rien ne dit que ces totaux existent encore.
      setSessions(undefined);
      setFailure(failureText(error));
    });
    return () => controller.abort();
  }, [access, attempt, changes]);

  useEffect(() => {
    setResults(undefined);
    setConfirming(false);
    if (!selected || !sessions) return;
    const controller = new AbortController();
    requestVoting<{ session: Results }>({ ...access, path: `${access.path}/${selected}` }, controller.signal)
      .then(({ session }) => setResults(session), error => { if (!controller.signal.aborted) setFailure(failureText(error)); });
    return () => controller.abort();
  }, [access, selected, sessions]);

  // La session ouverte, ou toutes celles que l’on a cochées.
  const doomed = checked.size ? [...checked] : selected ? [selected] : [];
  const several = doomed.length > 1;
  async function removeSelected() {
    setBusy(true);
    let failed = 0;
    for (const id of doomed) if (!await remove?.(id)) failed++;
    setBusy(false);
    setConfirming(false);
    setChecked(new Set());
    if (failed < doomed.length) setAttempt(value => value + 1);
    if (failed) setFailure(several ? plural(failed, '{count} vote n’a pas pu être supprimé. Réessayez.', '{count} votes n’ont pas pu être supprimés. Réessayez.', { count: failed }) : t('Ce vote n’a pas pu être supprimé. Réessayez.'));
  }
  const boxes = canManage && (removing || (sessions?.length ?? 0) > 1);
  const removeLabel = several ? t('Supprimer {count} votes', { count: doomed.length }) : checked.size ? t('Supprimer le vote coché') : t('Supprimer ce vote');
  const removeQuestion = several ? t('Supprimer {count} votes ?', { count: doomed.length }) : checked.size ? t('Supprimer le vote coché ?') : t('Supprimer ce vote ?');
  const confirmation = <div className="voting-results__confirm" role="group" aria-label={removeQuestion}>
    <p id="voting-results-final">{t('{question} Ses résultats seront perdus pour tout le monde.', { question: removeQuestion })}</p>
    <button type="button" className="button button-secondary" disabled={busy} onClick={() => setConfirming(false)}>{t('Annuler')}</button>
    <button type="button" className="button button-danger" aria-describedby="voting-results-final" disabled={busy} autoFocus onClick={() => void removeSelected()}>{t('Supprimer définitivement')}</button></div>;

  const entries = results?.entries ? ranked(results.entries).map(entry => textOf ? { ...entry, label: exists(entry.objectId) ? textOf(entry.objectId) || t('Objet sans texte') : '' } : entry) : [];
  // Une étape masquée garde son secret ici comme sur le tableau, et dans l’export.
  // Vu masqué pendant que cette page est ouverte puis supprimé, un objet n’a plus d’étape : son texte, déjà reçu, reste caché.
  for (const { objectId } of entries) if (coveredNow?.(objectId)) veiled.current.add(objectId); else if (exists(objectId)) veiled.current.delete(objectId);
  const covered = coveredNow && ((id: string) => veiled.current.has(id));
  const shownEntries = entries.map(entry => covered?.(entry.objectId) ? { ...entry, label: t('Contenu masqué') } : linked?.(entry.objectId) ? { ...entry, label: t('Contenu d’un autre tableau, non gardé par le vote') }
    : entry.label === 'Contenu masqué' && shownText && exists(entry.objectId) ? { ...entry, label: shownText(entry.objectId) || t('Objet sans texte') } : entry); // hors traduction : valeur enregistrée
  const highest = entries[0]?.count ?? 1;
  // Un bloc par nombre de voix : les ex æquo se lisent ensemble.
  const groups = [...new Set(entries.map(({ count }) => count))].map(count => shownEntries.filter(entry => entry.count === count));
  return <dialog ref={dialog} className="voting-results" aria-labelledby="voting-results-title" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="voting-results-title">{t('Résultats des votes')}</h2>
      <button type="button" className="facilitation-icon" aria-label={t('Fermer')} onClick={close}><X size={20} aria-hidden="true"/></button></header>
    {failure && <p className="form-error" role="alert">{failure} <button type="button" className="text-button" onClick={() => { setFailure(''); setAttempt(value => value + 1); }}>{t('Réessayer')}</button></p>}
    {!sessions ? !failure && <p className="voting-results__empty" role="status">{t('Lecture des votes…')}</p>
      : !sessions.length ? <div className="voting-results__empty"><h3>{t('Aucun vote terminé')}</h3><p>{canManage ? t('Lancez un vote depuis le menu Animer ; son classement apparaîtra ici.') : t('Le classement apparaîtra ici à la fin du premier vote.')}</p></div>
      : <div className="voting-results__body">
        <nav aria-label={t('Votes terminés')}>{(checked.size > 0 || removing && canManage) && <div className="voting-results__several">
          {!checked.size ? <p>{t('Cochez les votes à supprimer.')}</p> : confirming ? confirmation : <button type="button" className="button button-secondary" onClick={() => setConfirming(true)}><Trash2 size={16} aria-hidden="true"/>{removeLabel}</button>}</div>}
        <ul>{sessions.map(session => <li key={session.id}>
          {boxes && <input type="checkbox" aria-label={t('Cocher « {name} »', { name: session.name })} checked={checked.has(session.id)} disabled={busy} onChange={event => {
            const next = new Set(checked);
            if (event.target.checked) next.add(session.id); else next.delete(session.id);
            setChecked(next);
            setConfirming(false);
          }}/>}
          <button type="button" aria-current={session.id === selected || undefined} onClick={() => { setFailure(''); setSelected(session.id); }}><strong>{session.name}</strong>
            <span>{dates.format(session.closedAt)}</span></button></li>)}</ul></nav>
        <section aria-label={t('Classement')} aria-busy={!results}>
          {results && <>
            <div className="voting-results__heading"><div><h3>{results.name}</h3>
              <p>{results.withheld ? results.voters !== null && voterCount(results.voters) : results.entries ? results.voters === null ? t('{voteCount} · {votes} par personne', { voteCount: voteCount(results.voteCount ?? 0), votes: results.votes }) : t('{voteCount} · {voterCount} · {votes} par personne', { voteCount: voteCount(results.voteCount ?? 0), voterCount: voterCount(results.voters ?? 0), votes: results.votes }) : t('Résultat indisponible')}</p>
              {entries.length > 0 && fewVoters(results.voters ?? 0) && <p>{fewVotersWarning}</p>}</div>
              <div className="voting-results__actions">
                {results.entries && results.entries.length > 0 && <>
                  <button type="button" className="button button-secondary" disabled={voteOpen} title={voteOpen ? t('Possible après le vote en cours') : undefined} onClick={() => show(results)}><Eye size={16} aria-hidden="true"/>{t('Afficher sur le tableau')}</button>
                  {!textOf && <button type="button" className="button button-secondary" onClick={() => downloadFile(new Blob([votingCsv({ entries: shownEntries })], { type: 'text/csv;charset=utf-8' }), `${results.name} - votes.csv`)}><Download size={16} aria-hidden="true"/>{t('Exporter en CSV')}</button>}</>}
                {canManage && !checked.size && (confirming ? confirmation
                  : <button type="button" className="facilitation-icon" aria-label={t('Supprimer ce vote')} title={t('Supprimer ce vote')} onClick={() => setConfirming(true)}><Trash2 size={18} aria-hidden="true"/></button>)}
              </div></div>
            {!results.entries ? <p className="voting-results__empty">{t('Ce vote a été clos pendant une mise à jour de Canevif. Ses totaux ne peuvent pas être affichés.')}</p>
              : results.withheld ? <p className="voting-results__empty">{t('Moins de 3 personnes ont voté. Le classement révélerait leur choix : il n’a pas été conservé.')}</p>
              : !entries.length ? <p className="voting-results__empty">{results.voters === null ? t('Aucun total à montrer pour ce vote.') : t('Personne n’a voté pendant cette session.')}</p>
              : <table><thead><tr><th scope="col">{t('Rang')}</th><th scope="col">{t('Objet')}</th><th scope="col">{t('Votes')}</th><th scope="col">{t('Votants uniques')}</th></tr></thead>
                {groups.map(group => <tbody key={group[0].count}>{group.map(entry => <tr key={entry.objectId}><td>{entry.rank}</td>
                  <td><div className="voting-results__entry">{exists(entry.objectId) && !covered?.(entry.objectId) && <Picture id={entry.objectId} draw={picture}/>}
                    <span className="voting-results__words"><span className="voting-results__kind">{linked?.(entry.objectId) && !covered?.(entry.objectId) ? t('Copie liée') : voteKindLabels[entry.kind]}</span>
                    {covered?.(entry.objectId) ? <span className="voting-results__object">{entry.label}</span> : exists(entry.objectId) ? <button type="button" className="voting-results__object" title={t('Montrer sur le tableau')} onClick={() => locate(entry.objectId)}>{shownLabel(entry.label)}</button>
                      : <span className="voting-results__object">{shownLabel(entry.label)}<em>{t('Objet supprimé')}</em></span>}
                    <span className="voting-results__bar" aria-hidden="true" style={{ width: `${Math.max(2, 100 * entry.count / highest)}%` }}/></span></div></td>
                  <td><strong>{entry.count}</strong></td><td>{entry.voters}</td></tr>)}</tbody>)}</table>}
            {results.omitted > 0 && <p className="field-hint">{plural(results.omitted, 'Les 100 premiers objets sont classés ; {omitted} autres ont reçu des votes.', 'Les 100 premiers objets sont classés ; {omitted} autres ont reçu des votes.', { omitted: results.omitted })}</p>}
          </>}
        </section>
      </div>}
  </dialog>;
}
