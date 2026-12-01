import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { createOrganizationDiscovery } from './organization-discovery.mjs';
import { invalid, RequestError } from './validation.mjs';

const scanWorker = 'organization-discovery-scan';
const maximumWorkers = 3;
const maximumScanMilliseconds = 5_000;
let activeWorkers = 0;

function unavailable() {
  return new RequestError(503, 'discovery_unavailable', 'L’analyse est momentanément indisponible. Réessayez.');
}

function runScan({ databasePath, boardId, organizationId }) {
  let response;
  try {
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 2000');
      response = createOrganizationDiscovery(db).scanSnapshot(boardId, organizationId);
    } finally {
      db.close();
    }
  } catch (error) {
    response = { code: error instanceof RequestError ? error.code : null };
  }
  parentPort.postMessage(response);
  parentPort.close();
}

if (parentPort && workerData?.operation === scanWorker) runScan(workerData);

export function createOrganizationDiscoveryExecutor(databasePath) {
  if (typeof databasePath !== 'string' || !databasePath || databasePath === ':memory:') {
    throw new TypeError('L’analyse parallèle exige une base SQLite persistante.');
  }
  const absolutePath = resolve(databasePath);
  const workers = new Set();
  let closing;
  async function scanSnapshot(boardId, organizationId, signal) {
    signal?.throwIfAborted();
    if (closing) throw unavailable();
    if (activeWorkers >= maximumWorkers) {
      throw new RequestError(429, 'discovery_rate_limited', 'Patientez un instant avant de relancer l’analyse.');
    }
    let worker;
    try {
      worker = new Worker(new URL(import.meta.url), {
        workerData: { operation: scanWorker, databasePath: absolutePath, boardId, organizationId },
      });
    } catch {
      throw unavailable();
    }
    workers.add(worker);
    activeWorkers++;
    return new Promise((resolveScan, rejectScan) => {
      let reply;
      let failed = false;
      let cancelled = false;
      let cancellation;
      function terminate(reason) {
        if (cancelled) return;
        cancelled = true;
        cancellation = reason;
        void worker.terminate().catch(() => {});
      }
      const disconnect = () => terminate(signal.reason);
      const deadline = setTimeout(() => terminate(unavailable()), maximumScanMilliseconds).unref();
      signal?.addEventListener('abort', disconnect, { once: true });
      worker.once('message', message => { reply = message; });
      worker.once('error', () => { failed = true; });
      worker.once('exit', code => {
        clearTimeout(deadline);
        signal?.removeEventListener('abort', disconnect);
        workers.delete(worker);
        activeWorkers--;
        if (cancelled) return rejectScan(cancellation);
        if (closing || failed || code !== 0 || !reply) return rejectScan(unavailable());
        if (reply.code === 'invalid_request') return rejectScan(invalid('Identifiant invalide.'));
        if (reply.code === 'board_not_found') return rejectScan(new RequestError(404, reply.code, 'Tableau introuvable.'));
        const { version, matchedRules, matchedObjects, suggestion } = reply.result ?? {};
        const { boardRevision, catalogVersion, classificationVersion, textGeneration, indexVersion } = reply.snapshot ?? {};
        if (![version, matchedRules, matchedObjects, boardRevision, catalogVersion, classificationVersion, textGeneration, indexVersion]
          .every(value => Number.isSafeInteger(value) && value >= 0)) return rejectScan(unavailable());
        const result = { version, matchedRules, matchedObjects };
        if (suggestion) {
          const { id, name, color, rank, currentRank } = suggestion;
          if (![id, name, color].every(value => typeof value === 'string' && value.length > 0) ||
            ![rank, currentRank].every(value => Number.isSafeInteger(value) && value >= 0) || rank < 1 || catalogVersion < 1 ||
            suggestion.boardRevision !== boardRevision || suggestion.catalogVersion !== catalogVersion) return rejectScan(unavailable());
          result.suggestion = { id, name, color, rank, currentRank, catalogVersion, boardRevision };
        }
        resolveScan({ result, snapshot: { boardRevision, catalogVersion, classificationVersion, textGeneration, indexVersion } });
      });
    });
  }
  return {
    async scan(boardId, organizationId, signal) {
      return (await scanSnapshot(boardId, organizationId, signal)).result;
    },
    scanSnapshot,
    close() {
      closing ??= Promise.allSettled([...workers].map(worker => worker.terminate())).then(() => undefined);
      return closing;
    },
  };
}
