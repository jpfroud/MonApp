import { useEffect, useMemo, useState } from 'react';
import type { VotingAccess } from '../facilitation/voting-api';
import { useShownVotes } from '../facilitation/use-shown-votes';
import type { Voting } from '../facilitation/use-voting';
import type { VisitorLiveConnection } from '../use-visitor-live';

/** Une salle entière reçoit le signal ensemble : ses lectures se répartissent sur ce délai. */
const signalSpread = 400;
/** Un lien en lecture ne reçoit pas le signal des votes : les totaux affichés se relisent à ce rythme. */
const readingInterval = 20_000;

/** Votes terminés d’un visiteur : les mêmes que ceux d’un membre, retrouvés au signal ou à leur rythme. */
export function useVisitorVotes({ access, linkId, voting, observe, paused, stayOnBoard, say }: {
  access: VotingAccess | null;
  linkId: string;
  voting: Voting;
  observe: VisitorLiveConnection['observe'] | undefined;
  /** Mode privé : le serveur ne donne plus les votes, ils se relisent à sa fin. */
  paused: boolean;
  stayOnBoard: boolean;
  say: (text: string) => void;
}) {
  const [changes, setChanges] = useState(0);
  useEffect(() => observe?.(message => { if (message.type === 'visitor-voting') setChanges(count => count + 1); }), [observe]);
  useEffect(() => { if (!paused) setChanges(count => count + 1); }, [paused]);
  const memory = useMemo(() => ({ storage: 'session' as const, key: `canevif-visiteur-votes:${linkId}` }), [linkId]);
  const votes = useShownVotes({ access, voting, changes, spread: signalSpread, interval: readingInterval, memory, stayOnBoard, say });
  return { ...votes, changes };
}
