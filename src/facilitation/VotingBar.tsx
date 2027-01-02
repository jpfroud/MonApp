import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ListChecks, Minus, Plus, Vote as VoteIcon, X } from 'lucide-react';
import { writesInField } from '../typing/typed-keys';
import { acceptsVote, votableKind, voteText } from '../../server/voting-objects.mjs';
import type { BoardObject } from '../model';
import { linkedPlaceholder } from '../board-accessibility';
import FacilitationWindow from './FacilitationWindow';
import type { Voting } from './use-voting';
import type { ShownVotes } from './use-shown-votes';
import { fewVoters, fewVotersWarning, stillVoting, voteCount, voteKindLabels, voterCount } from './voting-text';
import VotingInvitation from './VotingInvitation';
import './voting.css';
import { locale, plural, t } from '../i18n/text.ts';
import { foldText } from '../../server/fold-text.mjs';

const listLimit = 200;

/** Même vote sans viser le tableau : au clavier, au lecteur d’écran ou sur un petit écran. */
function VotingList({ objects, covered, voting }: { objects: readonly BoardObject[]; covered: ReadonlySet<string>; voting: Voting }) {
  const [query, setQuery] = useState('');
  const { round, mine } = voting;
  if (!round) return null;
  const counts = new Map<string, number>();
  for (const id of mine) counts.set(id, (counts.get(id) ?? 0) + 1);
  const needle = foldText(query.trim());
  // Masqué depuis, un objet ne montre rien de lui ; ses votes se reprennent quand même.
  const veiled = needle ? [] : [...counts].filter(([id]) => covered.has(id));
  let copies = 0;
  const candidates = objects.filter(object => acceptsVote(round, object))
    // Le contenu d’une copie liée appartient à un autre tableau : il n’entre pas dans le vote.
    .map(object => ({ object, text: linkedPlaceholder(object) ? t('Copie liée {number}', { number: ++copies }) : voteText(object) }))
    .filter(({ text }) => !needle || foldText(text).includes(needle));
  return <>
    <input type="search" className="voting-list__search" aria-label={t('Rechercher un objet')} placeholder={t('Rechercher')} value={query} onChange={event => setQuery(event.target.value)}/>
    <ul className="voting-list">{veiled.map(([id, count]) => <li key={id} data-voted><span>{t('Contenu masqué')}</span>
      <button type="button" className="facilitation-icon" aria-label={t('Retirer un vote à « {label} »', { label: t('Contenu masqué') })} onClick={() => voting.press(id, true)}><Minus size={16} aria-hidden="true"/></button>
      <output aria-label={t('Mes votes')}>{count}</output></li>)}{candidates.slice(0, listLimit).map(({ object, text }) => {
      const kind = votableKind(object);
      const label = text || t('{kind} sans texte', { kind: kind ? voteKindLabels[kind] : t('Objet') });
      const count = counts.get(object.id) ?? 0;
      return <li key={object.id} data-voted={count > 0 || undefined}><span title={label}>{label}</span>
        <button type="button" className="facilitation-icon" aria-label={t('Retirer un vote à « {label} »', { label })} disabled={!count} onClick={() => voting.press(object.id, true)}><Minus size={16} aria-hidden="true"/></button>
        <output aria-label={t('Mes votes')}>{count}</output>
        <button type="button" className="facilitation-icon" aria-label={t('Voter pour « {label} »', { label })} disabled={mine.length >= round.votes} onClick={() => voting.press(object.id, false)}><Plus size={16} aria-hidden="true"/></button></li>;
    })}</ul>
    {!candidates.length && !veiled.length && <p className="field-hint">{t('Aucun objet ne correspond.')}</p>}
    {candidates.length > listLimit && <p className="field-hint">{t('Les {listLimit} premiers objets sont affichés. Précisez la recherche.', { listLimit })}</p>}
  </>;
}

