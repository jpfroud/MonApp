import { randomUUID } from 'node:crypto';
import { invalid, RequestError } from './validation.mjs';
import { outlineMetadataSchema, outlineMetadataVersion } from './presentation-outline-instructions.mjs';
import { phrase } from './phrase.mjs';

const titleLimit = 160;
const nonTitleCharacters = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;

export const outlineTitleSchema = outlineMetadataSchema('board_outline_titles', titleLimit);

export function outlineTitleInput({ generation, expectedTitleVersion, text }) {
  if (!Number.isSafeInteger(generation) || (expectedTitleVersion !== null
    && (typeof expectedTitleVersion !== 'string' || !outlineMetadataVersion.test(expectedTitleVersion)))) {
    throw invalid('Version de titre ou d’étape invalide.');
  }
  if (text !== null && (typeof text !== 'string' || text.length > titleLimit || !text.isWellFormed() || nonTitleCharacters.test(text))) {
    throw invalid(phrase('Le titre accepte jusqu’à {max} caractères sur une ligne.', { max: titleLimit }));
  }
  return { generation, expectedTitleVersion, text: text?.trim() || null };
}

export function createOutlineTitles(db) {
  const all = db.prepare('SELECT object_id AS id, generation, text, version FROM board_outline_titles WHERE board_id = ?');
  const read = db.prepare('SELECT text, version FROM board_outline_titles WHERE board_id = ? AND object_id = ? AND generation = ?');
  const put = db.prepare(`INSERT INTO board_outline_titles (board_id, object_id, generation, version, text)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(board_id, object_id, generation) DO UPDATE SET version = excluded.version, text = excluded.text`);
  const discard = db.prepare('DELETE FROM board_outline_titles WHERE board_id = ? AND object_id = ? AND generation = ?');

  return {
    list(boardId, outline) {
      const byId = new Map(all.all(boardId).map(row => [row.id, row]));
      return { ...outline, titlesSupported: true, steps: outline.steps.map(step => {
        const row = byId.get(step.id);
        return row?.generation === step.generation ? { ...step, title: row.text, titleVersion: row.version } : step;
      }) };
    },
    change(boardId, { objectId, generation, text, expectedTitleVersion }) {
      const current = read.get(boardId, objectId, generation);
      if ((current?.version ?? null) !== expectedTitleVersion) {
        throw new RequestError(409, 'presentation_outline_title_changed', 'Le titre a changé. Relisez-le avant d’enregistrer.');
      }
      if ((current?.text ?? null) === text) return false;
      put.run(boardId, objectId, generation, randomUUID(), text);
      return true;
    },
    discard(boardId, objectId, generation) { discard.run(boardId, objectId, generation); },
    saved: (boardId, objectId, generation) => read.get(boardId, objectId, generation),
    keep(boardId, { id, generation }, { version, text }) { put.run(boardId, id, generation, version, text); },
  };
}
