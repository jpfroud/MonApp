import { t } from './i18n/text.ts';
export const boardRecordingMaxBytes = 8 * 1024 * 1024;
export const boardRecordingMaxDurationMs = 3 * 60 * 1000;

const targetBytes = 7 * 1024 * 1024;
const stopBeforeMs = 1_000;
const finalizationTimeoutMs = 5_000;
const chunkIntervalMs = 500;
const mimeTypes = ['video/webm', 'video/mp4'] as const;

export type BoardRecordingMimeType = typeof mimeTypes[number];
export type BoardRecordingLimit = 'size' | 'duration';
export type BoardRecordingResult = { blob: Blob; mimeType: BoardRecordingMimeType };

export interface BoardRecordingSession {
  finished: Promise<BoardRecordingResult>;
  stop(): Promise<BoardRecordingResult>;
  discard(): void;
}

interface RecordingOptions {
  microphone: boolean;
  signal: AbortSignal;
  onRecording: () => void;
  onLimit: (reason: BoardRecordingLimit) => void;
}

export function canRecordBoardScreen(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && typeof window.MediaRecorder === 'function' &&
    typeof window.MediaStream === 'function' && typeof window.navigator.mediaDevices?.getDisplayMedia === 'function';
}

const cancelled = () => new DOMException(t('L’enregistrement a été annulé.'), 'AbortError');
const closedScreen = () => new Error(t('La source d’écran a été fermée avant le début de l’enregistrement.'));
const recorderError = () => new Error(t('Le navigateur n’a pas pu terminer l’enregistrement.'));

function stopTracks(tracks: Iterable<MediaStreamTrack>) {
  for (const track of tracks) if (track.readyState !== 'ended') track.stop();
}

function keepPendingStream(promise: Promise<MediaStream>, signal: AbortSignal): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    void promise.then(stream => {
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) stopTracks(stream.getTracks());
      else resolve(stream);
    }, error => {
      signal.removeEventListener('abort', onAbort);
      reject(error);
    });
  });
}

function captureFailure(source: 'screen' | 'microphone', cause: unknown) {
  const denied = cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'PermissionDeniedError');
  if (source === 'screen') return new Error(denied ? t('La capture d’écran a été refusée ou annulée.') : t('La capture d’écran est indisponible.'));
  return new Error(denied ? t('L’accès au microphone a été refusé ou annulé.') : t('Le microphone est indisponible.'));
}

function baseMime(value: string): BoardRecordingMimeType | undefined {
  const media = value.split(';', 1)[0].trim().toLowerCase();
  return mimeTypes.find(type => type === media);
}

function createRecorder(stream: MediaStream, microphone: boolean): MediaRecorder {
  const hints = { videoBitsPerSecond: 640_000, ...(microphone && { audioBitsPerSecond: 48_000 }) };
  for (const mimeType of mimeTypes) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && !MediaRecorder.isTypeSupported(mimeType)) continue;
    try { return new MediaRecorder(stream, { ...hints, mimeType }); } catch { /* Try the next container. */ }
  }
  throw new Error(t('Le navigateur ne peut pas enregistrer en WebM ou en MP4.'));
}

