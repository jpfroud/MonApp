import { invalid, RequestError, validateCardDependencyShape } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const cardDependencyLimit = 2048;
const fromCard = "json_extract(payload, '$.fromId')";
const toCard = "json_extract(payload, '$.toId')";
const active = "deleted = 0 AND json_type(payload, '$.cardDependency') = 'true'";
const pairIndex = 'board_card_dependencies_pair';
const targetIndex = 'board_card_dependencies_target';
const isOriginalCard = object => object.type === 'card' && !Object.hasOwn(object, 'cardMirrorOf');

export const cardDependencySchema = `
  CREATE UNIQUE INDEX IF NOT EXISTS ${pairIndex}
    ON board_objects(board_id, ${fromCard}, ${toCard}) WHERE ${active};
  CREATE INDEX IF NOT EXISTS ${targetIndex}
    ON board_objects(board_id, ${toCard}) WHERE ${active};
`;

const rejectionMessages = new Map([
  ['card_dependency_endpoint', phrase('Les deux cartes d’origine doivent être présentes sur ce tableau.')],
  ['card_dependency_exists', phrase('Cette dépendance entre les deux cartes existe déjà.')],
  ['card_dependency_cycle', phrase('Cette dépendance créerait un cycle entre les cartes.')],
  ['card_dependency_immutable', phrase('Supprimez le connecteur de dépendance avant de relier d’autres cartes.')],
  ['card_dependency_limit', phrase('Ce tableau accepte jusqu’à {max} dépendances entre cartes.', { max: cardDependencyLimit })],
  ['card_has_dependencies', phrase('Retirez les dépendances de cette carte avant de la supprimer.')],
]);

export const isCardDependencyRejection = code => rejectionMessages.has(code);

export function cardDependencyRejection(code) {
  const message = rejectionMessages.get(code);
  return message ? new RequestError(409, code, message) : undefined;
}

export function validateCardDependencyArchive(objects) {
  const edges = objects.filter(object => Object.hasOwn(object, 'cardDependency'));
  if (!edges.length) return;
  if (edges.length > cardDependencyLimit) throw invalid(rejectionMessages.get('card_dependency_limit'));
  const originalCards = new Set(objects.filter(isOriginalCard).map(object => object.id));
  const outgoing = new Map();
  const incoming = new Map();
  for (const edge of edges) {
    validateCardDependencyShape(edge);
    const { fromId, toId } = edge;
    if (!originalCards.has(fromId) || !originalCards.has(toId)) throw invalid(rejectionMessages.get('card_dependency_endpoint'));
    let successors = outgoing.get(fromId);
    if (!successors) outgoing.set(fromId, successors = new Set());
    if (successors.has(toId)) throw invalid(rejectionMessages.get('card_dependency_exists'));
    successors.add(toId);
    if (!incoming.has(fromId)) incoming.set(fromId, 0);
    incoming.set(toId, (incoming.get(toId) ?? 0) + 1);
  }
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  // Each reached node releases its successors once, regardless of the input order or depth.
  for (let index = 0; index < ready.length; index++) {
    for (const successor of outgoing.get(ready[index]) ?? []) {
      const remaining = incoming.get(successor) - 1;
      incoming.set(successor, remaining);
      if (!remaining) ready.push(successor);
    }
  }
  if (ready.length !== incoming.size) throw invalid(rejectionMessages.get('card_dependency_cycle'));
}

export function createCardDependencies(db, readBoardObject) {
  const outgoing = `FROM board_objects INDEXED BY ${pairIndex} WHERE board_id = ? AND ${active}`;
  const incoming = `FROM board_objects INDEXED BY ${targetIndex} WHERE board_id = ? AND ${active}`;
  const duplicate = db.prepare(`SELECT 1 ${outgoing} AND ${fromCard} = ? AND ${toCard} = ? LIMIT 1`);
  const incident = db.prepare(`SELECT 1 ${outgoing} AND ${fromCard} = ?
    UNION ALL SELECT 1 ${incoming} AND ${toCard} = ? LIMIT 1`);
  const count = db.prepare(`SELECT COUNT(*) AS count ${outgoing}`);
  const wouldCycle = db.prepare(`WITH /* board ?1 */ RECURSIVE reachable(card_id) AS (
      SELECT ?
      UNION
      SELECT ${toCard} FROM reachable CROSS JOIN board_objects INDEXED BY ${pairIndex}
      WHERE board_id = ? AND ${active} AND ${fromCard} = reachable.card_id
    ) SELECT 1 FROM reachable WHERE card_id = ? LIMIT 1`);

  function liveCard(boardId, id) {
    const record = readBoardObject(boardId, id);
    if (!record || record.deleted) return null;
    const object = JSON.parse(record.payload);
    return isOriginalCard(object) ? { generation: record.created_revision, locked: object.locked === true } : null;
  }

  function requireUnlocked(...items) {
    if (items.some(item => item?.locked)) {
      throw new RequestError(409, 'object_locked', 'Déverrouillez le connecteur et les cartes concernées pour modifier cette dépendance.');
    }
  }

  return {
    create(boardId, connector, previous) {
      const { fromId, toId } = connector;
      const from = liveCard(boardId, fromId);
      const to = liveCard(boardId, toId);
      if (!from || !to) throw cardDependencyRejection('card_dependency_endpoint');
      requireUnlocked(from, to);
      if (previous) {
        // Deleted rows keep their creation revision but discard their payload. Imports start below zero.
        const originalGeneration = Math.max(0, previous.created_revision);
        if (from.generation > originalGeneration || to.generation > originalGeneration) {
          throw cardDependencyRejection('card_dependency_endpoint');
        }
      }
      if (duplicate.get(boardId, fromId, toId)) throw cardDependencyRejection('card_dependency_exists');
      if (count.get(boardId).count >= cardDependencyLimit) throw cardDependencyRejection('card_dependency_limit');
      if (wouldCycle.get(toId, boardId, fromId)) throw cardDependencyRejection('card_dependency_cycle');
    },
    remove(boardId, object) {
      if (object.cardDependency === true) {
        requireUnlocked(object, liveCard(boardId, object.fromId), liveCard(boardId, object.toId));
      } else if (object.type === 'card' && incident.get(boardId, object.id, boardId, object.id)) {
        throw cardDependencyRejection('card_has_dependencies');
      }
    },
    update(object, patch) {
      if (Object.hasOwn(patch, 'fromId') || Object.hasOwn(patch, 'toId')) throw cardDependencyRejection('card_dependency_immutable');
      if (patch.locked !== false || Object.keys(patch).length !== 1) requireUnlocked(object);
    },
  };
}
