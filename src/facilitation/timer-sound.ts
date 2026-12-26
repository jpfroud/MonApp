import { t } from '../i18n/text.ts';
/** Sons de fin du minuteur. L’animation en choisit un pour tous ; chacun peut couper le son sur son appareil. */
export const timerSounds = {
  chime: { label: t('Carillon'), notes: [[0, 659], [.22, 784], [.44, 1047]], length: 1.1, wave: 'sine' },
  bell: { label: t('Cloche'), notes: [[0, 523], [0, 1318], [.9, 523], [.9, 1318]], length: 1.6, wave: 'sine' },
  marimba: { label: t('Marimba'), notes: [[0, 392], [.14, 494], [.28, 587], [.42, 784]], length: .45, wave: 'triangle' },
} as const;
export type TimerSound = keyof typeof timerSounds | 'none';

// Choix par appareil des versions précédentes. Il ne sert plus que face à un serveur qui ne partage pas le son.
const storageKey = 'canevif:timer-sound';
const mutedKey = 'canevif:timer-muted';
let chosen: TimerSound | undefined;
let silenced: boolean | undefined;
let audio: AudioContext | undefined;

const isTimerSound = (value: unknown): value is TimerSound => value === 'none' || typeof value === 'string' && Object.hasOwn(timerSounds, value);

export function readTimerSound(): TimerSound {
  try {
    const stored = localStorage.getItem(storageKey);
    if (isTimerSound(stored)) return stored;
  } catch { /* Stockage refusé : le choix ne vaut que pour cette page. */ }
  return chosen ?? 'chime';
}

export function saveTimerSound(sound: TimerSound) {
  chosen = sound;
  try { localStorage.setItem(storageKey, sound); } catch { /* Même repli que la lecture. */ }
}

/** Qui avait coupé le son sur cet appareil le garde coupé. */
export function readTimerMuted() {
  try {
    const stored = localStorage.getItem(mutedKey);
    if (stored) return stored === '1';
  } catch { /* Même repli que le son. */ }
  return silenced ?? readTimerSound() === 'none';
}

export function saveTimerMuted(muted: boolean) {
  silenced = muted;
  try { localStorage.setItem(mutedKey, muted ? '1' : '0'); } catch { /* Même repli que la lecture. */ }
}

/** Signal de fin : le son commun, sauf si cet appareil l’a coupé. */
export function playTimerEnd(common?: TimerSound) {
  if (common === undefined) void playTimerSound(readTimerSound());
  else if (!readTimerMuted()) void playTimerSound(common);
}

export async function playTimerSound(sound: TimerSound) {
  if (sound === 'none' || typeof AudioContext === 'undefined') return;
  try {
    audio ??= new AudioContext();
    // Sans geste préalable dans la page, le navigateur peut refuser le son ; le message visuel suffit alors.
    const asked = performance.now();
    if (audio.state !== 'running') await audio.resume();
    // Autorisé bien plus tard, au premier clic : un signal de fin n’aurait plus de sens.
    if (performance.now() - asked > 1500) return;
    const { notes, length, wave } = timerSounds[sound];
    const start = audio.currentTime + .02;
    for (const [delay, frequency] of notes) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = wave;
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0, start + delay);
      volume.gain.linearRampToValueAtTime(.16, start + delay + .015);
      volume.gain.exponentialRampToValueAtTime(.0001, start + delay + length);
      tone.connect(volume).connect(audio.destination);
      tone.start(start + delay);
      tone.stop(start + delay + length + .05);
    }
  } catch { /* Aucun périphérique audio : rien à signaler. */ }
}
