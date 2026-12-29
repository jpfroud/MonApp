/**
 * Ce que l’auteur d’une écriture voyait quand il l’a faite. Une écriture qui a attendu, pendant une coupure ou dans une longue file, ne doit pas
 * effacer ce qu’une autre personne a fait depuis : l’objet changé est gardé, et la page le dit. Une page plus ancienne n’en dit rien.
 */
import { arrangedFields } from './arranged-fields.mjs';
import { areaBatchLimit } from './area-batch.mjs';
import { gridSettledField } from './grid-area-store.mjs';
import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

/** Au-delà, le journal ne se relit plus : l’objet est gardé, faute de savoir. */
export const seenReach = 2048;
const perMessage = areaBatchLimit;
/** Écritures précédentes de la même file sur un même objet, les plus récentes. */
const longestChain = 20;

function chain(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > longestChain) throw invalid('Révision vue invalide.');
  return ids.map(identifier);
}

/**
 * `{ writes: [[opération, révision vue, opérations précédentes de la même file sur cet objet ?], …], own? }`. `own` : la file vient d’une autre page du même
 * compte, dont les propres écritures comptent alors comme celles d’une autre personne.
 */
export function seenWritesInput(value, most = perMessage) {
  const { writes, own, ...others } = requireRecord(value);
  if (Object.keys(others).length || own !== undefined && own !== true || !Array.isArray(writes) || !writes.length || writes.length > most) throw invalid('Révision vue invalide.');
  return { own: own === true, writes: new Map(writes.map(write => {
    if (!Array.isArray(write) || write.length < 2 || write.length > 3 || !Number.isSafeInteger(write[1]) || write[1] < 0) throw invalid('Révision vue invalide.');
    return [identifier(write[0]), { revision: write[1], ...(write[2] !== undefined && { after: chain(write[2]) }) }];
  })) };
}

const together = [['x', 'y'], ['w', 'h'], ['fill', 'color']];
/** Le rang bouge avec ceux des autres, un verrou se juge à part. */
const apart = new Set(['layer', 'locked']);
const touched = fields => new Set([...fields].flatMap(field => together.find(group => group.includes(field)) ?? [field]));

/**
 * Vrai si ce qu’une autre personne a écrit serait effacé. `fields` : absent si l’objet a été créé, retiré ou rétabli. La page qui revient en ligne
 * garde le dernier mot sur la place, la taille et le style ; pas la file d’une page fermée (`own`), dont les gestes sont anciens.
 */
function overwritten(operation, fields, own) {
  if (!own && operation.kind === 'update' && Object.keys(operation.patch).every(field => arrangedFields.has(field))) return false;
  if (!fields) return true;
  if (operation.kind === 'delete') return !fields.length || fields.some(field => !apart.has(field));
  // Un texte annonce déjà celui qu’il remplace : le serveur en juge avec un message plus précis.
  // Des réglages que le serveur a joints au texte viennent du tableau d’aujourd’hui : ils n’effacent rien.
  const written = touched(Object.keys(operation.patch).filter(field => !apart.has(field) && !(field === 'points' && operation.joinedPoints) && (own || !arrangedFields.has(field)) && !(field === 'text' && operation.expectedText !== undefined)));
  return fields.some(field => written.has(field));
}
/** Une écriture qui annonce l’état attendu, autrement que par son texte, est jugée sur lui. */
const announces = operation => Object.keys(operation).some(key => key.startsWith('expected') && key !== 'expectedText' && key !== 'expectedCreatedRevision' && key !== 'expectedTableExtras');

const refusal = (code, message, objectIds) => Object.assign(new RequestError(409, code, message), { objectIds });

/** Tableaux dont la fin du journal reste en mémoire : une longue file ne la relit pas à chaque écriture. */
const remembered = 16;

