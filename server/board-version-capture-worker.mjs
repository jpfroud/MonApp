import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { createAutomaticBoardVersionReader, createBoardVersionReader } from './board-version-capture.mjs';
import { RequestError } from './validation.mjs';

function capture(databasePath, { boardId, anchor, byteBudget, mode }) {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 500; BEGIN DEFERRED');
    const read = mode === 'automatic' ? createAutomaticBoardVersionReader(db) : createBoardVersionReader(db);
    const result = read(boardId, anchor, byteBudget);
    db.exec('COMMIT');
    return result;
  } finally {
    try {
      if (db.isTransaction) db.exec('ROLLBACK');
    } finally { db.close(); }
  }
}

if (parentPort) {
  parentPort.on('message', message => {
    if (message?.type !== 'capture' || !Number.isSafeInteger(message.id)) return;
    let reply;
    try {
      reply = { result: capture(workerData.databasePath, message) };
    } catch (error) {
      reply = { code: error instanceof RequestError ? error.code : null };
    }
    parentPort.postMessage({ type: 'capture-result', id: message.id, ...reply });
  });
  parentPort.postMessage({ type: 'ready' });
}
