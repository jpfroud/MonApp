import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ListChecks, Minus, Plus, Vote as VoteIcon, X } from 'lucide-react';
import { acceptsVote, votableKind, voteText } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import FacilitationWindow from './FacilitationWindow';
import type { Voting } from './use-voting';
import { fewVoters, fewVotersWarning, stillVoting, voteCount, voteKindLabels, voterCount } from './voting-text';
import VotingInvitation from './VotingInvitation';
import './voting.css';

const listLimit = 200;

/** Même vote sans viser le tableau : au clavier, au lecteur d’écran ou sur un petit écran. */
function VotingList({ objects, voting }: { objects: readonly BoardObject[]; voting: Voting }) {
  const [query, setQuery] = useState('');
  const { round, mine } = voting;
  if (!round) return null;
  const counts = new Map<string, number>();
  for (const id of mine) counts.set(id, (counts.get(id) ?? 0) + 1);
  const needle = query.trim().toLocaleLowerCase('fr');
  const candidates = objects.filter(object => acceptsVote(round, object)).map(object => ({ object, text: voteText(object) }))
    .filter(({ text }) => !needle || text.toLocaleLowerCase('fr').includes(needle));
  return <>
    <input type="search" className="voting-list__search" aria-label="Rechercher un objet" placeholder="Rechercher" value={query} onChange={event => setQuery(event.target.value)}/>
    <ul className="voting-list">{candidates.slice(0, listLimit).map(({ object, text }) => {
      const kind = votableKind(object);
      const label = text || `${kind ? voteKindLabels[kind] : 'Objet'} sans texte`;
      const count = counts.get(object.id) ?? 0;
      return <li key={object.id} data-voted={count > 0 || undefined}><span title={label}>{label}</span>
        <button type="button" className="facilitation-icon" aria-label={`Retirer un vote à « ${label} »`} disabled={!count} onClick={() => voting.press(object.id, true)}><Minus size={16} aria-hidden="true"/></button>
        <output aria-label="Mes votes">{count}</output>
        <button type="button" className="facilitation-icon" aria-label={`Voter pour « ${label} »`} disabled={mine.length >= round.votes} onClick={() => voting.press(object.id, false)}><Plus size={16} aria-hidden="true"/></button></li>;
    })}</ul>
    {!candidates.length && <p className="field-hint">Aucun objet ne correspond.</p>}
    {candidates.length > listLimit && <p className="field-hint">Les {listLimit} premiers objets sont affichés. Précisez la recherche.</p>}
  </>;
}

