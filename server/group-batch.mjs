/**
 * Grouper ou dissocier jusqu’à 600 objets d’un seul geste, tout ou rien. Chaque opération dit le groupe que son auteur voyait : un objet
 * regroupé entre-temps par quelqu’un d’autre fait refuser le geste entier, à l’aller comme à l’annulation.
 * Lectures et écritures se font par ensembles : un objet à la fois, la même demande retiendrait le tableau deux à trois fois plus longtemps.
 */
import { createHash } from 'node:crypto';
import { omitEmptyLooks } from './drawing-looks.mjs';
import { omitDefaultFrameAppearance } from './frame-appearance.mjs';
import { isValidTurn } from './shape-rotation.mjs';
import { identifier, invalid, operationInput, requireRecord, RequestError, signature } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const groupBatchType = 'op-batch-group';
/** Autant qu’une zone. Au-delà, l’écriture retiendrait celles des autres : 0,2 s à 600 objets, 0,7 s à 2 000 (mesuré). */
export const groupBatchLimit = 600;

// Un objet tourné entre dans un groupe avec l’écriture de son angle que les groupes acceptent, et la reprend en sortant.
const angleFields = new Set(['rotation', 'rotationActive', 'turned']);

export const groupChanged = () => new RequestError(409, 'group_changed', 'Une autre personne a changé le groupe d’un de ces objets. Rien n’a été modifié.');
const covered = () => new RequestError(409, 'presentation_outline_step_hidden',
  'Un objet de la sélection est sous une étape masquée. Une personne qui anime le tableau doit d’abord révéler l’étape.');
const locked = () => new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');

export function groupBatchOperations(input) {
  if (!Array.isArray(input) || !input.length || input.length > groupBatchLimit) {
    throw invalid(phrase('Un groupe réunit jusqu’à {max} objets d’un seul geste.', { max: groupBatchLimit }));
  }
  const ids = new Set();
  const objects = new Set();
  return input.map(item => {
    if (requireRecord(item).kind !== 'update' || !Object.hasOwn(item, 'expectedGroupId')) throw invalid('Indiquez le groupe actuel de chaque objet.');
    const { expectedGroupId, ...rest } = item;
    const operation = operationInput(rest);
    if (Object.keys(operation).length !== 4 || !Object.hasOwn(operation.patch, 'groupId')
      || Object.keys(operation.patch).some(field => field !== 'groupId' && !angleFields.has(field))) throw invalid('Cette action change seulement le groupe des objets.');
    if (ids.has(operation.id) || objects.has(operation.objectId)) throw invalid('Grouper exige des opérations et des objets distincts.');
    ids.add(operation.id);
    objects.add(operation.objectId);
    return { ...operation, expectedGroupId: expectedGroupId === null ? null : identifier(expectedGroupId) };
  });
}

