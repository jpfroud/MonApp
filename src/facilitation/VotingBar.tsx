import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ListChecks, Minus, Plus, Vote as VoteIcon, X } from 'lucide-react';
import { acceptsVote, votableKind, voteText } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import FacilitationWindow from './FacilitationWindow';
import type { Voting } from './use-voting';
import { fewVoters, fewVotersWarning, stillVoting, voteCount, voteKindLabels, voterCount } from './voting-text';
import VotingInvitation from './VotingInvitation';
import './voting.css';
import { locale, plural, t } from '../i18n/text.ts';

const listLimit = 200;

/** Même vote sans viser le tableau : au clavier, au lecteur d’écran ou sur un petit écran. */
function VotingList({ objects, voting }: { objects: readonly BoardObject[]; voting: Voting }) {
  const [query, setQuery] = useState('');
  const { round, mine } = voting;
  if (!round) return null;
  const counts = new Map<string, number>();
  for (const id of mine) counts.set(id, (counts.get(id) ?? 0) + 1);
  const needle = query.trim().toLocaleLowerCase(locale);
  const candidates = objects.filter(object => acceptsVote(round, object)).map(object => ({ object, text: voteText(object) }))
    .filter(({ text }) => !needle || text.toLocaleLowerCase(locale).includes(needle));
  return <>
    <input type="search" className="voting-list__search" aria-label={t('Rechercher un objet')} placeholder={t('Rechercher')} value={query} onChange={event => setQuery(event.target.value)}/>
    <ul className="voting-list">{candidates.slice(0, listLimit).map(({ object, text }) => {
      const kind = votableKind(object);
      const label = text || t('{kind} sans texte', { kind: kind ? voteKindLabels[kind] : t('Objet') });
      const count = counts.get(object.id) ?? 0;
      return <li key={object.id} data-voted={count > 0 || undefined}><span title={label}>{label}</span>
        <button type="button" className="facilitation-icon" aria-label={t('Retirer un vote à « {label} »', { label })} disabled={!count} onClick={() => voting.press(object.id, true)}><Minus size={16} aria-hidden="true"/></button>
        <output aria-label={t('Mes votes')}>{count}</output>
        <button type="button" className="facilitation-icon" aria-label={t('Voter pour « {label} »', { label })} disabled={mine.length >= round.votes} onClick={() => voting.press(object.id, false)}><Plus size={16} aria-hidden="true"/></button></li>;
    })}</ul>
    {!candidates.length && <p className="field-hint">{t('Aucun objet ne correspond.')}</p>}
    {candidates.length > listLimit && <p className="field-hint">{t('Les {listLimit} premiers objets sont affichés. Précisez la recherche.', { listLimit })}</p>}
  </>;
}

