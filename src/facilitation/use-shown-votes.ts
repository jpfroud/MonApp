import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Voting } from './use-voting';
import { requestVoting, VotingRequestError, type VotingAccess, type VotingResults, type VotingSummary } from './voting-api';
import { writesInField } from '../typing/typed-keys';
import { t } from '../i18n/text.ts';

/** Où ce navigateur retient que la personne a masqué les votes : un compte garde ce choix, un visiteur le garde avec son onglet. */
export type VotesMemory = { storage: 'local' | 'session'; key: string };

const storageOf = ({ storage }: VotesMemory) => storage === 'local' ? window.localStorage : window.sessionStorage;
/** Moment du dernier vote masqué : ce vote et les précédents restent masqués, le suivant se montrera. */
function hiddenSince(memory: VotesMemory) {
  try { return Number(storageOf(memory).getItem(memory.key)) || 0; } catch { return 0; }
}
function keepHidden(memory: VotesMemory, since: number) {
  try {
    if (since) storageOf(memory).setItem(memory.key, String(since));
    else storageOf(memory).removeItem(memory.key);
  } catch { /* Le choix vaut alors pour cette page. */ }
}

/** Votes sans aucune voix passés avant d’en trouver un à montrer ; un visiteur doit lire chacun pour le savoir. */
const emptyVotesPassed = 5;

/**
 * Votes terminés, et celui dont les totaux sont posés sur les objets : le dernier qui a reçu des voix, sans rien demander,
 * jusqu’à ce que la personne les masque. Masquer ne vaut que pour elle.
 */
