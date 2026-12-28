import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestVoting, VotingRequestError, type VisitorVotingResults, type VotingAccess, type VotingAction, type VotingState } from './voting-api';
import { t } from '../i18n/text.ts';

type Session = {
  abort: AbortController;
  /** Augmente à chaque réponse d’écriture : une lecture partie avant ne l’écrase pas. */
  mutation: number;
  writing: boolean;
  refresh: () => void;
  /** Le serveur annonce un début ou une fin : une lecture déjà partie peut l’ignorer, une autre la suit. */
  changed: () => void;
};
/** Bulletin voulu par la personne, envoyé un à la fois avec la version que le serveur connaît. */
type Draft = { roundId: string; votes: string[]; version: number; sending: boolean;
  /** Dernier envoi resté sans réponse : il repart dès que le serveur répond. */
  unanswered?: string[];
  /** Envois sans réponse d’affilée, et moment du prochain : une panne ne reçoit pas de rafale. */
  failures?: number; retryAt?: number };

/** Une salle entière reçoit le signal ensemble : ses lectures se répartissent sur ce délai. */
const signalSpread = 120;

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
/** Panne passagère du réseau ou du serveur, à distinguer d’un refus. */
const passing = (failure: unknown) => !(failure instanceof VotingRequestError) || failure.status >= 500 || failure.status === 429;

const withoutLast = (votes: string[], objectId: string) => {
  const index = votes.lastIndexOf(objectId);
  return index < 0 ? votes : votes.filter((_, position) => position !== index);
};

/**
 * Vote du tableau, pour un membre comme pour un visiteur. `available` reste faux tant que le serveur ne connaît pas
 * le vote : une route absente répond 404 et la commande est masquée.
 */
const limitReached = () => t('Vous avez utilisé tous vos votes. Retirez-en un pour changer d’avis.');
const launchLost = () => t('Action interrompue. Réessayez.');