function recordTracks(tracks: MediaStreamTrack[], { signal, microphone, onRecording, onLimit }: RecordingOptions): BoardRecordingSession {
  const recorder = createRecorder(new MediaStream(tracks), microphone);
  const listeners = new AbortController();
  const listen = { signal: listeners.signal };
  const parts: Blob[] = [];
  let mimeType: BoardRecordingMimeType | undefined;
  let bytes = 0;
  let phase: 'recording' | 'stopping' | 'finished' = 'recording';
  let reportedLimit = false;
  let durationTimer: number | undefined;
  let finishTimer: number | undefined;
  let stoppedAfter: number | undefined;
  const startTime = performance.now();
  const startWallTime = Date.now();
  let resolveFinished!: (result: BoardRecordingResult) => void;
  let rejectFinished!: (error: Error) => void;
  const finished = new Promise<BoardRecordingResult>((resolve, reject) => {
    resolveFinished = resolve;
    rejectFinished = reject;
  });
  // A browser-driven stop or abort can settle before the caller attaches its UI handlers.
  void finished.catch(() => {});

  const elapsed = () => Math.max(performance.now() - startTime, Date.now() - startWallTime);

  function cleanup() {
    listeners.abort();
    window.clearTimeout(durationTimer);
    window.clearTimeout(finishTimer);
    parts.length = 0;
    stopTracks(tracks);
  }

  function fail(error: Error) {
    if (phase === 'finished') return;
    phase = 'finished';
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch { /* Track cleanup still completes if the encoder is unavailable. */ }
    cleanup();
    rejectFinished(error);
  }

  function reportLimit(reason: BoardRecordingLimit) {
    if (reportedLimit) return;
    reportedLimit = true;
    onLimit(reason);
  }

  function exceeded(reason: BoardRecordingLimit) {
    fail(new Error(reason === 'size' ? t('L’enregistrement dépasse 8 Mio. Relancez une capture plus courte.')
      : t('L’enregistrement dépasse trois minutes. Relancez une capture plus courte.')));
    reportLimit(reason);
  }

  function stopAtLimit(reason: BoardRecordingLimit) {
    void stop();
    reportLimit(reason);
  }

  function stop() {
    if (phase !== 'recording') return finished;
    stoppedAfter = elapsed();
    if (stoppedAfter >= boardRecordingMaxDurationMs) {
      exceeded('duration');
      return finished;
    }
    phase = 'stopping';
    window.clearTimeout(durationTimer);
    finishTimer = window.setTimeout(() => fail(recorderError()), finalizationTimeoutMs);
    try {
      if (recorder.state !== 'inactive') recorder.stop();
      stopTracks(tracks);
    } catch { fail(recorderError()); }
    return finished;
  }

  function discard() { fail(cancelled()); }

  recorder.addEventListener('start', () => { if (phase === 'recording') onRecording(); }, listen);
  recorder.addEventListener('dataavailable', event => {
    if (phase === 'finished') return;
    if (phase === 'recording' && elapsed() >= boardRecordingMaxDurationMs) {
      exceeded('duration');
      return;
    }
    const part = event.data;
    if (!part.size) return;
    if (part.size > boardRecordingMaxBytes - bytes) {
      exceeded('size');
      return;
    }
    const type = baseMime(part.type);
    if ((part.type && !type) || (mimeType && type && mimeType !== type)) {
      fail(recorderError());
      return;
    }
    mimeType ??= type;
    parts.push(part);
    bytes += part.size;
    if (phase === 'recording' && bytes >= targetBytes) stopAtLimit('size');
  }, listen);
  recorder.addEventListener('error', () => fail(recorderError()), listen);
  recorder.addEventListener('stop', () => {
    if (phase === 'finished') return;
    if ((stoppedAfter ?? elapsed()) >= boardRecordingMaxDurationMs) {
      exceeded('duration');
      return;
    }
    const type = mimeType ?? baseMime(recorder.mimeType);
    if (!type || !bytes) {
      fail(new Error(t('Aucune vidéo exploitable n’a été enregistrée.')));
      return;
    }
    const blob = new Blob(parts, { type });
    phase = 'finished';
    cleanup();
    resolveFinished({ blob, mimeType: type });
  }, listen);

  for (const track of tracks) track.addEventListener('ended', () => void stop(), listen);
  signal.addEventListener('abort', discard, listen);
  if (signal.aborted) {
    discard();
    throw cancelled();
  }
  try {
    recorder.start(chunkIntervalMs);
    durationTimer = window.setTimeout(() => stopAtLimit('duration'), boardRecordingMaxDurationMs - stopBeforeMs);
  } catch {
    const error = recorderError();
    fail(error);
    throw error;
  }
  return { finished, stop, discard };
}

export async function recordBoardScreen(options: RecordingOptions): Promise<BoardRecordingSession> {
  const { microphone, signal } = options;
  if (signal.aborted) throw cancelled();
  if (!canRecordBoardScreen()) throw new Error(t('Ce navigateur ne permet pas d’enregistrer l’écran ici.'));
  const devices = window.navigator.mediaDevices;
  if (microphone && typeof devices.getUserMedia !== 'function') throw new Error(t('Le microphone est indisponible.'));

  const preparation = new AbortController();
  const abort = () => preparation.abort(cancelled());
  const displayEnded = () => preparation.abort(closedScreen());
  signal.addEventListener('abort', abort, { once: true });
  const tracks: MediaStreamTrack[] = [];
  let display: MediaStreamTrack | undefined;
  let source: 'screen' | 'microphone' = 'screen';
  let installed = false;
  try {
    // Keep this call in the activation that invoked recordBoardScreen.
    const displayStream = await keepPendingStream(devices.getDisplayMedia({ video: true, audio: false }), preparation.signal);
    display = displayStream.getVideoTracks()[0];
    stopTracks(displayStream.getTracks().filter(track => track !== display));
    if (!display) throw closedScreen();
    tracks.push(display);
    display.addEventListener('ended', displayEnded, { once: true });
    if (display.readyState !== 'live') displayEnded();
    preparation.signal.throwIfAborted();
    try {
      void display.applyConstraints({ width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 },
        frameRate: { ideal: 20, max: 24 } }).catch(() => {});
    } catch { /* Use the selected source if quality preferences cannot be applied. */ }

    if (microphone) {
      source = 'microphone';
      const audioStream = await keepPendingStream(devices.getUserMedia({ video: false,
        audio: { channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true } }), preparation.signal);
      const audio = audioStream.getAudioTracks()[0];
      stopTracks(audioStream.getTracks().filter(track => track !== audio));
      if (!audio) throw new Error(t('Le microphone est indisponible.'));
      tracks.push(audio);
      if (display.readyState !== 'live') displayEnded();
      preparation.signal.throwIfAborted();
      if (audio.readyState !== 'live') throw new Error(t('Le microphone est indisponible.'));
    }

    const session = recordTracks(tracks, options);
    installed = true;
    return session;
  } catch (error) {
    if (preparation.signal.aborted) throw preparation.signal.reason;
    if (error instanceof DOMException) throw captureFailure(source, error);
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    display?.removeEventListener('ended', displayEnded);
    if (!installed) stopTracks(tracks);
  }
}
