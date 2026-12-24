import { Minus, Pause, Play, Plus, Square, Volume2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { WorkshopLiveDeadline } from './LiveTimer';
import { useWorkshop, type TimerState, type WorkshopAction } from '../use-workshop';
import { clockLabel, stepDuration, timerMaximumSeconds } from './clock';
import { playTimerSound, readTimerMuted, readTimerSound, saveTimerMuted, saveTimerSound, timerSounds, type TimerSound } from './timer-sound';
import { plural, t } from '../i18n/text.ts';

const extensionSeconds = 60;

/** Son commun que l’animation choisit, ou choix de l’appareil face à un serveur qui ne le partage pas. */
function SoundField({ common, save }: { common?: TimerSound; save?: (sound: TimerSound) => Promise<boolean> }) {
  const [own, setOwn] = useState(readTimerSound);
  const [draft, setDraft] = useState<TimerSound>();
  const wanted = useRef<TimerSound>(undefined);
  const hint = useId();
  const sound = draft ?? common ?? own;

  /** Au clavier, chaque flèche change de son : les choix s’enregistrent l’un après l’autre, sans désactiver la liste, qui perdrait le focus. */
  async function share(next: TimerSound, write: (sound: TimerSound) => Promise<boolean>) {
    const saving = Boolean(wanted.current);
    wanted.current = next;
    setDraft(next);
    if (saving) return;
    let saved: TimerSound;
    do saved = wanted.current; while (await write(saved) && saved !== wanted.current);
    wanted.current = undefined;
    setDraft(undefined);
  }

  return <div className="facilitation-field">
    <label className="facilitation-sound"><span>{t('Son de fin')}</span>
      <select value={sound} aria-label={t('Son de fin')} aria-describedby={hint} aria-busy={draft !== undefined} onChange={event => {
        const next = event.target.value as TimerSound;
        void playTimerSound(next);
        if (save) {
          void share(next, save);
          return;
        }
        setOwn(next);
        saveTimerSound(next);
      }}>
        {Object.entries(timerSounds).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        <option value="none">{t('Aucun')}</option>
      </select>
      <button type="button" className="facilitation-icon" aria-label={t('Écouter le son')} data-tooltip={t('Écouter le son')} disabled={sound === 'none'}
        onClick={() => void playTimerSound(sound)}><Volume2 size={17} aria-hidden="true"/></button>
    </label>
    <p className="field-hint" id={hint}>{save ? t('Le même pour tout le monde.') : t('Sur cet appareil. Chacun choisit le sien en cliquant sur le minuteur.')}</p>
  </div>;
}

function MuteField() {
  const [muted, setMuted] = useState(readTimerMuted);
  return <label className="facilitation-check"><input type="checkbox" checked={muted} onChange={event => {
    setMuted(event.target.checked);
    saveTimerMuted(event.target.checked);
  }}/>{t('Couper le son sur cet appareil')}</label>;
}

type Perform = (action: WorkshopAction) => Promise<boolean>;

function DurationForm({ initial, busy, sound, start }: { initial: number; busy: boolean; sound: ReactNode; start: (seconds: number) => void }) {
  const [minutes, setMinutes] = useState(String(Math.floor(initial / 60)));
  const [seconds, setSeconds] = useState(String(initial % 60).padStart(2, '0'));
  const first = useRef<HTMLInputElement>(null);
  // Le formulaire arrive après la lecture du serveur : le bouton de fermeture a déjà reçu le focus.
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const total = Number(minutes || 0) * 60 + Number(seconds || 0);
  const valid = Number.isInteger(total) && total >= 1 && total <= timerMaximumSeconds;
  function set(next: number) {
    setMinutes(String(Math.floor(next / 60)));
    setSeconds(String(next % 60).padStart(2, '0'));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !busy) start(total);
  }
  return <form className="facilitation-form" onSubmit={submit}>
    <div className="facilitation-duration" role="group" aria-label={t('Durée du minuteur')}>
      <button type="button" className="facilitation-icon" aria-label={t('Retirer une minute')} disabled={busy || total <= 60}
        onClick={() => set(stepDuration(total, -1))}><Minus size={18} aria-hidden="true"/></button>
      <span>
        <input ref={first} aria-label={t('Minutes')} inputMode="numeric" value={minutes} maxLength={3} required disabled={busy}
          onFocus={event => event.target.select()} onChange={event => setMinutes(event.target.value.replace(/\D/gu, ''))}/>
        <i aria-hidden="true">:</i>
        <input aria-label={t('Secondes')} inputMode="numeric" value={seconds} maxLength={2} disabled={busy}
          onFocus={event => event.target.select()} onChange={event => setSeconds(event.target.value.replace(/\D/gu, ''))}/>
      </span>
      <button type="button" className="facilitation-icon" aria-label={t('Ajouter une minute')} disabled={busy || total >= timerMaximumSeconds}
        onClick={() => set(stepDuration(total, 1))}><Plus size={18} aria-hidden="true"/></button>
    </div>
    <div className="facilitation-presets" role="group" aria-label={t('Durées courantes')}>
      {[1, 3, 5, 10, 15].map(value => <button type="button" key={value} disabled={busy} aria-pressed={total === value * 60}
        onClick={() => set(value * 60)}>{t('{value} min', { value })}</button>)}
    </div>
    {total > timerMaximumSeconds && <p className="form-error" role="alert">{t('Deux heures au plus.')}</p>}
    {sound}
    <button type="submit" className="button button-primary" disabled={!valid || busy}><Play size={16} aria-hidden="true"/>{' '}{t('Démarrer le minuteur')}</button>
  </form>;
}

/** Ajoute 1, 5 ou un nombre choisi de minutes au minuteur en cours, même en pause. */
function AddTime({ room, busy, add }: { room: number; busy: boolean; add: (seconds: number) => void }) {
  const [minutes, setMinutes] = useState('10');
  const seconds = Number(minutes) * 60;
  return <form className="facilitation-add" role="group" aria-label={t('Ajouter du temps')} onSubmit={event => {
    event.preventDefault();
    if (!busy && seconds > 0 && seconds <= room) add(seconds);
  }}>
    {[1, 5].map(value => <button type="button" key={value} className="button button-secondary" aria-label={plural(value, 'Ajouter {count} minute', 'Ajouter {count} minutes', { count: value })} disabled={busy || value * 60 > room}
      onClick={() => add(value * 60)}><Plus size={14} aria-hidden="true"/>{t('{value} min', { value })}</button>)}
    <span><input aria-label={t('Minutes à ajouter')} inputMode="numeric" value={minutes} maxLength={3} onFocus={event => event.target.select()}
      onChange={event => setMinutes(event.target.value.replace(/\D/gu, ''))}/>{t('min')}</span>
    <button type="submit" className="button button-secondary" disabled={busy || !(seconds > 0 && seconds <= room)}>{t('Ajouter')}</button>
  </form>;
}

function OwnerTimer({ timer, live, shared, canPause, canAdd, busy, perform, close }: {
  timer: TimerState; live: WorkshopLiveDeadline | null; shared: boolean; canPause: boolean; canAdd: boolean; busy: boolean; perform: Perform; close: () => void;
}) {
  const [now, setNow] = useState(() => performance.now());
  const [ended, setEnded] = useState(false);
  const previousEnd = useRef<number | null>(null);
  const paused = timer.endsAt === null && Boolean(timer.pausedRemainingMs);
  // La même échéance que l’horloge du haut : les deux affichages changent de seconde ensemble.
  const deadline = live && 'deadline' in live && live.endsAt === timer.endsAt ? live.deadline : timer.deadline ?? null;

  useLayoutEffect(() => {
    const current = performance.now();
    setNow(current);
    if (deadline === null) {
      if (paused) setEnded(false);
      else if (previousEnd.current !== null) setEnded(current >= previousEnd.current);
      previousEnd.current = null;
      return;
    }
    setEnded(false);
    previousEnd.current = deadline;
    let scheduled = 0;
    const update = () => {
      window.clearTimeout(scheduled);
      const current = performance.now();
      setNow(current);
      if (deadline > current) scheduled = window.setTimeout(update, Math.ceil((deadline - current) % 1_000) || 1_000);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(scheduled);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline, paused]);

  const left = paused ? timer.pausedRemainingMs ?? 0 : deadline === null ? 0 : deadline - now;
  const remaining = Math.ceil(Math.max(0, left) / 1_000);
  const running = deadline !== null && remaining > 0;
  const finished = !paused && (ended || (deadline !== null && !running));
  const { endsAt, timerToken, pauseToken } = timer;
  const tooLong = timer.durationSeconds + extensionSeconds > timerMaximumSeconds;
  // Phase affichée : le serveur refuse une commande qui en viserait une autre, lancée entre-temps par quelqu’un d’autre.
  const seen = shared ? { expectedPhaseToken: pauseToken ?? timerToken ?? null } : {};
  const sound = shared ? <><SoundField common={timer.sound ?? 'chime'} save={next => perform({ action: 'timer-sound', sound: next })}/><MuteField/></>
    : <SoundField/>;

  return <>
    {(running || paused || finished) && <div className="facilitation-clock" data-finished={finished || undefined}>
      <time dateTime={`PT${remaining}S`} role="timer" aria-live="off" aria-label={t('Temps restant')}>{clockLabel(remaining)}</time>
      <span role="status">{paused ? t('En pause') : finished ? t('Temps écoulé') : ''}</span>
    </div>}
    {running || paused ? <>
      {canAdd && (timerToken || pauseToken) && <AddTime room={timerMaximumSeconds - timer.durationSeconds} busy={busy} add={seconds => {
        if (paused && pauseToken) void perform({ action: 'timer-extend', expectedPauseToken: pauseToken, seconds });
        else if (endsAt !== null) void perform({ action: 'timer-extend', expectedEndsAt: endsAt, expectedTimerToken: timerToken, seconds });
      }}/>}
      <div className="facilitation-actions">
        {!canAdd && <button type="button" className="button button-secondary" disabled={busy || !running || tooLong} title={paused ? t('Reprenez le minuteur pour ajouter du temps.') : undefined}
          onClick={() => endsAt !== null && void perform({ action: 'timer-extend', expectedEndsAt: endsAt, expectedTimerToken: timerToken })}>
          <Plus size={16} aria-hidden="true"/>{' '}{t('Ajouter 1 minute')}</button>}
        {running && canPause && timerToken && <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => endsAt !== null && void perform({ action: 'timer-pause', expectedEndsAt: endsAt, expectedTimerToken: timerToken })}>
          <Pause size={16} aria-hidden="true"/>{' '}{t('Mettre en pause')}</button>}
        {paused && pauseToken && <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => void perform({ action: 'timer-resume', expectedPauseToken: pauseToken })}>
          <Play size={16} aria-hidden="true"/>{' '}{t('Reprendre')}</button>}
      </div>
      {tooLong && <p className="field-hint">{t('Un minuteur dure deux heures au plus.')}</p>}
      {sound}
      <button type="button" className="button button-secondary facilitation-stop" disabled={busy}
        onClick={() => void perform({ action: 'timer-stop', ...seen }).then(done => { if (done) close(); })}>
        <Square size={15} aria-hidden="true"/>{' '}{t('Arrêter le minuteur')}</button>
    </> : <DurationForm initial={timer.durationSeconds || 300} busy={busy} sound={sound}
      start={durationSeconds => void perform({ action: 'timer-start', durationSeconds, ...seen }).then(done => { if (done) close(); })}/>}
  </>;
}