export function useVoting(access: VotingAccess | null) {
  const path = access?.path;
  const key = access ? JSON.stringify([access.path, access.headers]) : '';
  const stable = useMemo(() => access, [key]);
  const session = useRef<Session | null>(null);
  const draft = useRef<Draft | null>(null);
  const followed = useRef<string | undefined>(undefined);
  const [state, setState] = useState<VotingState | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const [joinedId, setJoinedId] = useState<string>();
  const [ended, setEnded] = useState<{ id: string; name: string; unconfirmed: boolean }>();
  const [closed, setClosed] = useState<VisitorVotingResults | null>(null);
  /** Résultats montrés à un visiteur : relus au signal, car le vote a pu être effacé. Suivi à l’écriture, sans attendre le rendu. */
  const shownClosed = useRef<string>(undefined);
  const showClosed = (results: VisitorVotingResults | null) => { shownClosed.current = results?.id; setClosed(results); };
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Vote dont un objet exclu a déjà été signalé : une fois suffit. */
  const refusedIn = useRef<string>(undefined);
  const votedAt = useRef(0);
  /** Dernier vote lancé d’ici. */
  const [startedId, setStartedId] = useState<string>();
  const launching = useRef<string>(undefined);
  const lastActive = useRef<{ id: string; name: string } | undefined>(undefined);

  /** Une relecture sans changement ne redessine pas le tableau. */
  const keepMine = (votes: string[]) => setMine(shown => same(shown, votes) ? shown : votes);

  function receive(next: VotingState) {
    const previous = lastActive.current;
    const { active } = next;
    if (previous && previous.id !== active?.id) {
      // Une session supprimée ou d’un autre tableau n’a pas de résultat à montrer.
      if (next.last?.id === previous.id || next.closed?.id === previous.id) setEnded({ ...previous, unconfirmed: Boolean(draft.current?.unanswered || draft.current?.sending) });
      // Une voix de trop ou un objet exclu ne disent plus rien après la fin.
      setError('');
      setJoinedId(undefined);
      draft.current = null;
    }
    lastActive.current = active ? { id: active.id, name: active.name } : undefined;
    if (active) {
      followed.current = active.id;
      // Le lancement resté sans réponse avait abouti.
      if (active.id === launching.current) setError(shown => shown === launchLost() ? '' : shown);
      if (active.mine.votes.length < active.votes && !draft.current?.sending) setError(shown => shown === limitReached() ? '' : shown);
      setEnded(undefined);
      showClosed(null);
      const current = draft.current;
      if (current?.roundId === active.id && current.unanswered && !current.sending) {
        // L’envoi sans réponse avait peut-être abouti.
        if (same([...current.unanswered].sort(), [...active.mine.votes].sort())) current.version = active.mine.version;
        if (Date.now() >= (current.retryAt ?? 0)) void send();
      } else if (current?.roundId !== active.id || !current.sending) {
        draft.current = { roundId: active.id, votes: active.mine.votes, version: active.mine.version, sending: false };
        keepMine(active.mine.votes);
      }
    } else {
      keepMine([]);
      // Un vote effacé n’a plus de résultat à ouvrir.
      if (next.last !== undefined) setEnded(shown => shown && next.last?.id !== shown.id ? undefined : shown);
    }
    // Relus pour vérifier qu’ils existent encore, les totaux d’un vote passé ne reviennent pas sous un vote ouvert.
    if (!active && next.closed) showClosed(next.closed);
    setState(shown => same(shown, next) ? shown : next);
  }

  useEffect(() => {
    setState(null);
    setMine([]);
    setJoinedId(undefined);
    setEnded(undefined);
    showClosed(null);
    setError('');
    setBusy(false);
    draft.current = null;
    lastActive.current = undefined;
    followed.current = undefined;
    if (!stable) return;
    const read = stable;
    const current: Session = { abort: new AbortController(), mutation: 0, writing: false, refresh, changed };
    session.current = current;
    let schedule = 0;
    let reading = false;
    let failures = 0;
    let stale = false;
    // Un signal compte comme lu quand une lecture partie après lui a été appliquée : un échec ou une réponse lente le garde en attente.
    let signals = 0;
    let verified = 0;

    function changed() {
      signals += 1;
      if (reading) {
        stale = true;
        return;
      }
      if (current.writing) return;
      window.clearTimeout(schedule);
      schedule = window.setTimeout(refresh, Math.random() * signalSpread);
    }
    function refresh() {
      window.clearTimeout(schedule);
      if (current.abort.signal.aborted || reading || current.writing) return;
      void poll();
    }
    async function poll() {
      reading = true;
      stale = false;
      const { mutation } = current;
      let delay = document.hidden ? 10_000 : lastActive.current ? 2_000 : 3_000;
      try {
        const visitorRound = read.path.startsWith('/api/visitors/') && (followed.current || signals !== verified && shownClosed.current);
        const seen = signals;
        const result = await requestVoting(visitorRound ? { ...read, path: `${read.path}?session=${visitorRound}` } : read, current.abort.signal);
        failures = 0;
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        // Les totaux d’un vote terminé ne se relisent pas à chaque tour.
        if (!result.active && visitorRound) followed.current = undefined;
        receive(result);
        verified = seen;
        if (visitorRound && !result.active && !result.closed) {
          showClosed(null);
          setEnded(undefined);
        }
      } catch (failure) {
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        failures += 1;
        if (failure instanceof VotingRequestError && [401, 403, 404].includes(failure.status)) {
          // Un serveur en cours de remplacement peut répondre ainsi un instant : un vote ouvert ne s’interrompt pas pour si peu.
          if (lastActive.current && failures < 3) delay = 2_000;
          else {
            setState(null);
            setJoinedId(undefined);
            // Un droit retiré emporte aussi les totaux affichés.
            showClosed(null);
            setEnded(undefined);
            delay = 60_000;
          }
        } else delay = Math.min(15_000, 2_000 * 2 ** (failures - 1));
      } finally {
        reading = false;
        if (!current.abort.signal.aborted && !current.writing) schedule = window.setTimeout(refresh, stale ? Math.random() * signalSpread : delay);
      }
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      current.abort.abort();
      window.clearTimeout(schedule);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      if (session.current === current) session.current = null;
    };
  }, [stable]);

  async function write(action: VotingAction) {
    const current = session.current;
    if (!current || !stable) return null;
    current.writing = true;
    try {
      const result = await requestVoting(stable, current.abort.signal, action);
      return current.abort.signal.aborted ? null : result;
    } finally {
      // Même sans réponse, l’écriture a pu aboutir : une lecture partie avant elle ne compte plus.
      current.mutation += 1;
      current.writing = false;
      if (!current.abort.signal.aborted) current.refresh();
    }
  }

  /** Envoie le dernier bulletin voulu ; les clics faits pendant l’envoi partent ensemble ensuite. */
  async function send() {
    const ballot = draft.current;
    if (!ballot || ballot.sending) return;
    ballot.sending = true;
    let lastSent = ballot.votes;
    try {
      for (let sent: string[] | undefined; sent !== ballot.votes;) {
        lastSent = sent = ballot.votes;
        const result = await write({ action: 'vote', id: ballot.roundId, expectedVersion: ballot.version, votes: sent });
        if (!result) return;
        if (draft.current !== ballot) {
          // La fin s’est vue pendant l’envoi, qui a pourtant abouti.
          if (sent === ballot.votes) setEnded(shown => shown?.id === ballot.roundId ? { ...shown, unconfirmed: false } : shown);
          return;
        }
        if (result.active) ballot.version = result.active.mine.version;
        if (ballot.unanswered) {
          ballot.unanswered = undefined;
          ballot.failures = 0;
          setError('');
        }
        if (sent === ballot.votes) {
          ballot.sending = false;
          receive(result);
        }
      }
    } catch (failure) {
      if (draft.current !== ballot) return;
      if (passing(failure)) {
        ballot.unanswered = lastSent;
        ballot.failures = (ballot.failures ?? 0) + 1;
        ballot.retryAt = Date.now() + Math.min(15_000, 1_000 * 2 ** (ballot.failures - 1));
        setError(t('Connexion interrompue. Vos votes partiront dès son retour.'));
      } else if (failure instanceof VotingRequestError && failure.code === 'voting_closed') {
        // Arrivé après la fin : la bande du vote terminé dira que ces voix n’ont pas compté.
        ballot.unanswered = lastSent;
        setError('');
      } else {
        // Refusé : le bulletin du serveur fait foi, la prochaine lecture le remet à l’écran.
        draft.current = null;
        setError((failure as VotingRequestError).message);
      }
      session.current?.refresh();
    } finally { ballot.sending = false; }
  }

  function press(objectId: string, remove: boolean) {
    const round = state?.active;
    if (!round || joinedId !== round.id) return;
    const ballot = draft.current ??= { roundId: round.id, votes: round.mine.votes, version: round.mine.version, sending: false };
    if (!remove && ballot.votes.length >= round.votes) {
      setError(limitReached());
      return;
    }
    const votes = remove ? withoutLast(ballot.votes, objectId) : [...ballot.votes, objectId];
    if (votes === ballot.votes) return;
    ballot.votes = votes;
    votedAt.current = Date.now();
    setMine(votes);
    // Après une coupure, une lecture vérifie d’abord ce que le serveur a reçu.
    if (ballot.unanswered) session.current?.refresh();
    else {
      setError('');
      void send();
    }
  }

  function refuse() {
    const id = state?.active?.id;
    if (!id || joinedId !== id || refusedIn.current === id) return;
    refusedIn.current = id;
    setError(t('Cet objet ne fait pas partie du vote.'));
  }

  async function perform(action: Exclude<VotingAction, { action: 'vote' }>) {
    if (busy) return false;
    setBusy(true);
    setError('');
    const starting = action.action === 'start';
    if (starting) { setStartedId(action.id); launching.current = action.id; }
    // Une lecture déjà partie peut montrer le vote avant la réponse du lancement.
    const visible = () => lastActive.current?.id === action.id;
    try {
      const result = await write(action);
      if (!result) return false;
      // Des votes ont alors pu partir : cette réponse, plus ancienne, ne les connaît pas.
      if (!starting || !visible()) receive(result);
      return true;
    } catch (failure) {
      setError(failure instanceof VotingRequestError ? failure.message : launchLost());
      return false;
    } finally { setBusy(false); }
  }

  /**
   * Relit, au moment de terminer, à combien d’autres personnes il reste des votes et combien ont voté ; `undefined` si le serveur ne le dit pas.
   * `counted` : le serveur compte aussi celle qui lit, tant que sa page est en direct. Il partage ce compte pendant une
   * seconde : juste après un vote d’ici, une seconde lecture départage.
   */
  async function othersVoting(counted: boolean) {
    const current = session.current;
    if (!current || !stable) return undefined;
    try {
      for (let again = false; ; again = true) {
        const { active } = await requestVoting(stable, current.abort.signal);
        if (active?.remaining === undefined) return undefined;
        // Le serveur compte aussi les voix portées par un objet supprimé depuis.
        const unfinished = (active.mine.spent ?? active.mine.votes.length) < active.votes;
        const others = Math.max(0, active.remaining - (counted && unfinished ? 1 : 0));
        if (again || Date.now() - votedAt.current > 3_000 || !unfinished && !others) return { others, voters: active.voters };
        await new Promise(resolve => window.setTimeout(resolve, 1_100));
      }
    } catch { return undefined; }
  }

  const changed = useCallback(() => session.current?.changed(), []);
  const round = state?.active ?? null;
  return {
    changed,
    available: Boolean(path && state), pending: Boolean(path && !state), state, round, mine, ended, closed, error, busy,
    joined: Boolean(round && joinedId === round.id), launched: Boolean(round && startedId === round.id),
    join: () => { setError(''); setJoinedId(round?.id); }, leave: () => setJoinedId(undefined),
    dismissEnded: () => { setEnded(undefined); showClosed(null); }, clearError: () => setError(''),
    /** Des votes pas encore partis restent annoncés. */
    clearRefusal: () => { if (!draft.current?.unanswered) setError(''); }, press, refuse, perform, othersVoting,
  };
}
export type Voting = ReturnType<typeof useVoting>;
