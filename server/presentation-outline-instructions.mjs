import { randomUUID } from 'node:crypto';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

const textLimit = 2000;
const previewLimit = 160;
const boardLimit = 128;
const markLimit = 200;
export const outlineMetadataVersion = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
export const outlineInstructionBodyLimit = 16_384;

export function outlineMetadataSchema(table, limit) {
  return `
  CREATE TABLE IF NOT EXISTS ${table} (
    board_id TEXT NOT NULL REFERENCES board_presentation_outlines(board_id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    version TEXT NOT NULL CHECK (length(version) = 36),
    text TEXT CHECK (text IS NULL OR length(CAST(text AS BLOB)) <= ${limit * 3}),
    PRIMARY KEY (board_id, object_id, generation),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS ${table}_discard_unpinned
  AFTER UPDATE OF steps ON board_presentation_outlines
  BEGIN
    DELETE FROM ${table} WHERE board_id = NEW.board_id
      AND (object_id, generation) NOT IN (
        SELECT json_extract(value, '$.id'), json_extract(value, '$.generation') FROM json_each(NEW.steps)
      );
  END;
  CREATE TRIGGER IF NOT EXISTS ${table}_discard_deleted_object
  AFTER UPDATE OF deleted, created_revision ON board_objects
    WHEN (OLD.deleted = 0 AND NEW.deleted = 1) OR NEW.created_revision <> OLD.created_revision
  BEGIN
    DELETE FROM ${table} WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;
`;
}

export const outlineInstructionSchema = outlineMetadataSchema('board_outline_instructions', textLimit);

export function outlineInstructionTarget(objectId, generation) {
  if (!Number.isSafeInteger(generation)) throw invalid('Version de l’étape invalide.');
  return { objectId: identifier(objectId), generation };
}

/**
 * Gras (1), italique (2) et souligné (4) d’une consigne : des passages [début, fin, somme], dans l’ordre et sans se chevaucher.
 * Les listes restent dans le texte, « • » ou « 1. » en tête de ligne : une version antérieure les lit telles quelles.
 */
function instructionMarks(marks, text) {
  let last = 0;
  if (Array.isArray(marks) && marks.length > markLimit) throw invalid(phrase('La consigne accepte jusqu’à {max} passages mis en forme.', { max: markLimit }));
  if (!Array.isArray(marks) || marks.some(mark => {
    if (!Array.isArray(mark) || mark.length !== 3 || !mark.every(Number.isSafeInteger)) return true;
    const [start, end, style] = mark;
    if (start < last || end <= start || end > (text?.length ?? 0) || style < 1 || style > 7) return true;
    last = end;
    return false;
  })) throw invalid('Mise en forme de la consigne invalide.');
  return marks;
}

/** Rangée dans l’étape du plan, avec la version de la consigne qu’elle habille : écrite sans elle, une consigne la perd. */
export const storedInstructionMarks = (version, marks) => marks.length ? `${version}:${marks.map(mark => mark.join('-')).join(',')}` : undefined;
export function readInstructionMarks(stored, version) {
  return version && stored?.startsWith(`${version}:`) ? stored.slice(version.length + 1).split(',').map(mark => mark.split('-').map(Number)) : [];
}

export function outlineInstructionInput(value) {
  const { objectId, generation, text, marks, expectedVersion, expectedOutlineVersion, observedRevision, draftScope } = requireRecord(value);
  const marked = Object.hasOwn(value, 'marks');
  if (Object.keys(value).length !== (marked ? 8 : 7) || typeof expectedOutlineVersion !== 'string' || !/^[0-9a-f]{64}$/u.test(expectedOutlineVersion)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || (expectedVersion !== null && (typeof expectedVersion !== 'string' || !outlineMetadataVersion.test(expectedVersion)))) {
    throw invalid('Modification de consigne invalide.');
  }
  if (text !== null && (typeof text !== 'string' || text.length > textLimit || !text.isWellFormed() || controls.test(text))) {
    throw invalid(phrase('La consigne accepte jusqu’à {max} caractères de texte.', { max: textLimit }));
  }
  const written = text?.replace(/\r\n?/gu, '\n').trim() || null;
  // Les passages comptent les caractères du texte enregistré : il doit arriver tel quel. Vide, il efface la consigne.
  if (marked && (text || null) !== written) throw invalid('Modification de consigne invalide.');
  return { ...outlineInstructionTarget(objectId, generation), text: written, ...(marked && { marks: instructionMarks(marks, written) }),
    expectedVersion, expectedOutlineVersion, observedRevision, draftScope: identifier(draftScope) };
}

export function createOutlineInstructions(db) {
  const get = db.prepare(`SELECT text, version FROM board_outline_instructions
    WHERE board_id = ? AND object_id = ? AND generation = ?`);
  const previews = db.prepare(`SELECT object_id AS id, generation, substr(text, 1, ${previewLimit}) AS preview
    FROM board_outline_instructions WHERE board_id = ? AND text IS NOT NULL`);
  const count = db.prepare('SELECT count(*) AS total FROM board_outline_instructions WHERE board_id = ? AND text IS NOT NULL');
  const put = db.prepare(`INSERT INTO board_outline_instructions (board_id, object_id, generation, version, text)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(board_id, object_id, generation) DO UPDATE SET version = excluded.version, text = excluded.text`);
  const discard = db.prepare('DELETE FROM board_outline_instructions WHERE board_id = ? AND object_id = ? AND generation = ?');

  function read(boardId, objectId, generation) {
    return get.get(boardId, objectId, generation) ?? { text: null, version: null };
  }

  return {
    read,
    discard(boardId, objectId, generation) { discard.run(boardId, objectId, generation); },
    saved: (boardId, objectId, generation) => get.get(boardId, objectId, generation),
    keep(boardId, { id, generation }, { version, text }) { put.run(boardId, id, generation, version, text); },
    list(boardId, outline) {
      const byId = new Map(previews.all(boardId).map(row => [row.id, row]));
      return { ...outline, instructionsSupported: true, steps: outline.steps.map(step => {
        const row = byId.get(step.id);
        return row?.generation === step.generation ? { ...step, instructionPreview: row.preview } : step;
      }) };
    },
    /** `restyled` : la mise en forme change, même si le texte reste le même. */
    change(boardId, { objectId, generation, text, expectedVersion }, restyled = false) {
      const current = read(boardId, objectId, generation);
      if (current.version !== expectedVersion) {
        throw new RequestError(409, 'presentation_outline_instruction_changed', 'La consigne a changé. Relisez-la avant d’enregistrer.');
      }
      if (current.text === text && !restyled) return { instruction: current, changed: false };
      if (text !== null && current.text === null && count.get(boardId).total >= boardLimit) {
        throw new RequestError(409, 'presentation_outline_instruction_limit', phrase('Le plan accepte jusqu’à {max} consignes.', { max: boardLimit }));
      }
      const version = randomUUID();
      put.run(boardId, objectId, generation, version, text);
      return { instruction: { text, version }, changed: true };
    },
  };
}
