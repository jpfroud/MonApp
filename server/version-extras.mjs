/**
 * Ce qu’une version enregistrée, manuelle ou automatique, garde en plus de ses objets : fond du tableau, fonds des textes et jalons.
 *
 * Comme le surlignage (`board-text-highlights.mjs`), le tout tient dans une ligne de `board_objects` que les lectures d’objets ignorent
 * (`deleted = 1`) et qu’aucune requête ne peut viser : un identifiant ne commence jamais par « : ». Le schéma ne change pas ; un service
 * d’avant lit la version comme il le faisait, sans ces réglages, et le suivant les retrouve.
 */
import { defaultBoardBackground, isBoardBackground } from './board-appearance.mjs';
import { isTextBackgroundColor } from './text-background.mjs';

const versionRow = ':version-extras:';
const format = 1;

/** Lecteur pour une capture : texte JSON à garder, `null` sans rien de particulier. `check` reçoit les octets et arrête un dépassement. */
export function createVersionExtrasReader(db) {
  const surface = db.prepare('SELECT background FROM board_appearance WHERE board_id = ?');
  const timeline = db.prepare('SELECT milestones FROM board_timeline_milestones WHERE board_id = ?');
  const painted = db.prepare(`SELECT t.object_id, t.color FROM board_text_backgrounds t
    JOIN board_objects o ON o.board_id = t.board_id AND o.id = t.object_id AND o.created_revision = t.generation
    WHERE t.board_id = ? AND o.deleted = 0 AND json_extract(o.payload, '$.type') = 'text' AND NOT EXISTS (
      SELECT 1 FROM board_operations h WHERE h.board_id = t.board_id AND h.revision > t.applied_revision
      AND json_type(h.payload, '$.objectTypeConversion') = 'object' AND json_extract(h.payload, '$.objectId') = t.object_id
    ) ORDER BY t.object_id`);
  // Une version nommée garde déjà ses jalons dans leur table.
  return (boardId, check = () => {}, { withMilestones = false } = {}) => {
    const background = surface.get(boardId)?.background ?? defaultBoardBackground;
    const milestones = withMilestones ? JSON.parse(timeline.get(boardId)?.milestones ?? '[]') : [];
    const textBackgrounds = painted.all(boardId).map(({ object_id: objectId, color }) => ({ objectId, color }));
    const kept = { ...(background !== defaultBoardBackground && { background }), ...(milestones.length && { milestones }),
      ...(textBackgrounds.length && { textBackgrounds }) };
    if (!Object.keys(kept).length) return null;
    const encoded = JSON.stringify({ format, ...kept });
    check(Buffer.byteLength(encoded));
    return encoded;
  };
}

export function createVersionExtras(db) {
  const save = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)');
  const find = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  // Préparée à la première version : ses deux tables peuvent être créées après cette fabrique.
  let forgetStatement;
  const forget = boardId => (forgetStatement ??= db.prepare(`DELETE FROM board_objects WHERE board_id = :boardId AND id >= '${versionRow}' AND id < ':version-extras;'
    AND NOT EXISTS (SELECT 1 FROM board_versions v WHERE v.id = substr(board_objects.id, ${versionRow.length + 1}))
    AND NOT EXISTS (SELECT 1 FROM board_auto_versions v WHERE v.id = substr(board_objects.id, ${versionRow.length + 1}))`)).run({ boardId });
  return {
    write(boardId, versionId, kept) {
      forget(boardId);
      if (kept) save.run(boardId, versionRow + versionId, kept);
    },
    /** Un format venu d’un service plus récent est ignoré, jamais deviné. */
    read(boardId, versionId, objects) {
      const row = find.get(boardId, versionRow + versionId);
      const kept = row && JSON.parse(row.payload);
      if (kept?.format !== format) return { textBackgrounds: [] };
      const texts = new Set(objects.flatMap(({ id, type }) => type === 'text' ? [id] : []));
      return {
        ...(isBoardBackground(kept.background) && { background: kept.background }),
        ...(Array.isArray(kept.milestones) && { milestones: kept.milestones }),
        textBackgrounds: (kept.textBackgrounds ?? []).filter(({ objectId, color }) => texts.has(objectId) && isTextBackgroundColor(color)),
      };
    },
    forget,
  };
}

/** Place que ces réglages prennent dans une version. */
export const versionExtrasBytes = version => `coalesce((SELECT octet_length(h.payload) FROM board_objects h
  WHERE h.board_id = ${version}.board_id AND h.id = '${versionRow}' || ${version}.id), 0)`;
