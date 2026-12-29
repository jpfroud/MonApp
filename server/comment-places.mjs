import { commentCurtain, curtainHolds, curtainSurface, underCurtain } from './comment-curtains.mjs';
import { transactionState } from './transaction-state.mjs';
import { gridTitleBand, shownFrame } from './frame-appearance.mjs';
import { drawCurtains, shownPlace } from './outline-covered-view.mjs';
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
    const { x, y, w, h } = shownPlace(object);
    return { x: x + w - Math.min(12, w / 3), y: y + Math.min(48, h) };
  }
  const [start = { x: 0, y: 0 }, end = { x: object.w, y: object.h }] = object.points ?? [];
  const [from, to] = [[object.fromId, start], [object.toId, end]].map(([id, point]) => {
    const linked = id ? linkedObject(id) : undefined;
    return linked ? { x: linked.x + linked.w / 2, y: linked.y + linked.h / 2 } : { x: object.x + point.x, y: object.y + point.y };
  });
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

/** Tout ce qui change la place d’un rideau, avec la hauteur du titre d’une grille. */
const curtainFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'turned', 'shape'];
const bySurface = (a, b) => curtainSurface(a.curtain) - curtainSurface(b.curtain);

/**
 * Fils d’un objet supprimé. Ils gardent sa place, suivie de son identifiant : si la suppression est annulée,
 * ils retrouvent l’objet. Un fil caché par une étape masquée le reste : il la suit quand elle bouge. Sous plusieurs, il tient à la plus petite.
 * `objectById` lit un objet présent, `hiddenSteps` les étapes masquées, `move` écrit la nouvelle place d’un commentaire,
 * `publish` part après la transaction.
 */
