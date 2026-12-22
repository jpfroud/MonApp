import { useState } from 'react';
import { ListChecks, Minus, Plus, Vote as VoteIcon, X } from 'lucide-react';
import { acceptsVote, votableKind, voteText } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import FacilitationWindow from './FacilitationWindow';
import type { Voting } from './use-voting';
import { voteCount, voteKindLabels, voterCount } from './voting-text';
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
export default function VotingBar({ voting, objects, touch, shown, openResults, hideResults }: {
  voting: Voting; objects: readonly BoardObject[]; touch: boolean;
  /** Résultat affiché sur le tableau. */
  shown?: { id: string; name: string; voters: number };
  openResults?: (id?: string) => void; hideResults: () => void;
}) {
  const [listAnchor, setListAnchor] = useState<HTMLElement | null>(null);
  const [closeAnchor, setCloseAnchor] = useState<HTMLElement | null>(null);
  const { round, joined, mine, ended, busy, error } = voting;
  const left = round ? round.votes - mine.length : 0;
  const closing = closeAnchor && round && <FacilitationWindow anchor={closeAnchor} title="Terminer le vote ?" align="center" close={() => setCloseAnchor(null)}>
    <p className="field-hint">{round.voters ? `${voterCount(round.voters)} jusqu’ici.` : 'Personne n’a encore voté.'} Il ne sera plus possible de voter ensuite.</p>
    {round.voters === 1 && <p className="field-hint"><strong>Une seule personne a voté : le résultat révèle son choix.</strong></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="facilitation-actions">
      <button type="button" className="button button-secondary" onClick={() => setCloseAnchor(null)}>Continuer</button>
      <button type="button" className="button button-primary" data-initial-focus disabled={busy} onClick={() => void voting.perform({ action: 'close', id: round.id }).then(closed => {
        if (!closed) return;
        setCloseAnchor(null);
        openResults?.(round.id);
      })}>Terminer</button>
    </div>
  </FacilitationWindow>;
  const closeButton = round?.canClose && <button type="button" className="voting-bar__quiet" aria-haspopup="dialog" onClick={event => setCloseAnchor(event.currentTarget)}>Terminer</button>;

  if (round && !joined) return <section className="voting-bar" data-wide={round.canClose || undefined} aria-label="Vote en cours">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{round.name}</strong><span>{voteCount(round.votes)} par personne</span></p>
    <div>{closeButton}<button type="button" className="voting-bar__main" onClick={() => { hideResults(); voting.join(); }}>{mine.length ? 'Reprendre' : 'Participer'}</button></div>
    {closing}
  </section>;
  if (round) return <section className="voting-bar" data-joined data-wide aria-label="Vote en cours">
    <VoteIcon size={20} aria-hidden="true"/>
    <p><strong>{round.name}</strong>
      <span role="status">{left ? `${left} vote${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}` : 'Tous vos votes sont placés'} · {voterCount(round.voters)}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label="Voter depuis une liste" title="Voter depuis une liste" aria-haspopup="dialog" onClick={event => setListAnchor(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      {closeButton}
      <button type="button" className="voting-bar__main" onClick={voting.leave}>Revenir au tableau</button>
    </div>
    {error && !closeAnchor ? <p className="voting-bar__hint" role="alert">{error}</p>
      : <p className="voting-bar__hint">{touch ? 'Touchez un objet pour voter, appuyez longuement pour retirer un vote.' : 'Cliquez un objet pour voter, Maj+clic pour retirer un vote.'}</p>}
    {closing}
    {listAnchor && <FacilitationWindow anchor={listAnchor} title="Mes votes" align="center" close={restore => { setListAnchor(null); if (restore) listAnchor.focus(); }}><VotingList objects={objects} voting={voting}/></FacilitationWindow>}
  </section>;
  if (shown) return <section className="voting-bar" data-wide={openResults && true} aria-label="Résultat du vote">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{shown.name}</strong><span>Vote terminé · {voterCount(shown.voters)}</span></p>
    <div>{openResults && <button type="button" className="voting-bar__quiet" onClick={() => openResults(shown.id)}>Résultats</button>}
      <button type="button" className="voting-bar__main" onClick={hideResults}>Masquer les votes</button></div>
  </section>;
  if (ended && openResults) return <section className="voting-bar" aria-label="Vote terminé">
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{ended.name}</strong><span>Vote terminé</span></p>
    <div><button type="button" className="voting-bar__main" onClick={() => openResults(ended.id)}>Voir les résultats</button>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label="Fermer" onClick={voting.dismissEnded}><X size={18} aria-hidden="true"/></button></div>
  </section>;
  return null;
}
