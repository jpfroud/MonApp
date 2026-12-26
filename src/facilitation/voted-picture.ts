import type { BoardObject } from '../model';

type Drawing = Pick<typeof import('../Canvas'), 'renderBoardImage' | 'boardExportArea'>;
type Input = Parameters<Drawing['renderBoardImage']>;

/** Part de la marge d’un export que la vignette n’a pas à garder. */
const trimmed = 24;

/** Objet d’un classement, dessiné comme sur le tableau ; une zone vient avec ce qu’elle contient. */
export function votedPicture(drawing: Drawing, scene: readonly BoardObject[], id: string, formats?: Input[1], tagColors?: Input[5]) {
  const object = scene.find(candidate => candidate.id === id);
  if (!object) return;
  const inside = new Set([id]);
  // Une zone peut en contenir une autre : on descend tant qu’un niveau ajoute quelque chose.
  for (let before = 0; object.type === 'frame' && before < inside.size;) {
    before = inside.size;
    for (const { id: child, frameParentId } of scene) if (frameParentId && inside.has(frameParentId)) inside.add(child);
  }
  const shown = scene.filter(candidate => inside.has(candidate.id));
  const { x, y, w, h } = drawing.boardExportArea(shown, scene);
  return drawing.renderBoardImage(shown, formats, scene, { x: x + trimmed, y: y + trimmed, w: w - 2 * trimmed, h: h - 2 * trimmed }, undefined, tagColors, { fill: null }, 320);
}
