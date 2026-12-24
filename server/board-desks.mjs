/**
 * Les postes : plusieurs fils, chacun avec sa connexion, jouent le travail des tableaux pendant que le fil principal parle aux personnes
 * (lot 44, étape C). `run(boardId, name, args, done, kind, front)` joue un travail de desk-work.mjs et rend sa réponse à `done(error, value, stale)` :
 * — « write » : les écritures d’un tableau passent une à une, dans l’ordre donné ; `done` de l’une précède le départ de la suivante ;
 * — « read » : à sa place dans la même file, plusieurs à la fois, jamais pendant une écriture du tableau ;
 *   `front`, depuis un `done`, fait passer une suite avant ce qui attendait derrière lui ;
 * — « loose » : à côté de la file, un à la fois par nom. `stale` : le fil principal a écrit entre-temps, la réponse ne vaut plus rien.
 *
 * Le reste du serveur écrit encore depuis le fil principal. `settle` attend alors, en dormant, la fin de tout ce qui est parti : aucune
 * écriture du fil principal ne croise un travail en cours. Un droit retiré, une session fermée ou une manche privée s’enregistre donc
 * avant ou après un travail et sa publication, jamais entre les deux.
 *
 * Sans poste (fichier SQLite, options d’un essai, postes pas encore ouverts), chaque travail se joue sur place et `done` est appelé avant
 * le retour de `run`.
 */
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { isPostgres } from './database.mjs';
import { deskWork, hearNews, lostWith, receivedError, receivedValue } from './desk-work.mjs';

/** Un poste rend toujours une réponse avant ce délai, plus long que celui de sa liaison ; au-delà, son fil est perdu. */
const patience = 60_000;
/** Le fil principal ne dort pas plus longtemps avant d’écrire, sonde de vie comprise : au-delà, son écriture est refusée, à refaire. */
const longestSleep = 30_000;
/** Un poste tombé se rouvre après une seconde, puis de plus en plus rarement tant que la base refuse. */
const longestPause = 30_000;
/** cv_meta garde seize compteurs, dont celui du fil principal. */
const mostDesks = 8;

/** MONAPP_BOARD_DESKS : nombre de postes ; 0 joue tout dans le fil principal. */
export function deskCount(env) {
  const asked = env.MONAPP_BOARD_DESKS;
  if (asked === undefined || asked === '') return Math.max(2, Math.min(4, availableParallelism() - 1));
  if (!/^[0-8]$/u.test(asked)) throw new Error(`MONAPP_BOARD_DESKS attend un nombre de 0 à ${mostDesks}.`);
  return Number(asked);
}
/** Ce qu’un poste reçoit pour ouvrir le même stockage ; undefined s’il ne peut pas : un fichier SQLite, ou un essai qui prête ses propres fonctions. */
export function deskOptions(dbPath, options) {
  if (!isPostgres(dbPath)) return undefined;
  try { return structuredClone(options.map(item => item ?? {})); } catch { return undefined; }
}