/** Bande du vote, visible de tous : invitation, session en cours, puis votes posés sur le tableau. */
export default function VotingBar({ starter, voting, votes, objects, covered, touch, onBand, live = true, openResults }: {
  /** Nom de la personne qui a lancé le vote, si la liste des présents le montre ici. */
  starter?: string;
  voting: Voting;
  votes: Pick<ShownVotes, 'page' | 'withheld' | 'closes' | 'shown' | 'sessions' | 'settled' | 'show' | 'hide'>;
  objects: readonly BoardObject[];
  /** Objets d’une étape masquée, absents de `objects`. */
  covered: ReadonlySet<string>; touch: boolean;
  /** Page en direct : le serveur la compte alors parmi les personnes présentes. */
  live?: boolean;
  /** Bande affichée, ou `null` : une présentation cadre ses étapes dessous. */
  onBand?: (band: HTMLElement | null) => void;
  openResults?: (id?: string) => void;
}) {
  const [listAnchor, setListAnchor] = useState<HTMLElement | null>(null);
  const [closeAnchor, setCloseAnchor] = useState<HTMLElement | null>(null);
  const { round, joined, mine, ended, busy, error } = voting;
  const { shown, sessions, hide } = votes;
  const bar = useRef<HTMLElement>(null);
  const roundId = round?.id;
  useLayoutEffect(() => { onBand?.(roundId ? bar.current : null); }, [joined, onBand, roundId]);
  useLayoutEffect(() => () => onBand?.(null), [onBand]);
  const moveFocus = useRef(false);
  // La barre change de forme : ses fenêtres se ferment et le clavier ne reste pas sur un bouton devenu un autre.
  useEffect(() => {
    const { activeElement } = document;
    if ((listAnchor || closeAnchor) && (activeElement === document.body || activeElement?.closest('.facilitation-window'))) moveFocus.current = true;
    setListAnchor(null);
    setCloseAnchor(null);
    if (!moveFocus.current || !bar.current) return;
    // Jamais à qui écrit : un vote peut commencer pendant une saisie.
    if (!writesInField(activeElement)) bar.current.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [round?.id, joined]);
  // Le bouton « Terminer » a disparu avec le vote : la page des résultats fermée, le clavier reprend sur la bande.
  const pageOpen = Boolean(votes.page);
  const wasOpen = useRef(false);
  const banded = Boolean(shown || votes.settled);
  useEffect(() => {
    if (wasOpen.current) moveFocus.current = true;
    wasOpen.current = pageOpen;
    if (pageOpen || !moveFocus.current || round) return;
    // Les voix sont encore en lecture : la bande va venir. Sinon, il n’y en aura pas.
    if (!bar.current && !votes.settled) return;
    if (bar.current && document.activeElement === document.body) bar.current.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [pageOpen, banded]);
  const [postponed, setPostponed] = useState<string>();
  const participate = () => { moveFocus.current = true; voting.join(); };
  // Qui a déjà voté ou répondu garde la barre, sans revoir la fenêtre.
  useEffect(() => { if (round && joined) setPostponed(round.id); }, [round?.id, joined]);
  const left = round ? round.votes - mine.length : 0;
  /** Autres personnes à qui il reste des votes, comptées au clic : elles seules peuvent être coupées par la fin. */
  const [waiting, setWaiting] = useState<number>();
  const [checking, setChecking] = useState(false);
  /** Un clic suffit à partir de trois votants, quand tout le monde a fini. Sinon, ou sans réponse, une question protège les votes à placer et prévient qu’un petit total peut trahir un choix. */
  async function ask(id: string, anchor: HTMLElement) {
    // Un clic refusé plus tôt sur un objet n’a rien à dire de la fin du vote.
    voting.clearRefusal();
    setChecking(true);
    const present = await voting.othersVoting(live);
    setChecking(false);
    if (present?.others === 0 && !fewVoters(present.voters)) return void finish(id);
    setWaiting(present?.others);
    if (anchor.isConnected) setCloseAnchor(anchor);
  }
  async function finish(id: string) {
    moveFocus.current = true;
    votes.closes(id);
    if (!await voting.perform({ action: 'close', id })) { moveFocus.current = false; return; }
    setCloseAnchor(null);
  }
  const closing = closeAnchor && round && <FacilitationWindow anchor={closeAnchor} title={t('Terminer le vote ?')} align="center" close={restore => { setCloseAnchor(null); if (restore) closeAnchor.focus(); }}>
    <p className="field-hint">{waiting ? `${plural(waiting, '{count} autre personne a encore des votes à placer.', '{count} autres personnes ont encore des votes à placer.', { count: waiting })} ` : ''}{t('Il ne sera plus possible de voter ensuite.')}</p>
    {/* Toujours dit : des objets supprimés pendant le vote peuvent laisser moins de votants que le nombre affiché. */}
    <p className="field-hint"><strong>{fewVotersWarning}</strong></p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="facilitation-actions">
      <button type="button" className="button button-secondary" data-initial-focus onClick={() => { setCloseAnchor(null); closeAnchor.focus(); }}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void finish(round.id)}>{t('Terminer')}</button>
    </div>
  </FacilitationWindow>;
  const closeButton = round?.canClose && <button type="button" className="voting-bar__main" aria-disabled={busy || checking || undefined} aria-busy={checking || undefined}
    onClick={event => { if (!busy && !checking) void ask(round.id, event.currentTarget); }}>{t('Terminer')}</button>;
  const failed = error && !closeAnchor && <p className="voting-bar__hint" role="alert">{error}</p>;

  if (round && !joined) return <section key="invitation" ref={bar} tabIndex={-1} className="voting-bar voting-band" data-wide={round.canClose || undefined} aria-label={t('Vote en cours')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p role="status"><strong>{round.name}</strong><span>{plural(round.votes, '{count} vote par personne', '{count} votes par personne', { count: round.votes })}</span></p>
    <div><button type="button" className={round.canClose ? 'voting-bar__quiet' : 'voting-bar__main'} aria-describedby="voting-bar-warning" onClick={participate}>{mine.length ? t('Reprendre') : t('Participer')}</button>{closeButton}</div>
    {/* La fenêtre d’invitation l’a déjà montré : la barre le garde pour les lecteurs d’écran. */}
    <p id="voting-bar-warning" className="sr-only">{t('Vote anonyme. {fewVotersWarning}', { fewVotersWarning })}</p>
    {failed}
    {closing}
    {!mine.length && postponed !== round.id && !busy && <VotingInvitation key={round.id} round={round} touch={touch} launched={voting.launched} starter={starter} start={participate} later={() => { moveFocus.current = true; setPostponed(round.id); bar.current?.focus({ preventScroll: true }); }}/>}
  </section>;
  if (round) return <section key="session" ref={bar} tabIndex={-1} className="voting-bar voting-band" data-joined data-wide aria-label={t('Vote en cours')}>
    <VoteIcon size={20} aria-hidden="true"/>
    <p><strong>{round.name}</strong>
      <span role="status">{left ? plural(left, '{count} vote restant', '{count} votes restants', { count: left }) : t('Tous vos votes sont placés')} · {voterCount(round.voters)}{round.remaining !== undefined && ` · ${stillVoting(round.remaining)}`}</span></p>
    <div>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Voter depuis une liste')} title={t('Voter depuis une liste')} aria-haspopup="dialog" onClick={event => setListAnchor(event.currentTarget)}><ListChecks size={18} aria-hidden="true"/></button>
      <button type="button" className="voting-bar__quiet" onClick={() => { moveFocus.current = true; voting.leave(); }}>{t('Revenir au tableau')}</button>
      {closeButton}
    </div>
    {failed}
    {closing}
    {listAnchor && <FacilitationWindow anchor={listAnchor} title={t('Mes votes')} align="center" close={restore => { setListAnchor(null); if (restore) listAnchor.focus(); }}><VotingList objects={objects} covered={covered} voting={voting}/></FacilitationWindow>}
  </section>;
  const unconfirmed = ended?.unconfirmed && (!shown || shown.id === ended.id) && `. ${t('Vos derniers votes n’ont pas pu être confirmés.')}`;
  if (shown) {
    const several = sessions.length > 1;
    return <section key="shown" ref={bar} tabIndex={-1} className="voting-bar voting-band voting-band--shown" data-wide={several || undefined} aria-label={t('Résultat du vote')}>
      <VoteIcon size={18} aria-hidden="true"/>
      <p role="status"><strong className={several ? 'sr-only' : undefined}>{shown.name}</strong><span>{shown.voters === null ? t('Vote terminé') : t('Vote terminé · {voters}', { voters: voterCount(shown.voters) })}{unconfirmed}</span></p>
      {several && <div className="voting-band__sessions" role="group" aria-label={t('Sessions de vote')}>{sessions.map(({ id, name }) =>
        <button key={id} type="button" aria-pressed={id === shown.id} title={name} onClick={() => votes.show(id)}>{name}</button>)}</div>}
      <div>{openResults && <button type="button" className="voting-bar__quiet" onClick={() => openResults(votes.withheld ?? shown.id)}>{votes.withheld ? t('Voir les résultats') : t('Résultats')}</button>}
        <button type="button" className="voting-bar__quiet voting-band__hide" onClick={hide}><X size={18} aria-hidden="true"/><span>{t('Masquer les votes')}</span></button></div>
    </section>;
  }
  // Aucune voix à poser sur le tableau, ou totaux illisibles : la fin du vote se dit quand même.
  if (ended && openResults && votes.settled) return <section key="ended" ref={bar} tabIndex={-1} className="voting-bar voting-band voting-band--shown" aria-label={t('Vote terminé')}>
    <VoteIcon size={18} aria-hidden="true"/>
    <p role="status"><strong>{ended.name}</strong><span>{t('Vote terminé')}{unconfirmed}</span></p>
    <div><button type="button" className="voting-bar__quiet" onClick={() => openResults(ended.id)}>{t('Voir les résultats')}</button>
      <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Fermer')} onClick={voting.dismissEnded}><X size={18} aria-hidden="true"/></button></div>
  </section>;
  return null;
}
