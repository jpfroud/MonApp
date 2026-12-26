import { boardUnderRetentionHold } from './board-retention.mjs';
import { RequestError } from './validation.mjs';

const isOwner = role => role === 'owner';

/** Renommer ou supprimer une version nommée. Une version automatique reste gérée par sa durée de conservation. */
export function createVersionManagement(db, { requireBoard, requireOrganizationSso = () => {}, requireCurrentSession, transaction, recordEvent, versionReplays, forgetHighlights = () => {} }) {
  const find = db.prepare('SELECT id, name, revision, created_at, object_count FROM board_versions WHERE board_id = ? AND id = ?');
  const rename = db.prepare('UPDATE board_versions SET name = ? WHERE board_id = ? AND id = ?');
  const held = db.prepare(`SELECT ${boardUnderRetentionHold('?')} AS held`);
  // Les copies restent ; elles perdent seulement la mention de la version dont elles viennent.
  const forgetCopies = db.prepare('DELETE FROM board_version_restores WHERE version_id = ?');
  const remove = db.prepare('DELETE FROM board_versions WHERE board_id = ? AND id = ?');

  /** Exécute un changement par le propriétaire du tableau, sur une version qui existe encore. */
  function change(boardId, userId, sessionHash, versionId, principal, work) {
    return transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireBoard(boardId, userId, isOwner, principal);
      const version = find.get(boardId, versionId);
      if (!version) throw new RequestError(404, 'version_not_found', 'Version introuvable.');
      const result = work(version);
      requireOrganizationSso(board.organization_id, userId, principal);
      return result;
    });
  }

  return {
    rename(boardId, userId, sessionHash, versionId, { name, expectedName }, principal) {
      return change(boardId, userId, sessionHash, versionId, principal, version => {
        if (version.name !== expectedName) {
          throw new RequestError(409, 'version_name_changed', 'Cette version a changé de nom entre-temps. Vérifiez-la avant de la renommer.');
        }
        rename.run(name, boardId, versionId);
        recordEvent(boardId, 'board.version.renamed', userId, { subjectId: versionId });
        return { id: version.id, name, revision: version.revision, createdAt: version.created_at, objectCount: version.object_count };
      });
    },
    remove(boardId, userId, sessionHash, versionId, principal) {
      return change(boardId, userId, sessionHash, versionId, principal, () => {
        if (held.get(boardId).held) {
          throw new RequestError(409, 'board_retention_hold', 'Ce tableau est gelé par son organisation : ses versions ne peuvent pas être supprimées.');
        }
        versionReplays.revokeVersion(boardId, userId, versionId);
        forgetCopies.run(versionId);
        remove.run(boardId, versionId);
        forgetHighlights(boardId);
        recordEvent(boardId, 'board.version.deleted', userId, { subjectId: versionId });
        return { removed: true };
      });
    },
  };
}
