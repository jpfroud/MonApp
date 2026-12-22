import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const actions = new Set(['hide', 'reveal']);

export function outlineCoverInput(value) {
  const { draftScope, objectId, generation, action } = requireRecord(value);
  if (Object.keys(value).length !== 4 || !Number.isSafeInteger(generation) || !actions.has(action)) {
    throw invalid('Masquage d’étape invalide.');
  }
  return { draftScope: identifier(draftScope), objectId: identifier(objectId), generation, action };
}

/** Une étape masquée est un rideau commun à toutes les personnes du tableau, pas un droit d’accès : son contenu leur est toujours transmis. */
export function createOutlineCovers({ transaction, writeBoard, liveSteps, saveOutline }) {
  // Sans le filtre des étapes présentables : grouper ou convertir l’objet ne doit pas ôter son cache.
  const list = boardId => liveSteps(boardId).filter(step => step.hidden).map(({ id, generation }) => ({ id, generation }));

  return {
    list,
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
