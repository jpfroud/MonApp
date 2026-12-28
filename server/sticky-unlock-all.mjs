import { createHash } from 'node:crypto';
import { centeredOnCanvas } from './canvas-area.mjs';
import { heldObjectSql } from './object-holds.mjs';
import { stickyLockBatchLimit } from './sticky-lock-batch.mjs';
import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

export const stickyUnlockAllSchema = `
  CREATE TABLE IF NOT EXISTS board_sticky_unlock_requests (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, scope TEXT NOT NULL, digest TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('apply', 'undo', 'redo')),
    first_revision INTEGER NOT NULL, targets TEXT NOT NULL CHECK (length(CAST(targets AS BLOB)) <= 16384
      AND json_valid(targets) AND json_type(targets) = 'array' AND json_array_length(targets) BETWEEN 1 AND ${stickyLockBatchLimit}),
    PRIMARY KEY (board_id, actor_id, request_id)
  ) STRICT, WITHOUT ROWID;
`;

export function stickyUnlockAllInput(value) {
  const { action, requestId, draftScope, expectedVersion, previousId } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !['apply', 'undo', 'redo'].includes(action)) throw invalid('La commande de déverrouillage est invalide.');
  const operation = { action, requestId: identifier(requestId), draftScope: identifier(draftScope) };
  if (action === 'apply' && typeof expectedVersion === 'string' && /^[0-9a-f]{64}$/u.test(expectedVersion)) {
    return { ...operation, expectedVersion };
  }
  if (action !== 'apply' && requestId !== previousId) return { ...operation, previousId: identifier(previousId) };
  throw invalid('La confirmation du déverrouillage est invalide.');
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function visibleNote(note, bounds) {
  return note.type === 'sticky' && note.opacity !== 0 && !Object.hasOwn(note, 'mindMapParentId')
    && centeredOnCanvas(bounds, note);
}

const changed = () => new RequestError(409, 'sticky_unlock_all_changed', 'Les verrous ou le périmètre ont changé. Relisez les post-it concernés.');

