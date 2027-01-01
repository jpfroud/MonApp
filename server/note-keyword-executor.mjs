import { Worker } from 'node:worker_threads';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { asker } from './asker.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { pageLanguage } from './board-words.mjs';
import { heard, phrase } from './phrase.mjs';

/** Analyses qui attendent, un compte n’en ayant que deux en tout, dont une demande renvoyée : plusieurs comptes attendent chacun leur tour. */
const maximumWaiting = 8;
const maximumUnnamed = 2;
const mostPerAccount = 2;
const deadlineMs = 5_000;
const unavailable = () => new RequestError(503, 'note_keyword_cluster_unavailable', 'L’analyse par mots-clés est momentanément indisponible. Réessayez.');
const busy = () => new RequestError(503, 'note_keyword_cluster_busy', 'Des analyses par mots-clés sont déjà en cours. Réessayez dans un instant.');
const abortReason = signal => signal.reason instanceof Error ? signal.reason : new DOMException('Analysis cancelled.', 'AbortError');

function projectNotes(notes) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} post-it.', { max: maximumClusterNotes }));
  }
  return Array.from(notes, candidate => {
    const note = requireRecord(candidate);
    if (note.type !== 'sticky') {
      throw invalid('Sélectionnez des post-it à la racine du tableau et hors des groupes existants.');
    }
    const { id, x, y, w, h, text, locked, frameParentId, groupId } = note;
    return boardObjectInput({ id, type: 'sticky', x, y, w, h, ...(text !== undefined && { text }), ...(locked !== undefined && { locked }),
      ...(frameParentId !== undefined && { frameParentId }), ...(groupId !== undefined && { groupId }) });
  });
}

function businessError(value) {
  if ((value?.status === 400 || value?.status === 409)
    && typeof value.code === 'string' && /^[a-z0-9_]{1,64}$/u.test(value.code)
    && typeof value.message === 'string' && value.message.length <= 400) {
    return new RequestError(value.status, value.code, heard(value));
  }
  return null;
}

function validPlan(plan, noteCount) {
  return Array.isArray(plan?.groups) && plan.groups.length > 0 && plan.groups.length + noteCount <= 200
    && Array.isArray(plan.notes) && plan.notes.length === noteCount && Array.isArray(plan.copies) && plan.copies.length === 0;
}

export function createNoteKeywordExecutor() {
  const queue = [];
  const accounts = new Map();
  let current;
  let closing;
  let closed = false;
  let nextId = 0;

  function settle(job, error, result) {
    clearTimeout(job.timer);
    const left = (accounts.get(job.account) ?? 1) - 1;
    if (left) accounts.set(job.account, left); else accounts.delete(job.account);
    job.signal?.removeEventListener('abort', job.abort);
    if (error) job.reject(error);
    else job.resolve(result);
  }

  function retire(state, error) {
    if (state.failure) return;
    state.failure = error;
    state.worker.ref();
    void state.worker.terminate().catch(() => {});
  }

  function cancel(job, error) {
    if (current?.job === job) {
      retire(current, error);
      return;
    }
    const position = queue.indexOf(job);
    if (position < 0) return;
    queue.splice(position, 1);
    settle(job, error);
  }

  function receive(state, reply) {
    if (state.failure) return;
    const job = state.job;
    if (!job || reply?.type !== 'keyword-result' || reply.id !== job.id || performance.now() >= job.deadline) {
      retire(state, unavailable());
      return;
    }
    const error = businessError(reply.error);
    if (!error && !validPlan(reply.plan, job.notes.length)) {
      retire(state, unavailable());
      return;
    }
    state.job = undefined;
    settle(job, error, reply.plan);
    pump();
  }

  function spawn() {
    let worker;
    try {
      worker = new Worker(new URL('./note-keyword-executor-worker.mjs', import.meta.url), { env: {}, execArgv: [] });
    } catch {
      return undefined;
    }
    const state = { worker };
    state.exited = new Promise(resolve => {
      worker.on('message', reply => receive(state, reply));
      worker.on('messageerror', () => retire(state, unavailable()));
      worker.once('error', () => { state.failure ??= unavailable(); });
      worker.once('exit', () => {
        current = undefined;
        if (state.job) settle(state.job, state.failure ?? unavailable());
        resolve();
        pump();
      });
    });
    return state;
  }

  function pump() {
    if (closed || current?.job || current?.failure) return;
    while (queue.length) {
      const job = queue.shift();
      if (performance.now() >= job.deadline) {
        settle(job, unavailable());
        continue;
      }
      // Admission can change while the job waits. Check before sending note content to the worker.
      try { job.beforeDispatch?.(); }
      catch (error) {
        settle(job, error);
        continue;
      }
      current ??= spawn();
      if (!current) {
        settle(job, unavailable());
        continue;
      }
      current.job = job;
      current.worker.ref();
      try {
        current.worker.postMessage({ type: 'keyword-plan', id: job.id, requestId: job.requestId, notes: job.notes, ...(job.language && { language: job.language }) });
      } catch {
        retire(current, unavailable());
      }
      return;
    }
    current?.worker.unref();
  }

  function checkCapacity(account = asker()?.userId) {
    if (closed) throw unavailable();
    if (accounts.get(account) >= mostPerAccount || queue.length >= (account ? maximumWaiting : maximumUnnamed)) throw busy();
  }

  return {
    checkCapacity: () => checkCapacity(),
    async plan(notes, options, { signal, beforeDispatch, account = asker()?.userId } = {}) {
      if (signal?.aborted) throw abortReason(signal);
      checkCapacity(account);
      const deadline = performance.now() + deadlineMs;
      const requestId = identifier(requireRecord(options).requestId);
      const selected = projectNotes(notes);
      return new Promise((resolve, reject) => {
        if (account) accounts.set(account, (accounts.get(account) ?? 0) + 1);
        const job = { id: ++nextId, account, language: pageLanguage(), notes: selected, requestId, signal, beforeDispatch, resolve, reject, deadline };
        job.abort = () => cancel(job, abortReason(signal));
        job.timer = setTimeout(() => cancel(job, unavailable()), Math.max(0, Math.ceil(deadline - performance.now()))).unref();
        signal?.addEventListener('abort', job.abort, { once: true });
        queue.push(job);
        pump();
      });
    },
    close() {
      if (closing) return closing;
      closed = true;
      closing = current?.exited ?? Promise.resolve();
      for (const job of queue.splice(0)) settle(job, unavailable());
      if (current) retire(current, unavailable());
      return closing;
    },
  };
}
