import { highlightRow } from './board-text-highlights.mjs';
import { isPlainObject, withoutArea } from './large-scene.mjs';
import { holdRow } from './object-holds.mjs';

/**
 * Les objets sans contrôle particulier d’une pose de contenu, écrits et retirés par ensembles : un à la fois, 180 objets retenaient les
 * écritures des autres deux fois plus longtemps. Tout le reste garde le chemin d’un seul objet, writeOperation, avec tous ses contrôles.
 */
/** Un trait de groupe peut porter l’étape de son croquis, qu’un autre trait reprend alors. */
export const leavesPlainly = object => isPlainObject(withoutArea(object)) && !(object.type === 'pen' && object.groupId);

export function createScenePlacementSets(db, { requireAllMutable, watchPlanner, leaveThreads, threadsAwaiting }) {
  const insertObjects = db.prepare(`INSERT /* board ?0 */ INTO board_objects (board_id, id, payload, created_revision)
    SELECT ?, entry.value, body.value, rank.value FROM json_each(?) rank
    JOIN json_each(?) entry ON entry.key = rank.key JOIN json_each(?) body ON body.key = rank.key`);
  // Les listes se joignent d’abord entre elles : jointes à la table, elles se reliraient en entier pour chaque objet.
  const restoreObjects = db.prepare(`WITH back AS MATERIALIZED (SELECT entry.value AS id, body.value AS payload, rank.value AS revision
      FROM json_each(?) entry JOIN json_each(?) body ON body.key = entry.key JOIN json_each(?) rank ON rank.key = entry.key)
    UPDATE /* board ?3 */ board_objects SET payload = back.payload, created_revision = back.revision, deleted = 0
    FROM back WHERE board_objects.board_id = ? AND board_objects.id = back.id AND board_objects.deleted = 1`);
  // Tout ce que l’écriture d’un seul objet rend, reprend ou efface à son retour ; `marked` : ses lignes « :hold: » et « :highlight: ».
  const awaited = db.prepare(`SELECT /* board :boardId */ object_id AS id FROM board_object_preimages WHERE board_id = :boardId AND object_id IN (SELECT value FROM json_each(:ids))
    UNION SELECT object_id FROM board_rich_text WHERE board_id = :boardId AND object_id IN (SELECT value FROM json_each(:ids))
    UNION SELECT source_id FROM library_search_documents WHERE board_id = :boardId AND kind = 'object' AND source_id IN (SELECT value FROM json_each(:ids))
    UNION SELECT substr(id, instr(substr(id, 2), ':') + 2) FROM board_objects WHERE board_id = :boardId AND id IN (SELECT value FROM json_each(:marked))
    UNION SELECT o.id FROM board_objects o JOIN private_workshop_anonymous_operations a ON a.board_id = o.board_id AND a.revision = o.created_revision
      WHERE o.board_id = :boardId AND o.id IN (SELECT value FROM json_each(:ids))
    UNION SELECT json_extract(step.value, '$.id') FROM board_presentation_outlines plan JOIN json_each(plan.steps) step WHERE plan.board_id = :boardId`);
  const deleteObjects = db.prepare(`UPDATE /* board ?0 */ board_objects SET payload = '{}', deleted = 1
    WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`);
  const journal = db.prepare(`INSERT /* board ?0 */ INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at)
    SELECT ?, rank.value, ?, entry.value, body.value, ? FROM json_each(?) rank
    JOIN json_each(?) entry ON entry.key = rank.key JOIN json_each(?) body ON body.key = rank.key`);
  const insertFormats = db.prepare(`INSERT /* board ?0 */ INTO board_rich_text (board_id, object_id, created_revision, format)
    SELECT ?, entry.value, rank.value, body.value FROM json_each(?) entry
    JOIN json_each(?) rank ON rank.key = entry.key JOIN json_each(?) body ON body.key = entry.key`);
  const formerRows = db.prepare(`SELECT /* board ?0 */ id, deleted, created_revision FROM board_objects
    WHERE board_id = ? AND id IN (SELECT value FROM json_each(?))`);
  const commented = db.prepare(`SELECT /* board ?0 */ DISTINCT object_id AS id FROM comments
    WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))`);
  const clearBackgrounds = db.prepare(`DELETE /* board ?0 */ FROM board_text_backgrounds
    WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?))`);

  return {
    /** Ce que le tableau garde sous ces identifiants, présent ou supprimé, sans le contenu. */
    former: (boardId, ids) => new Map(formerRows.all(boardId, JSON.stringify(ids)).map(row => [row.id, row])),
    /** Objets qui portent un fil, même effacé : leur départ lui donne une autre place. */
    commented: (boardId, ids) => new Set(commented.all(boardId, JSON.stringify(ids)).map(({ id }) => id)),
    /** Parmi des objets supprimés, ceux que quelque chose attend : leur retour s’écrit un par un. */
    awaited(boardId, ids) {
      const marked = [holdRow, highlightRow].flatMap(prefix => ids.map(id => prefix + id));
      const found = new Set(awaited.all({ boardId, ids: JSON.stringify(ids), marked: JSON.stringify(marked) }).map(({ id }) => id));
      return new Set([...found, ...threadsAwaiting(boardId, ids)]);
    },
    clearBackgrounds(boardId, ids) { if (ids.length) clearBackgrounds.run(boardId, JSON.stringify(ids)); },
    /**
     * Retient des écritures sans contrôle particulier jusqu’à `flush`, à appeler avant toute écriture ordinaire et à la fin : chacune trouve
     * alors le tableau comme si tout s’était écrit dans l’ordre. `ids` : tous les objets qui passeront par `add`.
     */
    begin({ boardId, userId, time, ids, newTexts, leftTexts }) {
      if (ids.length) requireAllMutable(boardId, ids);
      let waiting = [];
      return {
        /** `object` : celui qui naît, ou celui qui part, tel qu’il est encore. `returning` : il remplace la ligne supprimée du même identifiant ;
         * `format` : sa mise en forme, sans surlignage ; `after` : ce qui s’écrit une fois l’objet là. */
        add(op, payload, revision, object, { returning = false, format, after } = {}) {
          if (waiting.length && waiting[0].returning !== returning) this.flush();
          waiting.push({ op, payload, revision, object, returning, format, after });
        },
        flush() {
          if (!waiting.length) return;
          const batch = waiting;
          waiting = [];
          const list = read => JSON.stringify(batch.map(read));
          const [ranks, entries] = [list(({ revision }) => revision), list(({ object }) => object.id)];
          const born = batch[0].op.kind === 'create';
          const bodies = born && list(({ object }) => JSON.stringify(object));
          const written = batch[0].returning ? restoreObjects.run(entries, bodies, ranks, boardId) : born ? insertObjects.run(boardId, ranks, entries, bodies)
            : deleteObjects.run(boardId, entries);
          journal.run(boardId, userId, time, ranks, list(({ op }) => op.id), list(({ payload }) => payload));
          const formatted = batch.filter(({ format }) => format);
          if (formatted.length) insertFormats.run(boardId, ...[({ object }) => object.id, ({ revision }) => revision, ({ format }) => JSON.stringify(format)].map(read => JSON.stringify(formatted.map(read))));
          for (const { object, revision, after } of batch) {
            after?.(revision);
            watchPlanner(boardId, object.id, ...born ? [undefined, object] : [object, undefined]);
            if (!born) { leaveThreads(boardId, object); leftTexts.push(object.id); }
            else if (object.text || object.tags?.length) newTexts.push(object);
          }
          if (Number(written.changes) !== batch.length) throw new Error('Une écriture par ensembles n’a pas touché chacun de ses objets.');
        },
      };
    },
  };
}
