import { sealedName } from './former-name.mjs';
import { createHash } from 'node:crypto';

/**
 * Verrou d’animation des objets que la table `board_facilitator_locks` n’accepte pas : images, tableaux, zones, traits, rectangles…
 *
 * Le schéma SQLite est figé pendant une bascule. Chaque verrou occupe donc une ligne masquée de `board_objects` (`deleted = 1`), sous un
 * identifiant qu’aucune requête ne peut viser : `identifier` refuse un identifiant qui commence par « : ». L’objet est retenu tant que la
 * ligne désigne sa création et qu’il reste verrouillé. Une version plus ancienne n’y voit qu’un verrou ordinaire, qu’un éditeur peut lever.
 */
export const holdRow = ':hold:';

/** Le verrou tient encore l’objet, dans une requête qui a déjà celui-ci sous `object`. Noms internes, jamais une entrée. */
const holdsObject = object => `hold.deleted = 1 AND json_extract(hold.payload, '$.generation') = ${object}.created_revision
      AND json_type(hold.payload, '$.removed') IS NULL AND json_extract(${object}.payload, '$.locked') = 1`;
export const heldObjectSql = object => `EXISTS (SELECT 1 FROM board_objects AS hold
    WHERE hold.board_id = ${object}.board_id AND hold.id = '${holdRow}' || ${object}.id AND ${holdsObject(object)})`;

/** Tous les verrous d’un tableau : l’objet et sa création. Pour qui lit tous les objets, car chercher un verrou à la fois relit les images voisines. */
export const boardHoldsSql = `SELECT substr(id, ${holdRow.length + 1}) AS id, json_extract(payload, '$.generation') AS generation FROM board_objects
    WHERE board_id = ? AND id >= '${holdRow}' AND id < '${holdRow.slice(0, -1)};' AND deleted = 1 AND json_type(payload, '$.removed') IS NULL`;

/** Même ligne cherchée par sa seule clé, sans relire l’objet : pour ce qui se montre en direct et revient à chaque envoi. */
export const holdAtSql = `EXISTS (SELECT 1 FROM board_objects AS hold WHERE hold.board_id = :boardId AND hold.id = '${holdRow}' || :id
    AND hold.deleted = 1 AND json_extract(hold.payload, '$.generation') = :generation AND json_type(hold.payload, '$.removed') IS NULL)`;

/** La même recherche pour plusieurs objets à la fois, donnés en `:wanted` : `[{ id, generation }]`. */
export const wantedObjectsSql = "(SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.generation') AS generation FROM json_each(:wanted)) AS wanted";
export const lockedObjectSql = `(EXISTS (SELECT 1 FROM board_facilitator_locks AS lock WHERE lock.board_id = :boardId AND lock.object_id = wanted.id)
    OR ${holdAtSql.replace(/:(id|generation)\b/gu, 'wanted.$1')})`;

/**
 * Filet propre à cette connexion, sans trace dans le fichier : aucune écriture ne change ni n’efface un objet retenu, quel que soit son chemin.
 * Les commandes refusent avant, avec leur message.
 */
export const objectHoldGuard = `CREATE TEMP TRIGGER IF NOT EXISTS object_hold_update
  BEFORE UPDATE ON main.board_objects WHEN OLD.deleted = 0 AND ${heldObjectSql('OLD')}
  BEGIN SELECT RAISE(ABORT, '${sealedName}_facilitator_lock'); END;
CREATE TEMP TRIGGER IF NOT EXISTS object_hold_delete
  BEFORE DELETE ON main.board_objects WHEN OLD.deleted = 0 AND ${heldObjectSql('OLD')}
  BEGIN SELECT RAISE(ABORT, '${sealedName}_facilitator_lock'); END;`;

/** Empreinte d’un objet enregistré, sans égard à l’ordre de ses champs. Un champ effacé vaut `null` dans une page, rien au serveur. */
export function contentDigest(payload) {
  const ordered = (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null).sort(([a], [b]) => a < b ? -1 : 1)) : value;
  return createHash('sha256').update(JSON.stringify(JSON.parse(payload), ordered)).digest('base64url');
}

export function createObjectHolds(db) {
  const select = db.prepare(`SELECT json_extract(hold.payload, '$.generation') AS created_revision, json_extract(hold.payload, '$.token') AS token
    FROM board_objects AS object JOIN board_objects AS hold ON hold.board_id = object.board_id
    WHERE hold.id = ? AND object.board_id = ? AND object.id = ? AND object.deleted = 0 AND ${holdsObject('object')}`);
  const several = db.prepare(`SELECT /* board ?1 */ 1 AS one FROM json_each(?) wanted
    JOIN board_objects AS object ON object.board_id = ? AND object.id = wanted.value AND object.deleted = 0
    JOIN board_objects AS hold ON hold.board_id = object.board_id AND hold.id = '${holdRow}' || object.id AND ${holdsObject('object')} LIMIT 1`);
  const read = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 1');
  const save = db.prepare(`INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)
    ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload`);
  const remove = db.prepare(`DELETE FROM board_objects WHERE board_id = ? AND id = ? AND id >= '${holdRow}' AND id < ':hold;'`);

  return {
    get: (boardId, objectId) => select.get(holdRow + objectId, boardId, objectId),
    /** Vrai si l’un de ces objets, donnés en liste JSON, est retenu. */
    any: (boardId, ids) => several.get(ids, boardId) !== undefined,
    place(boardId, objectId, generation, token) {
      save.run(boardId, holdRow + objectId, JSON.stringify({ generation, token }));
    },
    release(boardId, objectId) { remove.run(boardId, holdRow + objectId); },
    /** Une personne qui anime a retiré l’objet : le niveau du verrou attend son retour, à l’identique de ce contenu. */
    remember(boardId, objectId, generation, token, payload, assignee) {
      save.run(boardId, holdRow + objectId, JSON.stringify({ generation, token, removed: true, digest: contentDigest(payload), assignee: assignee ?? null }));
    },
    remembered(boardId, objectId, generation) {
      const row = read.get(boardId, holdRow + objectId);
      const hold = row && JSON.parse(row.payload);
      return hold?.removed === true && hold.generation === generation ? hold : undefined;
    },
  };
}
