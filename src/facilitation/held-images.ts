import type { BoardObject } from '../model';
import type { RecoveredScene } from '../versions/recovered-scene';

/** Images et tableaux demandés pendant une manche privée. Ils restent dans cette page : la personne les posera à la fin. */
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

/** Ce qui attend la fin d’une manche : une image ou un tableau ne tient pas dans une note privée. */
export const waitsForRound = (object: BoardObject) => object.type === 'image' && Boolean(object.url) || object.type === 'table';

/** Nom de ce qui attend : « image », « tableau », ou « objet » s’il y a des deux. */
export function heldNames(objects: readonly BoardObject[]) {
  const tables = objects.filter(({ type }) => type === 'table').length;
  const [one, many] = !tables ? ['image', 'images'] : tables === objects.length ? ['tableau', 'tableaux'] : ['objet', 'objets'];
  return { one, many, feminine: !tables };
}

export function afterRound(objects: readonly BoardObject[]) {
  const { many, feminine } = heldNames(objects);
  const what = many === 'objets' ? 'Les images et les tableaux' : `Les ${many}`;
  const kept = objects.length > 1 ? `Les vôtres sont ${feminine ? 'gardées' : 'gardés'} : vous pourrez les poser`
    : feminine ? 'La vôtre est gardée : vous pourrez la poser' : 'Le vôtre est gardé : vous pourrez le poser';
  return `${what} se posent après le mode privé. ${kept} à la fin, sans fermer cette page.`;
}
/** Ce qu’un ajout refusé contenait d’autre. */
export const restAfterRound = 'Le reste de l’ajout n’a pas été gardé.';
export const mixedAfterRound = 'Les images et les tableaux se posent après le mode privé : rien n’a été ajouté. Recommencez sans eux, ou à la fin.';