export function createObjectThreads(db, { objectById, hiddenSteps, move, publish, remember = () => {} }) {
  const commentPlaces = db.prepare('SELECT id, object_id AS place FROM comments WHERE board_id = ? AND object_id IS NOT NULL');
  const state = transactionState(db, () => ({
    boards: new Map(), moved: [],
    /** Objets supprimés par la transaction en cours : une ligne qui part avec eux se dessinait encore entre leurs places. */
    gone: new Map(),
    /** Étapes masquées de chaque tableau, leurs rideaux à cet instant, et ce qu’étaient avant la transaction celles qu’elle a changées de place. */
    steps: new Map(), curtains: new Map(), displaced: new Map(),
    /** Passages à retenir si la transaction s’enregistre. */
    passages: [],
  }));
  /**
   * Fils sur lesquels une étape masquée est passée en se déplaçant : comme un objet visible, ils gardent leur place et reparaissent après
   * elle. Tenus en mémoire : au pire, un redémarrage entre deux déplacements en fait des fils de l’étape. Commun aux transactions : chaque
   * fil du serveur en tient une copie, et `remember` annonce les changements aux autres.
   */
  const passedOver = new Set();
  const recall = passages => { for (const [passage, over] of passages) if (over) passedOver.add(passage); else passedOver.delete(passage); };
  const inside = value => Math.max(-pointLimit, Math.min(pointLimit, value));

  /** Une lecture par tableau et par transaction, quel que soit le nombre d’objets supprimés ou rétablis. */
  function threadsOf(boardId) {
    const { boards } = state();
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
    const { moved } = state();
    const ids = from.get(objectId);
    if (!ids) return;
    from.delete(objectId);
    to.set(objectId, ids);
    for (const id of ids) {
      move(boardId, id, place);
      moved.push([boardId, id]);
    }
  }

  function stepsOf(boardId) {
    const { steps } = state();
    if (!steps.has(boardId)) steps.set(boardId, new Set(hiddenSteps(boardId)));
    return steps.get(boardId);
  }

  const reader = boardId => id => objectById(boardId, id) ?? state().gone.get(`${boardId}/${id}`);

  /** Un objet caché qui dépasse de son étape, ou une liaison qui en sort, laisse ses fils sous le rideau. */
  function covered(boardId, object, point) {
    const { curtains } = state();
    if (!curtains.has(boardId)) {
      curtains.set(boardId, [...stepsOf(boardId)].flatMap(id => objectById(boardId, id) ?? [])
        .map(step => ({ curtain: commentCurtain(step), hides: drawCurtains([step], reader(boardId)).hides })).sort(bySurface));
    }
    const step = curtains.get(boardId).find(({ hides }) => hides(object));
    return step ? underCurtain(step.curtain, point) : point;
  }

  return {
    /** `mark` et `rewind` suivent un point de retour de la base : un lot refusé n’a déplacé aucun fil. */
    mark: () => state().moved.length,
    rewind(length) {
      const { boards, gone, curtains, moved } = state();
      for (const known of [boards, gone, curtains]) known.clear();
      moved.length = length;
    },
    leave(boardId, object) {
      const { gone, steps, curtains } = state();
      const { attached, left } = threadsOf(boardId);
      gone.set(`${boardId}/${object.id}`, object);
      if (steps.get(boardId)?.has(object.id)) curtains.delete(boardId);
      if (!attached.has(object.id)) return;
      const { x, y } = covered(boardId, object, departurePoint(object, reader(boardId)));
      transfer(boardId, object.id, attached, left, `${encodeCommentPoint({ x: inside(x), y: inside(y) })}:${object.id}`);
    },
    rejoin(boardId, objectId) {
      const { attached, left } = threadsOf(boardId);
      transfer(boardId, objectId, left, attached, objectId);
    },
    /** Ceux de ces objets supprimés dont un fil garde la place. */
    awaiting(boardId, objectIds) {
      const { left } = threadsOf(boardId);
      return objectIds.filter(id => left.has(id));
    },
    /** Avant chaque objet écrit : seule la place d’une étape masquée compte. */
    displace(boardId, object, next) {
      const { curtains, displaced } = state();
      curtains.delete(boardId);
      const key = `${boardId}/${object.id}`;
      if (displaced.has(key) || curtainFields.every(field => object[field] === next[field]) && gridTitleBand(object) === gridTitleBand(next)
        || !stepsOf(boardId).has(object.id)) return;
      displaced.set(key, { boardId, before: object });
    },
    /** Masquée ou révélée, une étape repart de ce qui est sous elle à cet instant. */
    restart(boardId, stepId) {
      const { passages } = state();
      for (const passage of passedOver) if (passage.startsWith(`${boardId}/${stepId}/`)) passages.push([passage, false]);
    },
    /** Passages retenus par un autre fil du serveur. */
    recall,
    /** Fin de la transaction ; rend ce qui reste à faire une fois qu’elle est enregistrée. Une étape masquée déplacée emporte les fils posés sous elle ; réduite, elle les garde dans ses bords. */
    settle() {
      const { displaced, moved, passages } = state();
      for (const boardId of new Set([...displaced.values()].map(entry => entry.boardId))) {
        const placed = [...stepsOf(boardId)].flatMap(id => {
          const after = objectById(boardId, id);
          if (!after) return [];
          const { before } = displaced.get(`${boardId}/${id}`) ?? { before: after };
          const [from, to] = [shownFrame(before), shownFrame(after)];
          const travels = from.w === to.w && from.h === to.h;
          return [{ id, curtain: commentCurtain(from), next: commentCurtain(to), dx: travels ? to.x - from.x : 0, dy: travels ? to.y - from.y : 0 }];
        }).sort(bySurface);
        for (const { id, place } of commentPlaces.all(boardId)) {
          const point = decodeCommentPoint(place);
          if (!point) continue;
          const passed = step => `${boardId}/${step.id}/${id}`;
          const step = placed.find(candidate => curtainHolds(candidate.curtain, point) && !passedOver.has(passed(candidate)));
          const { x, y } = step ? underCurtain(step.next, { x: point.x + step.dx, y: point.y + step.dy }) : point;
          const spot = { x: inside(x), y: inside(y) };
          for (const other of placed) {
            if (!curtainHolds(other.next, spot)) {
              if (passedOver.size && passedOver.has(passed(other))) passages.push([passed(other), false]);
            } else if (!curtainHolds(other.curtain, point)) passages.push([passed(other), true]);
          }
          const [, , , objectId] = pointPattern.exec(place);
          const next = encodeCommentPoint(spot) + (objectId === undefined ? '' : `:${objectId}`);
          if (next === place) continue;
          move(boardId, id, next);
          moved.push([boardId, id]);
        }
      }
      return () => {
        recall(passages);
        if (passages.length) remember(passages);
        const changes = Map.groupBy(moved, ([boardId]) => boardId);
        for (const [boardId, entries] of changes) publish(boardId, [...new Set(entries.map(([, id]) => id))]);
      };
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
