import { drawCurtains, isLaidOn } from './outline-covered-view.mjs';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const actions = new Set(['hide', 'reveal']);
/** Ce qui place un objet : le changer peut le sortir de dessous un rideau, ou découvrir ce qu’il portait. */
const placeFields = ['x', 'y', 'w', 'h', 'rotation', 'rotationActive', 'frameParentId', 'fromId', 'toId'];
const stepHidden = message => new RequestError(409, 'presentation_outline_step_hidden', message);

export function outlineCoverInput(value) {
  const { draftScope, objectId, generation, action } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !Number.isSafeInteger(generation) || !actions.has(action)) {
    throw invalid('Masquage d’étape invalide.');
  }
  return { draftScope: identifier(draftScope), objectId: identifier(objectId), generation, action };
}

/** Une étape masquée est un rideau commun à toutes les personnes du tableau, pas un droit d’accès : son contenu leur est toujours transmis. */
export function createOutlineCovers(db, { transaction, writeBoard, liveSteps, saveOutline }) {
  const facesCurtain = db.prepare(`SELECT 1 FROM boards board JOIN board_presentation_outlines outline ON outline.board_id = board.id
    WHERE board.id = ? AND board.owner_id IS NOT ? AND instr(outline.steps, '"hidden":true')`);
  const oneObject = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND id = ? AND deleted = 0');
  const allObjects = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0');
  const hiddenFromMember = db.prepare(`SELECT 1 FROM boards board
    JOIN board_presentation_outlines outline ON outline.board_id = board.id
    JOIN json_each(outline.steps) rank ON json_extract(rank.value, '$.id') = :objectId AND json_extract(rank.value, '$.hidden')
    JOIN board_objects item ON item.board_id = board.id AND item.id = :objectId AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE board.id = :boardId AND board.owner_id IS NOT :userId AND instr(outline.steps, '"hidden":true')`);
  const deletedCovers = db.prepare(`SELECT item.id, item.created_revision AS generation, json_extract(rank.value, '$.kind') AS kind, 1 AS hidden
    FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank ON json_extract(rank.value, '$.hidden')
    CROSS JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation') AND item.deleted = 1
    WHERE outline.board_id = ? AND instr(outline.steps, '"hidden":true') ORDER BY rank.key`);
  const restored = new Set();
  const storedSteps = db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?');
  // Sans le filtre des étapes présentables : grouper ou convertir l’objet ne doit pas ôter son cache.
  const list = boardId => liveSteps(boardId).filter(step => step.hidden).map(({ id, generation }) => ({ id, generation }));

  return {
    list,
    /** Étapes masquées dont l’objet est supprimé : le plan les garde, sans les montrer, pour le jour où l’on annule. */
    deleted: boardId => deletedCovers.all(boardId),
    /** Supprimer une étape masquée l’ôte du plan : comme la retirer, c’est au propriétaire d’en décider. */
    requireDeletable(boardId, userId, objectId) {
      if (hiddenFromMember.get({ boardId, userId, objectId })) {
        throw stepHidden('Cette étape est masquée. Seul le propriétaire peut la supprimer.');
      }
    },
    /**
     * Sortir un contenu de dessous un rideau, c’est le révéler : seul le propriétaire le peut. Rend de quoi surveiller une écriture,
     * ou rien si elle ne peut rien découvrir. `watch` se demande avant chaque objet écrit, sans `next` s’il est supprimé ; `check` une fois
     * à la fin, car une zone et son contenu bougent ensemble.
     */
    guard(boardId, userId, patch) {
      if (patch && !placeFields.some(field => Object.hasOwn(patch, field)) || !facesCurtain.get(boardId, userId)) return null;
      const read = id => {
        const row = oneObject.get(boardId, id);
        return row && JSON.parse(row.payload);
      };
      const curtains = () => drawCurtains(list(boardId).flatMap(({ id }) => read(id) ?? []), read);
      const before = curtains();
      const seen = new Set();
      const watched = new Set();
      // Le tableau ne se parcourt que si une étape masquée bouge ou si un contenu masqué disparaît, et une seule fois.
      let scene;
      const watchOthers = dependsOnObject => {
        scene ??= allObjects.all(boardId).map(({ payload }) => JSON.parse(payload));
        for (const other of scene) if (!seen.has(other.id) && dependsOnObject(other)) watched.add(other.id);
      };
      return {
        watch(object, next) {
          if (seen.has(object.id) || next && placeFields.every(field => (object[field] ?? null) === (next[field] ?? null))) return;
          seen.add(object.id);
          if (before.has(object.id)) {
            // Une étape masquée le reste où qu’elle aille ; ce qui est posé dessus, lui, pourrait se découvrir.
            watchOthers(other => !before.has(other.id) && !before.nested(other) && isLaidOn(other, object));
          } else if (before.hides(object)) {
            if (next) watched.add(object.id);
            else watchOthers(({ fromId, toId }) => fromId === object.id || toId === object.id);
          }
        },
        check() {
          if (!watched.size) return;
          const after = curtains();
          for (const id of watched) {
            const object = read(id);
            if (object && !after.hides(object)) throw stepHidden('Cet objet est sous une étape masquée. Seul le propriétaire peut l’en sortir.');
          }
        },
      };
    },
    /**
     * Un contenu supprimé sous un rideau, avec son étape ou sans elle, ne se récupère pas à découvert. `saved` est l’objet avant sa suppression,
     * `object` tel qu’il reviendrait ; `read` rend un objet du tableau, ou ce qu’il était avant d’être supprimé.
     */
    requireRecoverable(boardId, userId, saved, object, read) {
      if (!facesCurtain.get(boardId, userId)) return;
      const steps = covers => covers.flatMap(({ id }) => read(id) ?? []);
      const [live, lost] = [steps(list(boardId)), steps(deletedCovers.all(boardId))];
      // Une étape masquée revient avec son rideau.
      if (lost.some(step => step.id === saved.id) || !drawCurtains([...live, ...lost], read).hides(saved) || drawCurtains(live, read).hides(object)) return;
      throw stepHidden('Cet objet était sous une étape masquée. Seul le propriétaire peut le récupérer.');
    },
    /** Annuler une suppression ne révèle rien : l’objet rétabli reprend son étape masquée. */
    restore(boardId, objectId, formerGeneration, generation) {
      const stored = storedSteps.get(boardId)?.steps;
      if (!stored?.includes('"hidden":true')) return;
      const steps = JSON.parse(stored);
      const former = steps.find(step => step.id === objectId && step.generation === formerGeneration && step.hidden);
      if (!former) return;
      saveOutline(boardId, steps.map(step => step === former ? { ...step, generation } : step));
      restored.add(boardId);
    },
    /** Rideaux à annoncer avant les objets que l’on vient de rétablir ; rien si aucun n’en portait. */
    takeRestored(boardId) {
      return restored.delete(boardId) ? list(boardId) : undefined;
    },
    set(boardId, userId, { draftScope, objectId, generation, action }, principal, breakoutActive) {
      return transaction(() => {
        const board = writeBoard(boardId, userId, draftScope, principal, breakoutActive);
        if (board.role !== 'owner') {
          throw new RequestError(403, 'presentation_outline_cover_forbidden', 'Seul le propriétaire masque et révèle une étape.');
        }
        const steps = liveSteps(boardId);
        const target = steps.find(step => step.id === objectId && step.generation === generation);
        if (!target) {
          throw new RequestError(409, 'presentation_outline_object_changed', 'Cette étape ne fait plus partie du plan.');
        }
        const hidden = action === 'hide';
        const changed = Boolean(target.hidden) !== hidden;
        if (changed) saveOutline(boardId, steps.map(step => step === target ? { ...step, hidden } : step));
        return { changed, covers: list(boardId) };
      });
    },
  };
}

/** Retirer une étape masquée la montrerait à tout le monde : c’est donc la révéler. */
export function requireRevealed(step, role) {
  if (step?.hidden && role !== 'owner') {
    throw new RequestError(403, 'presentation_outline_step_hidden', 'Cette étape est masquée. Seul le propriétaire peut la révéler ou la retirer du plan.');
  }
}
