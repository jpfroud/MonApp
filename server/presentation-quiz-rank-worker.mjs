import { parentPort, workerData } from 'node:worker_threads';
import { beginTransaction, openDatabase, rollbackTransaction } from './database.mjs';
import { quizMissingSpeedPointsSql, quizPublicationBatch, quizRankedRowsSql, quizScoreUnavailable }
  from './presentation-quiz-publication-store.mjs';

if (parentPort) {
  let database;
  let reader;

  function closeReader() {
    const activeReader = reader;
    const activeDatabase = database;
    reader = database = undefined;
    try { activeReader?.return?.(); }
    finally {
      if (activeDatabase) rollbackTransaction(activeDatabase);
      activeDatabase?.close();
    }
  }

  function start() {
    const { databasePath, boardId, id, attempt } = workerData;
    database = openDatabase(databasePath, { readOnly: true });
    database.exec('PRAGMA busy_timeout = 500');
    beginTransaction(database, 'DEFERRED');
    const pinned = database.prepare(`SELECT 1 FROM board_presentation_quiz_publications work
      JOIN board_presentation_quizzes run ON run.board_id = work.board_id AND run.id = work.run_id
      WHERE work.board_id = ? AND work.run_id = ? AND work.attempt = ? AND work.inputs_changed = 0 AND run.status = 'draft'`);
    if (!pinned.get(boardId, id, attempt)) throw new Error('Quiz publication changed');
    if (database.prepare(quizMissingSpeedPointsSql).get(boardId, id)) throw quizScoreUnavailable();
    reader = database.prepare(quizRankedRowsSql).iterate(boardId, id);
  }

  parentPort.on('message', message => {
    if (message !== 'next') return;
    try {
      if (!reader) start();
      const rows = [];
      while (rows.length < quizPublicationBatch) {
        const row = reader.next();
        if (row.done) {
          closeReader();
          parentPort.postMessage({ type: 'scores', rows, done: true });
          parentPort.close();
          return;
        }
        rows.push(row.value);
      }
      parentPort.postMessage({ type: 'scores', rows, done: false });
    } catch (error) {
      try { closeReader(); }
      finally {
        parentPort.postMessage({ type: error?.code === 'presentation_quiz_score_unavailable' ? 'missing_speed_points' : 'failed' });
        parentPort.close();
      }
    }
  });
}
