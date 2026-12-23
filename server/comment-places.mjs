import { gridTitleBand, shownFrame } from './frame-appearance.mjs';
import { drawCurtains, shownPlace } from './outline-covered-view.mjs';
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

/** Points entiers que le rideau d’une étape cache ; la page juge un point sur le milieu de son pixel. */
function curtainOf(step) {
  const { x, y, w, h } = shownPlace(step);
  const side = (start, size) => ({ from: Math.ceil(Math.min(start, start + size) - .5), to: Math.floor(Math.max(start, start + size) - .5) });
  return { across: side(x, w), down: side(y, h) };
}

const held = (value, { from, to }) => Math.max(from, Math.min(to, value));
const holds = ({ across, down }, { x, y }) => held(x, across) === x && held(y, down) === y;
const surface = ({ across, down }) => (across.to - across.from) * (down.to - down.from);

/**
 * Fils d’un objet supprimé. Ils gardent sa place, suivie de son identifiant : si la suppression est annulée,
 * ils retrouvent l’objet. Un fil caché par une étape masquée le reste : il la suit quand elle bouge.
 * `objectById` lit un objet présent, `hiddenSteps` les étapes masquées, `move` écrit la nouvelle place d’un commentaire,
 * `publish` part après la transaction.
 */
export function createObjectThreads(db, { objectById, hiddenSteps, move, publish }) {
  const commentPlaces = db.prepare('SELECT id, object_id AS place FROM comments WHERE board_id = ? AND object_id IS NOT NULL');
  const boards = new Map();
  const moved = [];
  /** Objets supprimés par la transaction en cours : une ligne qui part avec eux se dessinait encore entre leurs places. */
  const gone = new Map();
  /** Étapes masquées de chaque tableau, et ce qu’étaient avant la transaction celles qu’elle a changées de place. */
  const curtains = new Map();
  const displaced = new Map();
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

  function stepsOf(boardId) {
    if (!curtains.has(boardId)) curtains.set(boardId, new Set(hiddenSteps(boardId)));
    return curtains.get(boardId);
  }

  /** Un objet caché qui dépasse de son étape, ou une liaison qui en sort, laisse ses fils sous le rideau. */
  function covered(boardId, object, point, read) {
    const steps = [...stepsOf(boardId)].flatMap(id => objectById(boardId, id) ?? []);
    if (!steps.length || !drawCurtains(steps, read).hides(object)) return point;
    const spots = steps.map(curtainOf).map(({ across, down }) => ({ x: held(point.x, across), y: held(point.y, down) }));
    const distance = ({ x, y }) => Math.hypot(x - point.x, y - point.y);
    return spots.reduce((nearest, spot) => distance(spot) < distance(nearest) ? spot : nearest);
  }

  return {
    begin() {
      for (const known of [boards, gone, curtains, displaced]) known.clear();
      moved.length = 0;
    },
    /** `mark` et `rewind` suivent un point de retour de la base : un lot refusé n’a déplacé aucun fil. */
    mark: () => ({ threads: moved.length, steps: displaced.size }),
    rewind({ threads, steps }) {
      for (const known of [boards, gone, curtains]) known.clear();
      for (const key of [...displaced.keys()].slice(steps)) displaced.delete(key);
      moved.length = threads;
    },
    leave(boardId, object) {
      const { attached, left } = threadsOf(boardId);
      gone.set(`${boardId}/${object.id}`, object);
      if (!attached.has(object.id)) return;
      const read = id => objectById(boardId, id) ?? gone.get(`${boardId}/${id}`);
      const { x, y } = covered(boardId, object, departurePoint(object, read), read);
      transfer(boardId, object.id, attached, left, `${encodeCommentPoint({ x: inside(x), y: inside(y) })}:${object.id}`);
    },
    rejoin(boardId, objectId) {
      const { attached, left } = threadsOf(boardId);
      transfer(boardId, objectId, left, attached, objectId);
    },
    /** Avant chaque objet écrit : seule la place d’une étape masquée compte. */
    displace(boardId, object, next) {
      const key = `${boardId}/${object.id}`;
      if (displaced.has(key) || ['x', 'y', 'w', 'h', 'rotation'].every(field => object[field] === next[field])
        && gridTitleBand(object) === gridTitleBand(next) || !stepsOf(boardId).has(object.id)) return;
      displaced.set(key, { boardId, before: object });
    },
    /** Fin de la transaction. Une étape masquée déplacée emporte les fils posés sous elle ; réduite, elle les garde dans ses bords. */
    settle() {
      for (const [boardId, steps] of Map.groupBy(displaced.values(), entry => entry.boardId)) {
        const changes = steps.flatMap(({ before }) => {
          const after = objectById(boardId, before.id);
          if (!after) return [];
          const [from, to] = [shownFrame(before), shownFrame(after)];
          const travels = from.w === to.w && from.h === to.h;
          return [{ from: curtainOf(from), to: curtainOf(to), dx: travels ? to.x - from.x : 0, dy: travels ? to.y - from.y : 0 }];
        }).sort((a, b) => surface(a.from) - surface(b.from));
        for (const { id, place } of changes.length ? commentPlaces.all(boardId) : []) {
          const point = decodeCommentPoint(place);
          const step = point && changes.find(({ from }) => holds(from, point));
          if (!step) continue;
          const [, , , objectId] = pointPattern.exec(place);
          const next = encodeCommentPoint({ x: inside(held(point.x + step.dx, step.to.across)), y: inside(held(point.y + step.dy, step.to.down)) })
            + (objectId === undefined ? '' : `:${objectId}`);
          if (next === place) continue;
          move(boardId, id, next);
          moved.push([boardId, id]);
        }
      }
    },
    commit() {
      for (const known of [boards, gone, curtains, displaced]) known.clear();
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
