import { drawCurtains } from './outline-covered-view.mjs';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const actions = new Set(['hide', 'reveal']);
/** Chaque écriture d’un participant et chaque lecture publique comparent le tableau à toutes les étapes masquées. */
export const hiddenStepLimit = 200;
/** Ce qui place un objet ou dessine son contour : le changer peut l’ôter d’un rideau, l’y glisser, ou déplacer ce rideau. */
const placeFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'type', 'shape', 'frameParentId', 'fromId', 'toId'];
const stepHidden = message => new RequestError(409, 'presentation_outline_step_hidden', message);
const revealFirst = cause => stepHidden(`${cause} Une personne qui anime le tableau doit d’abord révéler l’étape.`);

export function outlineCoverInput(value) {
  const { draftScope, objectId, generation, action } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !Number.isSafeInteger(generation) || !actions.has(action)) {
    throw invalid('Masquage d’étape invalide.');
  }
  return { draftScope: identifier(draftScope), objectId: identifier(objectId), generation, action };
}

/**
 * Une étape masquée est un rideau commun à toutes les personnes du tableau, pas un droit d’accès : son contenu leur est toujours transmis.
 * `mayReveal` dit si une personne peut l’ouvrir. Pour les autres, aucun geste ne change ce qu’il cache.
 */
