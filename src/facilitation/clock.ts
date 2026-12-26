export const timerMaximumSeconds = 7200;

export function clockLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const secondsLabel = String(seconds % 60).padStart(2, '0');
  if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${secondsLabel}`;
  return `${String(minutes).padStart(2, '0')}:${secondsLabel}`;
}

/** Durée suivante avec − ou + : par minute entière, entre une minute et deux heures. */
export function stepDuration(seconds: number, direction: -1 | 1) {
  const minutes = direction > 0 ? Math.floor(seconds / 60) + 1 : Math.ceil(seconds / 60) - 1;
  return Math.max(60, Math.min(timerMaximumSeconds, minutes * 60));
}
