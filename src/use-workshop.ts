import { useEffect, useRef, useState } from 'react';
import type { TimerSound } from './facilitation/timer-sound';
import { getApiError } from './model';
import { t } from './i18n/text.ts';

export interface TimerState {
  endsAt: number | null;
  durationSeconds: number;
  serverNow?: number;
  deadline?: number;
  timerToken?: string;
  pausedRemainingMs?: number;
  pauseToken?: string;
  /** Son commun ; absent, le carillon. */
  sound?: TimerSound;
}

export interface VoteState {
  id: string;
  title: string;
  options: ReadonlyArray<{ id: string; label: string; count: number }>;
  active: boolean;
  myOptionId: string | null;
}

export interface WorkshopState {
  timer: TimerState;
  timerPauseSupported?: true;
  /** Le serveur ajoute la durée voulue, même en pause. */
  timerExtensionSupported?: true;
  vote: VoteState | null;
}

export type WorkshopAction =
  | { action: 'timer-start'; durationSeconds: number; expectedPhaseToken?: string | null }
  | { action: 'timer-sound'; sound: TimerSound }
  | { action: 'timer-extend'; expectedEndsAt: number; expectedTimerToken?: string; seconds?: number }
  | { action: 'timer-extend'; expectedPauseToken: string; seconds: number }
  | { action: 'timer-pause'; expectedEndsAt: number; expectedTimerToken: string }
  | { action: 'timer-resume'; expectedPauseToken: string }
  | { action: 'timer-stop'; expectedPhaseToken?: string | null }
  | { action: 'vote-start'; title: string; options: string[] }
  | { action: 'vote-cast'; optionId: string }
  | { action: 'vote-close'; expectedVoteId?: string };

interface WorkshopSession {
  abort: AbortController;
  mutation: number;
  writing: boolean;
  refresh: () => void;
  timerClock?: { endsAt: number; timerToken?: string; deadline: number };
}

function observeWorkshopTimer(session: WorkshopSession, result: WorkshopState): WorkshopState {
  const { timer } = result;
  if (timer.endsAt === null) {
    session.timerClock = undefined;
    return result;
  }
  const sample = performance.now() + Math.min(timer.endsAt - (timer.serverNow ?? Date.now()), timer.durationSeconds * 1_000);
  const previous = session.timerClock;
  const deadline = previous?.endsAt === timer.endsAt && previous.timerToken === timer.timerToken
    ? Math.min(sample, previous.deadline) : sample;
  session.timerClock = { endsAt: timer.endsAt, timerToken: timer.timerToken, deadline };
  return { ...result, timer: { ...timer, deadline } };
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function requestWorkshop(path: string, accountId: string, signal: AbortSignal, action?: WorkshopAction): Promise<WorkshopState> {
  const response = await fetch(path, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { 'X-Canevif-Account': accountId, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body: JSON.stringify(action) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data) throw new RequestError(response.status, getApiError(data, t('Le service d’atelier est indisponible.')));
  return data as WorkshopState;
}

export function useWorkshop(boardId: string, accountId: string) {
  const path = `/api/boards/${encodeURIComponent(boardId)}/workshop?timerPause=1`;
  const session = useRef<WorkshopSession | null>(null);
  const [snapshot, setSnapshot] = useState<WorkshopState | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const current: WorkshopSession = { abort: new AbortController(), mutation: 0, writing: false, refresh };
    session.current = current;
    setSnapshot(null);
    setSyncError(false);
    setActionError('');
    setBusy(false);
    let schedule = 0;
    let reading = false;
    let failures = 0;
    let active = false;

    function refresh() {
      window.clearTimeout(schedule);
      if (current.abort.signal.aborted || current.writing || reading) return;
      void poll();
    }

    async function poll() {
      reading = true;
      const mutation = current.mutation;
      try {
        const result = await requestWorkshop(path, accountId, current.abort.signal);
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        active = Boolean(result.timer.endsAt || result.timer.pausedRemainingMs || result.vote?.active);
        failures = 0;
        setSnapshot(observeWorkshopTimer(current, result));
        setSyncError(false);
      } catch (error) {
        if (current.abort.signal.aborted || mutation !== current.mutation) return;
        failures += 1;
        if (error instanceof RequestError && [401, 403, 404].includes(error.status)) setSnapshot(null);
        setSyncError(true);
      } finally {
        reading = false;
        if (!current.abort.signal.aborted && !current.writing) {
          const regularDelay = document.hidden ? 5_000 : active ? 1_500 : 3_000;
          const delay = failures ? Math.min(15_000, 2_000 * 2 ** (failures - 1)) : regularDelay;
          schedule = window.setTimeout(refresh, delay);
        }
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
  }, [path, accountId]);

  async function perform(action: WorkshopAction) {
    const current = session.current;
    if (!current || current.writing) return false;
    current.writing = true;
    current.mutation += 1;
    setBusy(true);
    setActionError('');
    try {
      const result = await requestWorkshop(path, accountId, current.abort.signal, action);
      if (current.abort.signal.aborted) return false;
      setSnapshot(observeWorkshopTimer(current, result));
      setSyncError(false);
      return true;
    } catch (error) {
      if (!current.abort.signal.aborted) {
        if (error instanceof RequestError && [401, 403, 404].includes(error.status)) setSnapshot(null);
        setActionError(error instanceof RequestError ? error.message : t('Action interrompue. Réessayez.'));
      }
      return false;
    } finally {
      current.writing = false;
      if (!current.abort.signal.aborted) {
        setBusy(false);
        current.refresh();
      }
    }
  }

  return { snapshot, syncError, actionError, busy, perform, refresh: () => session.current?.refresh() };
}
