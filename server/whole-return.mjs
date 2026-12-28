import { signature } from './validation.mjs';

/** Où et comment l’objet est posé : Ctrl+Z peut le rendre ailleurs, par exemple hors d’une zone verrouillée depuis. */
const placement = ['x', 'y', 'w', 'h', 'layer', 'frameParentId', 'groupId', 'locked', 'gridArea', 'cardAssigneeId'];
const content = object => {
  const kept = { ...object };
  for (const field of placement) delete kept[field];
  return signature(kept);
};

/** Ce qu’un déclencheur efface avec l’objet, remis dans la même table sous son ancienne création : aucune lecture ne l’y trouve. */
const parked = ['board_image_crops', 'board_outline_instructions', 'board_outline_titles'];

/**
 * À appeler avant de retirer des copies de secours sans que l’objet revienne : ce qui l’attendait part avec sa copie.
 * `sweep` retire en plus ce qu’une version précédente, qui ignore cette règle, a pu laisser.
 */
export function createParkedRemains(db) {
  const leave = where => parked.map(table => db.prepare(`DELETE FROM ${table} WHERE (board_id, object_id) IN (SELECT board_id, object_id FROM board_object_preimages WHERE ${where})`));
  const [oldestOfBoard, oldest, one] = ['board_id = ? AND ordinal <= ?', 'ordinal <= ?', 'ordinal = ?'].map(leave);
  const board = parked.map(table => db.prepare(`DELETE FROM ${table} WHERE board_id = ? AND object_id IN (SELECT object_id FROM board_object_preimages WHERE board_id = ?)`));
  const lost = parked.map(table => db.prepare(`DELETE FROM ${table} WHERE EXISTS (SELECT 1 FROM board_objects o WHERE o.board_id = ${table}.board_id AND o.id = ${table}.object_id AND o.deleted = 1)
    AND NOT EXISTS (SELECT 1 FROM board_object_preimages p WHERE p.board_id = ${table}.board_id AND p.object_id = ${table}.object_id)`));
  const each = (statements, ...values) => { for (const statement of statements) statement.run(...values); };
  const any = db.prepare(`SELECT 1 AS one WHERE ${parked.map(table => `EXISTS (SELECT 1 FROM ${table} WHERE board_id = :boardId)`).join(' OR ')}`);
  return {
    /** Faux si ce tableau n’a rien de tel, ni présent ni en attente : un lot ne le demande qu’une fois. */
    any: boardId => any.get({ boardId }) !== undefined,
    oldestOfBoard: (boardId, ordinal) => each(oldestOfBoard, boardId, ordinal),
    oldest: ordinal => each(oldest, ordinal),
    one: ordinal => each(one, ordinal),
    board: boardId => each(board, boardId, boardId),
    sweep: () => each(lost),
  };
}

/**
 * Un objet supprimé puis remis change de création (`created_revision`), et tout ce qui s’y rattachait se détache. Une seule règle décide ici
 * s’il revient vraiment, et lui rend alors ce qu’il avait : fond de texte, vue partagée, étape du plan, titre, consigne, notes de
 * présentation, original d’une image recadrée, copies liées. Un vrai retour a le contenu de la copie de secours, gardée trente minutes : le
 * même identifiant avec un autre contenu ne retrouve rien (TM-029). Rien ici ne donne un droit : chaque lecture vérifie les siens.
 */
