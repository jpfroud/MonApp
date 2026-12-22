import { rotatedShapeBounds } from './shape-rotation.mjs';
import { coordinate, identifier, invalid, isRecord } from './validation.mjs';

const pointPattern = /^canvas-point_(0|-?[1-9]\d{0,8})_(0|-?[1-9]\d{0,8})(?::([A-Za-z0-9][A-Za-z0-9_.:-]*))?$/;
const pointLimit = 1e8;
const integer = value => Math.round(coordinate(value, pointLimit)) + 0;

// Un point libre tient dans `comments.object_id`, colonne sans clé étrangère : la version précédente le conserve et sait y répondre.
export function encodeCommentPoint(position) {
  if (!isRecord(position) || Object.keys(position).length !== 2) throw invalid('Position du commentaire invalide.');
  return `canvas-point_${integer(position.x)}_${integer(position.y)}`;
}

export function decodeCommentPoint(place) {
  const match = typeof place === 'string' ? pointPattern.exec(place) : null;
  if (!match) return null;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return Math.abs(x) <= pointLimit && Math.abs(y) <= pointLimit ? { x, y } : null;
}

/** Une réponse peut rappeler la place de son fil, telle que l’API l’a donnée. */
export function sameCommentPlace(given, stored) {
  return given === stored || Boolean(decodeCommentPoint(given) && stored?.startsWith(`${given}:`));
}

/** Où un fil reste quand son objet disparaît : sous la pointe de sa pastille à 100 %, ou au milieu d’une ligne entre les objets qu’elle relie. */
export function departurePoint(object, linkedObject) {
  if (!['line', 'arrow', 'connector'].includes(object.type)) {
    const { x, y, w, h } = rotatedShapeBounds(object);
    return { x: x + w - Math.min(12, w / 3), y: y + Math.min(48, h) };
  }
  const [start = { x: 0, y: 0 }, end = { x: object.w, y: object.h }] = object.points ?? [];
  const [from, to] = [[object.fromId, start], [object.toId, end]].map(([id, point]) => {
    const linked = id ? linkedObject(id) : undefined;
    return linked ? { x: linked.x + linked.w / 2, y: linked.y + linked.h / 2 } : { x: object.x + point.x, y: object.y + point.y };
  });
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

/**
 * Fils d’un objet supprimé. Ils gardent sa place, suivie de son identifiant : si la suppression est annulée,
 * ils retrouvent l’objet. `objectById` lit un objet présent, `move` écrit la nouvelle place d’un commentaire,
 * `publish` part après la transaction.
 */
export function createObjectThreads(db, { objectById, move, publish }) {
  const commentPlaces = db.prepare('SELECT id, object_id AS place FROM comments WHERE board_id = ? AND object_id IS NOT NULL');
  const boards = new Map();
  const moved = [];
  /** Objets supprimés par la transaction en cours : une ligne qui part avec eux se dessinait encore entre leurs places. */
  const gone = new Map();
  const inside = value => Math.max(-pointLimit, Math.min(pointLimit, value));

  /** Une lecture par tableau et par transaction, quel que soit le nombre d’objets supprimés ou rétablis. */
  function threadsOf(boardId) {
    let threads = boards.get(boardId);
    if (!threads) {
      threads = { attached: new Map(), left: new Map() };
      for (const { id, place } of commentPlaces.iterate(boardId)) {
        const [group, objectId] = decodeCommentPoint(place) ? [threads.left, pointPattern.exec(place)[3]] : [threads.attached, place];
        if (objectId === undefined) continue;
        if (!group.has(objectId)) group.set(objectId, []);
        group.get(objectId).push(id);
      }
      boards.set(boardId, threads);
    }
    return threads;
  }

  function transfer(boardId, objectId, from, to, place) {
    const ids = from.get(objectId);
    if (!ids) return;
    from.delete(objectId);
    to.set(objectId, ids);
    for (const id of ids) {
      move(boardId, id, place);
      moved.push([boardId, id]);
    }
  }

  return {
    begin() {
      boards.clear();
      gone.clear();
      moved.length = 0;
    },
    /** `mark` et `rewind` suivent un point de retour de la base : un lot refusé n’a déplacé aucun fil. */
    mark: () => moved.length,
    rewind(count) {
      boards.clear();
      gone.clear();
      moved.length = count;
    },
    leave(boardId, object) {
      const { attached, left } = threadsOf(boardId);
      gone.set(`${boardId}/${object.id}`, object);
      if (!attached.has(object.id)) return;
      const { x, y } = departurePoint(object, id => objectById(boardId, id) ?? gone.get(`${boardId}/${id}`));
      transfer(boardId, object.id, attached, left, `${encodeCommentPoint({ x: inside(x), y: inside(y) })}:${object.id}`);
    },
    rejoin(boardId, objectId) {
      const { attached, left } = threadsOf(boardId);
      transfer(boardId, objectId, left, attached, objectId);
    },
    commit() {
      boards.clear();
      gone.clear();
      const changes = Map.groupBy(moved.splice(0), ([boardId]) => boardId);
      for (const [boardId, entries] of changes) publish(boardId, [...new Set(entries.map(([, id]) => id))]);
    },
  };
}

export function commentPlaceInput({ objectId, position }) {
  if (position != null) {
    if (objectId != null) throw invalid('Un commentaire se pose sur un objet ou à un point, pas les deux.');
    return encodeCommentPoint(position);
  }
  if (objectId == null) return null;
  const id = identifier(objectId);
  if (decodeCommentPoint(id)) throw invalid('Identifiant invalide.');
  return id;
}

export function commentMoveInput(place) {
  const next = isRecord(place) && Object.keys(place).length === 1 ? commentPlaceInput(place) : null;
  if (next === null) throw invalid('Nouvelle place du commentaire invalide.');
  return next;
}

export function commentPlaceSummary(place) {
  const position = decodeCommentPoint(place);
  return position ? { objectId: null, position } : { objectId: place };
}
