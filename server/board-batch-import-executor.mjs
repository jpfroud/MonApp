import { asker } from './asker.mjs';
import { boardBatchImportBodyLimit, prepareBoardBatchImport } from './board-batch-import-plan.mjs';
import { RequestError } from './validation.mjs';

/** Préparations qui attendent, un compte n’en ayant qu’une : assez de places pour que plusieurs comptes attendent chacun leur tour. */
const maximumWaiting = 8;
const maximumUnnamed = 2;
const deadlineMs = 5_000;
const unavailable = () => new RequestError(503, 'board_batch_import_unavailable', 'La préparation de l’import est indisponible. Réessayez.');
const busy = () => new RequestError(503, 'board_batch_import_busy', 'Des imports sont déjà en préparation. Réessayez dans un instant.');
const abortReason = signal => signal.reason instanceof Error ? signal.reason : new DOMException('Import cancelled.', 'AbortError');

export function createBoardBatchImportExecutor() {
  const queue = [];
  const accounts = new Set();
  let active;
  let closed = false;
  let closing;

  function settle(job, error, result) {
    clearTimeout(job.timer);
    accounts.delete(job.account);
    job.signal?.removeEventListener('abort', job.abort);
    if (error) job.reject(error);
    else job.resolve(result);
  }

  function cancel(job, error) {
    if (active === job) {
      job.controller.abort(error);
      return;
    }
    const index = queue.indexOf(job);
    if (index >= 0) {
      queue.splice(index, 1);
      settle(job, error);
    }
  }

  async function run(job) {
    try {
      job.controller.signal.throwIfAborted();
      if (performance.now() >= job.deadline) throw unavailable();
      const plan = await prepareBoardBatchImport(job.bytes, { signal: job.controller.signal });
      job.controller.signal.throwIfAborted();
      if (performance.now() >= job.deadline) throw unavailable();
      settle(job, null, plan);
    } catch (error) {
      settle(job, job.controller.signal.aborted ? abortReason(job.controller.signal) : error);
    } finally {
      active = undefined;
      pump();
    }
  }

  function pump() {
    if (closed || active) return;
    const next = queue.shift();
    if (!next) return;
    active = next;
    next.finished = run(next);
  }

  return {
    async prepare(bytes, { signal, account = asker()?.userId } = {}) {
      if (signal?.aborted) throw abortReason(signal);
      if (closed) throw unavailable();
      if (accounts.has(account) || queue.length >= (account ? maximumWaiting : maximumUnnamed)) throw busy();
      if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > boardBatchImportBodyLimit) throw unavailable();
      const deadline = performance.now() + deadlineMs;
      return new Promise((resolve, reject) => {
        if (account) accounts.add(account);
        const job = { account, bytes, signal, deadline, resolve, reject, controller: new AbortController() };
        job.abort = () => cancel(job, abortReason(signal));
        job.timer = setTimeout(() => cancel(job, unavailable()), deadlineMs).unref();
        signal?.addEventListener('abort', job.abort, { once: true });
        queue.push(job);
        pump();
      });
    },
    close() {
      if (closing) return closing;
      closed = true;
      closing = active?.finished ?? Promise.resolve();
      for (const job of queue.splice(0)) settle(job, unavailable());
      if (active) cancel(active, unavailable());
      return closing;
    },
  };
}
