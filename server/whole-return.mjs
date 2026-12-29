import { objectSignature } from './validation.mjs';

/** Où et comment l’objet est posé : Ctrl+Z peut le rendre ailleurs, par exemple hors d’une zone verrouillée depuis. */
const placement = ['x', 'y', 'w', 'h', 'layer', 'frameParentId', 'groupId', 'locked', 'gridArea', 'cardAssigneeId'];
const content = object => {
  const kept = { ...object };
  for (const field of placement) delete kept[field];
  return objectSignature(kept);
};

/** Ce qu’un déclencheur efface avec l’objet, remis dans la même table sous son ancienne création : aucune lecture ne l’y trouve. */
const parked = ['board_image_crops', 'board_outline_instructions', 'board_outline_titles'];

/**
 * Coupée, une grille revient par son reçu : son contenu, jusqu’à des centaines d’objets, ne prend pas de copie de secours. Ce qui attend un de
 * ces objets se signale alors par une ligne de `board_objects` que les lectures ignorent (`deleted = 1`) et qu’aucune requête ne peut viser :
 * `identifier` refuse un identifiant qui commence par « : ». Elle ne contient que des numéros et une échéance. Même procédé que `:hold:` et
 * `:highlight:` : une purge des objets supprimés doit l’épargner.
 */
const cutRow = ':cut:';
const cutKeys = `id >= '${cutRow}' AND id < '${cutRow.slice(0, -1)};' AND deleted = 1`;
/** Vrai si cet objet, coupé avec sa grille, est encore attendu ; `until` : paramètre portant l’heure. */
export const awaitedCutSql = (object, until) => `EXISTS (SELECT 1 FROM board_objects cut WHERE cut.board_id = ${object}.board_id AND cut.id = '${cutRow}' || ${object}.id
  AND cut.deleted = 1 AND json_extract(cut.payload, '$.until') > ${until})`;

/**
 * À appeler avant de retirer des copies de secours sans que l’objet revienne : ce qui l’attendait part avec sa copie.
 * `sweep` retire en plus ce qu’une version précédente, qui ignore cette règle, a pu laisser.
 */