function OwnerTimerCard({ boardId, accountId, live, shared, close }: {
  boardId: string; accountId: string; live: WorkshopLiveDeadline | null; shared: boolean; close: () => void;
}) {
  const { snapshot, syncError, actionError, busy, perform, refresh } = useWorkshop(boardId, accountId);
  return <>
    {!snapshot && !syncError && <p className="field-hint" role="status">{t('Lecture du minuteur…')}</p>}
    {syncError && <p className="field-hint" role="status">{snapshot ? t('La synchronisation est interrompue.') : t('Le minuteur est indisponible.')}{' '}
      <button type="button" className="text-button" onClick={refresh}>{t('Réessayer')}</button></p>}
    {snapshot && <OwnerTimer timer={snapshot.timer} live={live} shared={shared} canPause={snapshot.timerPauseSupported === true} canAdd={snapshot.timerExtensionSupported === true} busy={busy} perform={perform} close={close}/>}
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
  </>;
}

/** Réglages du minuteur. Les participants n’y trouvent que le son de leur appareil. `shared` : le serveur partage le son. */
export default function TimerCard({ facilitator, live, ...session }: {
  facilitator: boolean; live: WorkshopLiveDeadline | null; shared: boolean; boardId: string; accountId: string; close: () => void;
}) {
  if (facilitator) return <OwnerTimerCard live={live} {...session}/>;
  return <>
    <p className="field-hint">{live ? t('L’animation commande ce minuteur.') : t('L’animation n’a pas lancé de minuteur.')}</p>
    {session.shared ? <MuteField/> : <SoundField/>}
  </>;
}