/** Barre du vote, visible de tous : invitation, session en cours, puis résultat posé sur le tableau. */
export default function VotingBar({ voting, objects, touch, shown, steps, openResults, hideResults }: {
  voting: Voting; objects: readonly BoardObject[]; touch: boolean;
  /** Résultat affiché sur le tableau. */
  shown?: { id: string; name: string; voters: number; withheld?: boolean };
  /** Passage d’une session terminée à l’autre. */
  steps?: ReactNode;
  openResults?: (id?: string) => void; hideResults: () => void;
}) {
  const [listAnchor, setListAnchor] = useState<HTMLElement | null>(null);
  const [closeAnchor, setCloseAnchor] = useState<HTMLElement | null>(null);
  const { round, joined, mine, ended, busy, error } = voting;
  const bar = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  // La barre change de forme : ses fenêtres se ferment et le clavier ne reste pas sur un bouton devenu un autre.
  useEffect(() => {
    const { activeElement } = document;
    if ((listAnchor || closeAnchor) && (activeElement === document.body || activeElement?.closest('.facilitation-window'))) moveFocus.current = true;
    setListAnchor(null);
    setCloseAnchor(null);
    if (moveFocus.current) bar.current?.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [round?.id, joined]);
  const [postponed, setPostponed] = useState<string>();
  const participate = () => { moveFocus.current = true; hideResults(); voting.join(); };
  // Qui a déjà voté ou répondu garde la barre, sans revoir la fenêtre.
  useEffect(() => { if (round && joined) setPostponed(round.id); }, [round?.id, joined]);
  const left = round ? round.votes - mine.length : 0;
  const closing = closeAnchor && round && <FacilitationWindow anchor={closeAnchor} title="Terminer le vote ?" align="center" close={restore => { setCloseAnchor(null); if (restore) closeAnchor.focus(); }}>
    <p className="field-hint">{round.voters ? `${voterCount(round.voters)} jusqu’ici.` : 'Personne n’a encore voté.'} Il ne sera plus possible de voter ensuite.</p>
    {fewVoters(round.voters) && <p className="field-hint"><strong>{fewVotersWarning}</strong></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="facilitation-actions">
      <button type="button" className="button button-secondary" data-initial-focus onClick={() => { setCloseAnchor(null); closeAnchor.focus(); }}>Annuler</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void voting.perform({ action: 'close', id: round.id }).then(closed => {
        if (!closed) return;
        setCloseAnchor(null);
        openResults?.(round.id);
      })}>Terminer</button>
    </div>
  </FacilitationWindow>;
  const closeButton = round?.canClose && <button type="button" className="voting-bar__quiet" aria-haspopup="dialog" onClick={event => setCloseAnchor(event.currentTarget)}>Terminer</button>;

  if (round && !joined) return <section key="invitation" ref={bar} tabIndex={-1} className="voting-bar" data-wide={round.canClose || undefined} aria-label="Vote en cours">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{round.name}</strong><span>{voteCount(round.votes)} par personne</span></p>
    <div>{closeButton}<button type="button" className="voting-bar__main" aria-describedby="voting-bar-warning" onClick={participate}>{mine.length ? 'Reprendre' : 'Participer'}</button></div>
    {/* La fenêtre d’invitation l’a déjà montré : la barre le garde pour les lecteurs d’écran. */}
    <p id="voting-bar-warning" className="sr-only">Vote anonyme. {fewVotersWarning}</p>
    {closing}
    {!mine.length && postponed !== round.id && !busy && <VotingInvitation key={round.id} round={round} touch={touch} start={participate} later={() => { moveFocus.current = true; setPostponed(round.id); bar.current?.focus({ preventScroll: true }); }}/>}
  </section>;
  if (round) return <section key="session" ref={bar} tabIndex={-1} className="voting-bar" data-joined data-wide aria-label="Vote en cours">
    <VoteIcon size={20} aria-hidden="true"/>
    <p><strong>{round.name}</strong>
      <span role="status">{left ? `${left} vote${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}` : 'Tous vos votes sont placés'} · {voterCount(round.voters)}{round.remaining !== undefined && ` · ${stillVoting(round.remaining)}`}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label="Voter depuis une liste" title="Voter depuis une liste" aria-haspopup="dialog" onClick={event => setListAnchor(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      {closeButton}
      <button type="button" className="voting-bar__main" onClick={() => { moveFocus.current = true; voting.leave(); }}>Revenir au tableau</button>
    </div>
    {error && !closeAnchor ? <p className="voting-bar__hint" role="alert">{error}</p>
      // La consigne s’efface au premier vote : la barre tient alors sur une ligne.
      : !mine.length && <p className="voting-bar__hint">{touch ? 'Touchez un objet pour voter, appuyez longuement pour retirer un vote.' : 'Cliquez un objet pour voter, sa pastille pour retirer un vote.'}</p>}
    {closing}
    {listAnchor && <FacilitationWindow anchor={listAnchor} title="Mes votes" align="center" close={restore => { setListAnchor(null); if (restore) listAnchor.focus(); }}><VotingList objects={objects} voting={voting}/></FacilitationWindow>}
  </section>;
  const unconfirmed = ended?.unconfirmed && (!shown || shown.id === ended.id) && '. Vos derniers votes n’ont pas pu être confirmés.';
  if (shown) return <section key="shown" ref={bar} tabIndex={-1} className="voting-bar" data-wide={(openResults || shown.withheld) && true} aria-label="Résultat du vote">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{shown.name}</strong><span>Vote terminé · {voterCount(shown.voters)}{shown.withheld && ' : trop peu pour un résultat anonyme'}{unconfirmed}</span></p>
    <div>{steps}{openResults && <button type="button" className="voting-bar__quiet" onClick={() => openResults(shown.id)}>Résultats</button>}
      <button type="button" className="voting-bar__main" onClick={hideResults}>Masquer les votes</button></div>
  </section>;
  if (ended && openResults) return <section key="ended" ref={bar} tabIndex={-1} className="voting-bar" aria-label="Vote terminé">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{ended.name}</strong><span>Vote terminé{unconfirmed}</span></p>
    <div><button type="button" className="voting-bar__main" onClick={() => openResults(ended.id)}>Voir les résultats</button>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label="Fermer" onClick={voting.dismissEnded}><X size={18} aria-hidden="true"/></button></div>
  </section>;
  return null;
}