/** Barre du vote, visible de tous : invitation, session en cours, puis résultat posé sur le tableau. */
export default function VotingBar({ voting, objects, touch, shown, steps, openResults, hideResults }: {
  voting: Voting; objects: readonly BoardObject[]; touch: boolean;
  /** Résultat affiché sur le tableau. */
  shown?: { id: string; name: string; voters: number | null; withheld?: boolean };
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
  const closing = closeAnchor && round && <FacilitationWindow anchor={closeAnchor} title={t('Terminer le vote ?')} align="center" close={restore => { setCloseAnchor(null); if (restore) closeAnchor.focus(); }}>
    <p className="field-hint">{round.voters ? plural(round.voters, '{count} votant jusqu’ici.', '{count} votants jusqu’ici.', { count: round.voters }) : t('Personne n’a encore voté.')}{' '}{t('Il ne sera plus possible de voter ensuite.')}</p>
    {fewVoters(round.voters) && <p className="field-hint"><strong>{fewVotersWarning}</strong></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="facilitation-actions">
      <button type="button" className="button button-secondary" data-initial-focus onClick={() => { setCloseAnchor(null); closeAnchor.focus(); }}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void voting.perform({ action: 'close', id: round.id }).then(closed => {
        if (!closed) return;
        setCloseAnchor(null);
        openResults?.(round.id);
      })}>{t('Terminer')}</button>
    </div>
  </FacilitationWindow>;
  const closeButton = round?.canClose && <button type="button" className="voting-bar__quiet" aria-haspopup="dialog" onClick={event => setCloseAnchor(event.currentTarget)}>{t('Terminer')}</button>;

  if (round && !joined) return <section key="invitation" ref={bar} tabIndex={-1} className="voting-bar" data-wide={round.canClose || undefined} aria-label={t('Vote en cours')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{round.name}</strong><span>{plural(round.votes, '{count} vote par personne', '{count} votes par personne', { count: round.votes })}</span></p>
    <div>{closeButton}<button type="button" className="voting-bar__main" aria-describedby="voting-bar-warning" onClick={participate}>{mine.length ? t('Reprendre') : t('Participer')}</button></div>
    {/* La fenêtre d’invitation l’a déjà montré : la barre le garde pour les lecteurs d’écran. */}
    <p id="voting-bar-warning" className="sr-only">{t('Vote anonyme. {fewVotersWarning}', { fewVotersWarning })}</p>
    {closing}
    {!mine.length && postponed !== round.id && !busy && <VotingInvitation key={round.id} round={round} touch={touch} start={participate} later={() => { moveFocus.current = true; setPostponed(round.id); bar.current?.focus({ preventScroll: true }); }}/>}
  </section>;
  if (round) return <section key="session" ref={bar} tabIndex={-1} className="voting-bar" data-joined data-wide aria-label={t('Vote en cours')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p><strong>{round.name}</strong>
      <span role="status">{left ? plural(left, '{count} vote restant', '{count} votes restants', { count: left }) : t('Tous vos votes sont placés')} · {voterCount(round.voters)}{round.remaining !== undefined && ` · ${stillVoting(round.remaining)}`}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Voter depuis une liste')} title={t('Voter depuis une liste')} aria-haspopup="dialog" onClick={event => setListAnchor(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      {closeButton}
      <button type="button" className="voting-bar__main" onClick={() => { moveFocus.current = true; voting.leave(); }}>{t('Revenir au tableau')}</button>
    </div>
    {error && !closeAnchor ? <p className="voting-bar__hint" role="alert">{error}</p>
      // La consigne s’efface au premier vote : la barre tient alors sur une ligne.
      : !mine.length && <p className="voting-bar__hint">{touch ? t('Touchez un objet pour voter, appuyez longuement pour retirer un vote.') : t('Cliquez un objet pour voter, sa pastille pour retirer un vote.')}</p>}
    {closing}
    {listAnchor && <FacilitationWindow anchor={listAnchor} title={t('Mes votes')} align="center" close={restore => { setListAnchor(null); if (restore) listAnchor.focus(); }}><VotingList objects={objects} voting={voting}/></FacilitationWindow>}
  </section>;
  const unconfirmed = ended?.unconfirmed && (!shown || shown.id === ended.id) && `. ${t('Vos derniers votes n’ont pas pu être confirmés.')}`;
  if (shown) return <section key="shown" ref={bar} tabIndex={-1} className="voting-bar" data-wide={(openResults || shown.withheld) && true} aria-label={t('Résultat du vote')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{shown.name}</strong><span>{shown.voters === null ? t('Vote terminé') : shown.withheld ? t('Vote terminé · {voters} : trop peu pour un résultat anonyme', { voters: voterCount(shown.voters) }) : t('Vote terminé · {voters}', { voters: voterCount(shown.voters) })}{unconfirmed}</span></p>
    <div>{steps}{openResults && <button type="button" className="voting-bar__quiet" onClick={() => openResults(shown.id)}>{t('Résultats')}</button>}
      <button type="button" className="voting-bar__main" onClick={hideResults}>{t('Masquer les votes')}</button></div>
  </section>;
  if (ended && openResults) return <section key="ended" ref={bar} tabIndex={-1} className="voting-bar" aria-label={t('Vote terminé')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{ended.name}</strong><span>{t('Vote terminé')}{unconfirmed}</span></p>
    <div><button type="button" className="voting-bar__main" onClick={() => openResults(ended.id)}>{t('Voir les résultats')}</button>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Fermer')} onClick={voting.dismissEnded}><X size={18} aria-hidden="true"/></button></div>
  </section>;
  return null;
}