export function createGroupBatch(db, { requireSeen, hasPreparedFrame, frameProtected, linkedCopies, isPlannerPart, coverGuard, curtain, revisionTime, updateRevision, writeOperation, watchPlanner, displaceThreads,
  settlePlanners, threads, isTerminalFailure, previousRejection, objectNotFound, linkedCopy, gridManaged }) {
  const receipts = db.prepare(`SELECT /* board ?0 */ operation_id AS id, revision, payload FROM board_operations
    WHERE board_id = ? AND user_id = ? AND operation_id IN (SELECT value FROM json_each(?))`);
  // Refus et mémoire d’un refus : l’étendue d’écriture est propre à une personne sur un tableau, et vient d’être vérifiée. Aucun paramètre ne nomme le tableau.
  const refused = db.prepare(`SELECT /* board */ code FROM board_operation_rejections
    WHERE draft_scope = ? AND kind = 'op' AND entry_id IN (SELECT value FROM json_each(?)) LIMIT 1`);
  const refusedBatch = db.prepare("SELECT code FROM board_operation_rejections WHERE draft_scope = ? AND kind = 'batch' AND entry_id = ?");
  const rememberBatch = db.prepare('INSERT INTO board_operation_rejections (draft_scope, kind, entry_id, code) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const remember = db.prepare(`INSERT /* board */ INTO board_operation_rejections (draft_scope, kind, entry_id, code)
    SELECT ?, 'op', value, ? FROM json_each(?) WHERE true ON CONFLICT DO NOTHING`);
  const read = db.prepare(`SELECT /* board ?0 */ id, payload, created_revision AS generation FROM board_objects
    WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`);
  const held = db.prepare(`SELECT /* board ?0 */ 1 AS one FROM board_facilitator_locks
    WHERE board_id = ? AND object_id IN (SELECT value FROM json_each(?)) LIMIT 1`);
  const grids = db.prepare(`SELECT /* board ?0 */ id FROM board_objects WHERE board_id = ? AND deleted = 0
    AND id IN (SELECT value FROM json_each(?)) AND json_type(payload, '$.gridArea') = 'object' LIMIT 1`);
  // Des listes parallèles, jointes par leur rang : relire un champ dans chaque ligne coûtait autant que l’écrire.
  const update = db.prepare(`UPDATE /* board ?2 */ board_objects SET payload = body.value FROM json_each(?) target JOIN json_each(?) body ON body.key = target.key
    WHERE board_objects.board_id = ? AND board_objects.id = target.value`);
  const journal = db.prepare(`INSERT /* board ?0 */ INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at)
    SELECT ?, rank.value, ?, entry.value, body.value, ? FROM json_each(?) rank
    JOIN json_each(?) entry ON entry.key = rank.key JOIN json_each(?) body ON body.key = rank.key`);

  /** Refuse le geste si un seul objet ne peut pas changer de groupe ; rend les objets tels qu’ils sont, dans l’ordre du geste. */
  function requireGroupable(board, userId, operations) {
    const boardId = board.id;
    const ids = JSON.stringify(operations.map(({ objectId }) => objectId));
    if (held.get(boardId, ids)) throw locked();
    const rows = new Map(read.all(boardId, ids).map(row => [row.id, row]));
    const linked = linkedCopies(boardId);
    const items = operations.map(operation => {
      const row = rows.get(operation.objectId);
      if (!row) throw objectNotFound();
      const object = JSON.parse(row.payload);
      if (object.locked) throw locked();
      if ((object.groupId ?? null) !== operation.expectedGroupId) throw groupChanged();
      if (object.gridArea) throw gridManaged();
      if (object.type === 'frame' && hasPreparedFrame(boardId, object.id)) throw frameProtected();
      if (linked.get(object.id) === row.generation) throw linkedCopy();
      return { operation, object };
    });
    const parents = new Set(items.flatMap(({ object }) => object.frameParentId ? [object.frameParentId] : []));
    if (parents.size && grids.get(boardId, JSON.stringify([...parents]))) throw gridManaged();
    // Sans rideau, ou pour qui peut l’ouvrir, rien n’est caché.
    if (coverGuard(boardId, userId)) {
      const hides = curtain(boardId);
      if (hides) {
        const known = new Map(items.map(({ object }) => [object.id, object]));
        const others = new Map();
        const one = id => {
          if (known.has(id)) return known.get(id);
          if (!others.has(id)) { const [row] = read.all(boardId, JSON.stringify([id])); others.set(id, row && JSON.parse(row.payload)); }
          return others.get(id);
        };
        if (operations.some(({ objectId }) => hides(objectId, one))) throw covered();
      }
    }
    return items;
  }

  return function writeGroupBatch(board, userId, operations, id, scope, seen) {
    const boardId = board.id;
    const known = refusedBatch.get(scope, id);
    if (known) throw previousRejection(known.code);
    const mark = threads.mark();
    let fresh = false;
    const operationIds = JSON.stringify(operations.map(operation => operation.id));
    db.exec('SAVEPOINT grouping');
    try {
      const former = refused.get(scope, operationIds);
      if (former) throw previousRejection(former.code);
      const groupBatchHash = createHash('sha256').update(signature([id, scope, operations])).digest('hex');
      const payloads = operations.map(({ expectedGroupId, ...applied }) => signature({ ...applied, groupBatchHash }));
      const saved = new Map(receipts.all(boardId, userId, operationIds).map(row => [row.id, row]));
      if (saved.size) {
        if (saved.size !== operations.length || operations.some((operation, index) => saved.get(operation.id).payload !== payloads[index])) {
          throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
        }
        db.exec('RELEASE grouping');
        return { duplicate: true, revisions: operations.map(operation => saved.get(operation.id).revision) };
      }
      fresh = true;
      if (seen) requireSeen(board, userId, operations, seen);
      const items = requireGroupable(board, userId, operations);
      const time = revisionTime();
      const objects = [[], []];
      const entries = [[], [], []];
      const guard = coverGuard(boardId, userId);
      const revisions = items.map(({ operation, object }, index) => {
        const revision = board.revision + index + 1;
        const { expectedGroupId, ...applied } = operation;
        const next = { ...object, ...operation.patch };
        // Un angle qui change d’écriture, ou un planificateur : le chemin d’un seul objet garde ses contrôles et ses permis.
        if (Object.keys(operation.patch).length > 1 || object.rotationActive === true || object.turned === true && !isValidTurn(next) || isPlannerPart(object)) {
          writeOperation(boardId, userId, applied, payloads[index], revision, time, { requireUnlocked: true, previousBoardRevision: board.revision, coverGuard: guard });
          return revision;
        }
        omitDefaultFrameAppearance(next);
        omitEmptyLooks(next);
        [object.id, JSON.stringify(next)].forEach((value, list) => objects[list].push(value));
        [revision, operation.id, payloads[index]].forEach((value, list) => entries[list].push(value));
        watchPlanner(boardId, object.id, object, next);
        displaceThreads(boardId, object, next);
        return revision;
      });
      if (objects[0].length) {
        const { changes } = update.run(...objects.map(list => JSON.stringify(list)), boardId);
        if (Number(changes) !== objects[0].length) throw objectNotFound();
        journal.run(boardId, userId, time, ...entries.map(list => JSON.stringify(list)));
      }
      guard?.check();
      const settled = settlePlanners(boardId, userId, revisions.at(-1), time, board.revision);
      updateRevision.run(settled.at(-1)?.revision ?? revisions.at(-1), time, boardId);
      db.exec('RELEASE grouping');
      return { duplicate: false, revisions, ...(settled.length && { settled }) };
    } catch (failure) {
      if (!isTerminalFailure(failure)) throw failure;
      db.exec('ROLLBACK TO grouping; RELEASE grouping;');
      threads.rewind(mark);
      rememberBatch.run(scope, 'batch', id, failure.code);
      if (fresh) remember.run(scope, failure.code, operationIds);
      return { rejection: failure };
    }
  };
}