export function createBoardDesks({ store, dbPath, options, count, publishComments = () => {}, forgetScene = () => {}, onLost = () => {}, report = error => console.error('MonApp desks:', error.code ?? error.name) }) {
  const desks = new Set();
  const lines = new Map(); // Clé de file → { boardId, jobs, running, writing, held, urgent }.
  const bell = new Int32Array(new SharedArrayBuffer(4));
  let rank = 0;
  let closed = false;
  let paused = false;
  const parallel = () => desks.size > 0;

  function finish(job, error, value) {
    const { line } = job;
    if (job.kind === 'write') line.writing = false;
    line.running--;
    line.held++;
    const outer = line.urgent;
    line.urgent = [];
    try { job.done(error, value, job.stale); }
    catch (thrown) { report(thrown); }
    line.held--;
    line.jobs.unshift(...line.urgent);
    line.urgent = outer;
    if (!line.jobs.length && !line.running && !line.held) lines.delete(line.key);
  }

  function spread(events, from) {
    const shared = events.filter(([kind]) => kind !== 'comments');
    if (from) {
      hearNews(store, events);
      for (const [kind, value, more] of events) {
        if (kind === 'comments') publishComments(value, more);
        else if (kind === 'objects') forgetScene(value);
      }
    }
    if (shared.length) for (const desk of desks) if (desk !== from) desk.port.postMessage({ hear: shared });
  }

  function handle(desk, { rank: at, value, error, events, ready, failed, lost }) {
    if (ready) { if (!closed) { desks.add(desk); desk.pause = 1000; desk.opened(true); pump(); } return; }
    if (failed) { report(receivedError(failed)); void desk.worker.terminate(); return; }
    if (events?.length) try { spread(events, desk); } catch (thrown) { report(thrown); }
    if (lost) return onLost(receivedError(lost));
    const { job } = desk;
    if (at === undefined || job?.rank !== at) return;
    desk.job = undefined;
    finish(job, error && receivedError(error), error ? undefined : receivedValue(job.name, value));
  }
  function gone(desk, reason) {
    if (desk.over) return;
    desk.over = true;
    const known = desks.delete(desk);
    desk.opened(false);
    const { job } = desk;
    desk.job = undefined;
    if (closed) return;
    if (known) {
      const error = lostWith(reason);
      report(error);
      onLost(error);
    }
    setTimeout(() => { if (!closed) void open(desk.slot, Math.min(2 * desk.pause, longestPause)); }, desk.pause).unref();
    if (job) finish(job, lostWith(reason));
    pump();
  }

  function open(slot, pause = 1000) {
    const { port1: port, port2 } = new MessageChannel();
    const worker = new Worker(new URL('./desk-worker.mjs', import.meta.url), {
      workerData: { port: port2, bell, dbPath, options, epoch: store.serviceEpoch(), slot }, transferList: [port2], execArgv: ['--disable-warning=ExperimentalWarning'],
    });
    const desk = { slot, port, worker, pause, over: false, job: undefined, since: 0 };
    // Tant que le poste s’ouvre, le processus l’attend ; ensuite, il peut se terminer sans lui.
    const opened = new Promise(resolve => { desk.opened = value => { port.unref(); worker.unref(); resolve(value); }; });
    port.on('message', message => { handle(desk, message); pump(); });
    worker.on('error', error => gone(desk, error.message));
    worker.on('exit', () => gone(desk, 'fil terminé'));
    return opened;
  }

  const here = ({ name, boardId, args }) => {
    try { return { value: deskWork[name](store, boardId, ...args()) }; } catch (error) { return { error }; }
  };
  const start = line => {
    const job = line.jobs.shift();
    line.running++;
    if (job.kind === 'write') line.writing = true;
    return job;
  };
  const runnable = line => {
    const [job] = line.jobs;
    return Boolean(job) && !line.held && !line.writing && (job.kind === 'read' || !line.running);
  };
  const next = among => { for (const line of among) if (runnable(line)) return line; return undefined; };
  /** Un tour par file : un tableau chargé ne prend pas la place des autres. */
  function pump(among = paused ? [] : lines) {
    for (;;) {
      const line = next(among.values());
      if (!line) return;
      if (!parallel()) { // Le dernier poste vient de tomber : ce qui attendait se joue sur place.
        const job = start(line);
        const { error, value } = here(job);
        finish(job, error, value);
        continue;
      }
      const idle = [...desks].filter(({ job }) => !job);
      if (!idle.length) return;
      const desk = idle.includes(line.home) ? line.home : idle[0];
      const job = start(line);
      line.home = desk;
      lines.delete(line.key);
      lines.set(line.key, line);
      // Un travail devenu inutile ou refusé au départ n’occupe pas de poste.
      let args;
      try { args = job.args(); } catch (error) { finish(job, error); continue; }
      job.rank = ++rank;
      desk.job = job;
      desk.since = performance.now();
      desk.port.postMessage({ rank: job.rank, name: job.name, boardId: job.boardId, args });
    }
  }

  /** `input` : les arguments, ou une fonction qui les rend au départ du travail ; si elle lève, le travail ne part pas et `done` reçoit l’erreur. */
  function run(boardId, name, input, done, kind, front = false) {
    const args = typeof input === 'function' ? input : () => input;
    if (!parallel()) {
      const { error, value } = here({ name, boardId, args });
      done(error, value, false);
      return;
    }
    const key = kind === 'loose' ? `${boardId}/${name}` : boardId;
    let line = lines.get(key);
    if (!line) lines.set(key, line = { key, boardId, jobs: [], urgent: [], running: 0, held: 0, writing: false, home: undefined });
    (front && line.held ? line.urgent : line.jobs).push({ line, boardId, name, args, done, kind, stale: false });
    pump();
  }

  function resume() { paused = false; pump(); }

  /** Dort jusqu’à la fin des travaux des files que `concerns` désigne, écritures en attente comprises. Une lecture pas encore partie attendra. */
  function wait(concerns, longest = longestSleep) {
    if (!parallel()) return;
    paused = true;
    try { sleep(concerns, performance.now() + longest); }
    // Rien ne repart avant la fin de ce que le fil principal fait maintenant, sa transaction comprise.
    finally { queueMicrotask(resume); }
  }
  function sleep(concerns, limit) {
    while (parallel()) {
      const seen = Atomics.load(bell, 0);
      if (drain()) continue;
      const writing = [...lines.values()].filter(line => !line.held && concerns(line) && line.jobs.some(({ kind }) => kind === 'write'));
      for (const line of writing) line.jobs.sort((a, b) => Number(b.kind === 'write') - Number(a.kind === 'write'));
      pump(writing);
      const awaited = [...desks].filter(({ job }) => job && job.kind !== 'loose' && concerns(job.line));
      if (!awaited.length && !writing.some(({ jobs }) => jobs.some(({ kind }) => kind === 'write'))) break;
      // Le délai se compte par travail : une longue file ne fait pas tomber des postes qui avancent.
      const time = performance.now();
      if (time >= limit) throw lostWith('trop de travail en cours avant cette écriture');
      const late = awaited.filter(({ since }) => time - since >= patience);
      for (const desk of late) { void desk.worker.terminate(); gone(desk, 'aucune réponse dans le délai'); }
      if (!late.length) Atomics.wait(bell, 0, seen, Math.min(limit - time, awaited.length ? patience - (time - Math.min(...awaited.map(({ since }) => since))) + 1 : 1000));
    }
  }
  /** Prend toutes les réponses arrivées ; vrai s’il y en avait une. */
  function drain() {
    let found = false;
    for (const desk of desks) for (let message; (message = receiveMessageOnPort(desk.port)?.message);) { found = true; handle(desk, message); }
    return found;
  }

  const ready = options === undefined ? Promise.resolve([]) : Promise.all(Array.from({ length: count }, (_, index) => open(index + 1)));
  return {
    run,
    /** Vrai quand un travail peut se jouer ailleurs : `done` viendra plus tard. */
    get parallel() { return parallel(); },
    ready,
    settleBoard: boardId => wait(line => line.key === boardId),
    /** Avant toute écriture du fil principal. Les aperçus en cours ne s’attendent pas : leur réponse ne servira plus. */
    settle() {
      wait(line => line.key === line.boardId);
      for (const { job } of desks) if (job?.kind === 'loose') job.stale = true;
    },
    /** Ce que le fil principal vient d’apprendre, pour les postes. */
    tell: events => spread(events),
    async close() {
      if (closed) return;
      wait(line => line.key === line.boardId, Infinity);
      closed = true;
      const open = [...desks];
      desks.clear();
      await Promise.all(open.map(({ worker, port }) => new Promise(resolve => {
        const forced = setTimeout(() => worker.terminate(), 5000).unref();
        worker.ref();
        worker.once('exit', () => { clearTimeout(forced); resolve(); });
        port.postMessage({ close: true });
      })));
    },
  };
}
