import { currentRequest } from './asker.mjs';

const maxWrites = 128;
const waitMs = 6;

/**
 * Plusieurs pods : une file par tableau, chacune sous le bail du sien. Réunies, les réponses d’un tableau s’enregistreraient sous le bail d’un autre.
 * `boardOf()` : le tableau de la demande en cours.
 */
export function createBoardWriteQueues(commit, { boardOf, guard }) {
  const queues = new Map();
  let closed = false;
  return {
    async write(work) {
      const board = boardOf();
      let entry = queues.get(board);
      if (!entry) {
        entry = { count: 0, queue: createActivityWriteQueue(works => guard(board, () => commit(works))) };
        queues.set(board, entry);
        if (closed) entry.queue.close();
      }
      entry.count++;
      try { return await entry.queue.write(work); }
      finally { if (--entry.count === 0 && queues.get(board) === entry) queues.delete(board); }
    },
    flush() { for (const { queue } of [...queues.values()]) queue.flush(); },
    close() { closed = true; for (const { queue } of [...queues.values()]) queue.close(); },
  };
}

export function createActivityWriteQueue(commit) {
  let pending = [];
  let timer;
  let closed = false;

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!pending.length) return;
    const entries = pending;
    pending = [];
    try {
      const results = commit(entries.map(entry => entry.work), entries.map(entry => entry.request));
      for (const [index, entry] of entries.entries()) {
        const result = results[index];
        if (result.ok) entry.resolve(result.value);
        else entry.reject(result.error);
      }
    } catch (error) {
      for (const entry of entries) entry.reject(error);
    }
  }

  function write(work) {
    if (closed) return Promise.reject(new Error('Activity write queue is closed'));
    return new Promise((resolve, reject) => {
      pending.push({ work, resolve, reject, request: currentRequest() });
      if (pending.length >= maxWrites) flush();
      else timer ??= setTimeout(flush, waitMs);
    });
  }

  function close() {
    closed = true;
    flush();
  }

  return { write, flush, close };
}