export function useShownVotes({ access, voting, changes, spread, interval, memory, stayOnBoard, say }: {
  access: VotingAccess | null;
  voting: Voting;
  /** Augmente à chaque début, fin ou effacement annoncé par le serveur. */
  changes: number;
  /** Une salle entière reçoit l’annonce ensemble : ses lectures se répartissent sur ce délai. */
  spread: number;
  /** Rythme de relecture de qui ne reçoit pas toujours l’annonce. */
  interval?: number;
  memory: VotesMemory;
  /** Présentation en cours : les résultats ne s’ouvrent pas par-dessus. */
  stayOnBoard: boolean;
  say: (text: string) => void;
}) {
  // La portée garde la même valeur pendant une coupure : il n’y a alors rien à relire.
  const key = access && JSON.stringify(access);
  const stable = useMemo(() => key ? JSON.parse(key) as VotingAccess : null, [key]);
  const [sessions, setSessions] = useState<VotingSummary[]>();
  const [shown, setShown] = useState<VotingResults>();
  const [settled, setSettled] = useState(false);
  const [page, setPage] = useState<{ id?: string; removing?: boolean }>();
  const reading = useRef<AbortController>(undefined);
  const place = useRef(memory);
  place.current = memory;
  const hidden = useRef<number>(undefined);
  /** Vote choisi parmi les précédents, tant qu’aucun autre ne se termine. */
  const chosen = useRef<string>(undefined);
  const newest = useRef<string>(undefined);
  const { round, ended } = voting;
  const roundId = round?.id;
  const open = useRef(roundId);
  open.current = roundId;
  /** Votes lus et sans aucune voix : ils ne se relisent pas. */
  const empty = useRef(new Set<string>());
  const failing = useRef(false);
  // On ne sait pas encore si un vote est ouvert : rien ne se pose avant.
  const waiting = voting.pending && sessions === undefined;

  const read = useCallback((delay = 0, asked = false) => {
    reading.current?.abort();
    failing.current = false;
    if (!stable) return;
    const controller = reading.current = new AbortController();
    const { signal } = controller;
    const get = <T,>(path: string) => requestVoting<T>({ ...stable, path: `${stable.path}/${path}` }, signal);
    let retry = 1_000;
    let timer = window.setTimeout(run, delay);
    signal.addEventListener('abort', () => window.clearTimeout(timer));
    async function run() {
      let listed = false;
      try {
        const { sessions: found } = await get<{ sessions: VotingSummary[] }>('history');
        listed = true;
        setSessions(found);
        // Un vote ouvert cache les totaux des précédents : ils pèseraient sur les choix. Sa fin relira tout.
        if (open.current) return;
        if (found[0]?.id !== newest.current) chosen.current = undefined;
        newest.current = found[0]?.id;
        hidden.current ??= hiddenSince(place.current);
        let next: VotingResults | undefined;
        if (found[0] && found[0].closedAt > hidden.current) {
          const wanted: VotingSummary | undefined = found.find(({ id }) => id === chosen.current);
          const candidates: VotingSummary[] = wanted ? [wanted] : found.filter(({ id, voteCount }) => voteCount !== 0 && voteCount !== null && !empty.current.has(id)).slice(0, emptyVotesPassed);
          for (const { id } of candidates) {
            const { session }: { session: VotingResults } = await get(id);
            if (!wanted && !session.entries?.length) {
              // Des voix portées par une étape masquée peuvent revenir : le serveur tait alors le nombre de votants.
              if (session.voters === 0) empty.current.add(id);
              continue;
            }
            next = session;
            break;
          }
        }
        if (open.current) return;
        failing.current = false;
        setShown(next);
        setSettled(true);
      } catch (failure) {
        if (signal.aborted) return;
        setSettled(true);
        const status = failure instanceof VotingRequestError ? failure.status : 0;
        if ([401, 403, 404, 409].includes(status)) {
          // Un serveur plus ancien ne connaît pas ces lectures : le menu ne se montre pas. Un droit retiré emporte aussi les totaux.
          if (!listed || status !== 404) setSessions(status === 409 ? [] : undefined);
          setShown(undefined);
          if (!listed || status !== 404) return;
        } else if (asked) say(failure instanceof VotingRequestError ? failure.message : t('Les résultats n’ont pas pu être lus. Réessayez.'));
        // Dit une fois ; la suite se retente en silence.
        asked = false;
        failing.current = true;
        // Un vote effacé pendant sa lecture, ou une panne : les totaux affichés se vérifient de nouveau.
        timer = window.setTimeout(run, retry);
        retry = Math.min(30_000, retry * 2);
      }
    }
  }, [stable]);

  useEffect(() => {
    setSessions(undefined);
    setShown(undefined);
    setPage(undefined);
    setSettled(false);
    hidden.current = chosen.current = newest.current = undefined;
    empty.current.clear();
    return () => reading.current?.abort();
  }, [stable]);
  // Un nouveau vote remplace les totaux affichés ; sa fin en apporte d’autres.
  useEffect(() => {
    if (roundId) {
      reading.current?.abort();
      setShown(undefined);
      setSettled(false);
    }
  }, [roundId]);
  useEffect(() => { if (!waiting && (!roundId || !newest.current)) read(changes ? Math.random() * spread : 0); }, [read, roundId, changes, waiting]);
  useEffect(() => {
    if (!stable || !interval) return;
    const timer = window.setInterval(() => { if (!document.hidden && !open.current && !failing.current) read(); }, interval);
    return () => window.clearInterval(timer);
  }, [read, stable, interval]);

  // La page des résultats s’ouvre chez qui vient de voter. Les autres gardent leur tableau, où les voix se posent.
  const opens = ended?.joined && !stayOnBoard ? ended.id : undefined;
  const opened = useRef<string>(undefined);
  useEffect(() => {
    if (!opens || opened.current === opens) return;
    const show = () => {
      // La page prend le clavier : elle attend que la personne ait fini d’écrire.
      if (writesInField(document.activeElement)) return;
      window.clearInterval(timer);
      opened.current = opens;
      setPage({ id: opens });
    };
    const timer = window.setInterval(show, 400);
    show();
    return () => window.clearInterval(timer);
  }, [opens]);

  function hide() {
    chosen.current = undefined;
    hidden.current = sessions?.[0]?.closedAt ?? 0;
    keepHidden(memory, hidden.current);
    setShown(undefined);
    voting.dismissEnded();
    // Des totaux en cours de lecture ne reviennent pas après ce geste ; un vote fini entre-temps se montrera.
    read();
  }
  function reveal(id?: string) {
    chosen.current = id;
    hidden.current = 0;
    keepHidden(memory, 0);
  }
  return {
    access: stable, available: sessions !== undefined, finished: Boolean(sessions?.length), settled, page,
    /** Votes à parcourir sur le tableau : ceux qui ont reçu des voix, ou dont on ne sait pas s’ils en ont. */
    sessions: sessions?.filter(({ id, voteCount }) => voteCount !== 0 && voteCount !== null || id === shown?.id) ?? [],
    shown: round ? undefined : shown,
    openPage: (id?: string) => setPage({ id }), openRemoval: () => setPage({ removing: true }), 
    closePage: () => {
      setPage(undefined);
      // Des votes sans confirmation se disent encore une fois la page fermée.
      if (!ended?.unconfirmed) voting.dismissEnded();
    },
    refresh: () => read(),
    /** Pose sur le tableau un vote déjà lu, ou celui de cet identifiant. */
    choose: (results: VotingResults) => { reveal(results.id); setShown(results); read(); },
    show: (id?: string) => { reveal(id); read(0, true); },
    hide,
  };
}
export type ShownVotes = ReturnType<typeof useShownVotes>;

/** Nombre à montrer sur chaque objet : ses propres voix pendant son vote, puis les totaux. */
export function useVoteMarks({ joined, mine, round }: Voting, entries: VotingResults['entries'] | undefined) {
  return useMemo(() => {
    if (!joined) return round || !entries?.length ? undefined : new Map(entries.map(({ objectId, count }) => [objectId, count]));
    const counts = new Map<string, number>();
    for (const id of mine) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [joined, mine, round, entries]);
}
