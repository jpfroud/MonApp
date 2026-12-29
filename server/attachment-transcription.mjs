import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { RequestError } from './validation.mjs';

export const audioLimitMs = 180_000;
const sampleRate = 16_000;
const bytesPerSecond = sampleRate * 2;
const minPcmBytes = bytesPerSecond / 50;
const maxPcmBytes = bytesPerSecond * audioLimitMs / 1000;
const jobMs = 100_000;
/** Comptes qui attendent leur tour, une vidéo chacun. */
const mostWaiting = 4;
const maxEngineJson = 1024 * 1024;
const maxCueChars = 50_000;
const formats = new Map([['video/mp4', 'mov'], ['video/webm', 'matroska']]);

const processingFailure = () => new RequestError(503, 'transcription_unavailable', 'Le moteur de transcription est indisponible.');
const noAudio = () => new RequestError(422, 'transcription_audio_unavailable', 'Cette vidéo ne contient pas de piste audio lisible.');
const audioTooLong = () => new RequestError(422, 'transcription_audio_too_long', 'La piste audio dépasse trois minutes.');
const busy = () => new RequestError(429, 'transcription_busy', 'Une transcription est déjà en cours. Réessayez dans un instant.');
const timedOut = () => new RequestError(504, 'transcription_timeout', 'La transcription a dépassé le délai autorisé.');

function inside(base, path) {
  const suffix = relative(base, path);
  return suffix !== '' && suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix);
}

export function transcriptionConfig(env) {
  const manifest = env.CANEVIF_TRANSCRIPTION_CONFIG;
  if (!manifest) return undefined;
  const wrong = message => new Error(`CANEVIF_TRANSCRIPTION_CONFIG : ${message}`);
  if (!isAbsolute(manifest)) throw wrong('donner un chemin absolu.');
  let file, input;
  try { file = realpathSync(manifest); } catch { throw wrong('ce fichier est introuvable ou illisible.'); }
  const base = dirname(file);
  if (statSync(file).size > 16_384) throw wrong('ce fichier dépasse 16 Kio.');
  try { input = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, '')); } catch { throw wrong('ce fichier est illisible, ou n’est pas du JSON.'); }
  const result = {};
  for (const key of ['ffmpeg', 'whisper', 'model']) {
    const entry = input?.[key];
    if (typeof entry?.path !== 'string' || !entry.path || isAbsolute(entry.path) || !/^[a-f0-9]{64}$/iu.test(entry.sha256 ?? '')) {
      throw wrong(`« ${key} » demande un chemin relatif (path) et une empreinte SHA-256 (sha256).`);
    }
    let path;
    try { path = realpathSync(resolve(base, entry.path)); } catch { throw wrong(`le fichier de « ${key} » est introuvable.`); }
    if (!inside(base, path) || !statSync(path).isFile()) throw wrong(`le fichier de « ${key} » doit être dans le même dossier.`);
    const fingerprint = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (fingerprint !== entry.sha256.toLowerCase()) throw wrong(`le fichier de « ${key} » n’a pas l’empreinte annoncée.`);
    result[key] = path;
  }
  return result;
}

export function frenchCueSegments(input, durationMs) {
  if (!Array.isArray(input?.transcription) || input.transcription.length > 512) throw processingFailure();
  let previous = -1;
  let chars = 0;
  const cues = [];
  for (const segment of input.transcription) {
    const from = segment?.offsets?.from;
    const to = segment?.offsets?.to;
    const text = typeof segment?.text === 'string' ? segment.text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim() : undefined;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from < previous || to < from || text === undefined) {
      throw processingFailure();
    }
    previous = from;
    const endMs = Math.min(to, durationMs);
    if (!text || from >= endMs) continue;
    chars += text.length;
    if (chars > maxCueChars) throw processingFailure();
    cues.push({ startMs: from, endMs, text });
  }
  return cues;
}

