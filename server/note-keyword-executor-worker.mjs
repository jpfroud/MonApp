import { parentPort } from 'node:worker_threads';
import { planNoteKeywordClusters } from './note-keyword-cluster-layout.mjs';
import { RequestError } from './validation.mjs';

parentPort?.on('message', message => {
  if (message?.type !== 'keyword-plan' || !Number.isSafeInteger(message.id)) return;
  let reply;
  try {
    reply = { plan: planNoteKeywordClusters(message.notes, { requestId: message.requestId }) };
  } catch (error) {
    reply = error instanceof RequestError && (error.status === 400 || error.status === 409)
      ? { error: { status: error.status, code: error.code, message: error.message } }
      : {};
  }
  parentPort.postMessage({ type: 'keyword-result', id: message.id, ...reply });
});
