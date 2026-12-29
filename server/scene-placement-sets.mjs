import { drawingLookFields } from './drawing-looks.mjs';

/**
 * Les objets sans contrôle particulier d’une pose de contenu, écrits et retirés par ensembles : un à la fois, 180 objets retenaient les
 * écritures des autres deux fois plus longtemps. Tout le reste garde le chemin d’un seul objet, writeOperation, avec tous ses contrôles.
 */
const plainTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'line', 'arrow', 'connector', 'pen']);
/**
 * Champs que writeOperation range sans rien vérifier au-delà de l’état commun du tableau. Un champ absent d’ici, nouveau compris, renvoie
 * l’objet sur le chemin ordinaire : zone parente, grille, carte, dépendance, carte mentale, prototype, verrou, fichier.
 */
const plainFields = new Set(['id', 'type', 'x', 'y', 'w', 'h', 'text', 'tags', 'groupId', 'fromId', 'toId', 'linkUrl', 'stickySketch',
  'color', 'fill', 'stroke', 'strokeWidth', 'opacity', 'textColor', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'shape', 'rotation', 'rotationActive', 'turned',
  'layer', 'points', 'lineRoute', 'lineAnchors', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'labelPosition', ...drawingLookFields]);

/** Rien dans cet objet ne demande plus que les contrôles communs à toute la pose. */
export const isPlainObject = object => plainTypes.has(object.type) && Object.keys(object).every(field => plainFields.has(field));
/** Un trait de groupe peut porter l’étape de son croquis, qu’un autre trait reprend alors. */
export const leavesPlainly = object => isPlainObject(object) && !(object.type === 'pen' && object.groupId);

export function createScenePlacementSets(db, { requireAllMutable, watchPlanner, leaveThreads }) {
  const insertObjects = db.prepare(`INSERT /* board ?0 */ INTO board_objects (board_id, id, payload, created_revision)
    SELECT ?, entry.value, body.value, rank.value FROM json_each(?) rank
    JOIN json_each(?) entry ON entry.key = rank.key JOIN json_each(?) body ON body.key = rank.key`);
  const deleteObjects = db.prepare(`UPDATE /* board ?0 */ board_objects SET payload = '{}', deleted = 1
    WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`);
  const journal = db.prepare(`INSERT /* board ?0 */ INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at)
    SELECT ?, rank.value, ?, entry.value, body.value, ? FROM json_each(?) rank
    JOIN json_each(?) entry ON entry.key = rank.key JOIN json_each(?) body ON body.key = rank.key`);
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
    clearBackgrounds(boardId, ids) { if (ids.length) clearBackgrounds.run(boardId, JSON.stringify(ids)); },
    /**
     * Retient des écritures sans contrôle particulier jusqu’à `flush`, à appeler avant toute écriture ordinaire et à la fin : chacune trouve
     * alors le tableau comme si tout s’était écrit dans l’ordre. `ids` : tous les objets qui passeront par `add`.
     */
    begin({ boardId, userId, time, ids, newTexts, leftTexts }) {
      if (ids.length) requireAllMutable(boardId, ids);
      let waiting = [];
      return {
        /** `object` : celui qui naît, ou celui qui part, tel qu’il est encore. */
        add(op, payload, revision, object) { waiting.push({ op, payload, revision, object }); },
        flush() {
          if (!waiting.length) return;
          const batch = waiting;
          waiting = [];
          const list = read => JSON.stringify(batch.map(read));
          const [ranks, entries] = [list(({ revision }) => revision), list(({ object }) => object.id)];
          const born = batch[0].op.kind === 'create';
          const written = born ? insertObjects.run(boardId, ranks, entries, list(({ object }) => JSON.stringify(object)))
            : deleteObjects.run(boardId, entries);
          journal.run(boardId, userId, time, ranks, list(({ op }) => op.id), list(({ payload }) => payload));
          for (const { object } of batch) {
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
