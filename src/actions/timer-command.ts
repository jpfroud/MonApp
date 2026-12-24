import { requestWorkshop, type WorkshopAction, type WorkshopState } from '../use-workshop';
import { timerMaximumSeconds } from '../facilitation/clock';
import type { TimerCommand } from './board-actions';
import { t } from '../i18n/text.ts';

const done = { start: t('Minuteur lancé.'), extend: t('Temps ajouté au minuteur.'), pause: t('Minuteur en pause.'), resume: t('Le minuteur reprend.'), stop: t('Minuteur arrêté.') };

/** Demande qui vise le minuteur tel que le serveur vient de le donner : lancé ou changé entre-temps par quelqu’un d’autre, il la refuse. */
function timerRequest({ timer, timerPauseSupported, timerExtensionSupported }: WorkshopState, command: TimerCommand, shared: boolean): WorkshopAction | string {
  const { endsAt, timerToken, pauseToken } = timer;
  const paused = endsAt === null && Boolean(timer.pausedRemainingMs);
  const running = endsAt !== null && endsAt > (timer.serverNow ?? Date.now());
  const seen = shared ? { expectedPhaseToken: pauseToken ?? timerToken ?? null } : {};
  if (command.kind === 'start') return paused || running ? t('Un minuteur est déjà en cours : arrêtez-le d’abord.') : { action: 'timer-start', durationSeconds: command.seconds, ...seen };
  if (!paused && !running) return t('Aucun minuteur en cours.');
  switch (command.kind) {
    case 'stop': return { action: 'timer-stop', ...seen };
    case 'pause': return paused ? t('Le minuteur est déjà en pause.') : timerPauseSupported && timerToken ? { action: 'timer-pause', expectedEndsAt: endsAt!, expectedTimerToken: timerToken }
      : t('Ce serveur ne sait pas mettre le minuteur en pause.');
    case 'resume': return pauseToken && paused ? { action: 'timer-resume', expectedPauseToken: pauseToken } : t('Le minuteur n’est pas en pause.');
    case 'extend': {
      const { seconds } = command;
      if (!timerExtensionSupported) return t('Ce serveur ne sait pas ajouter cette durée.');
      if (timer.durationSeconds + seconds > timerMaximumSeconds) return t('Un minuteur dure deux heures au plus.');
      return paused && pauseToken ? { action: 'timer-extend', expectedPauseToken: pauseToken, seconds }
        : { action: 'timer-extend', expectedEndsAt: endsAt!, expectedTimerToken: timerToken, seconds };
    }
  }
}

/** Commande le minuteur sans ouvrir sa carte. Rend la phrase à annoncer. */
export async function commandTimer(boardId: string, accountId: string, shared: boolean, command: TimerCommand) {
  const path = `/api/boards/${encodeURIComponent(boardId)}/workshop?timerPause=1`;
  const { signal } = new AbortController();
  const action = timerRequest(await requestWorkshop(path, accountId, signal), command, shared);
  if (typeof action === 'string') return action;
  await requestWorkshop(path, accountId, signal, action);
  return done[command.kind];
}