export function createWholeReturns(db, { deletedObjects, imageCrops, outline, notes, syncedCopies, convertedSince }) {
  const awaiting = db.prepare(`SELECT p.delete_revision AS deletion, p.payload,
      EXISTS (SELECT 1 FROM board_text_backgrounds t WHERE t.board_id = p.board_id AND t.object_id = p.object_id AND t.generation = :former) AS background,
      EXISTS (SELECT 1 FROM board_table_shared_views v WHERE v.board_id = p.board_id AND v.object_id = p.object_id AND v.generation = :former) AS sharedView,
      EXISTS (SELECT 1 FROM board_image_crops c WHERE c.board_id = p.board_id AND c.object_id = p.object_id AND c.generation = :former) AS crop,
      EXISTS (SELECT 1 FROM board_presenter_note_cuts n WHERE n.board_id = p.board_id AND n.frame_id = p.object_id AND n.delete_revision = p.delete_revision) AS notes,
      EXISTS (SELECT 1 FROM board_presentation_outlines s WHERE s.board_id = p.board_id AND instr(s.steps, p.object_id) > 0) AS step,
      EXISTS (SELECT 1 FROM board_synced_copies k WHERE k.board_id = p.board_id AND k.id = p.object_id AND k.revision = :former) AS copy,
      EXISTS (SELECT 1 FROM board_synced_copies k WHERE k.source_board_id = p.board_id AND k.source_object_id = p.object_id AND k.source_generation = :former) AS source
    FROM board_object_preimages p WHERE p.board_id = :boardId AND p.object_id = :objectId AND p.expires_at > :cutoff`);
  // Un lot remet jusqu’à des centaines d’objets : une seule lecture dit lesquels avaient quelque chose.
  const attached = db.prepare(`SELECT object_id AS id FROM board_text_backgrounds WHERE board_id = :boardId
    UNION SELECT object_id FROM board_table_shared_views WHERE board_id = :boardId
    UNION SELECT object_id FROM board_image_crops WHERE board_id = :boardId
    UNION SELECT frame_id FROM board_presenter_note_cuts WHERE board_id = :boardId
    UNION SELECT id FROM board_synced_copies WHERE board_id = :boardId
    UNION SELECT source_object_id FROM board_synced_copies WHERE source_board_id = :boardId
    UNION SELECT json_extract(step.value, '$.id') FROM board_presentation_outlines plan JOIN json_each(plan.steps) step WHERE plan.board_id = :boardId`);
  const background = db.prepare('SELECT color, applied_revision FROM board_text_backgrounds WHERE board_id = ? AND object_id = ? AND generation = ?');
  const moveBackground = db.prepare('UPDATE board_text_backgrounds SET generation = ?, applied_revision = ? WHERE board_id = ? AND object_id = ?');
  const moveView = db.prepare('UPDATE board_table_shared_views SET generation = ? WHERE board_id = ? AND object_id = ? AND generation = ?');

  return {
    /** Avant la suppression : lit ce qu’un déclencheur va effacer. Rend de quoi le garder, à appeler après elle. */
    leave(boardId, object, generation, deletion, room = {}) {
      room.remains ??= deletedObjects.remains.any(boardId);
      const crop = room.remains && object.type === 'image' ? imageCrops.saved(boardId, object.id, generation) : undefined;
      const metadata = room.remains ? outline.saved(boardId, object.id, generation) : undefined;
      if (object.type === 'frame') notes.captureCut(boardId, object.id, deletion, deletedObjects.expiry(), false);
      return () => {
        if (crop) imageCrops.keep(crop);
        outline.keep(boardId, { id: object.id, generation }, metadata);
      };
    },
    /**
     * Avant de remettre l’objet : `verified` si le serveur le recrée lui-même depuis sa copie. Rend de quoi rattacher, à appeler une fois
     * l’objet remis ; rien s’il n’avait rien ou si ce n’est pas lui. `room` appartient à un lot qui ne fait que créer.
     */
    recognize(boardId, object, former, verified = false, room) {
      if (room && !(room.ids ??= new Set(attached.all({ boardId }).map(({ id }) => id))).has(object.id)) return undefined;
      const cutoff = deletedObjects.now();
      const found = awaiting.get({ boardId, objectId: object.id, former, cutoff });
      if (!found || !['background', 'sharedView', 'crop', 'notes', 'step', 'copy', 'source'].some(name => found[name])) return undefined;
      if (!verified && content(object) !== content(JSON.parse(found.payload))) return undefined;
      const crop = found.crop ? imageCrops.saved(boardId, object.id, former) : undefined;
      const metadata = found.step ? outline.saved(boardId, object.id, former) : undefined;
      return (userId, generation) => {
        if (crop) imageCrops.keep({ ...crop, generation, source_revision: generation + 1, crop_revision: generation + 1 });
        if (found.sharedView) moveView.run(generation, boardId, object.id, former);
        if (found.notes) notes.restoreCut(boardId, object.id, found.deletion, cutoff);
        if (found.step) outline.rejoin(boardId, object.id, former, generation, metadata);
        if (found.copy) syncedCopies.rejoin(boardId, object.id, former, generation);
        if (found.source) syncedCopies.rejoinSource(boardId, object, former, generation);
        if (!found.background || object.type !== 'text') return undefined;
        const paint = background.get(boardId, object.id, former);
        if (convertedSince(boardId, object.id, paint.applied_revision)) return undefined;
        moveBackground.run(generation, generation, boardId, object.id);
        return { returnedBackground: paint.color };
      };
    },
  };
}
