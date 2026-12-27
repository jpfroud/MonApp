/**
 * Ce que l’auteur d’une écriture voyait quand il l’a faite. Une écriture qui a attendu, pendant une coupure ou dans une longue file, ne doit pas
 * effacer ce qu’une autre personne a fait depuis : l’objet changé est gardé, et la page le dit. Une page plus ancienne n’en dit rien.
 */
import { gridSettledField } from './grid-area-store.mjs';
import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

/** Au-delà, le journal ne se relit plus : l’objet est gardé, faute de savoir. */
export const seenReach = 2048;
const perMessage = 200;

/**
 * `{ writes: [[opération, révision vue, opération précédente de la même file ?], …], own? }`. `own` : la file vient d’une autre page du même
 * compte, dont les propres écritures comptent alors comme celles d’une autre personne.
 */
export function seenWritesInput(value) {
  const { writes, own, ...others } = requireRecord(value);
  if (Object.keys(others).length || own !== undefined && own !== true || !Array.isArray(writes) || !writes.length || writes.length > perMessage) throw invalid('Révision vue invalide.');
  return { own: own === true, writes: new Map(writes.map(write => {
    if (!Array.isArray(write) || write.length < 2 || write.length > 3 || !Number.isSafeInteger(write[1]) || write[1] < 0) throw invalid('Révision vue invalide.');
    return [identifier(write[0]), { revision: write[1], ...(write[2] !== undefined && { after: identifier(write[2]) }) }];
  })) };
}

const together = [['x', 'y'], ['w', 'h'], ['fill', 'color']];
/** Le rang bouge avec ceux des autres, un verrou se juge à part. */
const apart = new Set(['layer', 'locked']);
const touched = fields => new Set([...fields].flatMap(field => together.find(group => group.includes(field)) ?? [field]));

/** Vrai si ce qu’une autre personne a écrit serait effacé. `fields` : absent si l’objet a été créé, retiré ou rétabli. */
function overwritten(operation, fields) {
  if (!fields) return true;
  if (operation.kind === 'delete') return !fields.length || fields.some(field => !apart.has(field));
  // Un texte annonce déjà celui qu’il remplace : le serveur en juge avec un message plus précis.
  const written = touched(Object.keys(operation.patch).filter(field => !apart.has(field) && !(field === 'text' && operation.expectedText !== undefined)));
  return fields.some(field => written.has(field));
}
/** Une écriture qui annonce l’état attendu, autrement que par son texte, est jugée sur lui. */
const announces = operation => Object.keys(operation).some(key => key.startsWith('expected') && key !== 'expectedText' && key !== 'expectedCreatedRevision');

const refusal = (code, message, objectIds) => Object.assign(new RequestError(409, code, message), { objectIds });

export function createSeenWrites(db) {
  const since = db.prepare(`WITH targets AS (SELECT value AS id FROM json_each(:ids))
    SELECT revision, user_id, coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) AS object_id, json_extract(payload, '$.kind') AS kind,
      (SELECT group_concat(field.key) FROM json_each(payload, '$.patch') AS field) AS fields
      FROM board_operations WHERE board_id = :boardId AND revision > :revision
        AND coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) IN (SELECT id FROM targets)
        AND json_extract(payload, '$.${gridSettledField}') IS NOT 1
    UNION ALL SELECT revision, NULL, object_id, json_extract(payload, '$.kind'),
      (SELECT group_concat(field.key) FROM json_each(payload, '$.patch') AS field)
      FROM board_visitor_operations WHERE board_id = :boardId AND revision > :revision AND object_id IN (SELECT id FROM targets)`);
  const written = db.prepare('SELECT revision FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?');
  const lockedNow = db.prepare(`SELECT json_extract(payload, '$.locked') = 1 AS locked FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0`);

  /** Refuse en nommant les objets à garder. `board.revision` : celle d’avant cette écriture. */
  return (board, userId, operations, { own, writes }) => {
    const guarded = operations.flatMap(operation => {
      const seen = operation.kind !== 'create' && writes.get(operation.id);
      if (!seen) return [];
      const previous = seen.after && written.get(board.id, userId, seen.after)?.revision;
      return [{ operation, base: Math.max(seen.revision, previous ?? 0) }];
    }).filter(({ base }) => base < board.revision);
    if (!guarded.length) return;
    const readable = guarded.filter(({ base }) => board.revision - base <= seenReach);
    const changes = new Map();
    if (readable.length) {
      const rows = since.all({ boardId: board.id, revision: Math.min(...readable.map(({ base }) => base)), ids: JSON.stringify(readable.map(({ operation }) => operation.objectId)) });
      for (const row of rows) {
        if (!own && row.user_id === userId) continue;
        const entry = { revision: row.revision, fields: row.kind === 'update' ? (row.fields ? row.fields.replaceAll('"', '').split(',') : []) : undefined };
        if (changes.has(row.object_id)) changes.get(row.object_id).push(entry);
        else changes.set(row.object_id, [entry]);
      }
    }
    const kept = [];
    const locked = [];
    for (const { operation, base } of guarded) {
      const lock = operation.kind === 'delete' || !Object.hasOwn(operation.patch, 'locked');
      const current = lockedNow.get(board.id, operation.objectId);
      if (!current) continue; // Déjà retiré : le refus ordinaire le dit.
      const known = board.revision - base <= seenReach;
      const later = known ? (changes.get(operation.objectId) ?? []).filter(({ revision }) => revision > base) : [];
      if (lock && current.locked && (!known || later.some(({ fields }) => fields?.includes('locked')))) locked.push(operation.objectId);
      else if (!announces(operation) && (!known || later.some(({ fields }) => overwritten(operation, fields)))) kept.push(operation.objectId);
    }
    if (kept.length) throw refusal('object_changed', 'Une autre personne a changé cet objet depuis. Il est gardé.', [...kept, ...locked]);
    if (locked.length) throw refusal('object_locked', 'Une autre personne a verrouillé cet objet depuis. Il est gardé.', locked);
  };
}
