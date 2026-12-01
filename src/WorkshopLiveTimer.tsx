import { useEffect, useState } from 'react';
import type { WorkshopTimerState } from './model';
import './workshop-live-timer.css';

export type WorkshopLiveDeadline = { endsAt: number; deadline: number } | { pausedRemainingMs: number };
const finishDisplayMs = 3_000;

export function workshopLiveDeadline(timer?: WorkshopTimerState): WorkshopLiveDeadline | null {
  if (!timer || !Number.isSafeInteger(timer.serverNow)
      || !Number.isInteger(timer.durationSeconds) || timer.durationSeconds < 1 || timer.durationSeconds > 7200) return null;
  const paused = timer.pausedRemainingMs;
  if (timer.endsAt === null && typeof paused === 'number' && Number.isSafeInteger(paused) && paused > 0
      && paused <= timer.durationSeconds * 1000) return { pausedRemainingMs: paused };
  if (timer.endsAt == null || !Number.isSafeInteger(timer.endsAt)) return null;
  const remaining = Math.min(timer.endsAt - timer.serverNow, timer.durationSeconds * 1000);
  return remaining > 0 ? { endsAt: timer.endsAt, deadline: performance.now() + remaining } : null;
}

function clockLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const secondsLabel = String(seconds % 60).padStart(2, '0');
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${secondsLabel}`;
  return `${String(minutes).padStart(2, '0')}:${secondsLabel}`;
}

export default function WorkshopLiveTimer({ timer }: { timer: WorkshopLiveDeadline }) {
  const deadline = 'deadline' in timer ? timer.deadline : undefined;
  const [runningSeconds, setSeconds] = useState<number | null>(
    () => deadline === undefined ? null : Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
  const paused = 'pausedRemainingMs' in timer;
  const seconds = paused ? Math.ceil(timer.pausedRemainingMs / 1000) : runningSeconds;

  useEffect(() => {
    if (deadline === undefined) return;
    const end = deadline;
    let scheduled = 0;
    function update() {
      window.clearTimeout(scheduled);
      const remaining = end - performance.now();
      if (remaining <= -finishDisplayMs) { setSeconds(null); return; }
      const count = Math.max(0, Math.ceil(remaining / 1000));
      setSeconds(count);
      const wakeIn = count > 0 ? remaining - (count - 1) * 1000 : finishDisplayMs + remaining;
      scheduled = window.setTimeout(update, Math.max(1, Math.ceil(wakeIn)));
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(scheduled);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline]);

  if (seconds === null) return null;
  const finished = seconds === 0;
  return <div className="workshop-live-timer" data-finished={finished} data-paused={paused}>
    <span aria-hidden="true">{paused ? 'En pause' : finished ? 'Terminé' : 'Minuteur'}</span>
    <time dateTime={`PT${seconds}S`} role="timer" aria-live="off" aria-label="Temps restant de l’atelier">{clockLabel(seconds)}</time>
    <span role="status" className="sr-only">{paused ? 'Minuteur de l’atelier en pause' : finished ? 'Minuteur de l’atelier terminé' : ''}</span>
  </div>;
}
