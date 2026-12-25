import { once } from 'node:events';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { RequestError } from './validation.mjs';
import { quizPublicationBatch, quizScoreLimit, quizScoreUnavailable } from './presentation-quiz-publication-store.mjs';

const capacity = 2;
const deadlineMs = 12_000;
const busy = () => new RequestError(429, 'presentation_quiz_publication_busy', 'Patientez avant de publier ce classement.');
const unavailable = () => new RequestError(503, 'presentation_quiz_publication_unavailable', 'La publication du classement est momentanément indisponible.');
const key = ({ boardId, id }) => JSON.stringify([boardId, id]);

// Each worker only reads a pinned snapshot, and never opens a transaction for writing.
async function* captureScores(databasePath, scope, signal) {
  const worker = new Worker(new URL('./presentation-quiz-rank-worker.mjs', import.meta.url), {
    workerData: { databasePath, ...scope }, env: {}, execArgv: [],
  });
  const stopped = once(worker, 'exit').then(() => { throw unavailable(); });
  void stopped.catch(() => {});
  try {
    let seen = 0;
    while (true) {
      signal.throwIfAborted();
      const reply = once(worker, 'message', { signal });
      worker.postMessage('next');
      const [message] = await Promise.race([reply, stopped]);
      if (message?.type === 'missing_speed_points') throw quizScoreUnavailable();
      if (message?.type !== 'scores' || !Array.isArray(message.rows) || message.rows.length > quizPublicationBatch
        || typeof message.done !== 'boolean' || (!message.done && message.rows.length !== quizPublicationBatch)) throw unavailable();
      seen += message.rows.length;
      if (seen > quizScoreLimit) throw unavailable();
      if (message.rows.length) yield message.rows;
      if (message.done) return;
    }
  } finally { await worker.terminate(); }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref());

export function createPresentationQuizPublisher({ databasePath: database, store, queue, capture = captureScores, report, enter }) {
  const active = new Map();
  const lifetime = new AbortController();
  let cleanup;
  let sweeping = false;
  let sweepTimer;
  let closing;

  function sweepNext() {
    if (!sweeping || lifetime.signal.aborted || cleanup || sweepTimer) return;
    function schedule(delay) {
      if (!sweeping || lifetime.signal.aborted) return;
      sweepTimer = setTimeout(() => { sweepTimer = undefined; sweepNext(); }, delay).unref();
    }
    let next;
    try { next = store.publicationPending().find(scope => !active.has(key(scope))); }
    catch {
      report?.('read');
      schedule(1000);
      return;
    }
    if (next) {
      // Plusieurs pods : une publication en cours ailleurs n’est pas un reste. Seul le pod du tableau, ou celui qui peut le prendre, l’efface.
      const clear = () => queue.write(() => {
        if (sweeping && !lifetime.signal.aborted && !active.has(key(next))) store.publicationCleanup(next);
      });
      cleanup = (enter ? enter(next.boardId).then(({ held, leave }) => held ? clear().finally(leave) : wait(1000)) : clear()).then(() => schedule(35), () => { report?.('write'); schedule(1000); })
        .finally(() => { cleanup = undefined; });
    }
  }

  function writeFresh(work, signal) {
    signal.throwIfAborted();
    return queue.write(() => {
      signal.throwIfAborted();
      return work();
    });
  }

  function reportFailure(error, signal) {
    if (signal.aborted || !(error instanceof RequestError)) throw unavailable();
    throw error;
  }

  function publish(request) {
    const scopeKey = key(request);
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(deadlineMs)]);
    const running = active.get(scopeKey);
    if (running) {
      // Re-read the second caller's rights even when the shared publication succeeds.
      return Promise.resolve().then(() => writeFresh(() => store.publicationValidate(request), signal))
        .then(() => running.promise)
        .then(() => writeFresh(() => store.publicationResult(request), signal))
        .catch(error => reportFailure(error, signal));
    }
    if (lifetime.signal.aborted) return Promise.reject(unavailable());
    if (active.size >= capacity) return Promise.reject(busy());
    const runningJob = { promise: undefined };
    async function run() {
      let prepared = await writeFresh(() => store.publicationValidate(request), signal);
      if (prepared.done) return prepared.result;
      // A marker from a previous process or cancelled attempt is reset before new scores can be staged.
      while (prepared.previous) {
        await writeFresh(() => store.publicationCleanup(prepared.previous), signal);
        await yieldTurn();
        prepared = await writeFresh(() => store.publicationValidate(request), signal);
        if (prepared.done) return prepared.result;
      }
      const claim = await writeFresh(() => store.publicationBegin(request), signal);
      if (claim.done) return claim.result;
      const pinned = { boardId: request.boardId, id: request.id, attempt: claim.attempt };
      let staged = 0;
      for await (const scores of capture(database, pinned, signal)) {
        const writing = writeFresh(() => store.publicationStage(request, pinned, claim.anchor, scores), signal);
        // This chunk still follows previously queued writes and the canvas barrier.
        // The worker has already bounded it, so it need not wait for the batching timer.
        queue.flush();
        await writing;
        staged += scores.length;
        await yieldTurn();
      }
      return writeFresh(() => store.publicationCommit(request, pinned, claim.anchor, staged), signal);
    }
    runningJob.promise = Promise.resolve().then(run).catch(error => reportFailure(error, signal)).finally(() => {
      active.delete(scopeKey);
      sweepNext();
    });
    active.set(scopeKey, runningJob);
    return runningJob.promise;
  }

  return {
    publish,
    warm() {
      sweeping = true;
      sweepNext();
    },
    pause() {
      sweeping = false;
      clearTimeout(sweepTimer);
      sweepTimer = undefined;
      return cleanup;
    },
    close() {
      if (closing) return closing;
      lifetime.abort(unavailable());
      clearTimeout(sweepTimer);
      closing = Promise.allSettled([...Array.from(active.values(), job => job.promise), cleanup]);
      return closing;
    },
  };
}
