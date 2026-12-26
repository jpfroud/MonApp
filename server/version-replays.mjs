import { randomUUID } from 'node:crypto';
import { detachVideoAttachment, RequestError, stripCardAssignee } from './validation.mjs';

const maxFrames = 10_000;
const maxCachedReplays = 2;
const isOwner = role => role === 'owner';

export const versionReplaySchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS board_versions_by_board_and_id ON board_versions(board_id, id);
  CREATE TABLE IF NOT EXISTS board_version_replays (
    ordinal INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    board_id TEXT NOT NULL,
    version_id TEXT NOT NULL REFERENCES board_version_presentations(version_id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    frame_count INTEGER NOT NULL CHECK (frame_count BETWEEN 1 AND ${maxFrames}),
    UNIQUE (board_id, version_id),
    FOREIGN KEY (board_id, version_id) REFERENCES board_versions(board_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_version_replays_by_board ON board_version_replays(board_id, ordinal DESC);
  CREATE TRIGGER IF NOT EXISTS board_version_replays_archive AFTER UPDATE OF archived ON boards
  WHEN OLD.archived = 0 AND NEW.archived <> 0
  BEGIN
    DELETE FROM board_version_replays WHERE board_id = NEW.id;
  END;
`;

const unavailable = () => new RequestError(404, 'version_replay_unavailable', 'Cette relecture est indisponible.');

function summary(row) {
  return { id: row.id, versionId: row.version_id, name: row.name, createdAt: row.created_at, frameCount: row.frame_count };
}

export function createVersionReplays(db, { transaction, requireBoard, requireOrganizationSso = () => {}, recordEvent }) {
  const metadata = `SELECT r.id, r.version_id, v.name, r.created_at, r.frame_count
    FROM board_version_replays r JOIN board_versions v ON v.board_id = r.board_id AND v.id = r.version_id`;
  const forBoard = db.prepare(`${metadata} WHERE r.board_id = ? ORDER BY r.ordinal DESC`);
  const byVersion = db.prepare(`${metadata} WHERE r.board_id = ? AND r.version_id = ?`);
  const byId = db.prepare(`${metadata} WHERE r.board_id = ? AND r.id = ?`);
  const publishable = db.prepare(`SELECT v.name, json_array_length(p.presentation, '$.frameIds') AS frame_count
    FROM board_versions v JOIN board_version_presentations p ON p.version_id = v.id WHERE v.board_id = ? AND v.id = ?`);
  const content = db.prepare(`SELECT v.revision, v.created_at, v.object_count, v.snapshot, p.presentation
    FROM board_versions v JOIN board_version_presentations p ON p.version_id = v.id WHERE v.board_id = ? AND v.id = ?`);
  const insert = db.prepare('INSERT INTO board_version_replays (id, board_id, version_id, created_at, frame_count) VALUES (?, ?, ?, ?, ?)');
  const remove = db.prepare('DELETE FROM board_version_replays WHERE board_id = ? AND id = ?');
  const removeBoard = db.prepare('DELETE FROM board_version_replays WHERE board_id = ?');
  const snapshots = new Map();

  function packedReplay(boardId, replay) {
    const cached = snapshots.get(replay.id);
    // Une version renommée, même par un autre réplica, se relit sous son nouveau nom.
    if (cached?.name === replay.name) {
      snapshots.delete(replay.id);
      snapshots.set(replay.id, cached);
      return cached.bytes;
    }
    const row = content.get(boardId, replay.versionId);
    if (!row) throw unavailable();
    const version = { id: replay.versionId, name: replay.name, revision: row.revision, createdAt: row.created_at, objectCount: row.object_count };
    const bytes = Buffer.from(JSON.stringify({
      replay, version, objects: JSON.parse(row.snapshot).map(object => detachVideoAttachment(stripCardAssignee(object))), presentation: JSON.parse(row.presentation),
    }));
    snapshots.set(replay.id, { boardId, name: replay.name, bytes });
    if (snapshots.size > maxCachedReplays) snapshots.delete(snapshots.keys().next().value);
    return bytes;
  }

  function revoke(boardId, ownerId, replayId) {
    const removed = remove.run(boardId, replayId).changes > 0;
    if (removed) {
      recordEvent(boardId, 'board.replay.revoked', ownerId);
      snapshots.delete(replayId);
    }
    return removed;
  }

  return {
    list(boardId, userId, principal) {
      return transaction(() => {
        requireBoard(boardId, userId, undefined, principal);
        return { replays: forBoard.all(boardId).map(summary) };
      }, 'DEFERRED');
    },
    publish(boardId, ownerId, versionId, principal) {
      return transaction(() => {
        requireBoard(boardId, ownerId, isOwner, principal);
        const previous = byVersion.get(boardId, versionId);
        if (previous) return { replay: summary(previous), created: false };
        const target = publishable.get(boardId, versionId);
        if (!target || !Number.isSafeInteger(target.frame_count) || target.frame_count < 1 || target.frame_count > maxFrames) throw unavailable();
        const id = randomUUID();
        const createdAt = new Date().toISOString();
        insert.run(id, boardId, versionId, createdAt, target.frame_count);
        recordEvent(boardId, 'board.replay.published', ownerId);
        return { replay: { id, versionId, name: target.name, createdAt, frameCount: target.frame_count }, created: true };
      });
    },
    revoke(boardId, ownerId, replayId, principal) {
      return transaction(() => {
        requireBoard(boardId, ownerId, isOwner, principal);
        return { removed: revoke(boardId, ownerId, replayId) };
      });
    },
    /** Retire la relecture partagée d’une version, dans la transaction qui supprime cette version. */
    revokeVersion(boardId, ownerId, versionId) {
      const replay = byVersion.get(boardId, versionId);
      return replay ? revoke(boardId, ownerId, replay.id) : false;
    },
    read(boardId, userId, replayId, { metadataOnly = false } = {}, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, undefined, principal);
        const row = byId.get(boardId, replayId);
        if (!row) throw unavailable();
        const replay = summary(row);
        const result = metadataOnly ? { replay } : packedReplay(boardId, replay);
        requireOrganizationSso(board.organization_id, userId, principal);
        return result;
      }, 'DEFERRED');
    },
    revokeBoard(boardId) {
      const { changes } = removeBoard.run(boardId);
      for (const [id, cached] of snapshots) {
        if (cached.boardId === boardId) snapshots.delete(id);
      }
      return changes;
    },
  };
}
