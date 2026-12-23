import { RequestError } from './validation.mjs';

/**
 * Un croquis est un groupe d’au moins deux traits, et de rien d’autre. Le plan le tient par l’un d’eux : aucune donnée nouvelle, et une version
 * précédente garde cette étape sans la montrer. Un groupe d’une autre sorte, lui, n’entre pas dans le plan.
 */
export function createOutlineSketches(db) {
  const drawn = db.prepare(`
    SELECT json_extract(payload, '$.groupId') AS id, COUNT(*) AS strokes FROM board_objects
    -- La condition exacte de l’index des groupes : les autres objets, images comprises, ne se lisent pas.
    WHERE board_id = ? AND deleted = 0 AND json_type(payload, '$.groupId') = 'text'
    GROUP BY json_extract(payload, '$.groupId') HAVING MIN(json_extract(payload, '$.type') = 'pen') = 1
  `);
  const others = db.prepare(`
    SELECT id, created_revision AS generation FROM board_objects
    WHERE board_id = ? AND deleted = 0 AND json_type(payload, '$.groupId') = 'text' AND json_extract(payload, '$.groupId') = ?
      AND id <> ? AND json_extract(payload, '$.type') = 'pen' AND json_extract(payload, '$.opacity') IS NOT 0
    ORDER BY created_revision, id
  `);
  return {
    /** Traits qui peuvent tenir l’étape à la place de celui-ci, du plus ancien au plus récent. */
    others: (boardId, stroke) => others.all(boardId, stroke.groupId, stroke.id),
    /** Écarte les traits d’un groupe mêlé, et ne garde qu’une étape par croquis : celle qui est masquée, pour pouvoir la révéler, sinon la première. */
    settle(boardId, steps) {
      if (!steps.some(step => step.sketch)) return steps;
      const sketches = new Map(drawn.all(boardId).map(({ id, strokes }) => [id, strokes]));
      const kept = new Map();
      for (const step of steps) {
        if (step.placeable && sketches.get(step.sketch) > 1 && (!kept.has(step.sketch) || step.hidden && !kept.get(step.sketch).hidden)) kept.set(step.sketch, step);
      }
      return steps.map(step => {
        if (!step.sketch || !step.placeable) return step;
        // Le dernier trait d’un croquis redevient un dessin ordinaire.
        if (sketches.get(step.sketch) === 1) return { ...step, sketch: null };
        return kept.get(step.sketch) === step ? step : { ...step, placeable: 0, eligible: 0 };
      });
    },
    isSketch: (boardId, groupId) => drawn.all(boardId).some(({ id }) => id === groupId),
  };
}

/** Le rideau d’une étape suit son objet. Sur un croquis, il ne cacherait qu’un trait et laisserait lire les autres. */
export const sketchStaysVisible = () => new RequestError(409, 'presentation_outline_sketch_visible',
  'Un croquis ne se masque pas. Entourez-le d’une zone, puis masquez la zone.');