export function createParkedRemains(db) {
  const doomed = where => `(board_id, object_id) IN (SELECT board_id, object_id FROM board_object_preimages WHERE ${where})`;
  const [oldest, one] = ['ordinal <= ?', 'ordinal = ?'].map(where => parked.map(table => db.prepare(`DELETE FROM ${table} WHERE ${doomed(where)}`)));
  const inBoard = where => parked.map(table => db.prepare(`DELETE /* board :boardId */ FROM ${table} WHERE board_id = :boardId
    AND object_id IN (SELECT object_id FROM board_object_preimages WHERE board_id = :boardId${where})`));
  const [oldestOfBoard, board] = [' AND ordinal <= :ordinal', ''].map(inBoard);
  const orphans = parked.map(table => `FROM ${table} WHERE EXISTS (SELECT 1 FROM board_objects o WHERE o.board_id = ${table}.board_id AND o.id = ${table}.object_id AND o.deleted = 1)
    AND NOT EXISTS (SELECT 1 FROM board_object_preimages p WHERE p.board_id = ${table}.board_id AND p.object_id = ${table}.object_id)
    AND NOT EXISTS (SELECT 1 FROM board_objects cut WHERE cut.board_id = ${table}.board_id AND cut.id = '${cutRow}' || ${table}.object_id
      AND cut.deleted = 1 AND json_extract(cut.payload, '$.until') > ?)`);
  const lost = orphans.map(rows => db.prepare(`DELETE ${rows}`));
  const anyLost = orphans.map(rows => db.prepare(`SELECT 1 AS one ${rows} LIMIT 1`));
  const cutOfBoard = parked.map(table => db.prepare(`DELETE /* board :boardId */ FROM ${table} WHERE board_id = :boardId
    AND object_id IN (SELECT substr(id, ${cutRow.length + 1}) FROM board_objects WHERE board_id = :boardId AND ${cutKeys})
    AND object_id NOT IN (SELECT id FROM board_objects WHERE board_id = :boardId AND deleted = 0)`));
  const cuts = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND ${cutKeys}`);
  const each = (statements, ...values) => { for (const statement of statements) statement.run(...values); };
  const any = db.prepare(`SELECT /* board :boardId */ 1 AS one WHERE ${parked.map(table => `EXISTS (SELECT 1 FROM ${table} WHERE board_id = :boardId)`).join(' OR ')}`);
  return {
    /** Faux si ce tableau n’a rien de tel, ni présent ni en attente : un lot ne le demande qu’une fois. */
    any: boardId => any.get({ boardId }) !== undefined,
    oldestOfBoard: (boardId, ordinal) => each(oldestOfBoard, { boardId, ordinal }),
    oldest: ordinal => each(oldest, ordinal),
    one: ordinal => each(one, ordinal),
    board(boardId) {
      each(board, { boardId });
      each(cutOfBoard, { boardId });
      cuts.run(boardId);
    },
    /** À lire avant `sweep` : une écriture sans tableau attend tous les autres. */
    forgotten: now => anyLost.some(statement => statement.get(now)),
    sweep: now => each(lost, now),
  };
}

/**
 * Un objet supprimé puis remis change de création (`created_revision`), et tout ce qui s’y rattachait se détache. Une seule règle décide ici
 * s’il revient vraiment, et lui rend alors ce qu’il avait : fond de texte, vue partagée, étape du plan, titre, consigne, notes de
 * présentation, original d’une image recadrée, copies liées. Un vrai retour a le contenu de la copie de secours, gardée trente minutes : le
 * même identifiant avec un autre contenu ne retrouve rien (TM-029). Rien ici ne donne un droit : chaque lecture vérifie les siens. Une étape,
 * une vue partagée ou un lien ne se rattachent qu’à la demande de qui les a défaits en supprimant l’objet, ou de qui pourrait les refaire.
 */
export function createWholeReturns(db, { deletedObjects, imageCrops, outline, notes, syncedCopies, convertedSince, remover, mayPlan, mayShareView, mayLink }) {
  const awaiting = db.prepare(`SELECT /* board :boardId */ p.delete_revision AS deletion, p.payload,
      EXISTS (SELECT 1 FROM board_text_backgrounds t WHERE t.board_id = p.board_id AND t.object_id = p.object_id AND t.generation = :former) AS background,
      EXISTS (SELECT 1 FROM board_table_shared_views v WHERE v.board_id = p.board_id AND v.object_id = p.object_id AND v.generation = :former) AS sharedView,
      EXISTS (SELECT 1 FROM board_image_crops c WHERE c.board_id = p.board_id AND c.object_id = p.object_id AND c.generation = :former) AS crop,
      EXISTS (SELECT 1 FROM board_presenter_note_cuts n WHERE n.board_id = p.board_id AND n.frame_id = p.object_id AND n.delete_revision = p.delete_revision) AS notes,
      EXISTS (SELECT 1 FROM board_presentation_outlines s WHERE s.board_id = p.board_id AND instr(s.steps, p.object_id) > 0) AS step
    FROM board_object_preimages p WHERE p.board_id = :boardId AND p.object_id = :objectId AND p.expires_at > :cutoff`);
  const findCut = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const saveCut = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const removeCut = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND id = ? AND ${cutKeys}`);
  const expiredCuts = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND ${cutKeys} AND json_extract(payload, '$.until') <= ?`);
  // Un lot remet jusqu’à des centaines d’objets : une seule lecture dit lesquels avaient quelque chose.
  const attached = db.prepare(`SELECT /* board :boardId */ object_id AS id FROM board_text_backgrounds WHERE board_id = :boardId
    UNION SELECT object_id FROM board_table_shared_views WHERE board_id = :boardId
    UNION SELECT object_id FROM board_image_crops WHERE board_id = :boardId
    UNION SELECT frame_id FROM board_presenter_note_cuts WHERE board_id = :boardId
    UNION SELECT id FROM board_synced_copies WHERE board_id = :boardId
    UNION SELECT source_object_id FROM board_synced_copies WHERE source_board_id = :boardId
    UNION SELECT json_extract(step.value, '$.id') FROM board_presentation_outlines plan JOIN json_each(plan.steps) step WHERE plan.board_id = :boardId`);
  // Le lien d’une copie dit deux tableaux : il se lit à part, et ne s’écrit que s’il existe, car cette écriture attend toutes les autres.
  const linked = db.prepare('SELECT source_board_id AS source FROM board_synced_copies WHERE board_id = ? AND id = ? AND revision = ?');
  const followed = db.prepare('SELECT 1 AS one FROM board_synced_copies WHERE source_board_id = ? AND source_object_id = ? AND source_generation = ? LIMIT 1');
  const background = db.prepare('SELECT color, applied_revision FROM board_text_backgrounds WHERE board_id = ? AND object_id = ? AND generation = ?');
  const moveBackground = db.prepare('UPDATE board_text_backgrounds SET generation = ?, applied_revision = ? WHERE board_id = ? AND object_id = ?');
  const moveView = db.prepare('UPDATE board_table_shared_views SET generation = ? WHERE board_id = ? AND object_id = ? AND generation = ?');

  const attachedTo = (boardId, room) => room.ids ??= new Set(attached.all({ boardId }).map(({ id }) => id));
  /** Tout peut l’attendre : chaque rattachement cherche ce qui est vraiment là. */
  function cutReturn(boardId, objectId, former, cutoff) {
    const row = findCut.get(boardId, cutRow + objectId);
    const cut = row && JSON.parse(row.payload);
    if (!cut) return undefined;
    removeCut.run(boardId, cutRow + objectId);
    return cut.generation === former && cut.until > cutoff
      ? { deletion: cut.deletion, background: 1, sharedView: 1, crop: 1, notes: 0, step: 1 } : undefined;
  }

  return {
    /** Avant la suppression : lit ce qu’un déclencheur va effacer. Rend de quoi le garder, à appeler après elle. `until` : coupé avec sa
     * grille, sans copie de secours, jusqu’à cette heure. */
    leave(boardId, object, generation, deletion, room = {}, until = undefined) {
      if (until !== undefined) {
        if (!room.ids) expiredCuts.run(boardId, deletedObjects.now());
        if (!attachedTo(boardId, room).has(object.id)) return undefined;
      }
      room.remains ??= deletedObjects.remains.any(boardId);
      const crop = room.remains && object.type === 'image' ? imageCrops.saved(boardId, object.id, generation) : undefined;
      const metadata = room.remains ? outline.saved(boardId, object.id, generation) : undefined;
      if (object.type === 'frame' && until === undefined) notes.captureCut(boardId, object.id, deletion, deletedObjects.expiry(), false);
      return () => {
        if (crop) imageCrops.keep(crop);
        outline.keep(boardId, { id: object.id, generation }, metadata);
        if (until !== undefined) saveCut.run(boardId, cutRow + object.id, JSON.stringify({ generation, deletion, until }));
      };
    },
    /**
     * Avant de remettre l’objet : `verified` si le serveur le recrée lui-même depuis sa copie. Rend de quoi rattacher, à appeler une fois
     * l’objet remis ; rien s’il n’avait rien ou si ce n’est pas lui. `room` appartient à un lot qui ne fait que créer, et qui finit par `settle`.
     * `cut` : une grille coupée revient, et son reçu vient de prouver que chaque objet est celui qui est parti.
     */
    recognize(boardId, object, former, verified = false, room, cut = false) {
      if (room && !attachedTo(boardId, room).has(object.id)) return undefined;
      const cutoff = deletedObjects.now();
      const found = awaiting.get({ boardId, objectId: object.id, former, cutoff }) ?? (cut ? cutReturn(boardId, object.id, former, cutoff) : undefined);
      if (!found) return undefined;
      const copy = linked.get(boardId, object.id, former);
      const source = followed.get(boardId, object.id, former);
      if (!copy && !source && !['background', 'sharedView', 'crop', 'notes', 'step'].some(name => found[name])) return undefined;
      if (!verified && found.payload !== undefined && content(object) !== content(JSON.parse(found.payload))) return undefined;
      if (room) room.remains ??= deletedObjects.remains.any(boardId);
      const remains = !room || room.remains;
      const crop = remains && found.crop ? imageCrops.saved(boardId, object.id, former) : undefined;
      const metadata = remains && found.step ? outline.saved(boardId, object.id, former) : undefined;
      return (userId, generation) => {
        const own = remover(boardId, found.deletion) === (userId ?? null);
        if (crop) imageCrops.keep({ ...crop, generation, source_revision: generation + 1, crop_revision: generation + 1 });
        if (found.sharedView && (own || mayShareView(boardId, userId))) moveView.run(generation, boardId, object.id, former);
        if (found.notes) notes.restoreCut(boardId, object.id, found.deletion, cutoff);
        const planned = Boolean(found.step) && (own || mayPlan(boardId, userId)) && { id: object.id, former, generation, saved: metadata };
        if (planned && room) (room.steps ??= []).push(planned);
        const returnedStep = planned && !room && outline.rejoin(boardId, [planned]);
        if (copy && (own || mayLink(copy.source, userId))) syncedCopies.rejoin(boardId, object.id, former, generation);
        if (source && (own || mayLink(boardId, userId))) syncedCopies.rejoinSource(boardId, object, former, generation);
        const step = returnedStep && { returnedStep };
        if (!found.background || object.type !== 'text') return step || undefined;
        const paint = background.get(boardId, object.id, former);
        if (!paint || convertedSince(boardId, object.id, paint.applied_revision)) return step || undefined;
        moveBackground.run(generation, generation, boardId, object.id);
        return { returnedBackground: paint.color, ...step };
      };
    },
    /** Fin d’un lot : les étapes de tous ses objets reviennent ensemble. Vrai si le plan a changé. */
    settle: (boardId, room) => Boolean(room?.steps) && outline.rejoin(boardId, room.steps),
  };
}
