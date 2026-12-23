/**
 * Verrou d’animation des objets que la table `board_facilitator_locks` n’accepte pas : images, tableaux, zones, traits, rectangles…
 *
 * Le schéma SQLite est figé pendant une bascule. Chaque verrou occupe donc une ligne masquée de `board_objects` (`deleted = 1`), sous un
 * identifiant qu’aucune requête ne peut viser : `identifier` refuse un identifiant qui commence par « : ». L’objet est retenu tant que la
 * ligne désigne sa création et qu’il reste verrouillé. Une version plus ancienne n’y voit qu’un verrou ordinaire, qu’un éditeur peut lever.
 */
export const holdRow = ':hold:';

/** Même condition que la lecture ci-dessous, pour une requête qui a déjà l’objet sous `object`. Noms internes, jamais une entrée. */
export const heldObjectSql = object => `EXISTS (SELECT 1 FROM board_objects AS hold
    WHERE hold.board_id = ${object}.board_id AND hold.id = '${holdRow}' || ${object}.id AND hold.deleted = 1
      AND json_extract(hold.payload, '$.generation') = ${object}.created_revision AND json_type(hold.payload, '$.removed') IS NULL
      AND json_extract(${object}.payload, '$.locked') = 1)`;

/** Un objet dans une zone ou un groupe suit son ensemble : son verrou reste ouvert à tout membre. Une dépendance suit ses deux cartes. */
export function isHoldTarget(object) {
  return typeof object?.type === 'string' && object.groupId == null && object.frameParentId == null && object.cardDependency == null
    && (object.locked === undefined || typeof object.locked === 'boolean');
}

/**
 * Filet propre à cette connexion, sans trace dans le fichier : aucune écriture ne change un objet retenu, quel que soit son chemin.
 * Les commandes refusent avant, avec leur message.
 */
export const objectHoldGuard = `CREATE TEMP TRIGGER IF NOT EXISTS object_hold_update
  BEFORE UPDATE ON main.board_objects WHEN OLD.deleted = 0 AND ${heldObjectSql('OLD')}
  BEGIN SELECT RAISE(ABORT, 'monapp_facilitator_lock'); END;`;

export function createObjectHolds(db) {
  const select = db.prepare(`SELECT json_extract(hold.payload, '$.generation') AS created_revision, json_extract(hold.payload, '$.token') AS token
    FROM board_objects AS object JOIN board_objects AS hold ON hold.board_id = object.board_id AND hold.id = '${holdRow}' || object.id
    WHERE object.board_id = ? AND object.id = ? AND object.deleted = 0 AND ${heldObjectSql('object')}`);
  const read = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const remove = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND id = ? AND id >= '${holdRow}' AND id < ':hold;'`);

  return {
    get: (boardId, objectId) => select.get(boardId, objectId),
    place(boardId, objectId, generation, token) {
      save.run(boardId, holdRow + objectId, JSON.stringify({ generation, token }));
    },
    release(boardId, objectId) { remove.run(boardId, holdRow + objectId); },
    /** Une personne qui anime a retiré l’objet : le niveau du verrou attend son retour. */
    remember(boardId, objectId, generation, token) {
      save.run(boardId, holdRow + objectId, JSON.stringify({ generation, token, removed: true }));
    },
    remembered(boardId, objectId, generation) {
      const row = read.get(boardId, holdRow + objectId);
      const hold = row && JSON.parse(row.payload);
      return hold?.removed === true && hold.generation === generation ? hold : undefined;
    },
  };
}
