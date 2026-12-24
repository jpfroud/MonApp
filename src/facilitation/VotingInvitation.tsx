import { useLayoutEffect, useRef } from 'react';
import { Vote as VoteIcon } from 'lucide-react';
import type { VotingRound } from './voting-api';
import { useTypingPause } from './use-typing-pause';
import { fewVotersWarning, voteCount } from './voting-text';
import { plural, t } from '../i18n/text.ts';

/** Fenêtre ouverte chez chaque personne au départ d’un vote, à la fin de sa saisie : le tableau attend qu’elle y réponde. */
export default function VotingInvitation({ round, touch, start, later }: { round: VotingRound; touch: boolean; start: () => void; later: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = useTypingPause(400, true);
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
    <VoteIcon size={28} aria-hidden="true"/>
    <h2 id="voting-invitation-title">{round.name}</h2>
    <div id="voting-invitation-rules">
      <p>{plural(round.votes, 'Vous avez {count} vote.', 'Vous avez {count} votes.', { count: round.votes })}{' '}{touch ? t('Touchez un objet pour lui en donner un, plusieurs fois si vous voulez.') : t('Cliquez un objet pour lui en donner un, plusieurs fois si vous voulez.')}</p>
      <p className="field-hint">{t('Vote anonyme. {fewVotersWarning}', { fewVotersWarning })}</p>
    </div>
    <div className="voting-invitation__actions">
      <button type="button" className="button button-secondary" onClick={later}>{t('Plus tard')}</button>
      <button type="button" className="button button-primary" onClick={start}>{t('Commencer à voter')}</button>
    </div>
  </dialog>;
}
