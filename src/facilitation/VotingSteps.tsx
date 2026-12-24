import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requestVoting, type VotingAccess, type VotingResults, type VotingSummary } from './voting-api';
import { t } from '../i18n/text.ts';

/** Passe d’une session de vote terminée à l’autre sans quitter le tableau, de la plus ancienne à la plus récente. */
export default function VotingSteps({ access, current, changes, show }: { access: VotingAccess; current: string; changes: number; show: (results: VotingResults) => void }) {
  const [sessions, setSessions] = useState<VotingSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<AbortController>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    requestVoting<{ sessions: VotingSummary[] }>({ ...access, path: `${access.path}/history` }, controller.signal)
      .then(({ sessions: found }) => setSessions(found.filter(session => session.voteCount || session.voteCount === undefined || session.id === current).reverse()), () => {});
    return () => controller.abort();
    // La liste se lit à l’ouverture, puis après un échec : un vote a pu être supprimé entre-temps.
  }, [access, attempt, changes]);
  useEffect(() => () => pending.current?.abort(), []);
  const position = sessions.findIndex(session => session.id === current);
  if (sessions.length < 2 || position < 0) return null;
  function go(step: number) {
    if (!sessions[position + step]) return;
    pending.current?.abort();
    const controller = pending.current = new AbortController();
    setFailed(false);
    requestVoting<{ session: VotingResults }>({ ...access, path: `${access.path}/${sessions[position + step].id}` }, controller.signal)
      .then(({ session }) => show(session), () => { if (!controller.signal.aborted) { setFailed(true); setAttempt(value => value + 1); } });
  }
  return <span className="voting-steps" role="group" aria-label={t('Sessions de vote')}>
    <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Vote précédent')} title={t('Vote précédent')} aria-disabled={position === 0} onClick={() => go(-1)}><ChevronLeft size={18} aria-hidden="true"/></button>
    <span role="status" aria-label={failed ? t('Ce vote n’a pas pu être lu. Réessayez.') : t('Vote {number} sur {count}', { number: position + 1, count: sessions.length })}>{failed ? t('Réessayez') : `${position + 1}/${sessions.length}`}</span>
    <button type="button" className="voting-bar__quiet voting-bar__icon" aria-label={t('Vote suivant')} title={t('Vote suivant')} aria-disabled={position === sessions.length - 1} onClick={() => go(1)}><ChevronRight size={18} aria-hidden="true"/></button>
  </span>;
}