function waveHeader(byteLength) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(byteLength + 36, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(bytesPerSecond, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(byteLength, 40);
  return header;
}

function run(command, args, { cwd, signal, maxOutput, onFailure }) {
  const outputStop = new AbortController();
  const execution = AbortSignal.any([signal, outputStop.signal]);
  execution.throwIfAborted();
  const env = { TEMP: cwd, TMP: cwd, TMPDIR: cwd, OMP_NUM_THREADS: '2' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return new Promise((complete, reject) => {
    const child = spawn(command, args, {
      cwd, env, windowsHide: true, signal: execution, killSignal: 'SIGKILL',
      stdio: ['ignore', maxOutput ? 'pipe' : 'ignore', 'ignore'],
    });
    const chunks = [];
    let size = 0;
    let launchError;
    child.on('error', error => { launchError = error; });
    child.stdout?.on('data', chunk => {
      if (execution.aborted) return;
      if (size + chunk.length > maxOutput) { outputStop.abort(audioTooLong()); return; }
      size += chunk.length;
      chunks.push(chunk);
    });
    child.once('close', code => {
      if (execution.aborted) reject(execution.reason);
      else if (launchError) reject(processingFailure());
      else if (code !== 0) reject(onFailure());
      else complete(Buffer.concat(chunks, size));
    });
  });
}

export function createTranscriber(config) {
  const tempRoot = config ? realpathSync(tmpdir()) : undefined;
  let active;
  const line = []; // Comptes qui attendent, dans l’ordre d’arrivée.

  /** Un compte a une vidéo à la fois ; la suivante passe derrière celles des autres. */
  function turn(account, signal) {
    if (!active) return undefined;
    if (!account || active.account === account || line.length >= mostWaiting || line.some(waiting => waiting.account === account)) throw busy();
    const { promise, resolve, reject } = Promise.withResolvers();
    const waiting = { account, go: resolve, leave };
    function leave(error) {
      const rank = line.indexOf(waiting);
      if (rank >= 0) line.splice(rank, 1);
      reject(error);
    }
    const gone = () => leave(signal.reason);
    const timer = setTimeout(() => leave(busy()), jobMs).unref();
    signal.addEventListener('abort', gone, { once: true });
    line.push(waiting);
    return promise.finally(() => { clearTimeout(timer); signal.removeEventListener('abort', gone); });
  }
  /** La place passe directement au suivant : personne ne se glisse entre les deux. */
  function release() {
    active = undefined;
    const next = line.shift();
    if (next) { active = { account: next.account }; next.go(); }
  }


  async function transcribe(readBytes, mediaType, clientSignal, checkAccess, account) {
    if (!config) throw processingFailure();
    clientSignal.throwIfAborted();
    const format = formats.get(mediaType);
    if (!format) throw new RequestError(415, 'transcription_media_type', 'Choisissez une vidéo WebM ou MP4.');
    await turn(account, clientSignal);
    const controller = new AbortController();
    active = { account, abort: error => controller.abort(error) };
    const timer = setTimeout(() => controller.abort(timedOut()), jobMs).unref();
    const signal = AbortSignal.any([clientSignal, controller.signal]);
    let folder;
    try {
      const bytes = readBytes();
      folder = await mkdtemp(join(tempRoot, 'canevif-transcript-'));
      const movie = join(folder, mediaType === 'video/mp4' ? 'input.mp4' : 'input.webm');
      const wave = join(folder, 'audio.wav');
      const destination = join(folder, 'transcript');
      await writeFile(movie, bytes, { flag: 'wx', mode: 0o600, signal });
      const audio = await run(config.ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-threads', '2', '-max_alloc', '33554432',
        '-protocol_whitelist', 'file,pipe', '-f', format, ...(format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : []),
        '-i', movie, '-map', '0:a:0', '-vn', '-sn', '-dn', '-t', '180.1', '-ac', '1', '-ar', String(sampleRate),
        '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1'], { cwd: folder, signal, maxOutput: maxPcmBytes, onFailure: noAudio });
      if (audio.length < minPcmBytes || audio.length % 2 !== 0) throw noAudio();
      await writeFile(wave, Buffer.concat([waveHeader(audio.length), audio]), { flag: 'wx', mode: 0o600, signal });
      checkAccess?.();
      await run(config.whisper, ['-m', config.model, '-f', wave, '-l', 'fr', '-t', '2', '-ng', '-np', '-oj', '-of', destination],
        { cwd: folder, signal, onFailure: processingFailure });
      checkAccess?.();
      const jsonFile = `${destination}.json`;
      if ((await stat(jsonFile)).size > maxEngineJson) throw processingFailure();
      const input = JSON.parse(await readFile(jsonFile, { encoding: 'utf8', signal }));
      signal.throwIfAborted();
      return { language: 'fr', cues: frenchCueSegments(input, Math.floor(audio.length * 1000 / bytesPerSecond)) };
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw error instanceof RequestError ? error : processingFailure();
    } finally {
      clearTimeout(timer);
      try {
        if (folder && inside(tempRoot, folder)) await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } finally { release(); }
    }
  }

  return { enabled: Boolean(config), transcribe, stop() {
    for (const { leave } of [...line]) leave(processingFailure());
    active?.abort?.(processingFailure());
  } };
}
