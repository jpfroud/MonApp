import { currentRequest } from './asker.mjs';

const maxWrites = 128;
const waitMs = 6;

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
