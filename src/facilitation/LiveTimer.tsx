import { Pause, Timer, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { WorkshopTimerState } from '../model';
import { clockLabel } from './clock';
import { playTimerEnd, type TimerSound } from './timer-sound';
import './live-timer.css';
import { t } from '../i18n/text.ts';

export type WorkshopLiveDeadline = ({ endsAt: number; deadline: number } | { pausedRemainingMs: number }) & { sound?: TimerSound };
const finishDisplayMs = 10_000;

export function workshopLiveDeadline(timer?: WorkshopTimerState): WorkshopLiveDeadline | null {
  if (!timer || !Number.isSafeInteger(timer.serverNow)
      || !Number.isInteger(timer.durationSeconds) || timer.durationSeconds < 1 || timer.durationSeconds > 7200) return null;
  const paused = timer.pausedRemainingMs;
  if (timer.endsAt === null && typeof paused === 'number' && Number.isSafeInteger(paused) && paused > 0
      && paused <= timer.durationSeconds * 1000) return { pausedRemainingMs: paused, sound: timer.sound };
  if (timer.endsAt == null || !Number.isSafeInteger(timer.endsAt)) return null;
  const remaining = Math.min(timer.endsAt - timer.serverNow, timer.durationSeconds * 1000);
  return remaining > 0 ? { endsAt: timer.endsAt, deadline: performance.now() + remaining, sound: timer.sound } : null;
}

/** Le même minuteur, relu après sa fin ou pour un autre son, garde son échéance : « Temps écoulé » reste affiché. */
export function followTimer(shown: WorkshopLiveDeadline | null, timer?: WorkshopTimerState): WorkshopLiveDeadline | null {
  // Écoulé, le serveur ne donne plus d’échéance.
  if (shown && 'endsAt' in shown && timer && timer.endsAt === null && !timer.pausedRemainingMs && timer.serverNow >= shown.endsAt) {
    return timer.sound === shown.sound ? shown : { ...shown, sound: timer.sound };
  }
  return workshopLiveDeadline(timer);
}

/** Vrai tant qu’un minuteur court, attend en pause ou vient de finir. Écoulé, il reste connu de la page jusqu’à la prochaine action. */
export function useTimerInUse(timer: WorkshopLiveDeadline | null) {
  const [over, setOver] = useState<WorkshopLiveDeadline>();
  useEffect(() => {
    if (!timer || !('deadline' in timer)) return;
    const end = window.setTimeout(() => setOver(timer), Math.max(0, timer.deadline + finishDisplayMs - performance.now()));
    return () => window.clearTimeout(end);
  }, [timer]);
  return timer !== null && timer !== over;
}

/** Compte à rebours visible de tous ; un clic ouvre ses réglages, ou le masque une fois le temps écoulé. */
export default function LiveTimer({ timer, shared, open = false, toggle, onHide, onShown, idle }: {
  timer: WorkshopLiveDeadline;
  /** Le serveur partage le son de fin ; sinon, chaque appareil garde le sien. */
  shared: boolean;
  open?: boolean;
  /** Ouvre les réglages ; absent, on lit le compte à rebours sans le régler. */
  toggle?: (anchor: HTMLButtonElement) => void;
  onHide?: () => void;
  /** Vrai tant qu’il a quelque chose à montrer. */
  onShown?: (shown: boolean) => void;
  /** Ce qui revient à sa place quand il n’a plus rien à montrer. */
  idle?: ReactNode;
}) {
  const deadline = 'deadline' in timer ? timer.deadline : undefined;
  const paused = 'pausedRemainingMs' in timer;
  const [now, setNow] = useState(() => performance.now());
  const [dismissed, setDismissed] = useState<number>();
  const counted = useRef<number>(undefined);
  const hide = useRef(onHide);
  hide.current = onHide;
  const endSound = useRef<TimerSound>(undefined);
  endSound.current = shared ? timer.sound ?? 'chime' : undefined;

  useLayoutEffect(() => {
    if (deadline === undefined) return;
    const end = deadline;
    let scheduled = 0;
    function update() {
      window.clearTimeout(scheduled);
      const current = performance.now();
      const remaining = end - current;
      setNow(current);
      if (remaining > 0) counted.current = end;
      else if (counted.current === end) {
        counted.current = undefined;
        // Un onglet réveillé longtemps après la fin reste silencieux.
        if (remaining > -finishDisplayMs) playTimerEnd(endSound.current);
      }
      if (remaining <= -finishDisplayMs) return;
      const seconds = Math.max(0, Math.ceil(remaining / 1000));
      const wakeIn = seconds > 0 ? remaining - (seconds - 1) * 1000 : finishDisplayMs + remaining;
      scheduled = window.setTimeout(update, Math.max(1, Math.ceil(wakeIn)));
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(scheduled);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline]);

  const remaining = paused ? timer.pausedRemainingMs : timer.deadline - now;
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const finished = seconds === 0;
  const shown = !finished || open || (dismissed !== deadline && remaining > -finishDisplayMs);
  useEffect(() => shown ? () => hide.current?.() : undefined, [shown]);
  useLayoutEffect(() => {
    if (!shown) return;
    onShown?.(true);
    return () => onShown?.(false);
  }, [shown, onShown]);

  if (!shown) return idle;
  const label = finished ? t('Masquer le minuteur') : t('Régler le minuteur');
  return <div className="workshop-live-timer" data-finished={finished} data-paused={paused} data-open={open || undefined}>
    {paused ? <Pause size={18} aria-hidden="true"/> : <Timer size={18} aria-hidden="true"/>}
    <time dateTime={`PT${seconds}S`} role="timer" aria-live="off" aria-label={t('Temps restant de l’atelier')}>{clockLabel(seconds)}</time>
    {(paused || finished) && <span aria-hidden="true">{paused ? t('En pause') : t('Temps écoulé')}</span>}
    {finished && !open && <X size={16} aria-hidden="true"/>}
    <span role="status" className="sr-only">{paused ? t('Minuteur de l’atelier en pause') : finished ? t('Minuteur de l’atelier terminé') : ''}</span>
    {(finished || toggle) && <button type="button" className="workshop-live-timer__open" aria-label={label} data-tooltip={label}
      aria-haspopup={finished ? undefined : 'dialog'} aria-expanded={finished ? undefined : open}
      onClick={event => {
        if (finished && !open) setDismissed(deadline);
        else toggle?.(event.currentTarget);
      }}/>}
  </div>;
}
