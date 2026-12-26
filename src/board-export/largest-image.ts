import { t } from '../i18n/text.ts';
/** Côtés d’une image du tableau entier, du plus net au plus sûr. */
export const boardImageSides = [8_192, 4_096, 2_048] as const;

/**
 * Côté des plus grandes images de Mural. Il demande près de 800 Mo : un téléphone, un ordinateur modeste
 * ou un navigateur qui ne dit pas sa mémoire, comme Firefox et Safari, s’arrête à 8 192.
 */
const largestSide = 14_000;
export function fullPictureSides(): readonly number[] {
  const { deviceMemory = 0 } = navigator as Navigator & { deviceMemory?: number };
  return deviceMemory < 8 || globalThis.matchMedia?.('(pointer: coarse)').matches ? boardImageSides : [largestSide, ...boardImageSides];
}

/** Rend la plus grande image possible : un navigateur à court de mémoire refuse les plus grandes, jamais l’export. */
export async function largestImage<T>(render: (side: number) => Promise<T>, sides: readonly number[] = boardImageSides): Promise<T> {
  for (const [index, side] of sides.entries()) {
    try { return await render(side); }
    catch (error) { if (index === sides.length - 1) throw error; }
  }
  throw new Error(t('Aucune taille d’image à essayer.'));
}