export function createStickyUnlockAll(db, { canvasBounds, linkedCopies }) {
  const locked = db.prepare(`SELECT /* board ?0 */ o.id, o.payload, o.created_revision AS generation,
    l.object_id IS NOT NULL OR ${heldObjectSql('o')} AS protected
    FROM board_objects o LEFT JOIN board_facilitator_locks l ON l.board_id = o.board_id AND l.object_id = o.id
    WHERE o.board_id = ? AND o.deleted = 0 AND json_extract(o.payload, '$.type') = 'sticky'
      AND json_type(o.payload, '$.locked') = 'true' ORDER BY o.id`);
  const members = db.prepare(`SELECT /* board ?0 */ o.id, o.payload, o.created_revision AS generation,
    l.object_id IS NOT NULL OR ${heldObjectSql('o')} AS protected
    FROM board_objects o LEFT JOIN board_facilitator_locks l ON l.board_id = o.board_id AND l.object_id = o.id
    WHERE o.board_id = ? AND o.deleted = 0 AND json_extract(o.payload, '$.groupId') IN (SELECT value FROM json_each(?))`);
  const object = db.prepare(`SELECT /* board ?0 */ o.id, o.payload, o.created_revision AS generation,
    l.object_id IS NOT NULL OR ${heldObjectSql('o')} AS protected
    FROM board_objects o LEFT JOIN board_facilitator_locks l ON l.board_id = o.board_id AND l.object_id = o.id
    WHERE o.board_id = ? AND o.id = ? AND o.deleted = 0`);
  const latestLocks = db.prepare(`SELECT json_extract(payload, '$.objectId') AS id, MAX(revision) AS revision FROM board_operations
    WHERE board_id = ? AND json_extract(payload, '$.objectId') IN (SELECT value FROM json_each(?))
      AND (json_type(payload, '$.patch.locked') IS NOT NULL OR json_type(payload, '$.patch.type') IS NOT NULL)
    GROUP BY json_extract(payload, '$.objectId')`);
  const read = db.prepare(`SELECT scope, digest, action, first_revision AS firstRevision, targets FROM board_sticky_unlock_requests
    WHERE board_id = ? AND actor_id = ? AND request_id = ?`);
  const write = db.prepare(`INSERT INTO board_sticky_unlock_requests(board_id, actor_id, request_id, scope, digest, action, first_revision, targets)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

  const lockRevisions = (boardId, ids) => new Map(latestLocks.all(boardId, JSON.stringify(ids)).map(({ id, revision }) => [id, revision]));

  /** Ce que ce geste peut déverrouiller parmi `notes`. Les groupes et les copies liées se lisent en une demande chacun, quel que soit leur nombre. */
  function selection(boardId, bounds, notes) {
    const linked = linkedCopies(boardId);
    const eligible = (row, note) => !row.protected && visibleNote(note, bounds) && linked.get(row.id) !== row.generation;
    const groups = [...new Set(notes.flatMap(({ groupId }) => groupId ? [groupId] : []))];
    const refused = new Set();
    if (groups.length) for (const member of members.all(boardId, JSON.stringify(groups))) {
      const note = JSON.parse(member.payload);
      if (!eligible(member, note)) refused.add(note.groupId);
    }
    return (row, note) => eligible(row, note) && !refused.has(note.groupId);
  }

  function plan(boardId, userId, scope) {
    const { bounds, version: boundsVersion } = canvasBounds(boardId);
    const notes = locked.all(boardId).map(row => ({ row, note: JSON.parse(row.payload) })).filter(({ note }) => visibleNote(note, bounds));
    const eligible = selection(boardId, bounds, notes.map(({ note }) => note));
    const targets = [];
    let protectedCount = 0;
    let skippedCount = 0;
    for (const { row, note } of notes) {
      if (row.protected) protectedCount++;
      else if (!eligible(row, note)) skippedCount++;
      else targets.push({ id: row.id, generation: row.generation, groupId: note.groupId ?? null });
    }
    const count = targets.length;
    let version = null;
    if (count > 0 && count <= stickyLockBatchLimit) {
      const revisions = lockRevisions(boardId, targets.map(({ id }) => id));
      version = hash([boardId, userId, scope, boundsVersion, protectedCount, skippedCount, targets, targets.map(({ id }) => revisions.get(id) ?? null)]);
    }
    return { preview: { count, protectedCount, skippedCount, limit: stickyLockBatchLimit, version }, targets };
  }

  return {
    preview(boardId, userId, scope) { return plan(boardId, userId, scope).preview; },
    prepare(boardId, userId, input, boardRevision) {
      const { requestId, draftScope, action } = input;
      const digest = hash(input);
      const recorded = read.get(boardId, userId, requestId);
      if (recorded) {
        if (recorded.scope !== draftScope || recorded.digest !== digest) {
          throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
        }
        const { firstRevision } = recorded;
        const count = JSON.parse(recorded.targets).length;
        return { receipt: { requestId, firstRevision, lastRevision: firstRevision + count - 1, count } };
      }
      let targets;
      if (action === 'apply') {
        const current = plan(boardId, userId, draftScope);
        if (current.preview.version !== input.expectedVersion) throw changed();
        targets = current.targets;
      } else {
        const previous = read.get(boardId, userId, input.previousId);
        if (!previous || previous.scope !== draftScope || (action === 'undo' ? previous.action === 'undo' : previous.action !== 'undo')) throw changed();
        targets = JSON.parse(previous.targets);
        const current = targets.map(target => {
          const row = object.get(boardId, target.id);
          if (!row || row.generation !== target.generation) throw changed();
          return { row, note: JSON.parse(row.payload) };
        });
        const eligible = selection(boardId, canvasBounds(boardId).bounds, current.map(({ note }) => note));
        const revisions = lockRevisions(boardId, targets.map(({ id }) => id));
        for (const [index, target] of targets.entries()) {
          const { row, note } = current[index];
          if (!eligible(row, note) || (note.groupId ?? null) !== target.groupId || Boolean(note.locked) !== (action === 'redo')
            || revisions.get(target.id) !== previous.firstRevision + index) throw changed();
        }
      }
      const count = targets.length;
      const firstRevision = boardRevision + 1;
      return { digest, targets, receipt: { requestId, firstRevision, lastRevision: firstRevision + count - 1, count } };
    },
    record(boardId, userId, input, { digest, targets, receipt }) {
      write.run(boardId, userId, input.requestId, input.draftScope, digest, input.action, receipt.firstRevision, JSON.stringify(targets));
    },
  };
}
