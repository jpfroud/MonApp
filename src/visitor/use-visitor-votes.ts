import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestVoting, VotingRequestError, type VotingAccess, type VotingResults, type VotingSummary } from '../facilitation/voting-api';
import type { Voting } from '../facilitation/use-voting';
import type { VisitorLiveConnection } from '../use-visitor-live';
import { t } from '../i18n/text.ts';

/** Une salle entière reçoit le signal ensemble : ses lectures se répartissent sur ce délai. */
const signalSpread = 400;
/** Un lien en lecture ne reçoit pas le signal des votes : ce qu’il affiche se relit à ce rythme. */
const readingInterval = 20_000;

/** Votes terminés d’un visiteur, et celui dont il affiche les totaux sur son tableau. */
export function useVisitorVotes({ access, voting, observe, say }: {
  access: VotingAccess | null;
  voting: Voting;
  observe: VisitorLiveConnection['observe'] | undefined;
  say: (text: string) => void;
}) {
  // La portée garde la même valeur pendant une coupure : la page n’a alors rien à relire.
  const key = access && JSON.stringify(access);
  const stable = useMemo(() => key ? JSON.parse(key) as VotingAccess : null, [key]);
  const [sessions, setSessions] = useState<VotingSummary[]>();
  const [chosen, setChosen] = useState<VotingResults>();
  const [page, setPage] = useState<{ id?: string }>();
  const [changes, setChanges] = useState(0);
  const reading = useRef<AbortController>(undefined);
  const showing = useRef<AbortController>(undefined);
  const { round, closed, dismissEnded } = voting;

  const refresh = useCallback(() => {
    reading.current?.abort();
    // Des totaux demandés avant ce changement ne s’affichent plus après lui.
    showing.current?.abort();
    if (!stable) return;
    const controller = reading.current = new AbortController();
    requestVoting<{ sessions: VotingSummary[] }>({ ...stable, path: `${stable.path}/history` }, controller.signal).then(({ sessions: found }) => {
      setSessions(found);
      // Un vote effacé emporte les totaux affichés.
      setChosen(current => found.some(({ id }) => id === current?.id) ? current : undefined);
    }, failure => {
      if (controller.signal.aborted || !(failure instanceof VotingRequestError) || ![401, 403, 404, 409].includes(failure.status)) return;
      // Un serveur plus ancien ne connaît pas ces lectures : le menu ne se montre pas.
      setSessions(failure.status === 409 ? [] : undefined);
      setChosen(undefined);
    });
  }, [stable]);
  useEffect(() => {
    setSessions(undefined);
    setChosen(undefined);
    setPage(undefined);
    refresh();
    return () => { reading.current?.abort(); showing.current?.abort(); };
  }, [refresh]);

  useEffect(() => {
    let timer = 0;
    const stop = observe?.(message => {
      if (message.type !== 'visitor-voting') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        refresh();
        setChanges(count => count + 1);
      }, Math.random() * signalSpread);
    });
    return () => { stop?.(); window.clearTimeout(timer); };
  }, [observe, refresh]);
  const watched = Boolean(chosen || page);
  useEffect(() => {
    if (!watched) return;
    const timer = window.setInterval(refresh, readingInterval);
    return () => window.clearInterval(timer);
  }, [refresh, watched]);
  // Un nouveau vote remplace les totaux affichés du précédent.
  useEffect(() => { if (round?.id) { showing.current?.abort(); setChosen(undefined); } }, [round?.id]);

  const shown = round ? undefined : chosen ?? closed ?? undefined;
  const hide = () => { setChosen(undefined); dismissEnded(); };
  async function show() {
    const latest = sessions?.[0];
    if (!stable || !latest) return;
    showing.current?.abort();
    const controller = showing.current = new AbortController();
    try {
      const { session } = await requestVoting<{ session: VotingResults }>({ ...stable, path: `${stable.path}/${latest.id}` }, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]));
      if (!controller.signal.aborted) setChosen(session);
    } catch (failure) {
      if (controller.signal.aborted) return;
      say(failure instanceof VotingRequestError ? failure.message : t('Les résultats n’ont pas pu être lus. Réessayez.'));
      refresh();
    }
  }
  return { access: stable, available: sessions !== undefined, finished: Boolean(sessions?.length), changes, page, openPage: (id?: string) => setPage({ id }), closePage: () => setPage(undefined),
    refresh, shown: shown && { id: shown.id, name: shown.name, voters: shown.voters, withheld: shown.withheld },
    marks: shown?.entries, choose: setChosen, show, hide };
}