export function createOutlineCovers(db, { transaction, writeBoard, liveSteps, linkedCopy, saveOutline, mayReveal, recordEvent, readableElsewhere }) {
  const hasCurtain = db.prepare(`SELECT 1 FROM board_presentation_outlines WHERE board_id = ? AND instr(steps, '"hidden":true')`);
  const facesCurtain = (boardId, userId) => Boolean(hasCurtain.get(boardId)) && !mayReveal(boardId, userId);
  // Sans le filtre des étapes présentables : grouper ou convertir l’objet ne doit pas ôter son cache.
  const hiddenSteps = (columns, deleted) => db.prepare(`SELECT item.id, item.created_revision AS generation, ${columns}
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank ON json_extract(rank.value, '$.hidden')
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation') AND item.deleted = ${deleted}
    WHERE outline.board_id = ? AND instr(outline.steps, '"hidden":true') ORDER BY rank.key`);
  const liveCovers = hiddenSteps('item.payload', 0);
  const deletedCovers = hiddenSteps(`json_extract(rank.value, '$.kind') AS kind, 1 AS hidden`, 1);
  const oneObject = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
  const allObjects = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0');
  const storedSteps = db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?');
  const restored = new Set();
  const live = boardId => liveCovers.all(boardId).filter(({ id, generation }) => !linkedCopy(boardId, id, generation));
  const list = boardId => live(boardId).map(({ id, generation }) => ({ id, generation }));
  const curtains = (boardId, read) => drawCurtains(live(boardId).map(({ payload }) => JSON.parse(payload)), read);
  const reader = boardId => id => {
    const row = oneObject.get(boardId, id);
    return row && JSON.parse(row.payload);
  };

  function requireRoom(boardId, message) {
    if (live(boardId).length >= hiddenStepLimit) {
      throw new RequestError(409, 'presentation_outline_hidden_limit', `Le plan masque déjà ${hiddenStepLimit} étapes. ${message}`);
    }
  }

  return {
    list,
    /** Étapes masquées dont l’objet est supprimé : le plan les garde, sans les montrer, pour le jour où l’on annule. */
    deleted: boardId => deletedCovers.all(boardId),
    /**
     * Masquer et révéler reviennent à qui peut ouvrir un rideau. Le geste d’une autre personne laisse caché ce qui l’était et visible
     * le reste : elle ne découvre rien, n’efface rien sans le voir, et peut toujours revenir en arrière. Rend de quoi surveiller une
     * écriture, ou rien si elle ne peut rien y changer. `watch` se demande avant chaque objet écrit, sans `next` s’il est supprimé ;
     * `check` une fois à la fin, car une zone et son contenu bougent ensemble.
     */
    guard(boardId, userId, patch) {
      if (patch && !placeFields.some(field => Object.hasOwn(patch, field)) || !facesCurtain(boardId, userId)) return null;
      const read = reader(boardId);
      const before = curtains(boardId, read);
      const wasHidden = new Map();
      const remember = object => { if (!wasHidden.has(object.id)) wasHidden.set(object.id, before.hides(object, wasHidden)); };
      const readBoard = () => allObjects.all(boardId).map(({ payload }) => JSON.parse(payload));
      let wholeBoard = false;
      return {
        watch(object, next) {
          const step = before.has(object.id);
          if (!next) {
            if (step) throw revealFirst('Cette étape est masquée.');
            if (before.holds(object)) throw revealFirst('Cet objet est sous une étape masquée.');
            return;
          }
          if (placeFields.every(field => (object[field] ?? null) === (next[field] ?? null))) return;
          remember(object);
          // Une étape masquée qui bouge, ou une zone cachée que l’on détache, peut changer l’état de tout le tableau.
          const detached = object.type === 'frame' && (object.frameParentId ?? null) !== (next.frameParentId ?? null);
          if (wholeBoard || !step && !(detached && wasHidden.get(object.id))) return;
          wholeBoard = true;
          const scene = readBoard();
          // Une liaison se juge sur ses bouts, retenus avant elle.
          for (const other of scene.toSorted((a, b) => Number(Boolean(a.fromId || a.toId)) - Number(Boolean(b.fromId || b.toId)))) remember(other);
        },
        check() {
          if (!wasHidden.size) return;
          const scene = wholeBoard && new Map(readBoard().map(object => [object.id, object]));
          const current = scene ? id => scene.get(id) : read;
          const after = scene ? curtains(boardId, current) : before;
          for (const [id, hidden] of wasHidden) {
            const object = current(id);
            if (!object || after.hides(object) === hidden) continue;
            throw revealFirst(hidden ? 'Ce geste découvrirait un contenu que le plan masque.' : 'Ce geste cacherait un contenu sous une étape masquée.');
          }
        },
      };
    },
    /**
     * Un contenu supprimé sous un rideau, avec son étape ou sans elle, ne se récupère pas à découvert. `saved` est l’objet avant sa suppression,
     * `object` tel qu’il reviendrait ; `readFormer` rend un objet du tableau, ou ce qu’il était avant d’être supprimé.
     */
    requireRecoverable(boardId, userId, saved, object, readFormer) {
      if (!facesCurtain(boardId, userId)) return;
      const lost = deletedCovers.all(boardId).flatMap(({ id }) => readFormer(id) ?? []);
      // Une étape masquée revient avec son rideau.
      if (lost.some(step => step.id === saved.id)) return;
      const steps = live(boardId).map(({ payload }) => JSON.parse(payload));
      if (!drawCurtains([...steps, ...lost], readFormer).hides(saved) || drawCurtains(steps, reader(boardId)).hides(object)) return;
      throw stepHidden('Cet objet était sous une étape masquée. Seules les personnes qui animent le tableau peuvent le récupérer.');
    },
    /** Annuler une suppression ne révèle rien : l’objet rétabli reprend son étape masquée. */
    restore(boardId, objectId, formerGeneration, generation) {
      const stored = storedSteps.get(boardId)?.steps;
      if (!stored?.includes('"hidden":true')) return;
      const steps = JSON.parse(stored);
      const former = steps.find(step => step.id === objectId && step.generation === formerGeneration && step.hidden);
      if (!former) return;
      requireRoom(boardId, 'Révélez-en une avant de rétablir celle-ci.');
      saveOutline(boardId, steps.map(step => step === former ? { ...step, generation } : step));
      restored.add(boardId);
    },
    /** Rideaux à annoncer avant les objets que l’on vient de rétablir ; rien si aucun n’en portait. */
    takeRestored(boardId) {
      return restored.delete(boardId) ? list(boardId) : undefined;
    },
    set(boardId, userId, { draftScope, objectId, generation, action }, principal, breakoutActive) {
      return transaction(() => {
        writeBoard(boardId, userId, draftScope, principal, breakoutActive);
        const steps = liveSteps(boardId);
        const target = steps.find(step => step.id === objectId && step.generation === generation);
        if (!target) {
          throw new RequestError(409, 'presentation_outline_object_changed', 'Cette étape ne fait plus partie du plan.');
        }
        const hidden = action === 'hide';
        const changed = Boolean(target.hidden) !== hidden;
        if (changed) {
          if (hidden) requireRoom(boardId, 'Révélez-en une avant de masquer celle-ci.');
          saveOutline(boardId, steps.map(step => step === target ? { ...step, hidden } : step));
          recordEvent(boardId, hidden ? 'board.outline_step.hidden' : 'board.outline_step.revealed', userId);
        }
        // Ce qui a été ouvert avant continue de montrer l’étape : la personne qui masque doit le savoir.
        return { changed, covers: list(boardId), ...(hidden && readableElsewhere(boardId) && { readableElsewhere: true }) };
      });
    },
  };
}
