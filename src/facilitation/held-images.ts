import type { BoardObject } from '../model';
import type { RecoveredScene } from '../versions/recovered-scene';

/** Images demandées pendant une manche privée. Elles restent dans cette page : la personne les posera à la fin. */
export function holdImages(held: RecoveredScene | undefined, images: readonly BoardObject[]): RecoveredScene {
  const before = held?.scene.objects ?? [];
  // À la suite, puis à la ligne : une longue rangée ne tiendrait pas dans un petit canevas.
  const last = before.at(-1);
  const wrap = last && last.x + last.w - Math.min(...before.map(({ x }) => x)) > 1200;
  const right = !last ? 0 : wrap ? Math.min(...before.map(({ x }) => x)) : last.x + last.w + 24;
  const top = !last ? 0 : wrap ? Math.max(...before.map(({ y, h }) => y + h)) + 24 : last.y;
  const [left, above] = [Math.min(...images.map(({ x }) => x)), Math.min(...images.map(({ y }) => y))];
  // Ni zone, ni groupe, ni lien : la manche a pu les changer.
  const added = images.map(({ frameParentId: _area, groupId: _group, ...image }) => ({ ...image, id: crypto.randomUUID(),
    ...(before.length && { x: image.x - left + right, y: image.y - above + top }) }));
  const objects = [...before, ...added];
  const span = (axis: 'x' | 'y', size: 'w' | 'h') => Math.max(...objects.map(object => object[axis] + object[size])) - Math.min(...objects.map(object => object[axis]));
  return { scene: { ...held?.scene, objects, textFormats: held?.scene.textFormats ?? [] }, w: span('x', 'w'), h: span('y', 'h'), losses: held?.losses ?? [] };
}

export const imagesAfterRound = (count: number) => `Les images se posent après le mode privé. ${count > 1 ? 'Les vôtres sont gardées : vous pourrez les poser' : 'La vôtre est gardée : vous pourrez la poser'} à la fin, sans fermer cette page.`;
/** Ce qu’un ajout refusé contenait d’autre que des images. */
export const restAfterRound = 'Le reste de l’ajout n’a pas été gardé.';
export const mixedAfterRound = 'Les images se posent après le mode privé : rien n’a été ajouté. Recommencez sans elles, ou à la fin.';
