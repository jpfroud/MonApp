import { RequestError } from './validation.mjs';

/**
 * Un croquis est un groupe fait seulement de traits. Le plan le tient par l’un d’eux : aucune donnée nouvelle, et une version
 * précédente garde cette étape sans la montrer. Un groupe d’une autre sorte, lui, n’entre pas dans le plan.
 */
export function createOutlineSketches(db) {
  const drawn = db.prepare(`
    SELECT json_extract(payload, '$.groupId') AS id FROM board_objects
    WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.groupId') IS NOT NULL
    GROUP BY 1 HAVING MIN(json_extract(payload, '$.type') = 'pen') = 1
  `);
  return {
    /** Écarte les traits d’un groupe mêlé, et ne garde qu’une étape par croquis : la première. */
    settle(boardId, steps) {
      if (!steps.some(step => step.sketch)) return steps;
      const sketches = new Set(drawn.all(boardId).map(({ id }) => id));
      return steps.map(step => !step.sketch || !step.placeable || sketches.delete(step.sketch) ? step : { ...step, placeable: 0, eligible: 0 });
    },
    isSketch: (boardId, groupId) => drawn.all(boardId).some(({ id }) => id === groupId),
  };
}

/** Le rideau d’une étape suit son objet. Sur un croquis, il ne cacherait qu’un trait et laisserait lire les autres. */
export const sketchStaysVisible = () => new RequestError(409, 'presentation_outline_sketch_visible',
  'Un croquis ne se masque pas. Entourez-le d’une zone, puis masquez la zone.');
