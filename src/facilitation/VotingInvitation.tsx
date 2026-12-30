import { useLayoutEffect, useRef } from 'react';
import type { VotingRound } from './voting-api';
import { useCalm } from './calm';
import { fewVotersWarning } from './voting-text';
import { plural, t } from '../i18n/text.ts';

/** Une note et sa pastille, telles qu’on les verra : le geste se comprend sans lire. */
const Gesture = ({ kind }: { kind: 'give' | 'take' | 'anonymous' }) => <svg viewBox="0 0 88 60" width="88" height="60" aria-hidden="true">
  <rect x="22" y="12" width="40" height="40" rx="3" fill={kind === 'take' ? '#d8e6ff' : kind === 'give' ? '#fff1a8' : '#cfeee0'}/>
  <path d="M29 26h22M29 33h16" stroke="#22313d" strokeOpacity=".35" strokeWidth="2.5" strokeLinecap="round"/>
  {kind === 'anonymous' ? [34, 50, 66].map(x => <g key={x} fill="#263440" stroke="#fff" strokeWidth="1.5"><circle cx={x} cy="38" r="5.5"/><path d={`M${x - 9} 56a9 9 0 0 1 18 0z`}/></g>)
    : <>
      <circle cx="62" cy="12" r="9.5" fill={kind === 'give' ? '#c9304a' : '#fff'} stroke={kind === 'give' ? '#fff' : '#c9304a'} strokeWidth="2" strokeDasharray={kind === 'give' ? undefined : '3 2.4'}/>
      <path d={kind === 'give' ? 'M59.6 9.6l2.8-2v9' : 'M58 12h8'} fill="none" stroke={kind === 'give' ? '#fff' : '#c9304a'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M50 34l0 17 4.4-4 3 6.4 3.6-1.7-3-6.2 6-.5z" fill="#22313d" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round"/></>}
</svg>;

/** Fenêtre ouverte chez chaque personne au départ d’un vote, à la fin de sa saisie, chez qui l’a lancé aussi : le tableau attend qu’elle y réponde. */
export default function VotingInvitation({ round, touch, launched, starter, start, later }: { round: VotingRound; touch: boolean; launched: boolean; starter?: string; start: () => void; later: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = useCalm(launched);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!ready || !element) return;
    element.showModal();
    // Le focus reste sur la fenêtre : une frappe en cours n’active aucun bouton.
    element.focus({ preventScroll: true });
    return () => element.close();
  }, [ready]);
  if (!ready) return null;
  return <dialog ref={dialog} tabIndex={-1} className="voting-invitation" aria-labelledby="voting-invitation-title" aria-describedby="voting-invitation-rules"
    onCancel={event => { event.preventDefault(); later(); }} onKeyDown={event => event.stopPropagation()}>
    <p className="voting-invitation__from">{launched ? t('Vous lancez un vote') : starter ? t('{name} lance un vote', { name: starter }) : t('L’animation du tableau lance un vote')}</p>
    <h2 id="voting-invitation-title">{round.name}</h2>
    <div id="voting-invitation-rules">
      <p>{plural(round.votes, 'Vous avez {count} vote.', 'Vous avez {count} votes.', { count: round.votes })}</p>
      <ul>
        <li><Gesture kind="give"/>{touch ? t('Touchez un objet pour lui donner une voix') : t('Cliquez un objet pour lui donner une voix')}</li>
        <li><Gesture kind="take"/>{touch ? t('Appuyez longuement pour la reprendre') : t('Maj + clic pour la reprendre')}</li>
        <li><Gesture kind="anonymous"/>{t('Personne ne voit vos choix')}</li>
      </ul>
      <p className="field-hint">{t('Vote anonyme. {fewVotersWarning}', { fewVotersWarning })}</p>
    </div>
    <div className="voting-invitation__actions">
      <button type="button" className="button button-secondary" onClick={later}>{t('Plus tard')}</button>
      <button type="button" className="button button-primary" onClick={start}>{t('Commencer à voter')}</button>
    </div>
  </dialog>;
}