export function createSeenWrites(db) {
  const journal = db.prepare(`SELECT revision, user_id, coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) AS object_id, json_extract(payload, '$.kind') AS kind,
      (SELECT group_concat(field.key) FROM json_each(payload, '$.patch') AS field) AS fields
      FROM board_operations WHERE board_id = :boardId AND revision > :after AND revision <= :through AND json_extract(payload, '$.${gridSettledField}') IS NOT 1
    UNION ALL SELECT revision, NULL, object_id, json_extract(payload, '$.kind'),
      (SELECT group_concat(field.key) FROM json_each(payload, '$.patch') AS field)
      FROM board_visitor_operations WHERE board_id = :boardId AND revision > :after AND revision <= :through`);
  const written = db.prepare('SELECT revision FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id IN (SELECT value FROM json_each(?))');
  const lockedNow = db.prepare(`SELECT json_extract(payload, '$.locked') = 1 AS locked FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0`);
  const boards = new Map();

  function read(known, boardId, after, through) {
    for (const row of journal.all({ boardId, after, through })) {
      const entry = { revision: row.revision, userId: row.user_id, fields: row.kind === 'update' ? (row.fields ? row.fields.replaceAll('"', '').split(',') : []) : undefined };
      if (known.objects.has(row.object_id)) known.objects.get(row.object_id).push(entry);
      else known.objects.set(row.object_id, [entry]);
    }
  }
  /** Écritures de `after` à `through`, toutes enregistrées : une révision enregistrée ne change plus. */
  function changesSince(boardId, after, through) {
    let known = boards.get(boardId);
    boards.delete(boardId);
    if (!known || through - after > 2 * seenReach || through - known.after > 2 * seenReach) {
      known = { after, through, objects: new Map() };
      read(known, boardId, after, through);
    } else {
      // Seulement ce qui manque, des deux côtés.
      if (after < known.after) { read(known, boardId, after, known.after); known.after = after; }
      if (through > known.through) { read(known, boardId, known.through, through); known.through = through; }
    }
    boards.set(boardId, known);
    if (boards.size > remembered) boards.delete(boards.keys().next().value);
    return known.objects;
  }

  /**
   * Refuse en nommant les objets à garder. `settled` : dernière révision enregistrée avant l’envoi en cours, dont les écritures, simultanées,
   * ne se jugent pas entre elles.
   */
  return ({ id: boardId, revision, settled = revision }, userId, operations, { own, writes }) => {
    const guarded = operations.flatMap(operation => {
      const seen = operation.kind !== 'create' && writes.get(operation.id);
      if (!seen) return [];
      // Les écritures précédentes de cette file n’excusent qu’elles : une autre personne, ou une autre page du compte, a pu écrire entre-temps.
      const mine = new Set(own && seen.after ? written.all(boardId, userId, JSON.stringify(seen.after)).map(row => row.revision) : []);
      // Chaîne pleine : une place ou un style donnés avant la plus vieille écriture nommée viennent sans doute de cette file ; un contenu, on ne sait pas.
      const unnamed = mine.size && seen.after.length === longestChain ? Math.min(...mine) : 0;
      return [{ operation, base: seen.revision, mine, unnamed }];
    }).filter(({ base }) => base < settled);
    if (!guarded.length) return;
    const readable = guarded.filter(({ base }) => settled - base <= seenReach);
    const changes = readable.length ? changesSince(boardId, Math.min(...readable.map(({ base }) => base)), settled) : undefined;
    const kept = [];
    const locked = [];
    for (const { operation, base, mine, unnamed } of guarded) {
      const known = settled - base <= seenReach;
      const later = known ? (changes.get(operation.objectId) ?? []).filter(entry => entry.revision > base && (entry.userId !== userId || own && !mine.has(entry.revision) && !(entry.revision < unnamed && entry.fields?.length && entry.fields.every(field => arrangedFields.has(field))))) : [];
      if (known && !later.length) continue;
      const current = lockedNow.get(boardId, operation.objectId);
      if (!current) continue; // Déjà retiré : le refus ordinaire le dit.
      const lock = operation.kind === 'delete' || !Object.hasOwn(operation.patch, 'locked');
      if (lock && current.locked && (!known || later.some(({ fields }) => fields?.includes('locked')))) locked.push(operation.objectId);
      else if (!announces(operation) && (known ? later.some(({ fields }) => overwritten(operation, fields, own)) : overwritten(operation, undefined, own))) kept.push(operation.objectId);
    }
    if (kept.length) throw refusal('object_changed', 'Une autre personne a changé cet objet depuis. Il est gardé.', [...kept, ...locked]);
    if (locked.length) throw refusal('object_locked', 'Une autre personne a verrouillé cet objet depuis. Il est gardé.', locked);
  };
}
