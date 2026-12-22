/** Côtés d’une image du tableau entier, du plus net au plus sûr. */
export const boardImageSides = [8_192, 4_096, 2_048] as const;

/** Rend la plus grande image possible : un navigateur à court de mémoire refuse les plus grandes, jamais l’export. */
export async function largestImage<T>(render: (side: number) => Promise<T>, sides: readonly number[] = boardImageSides): Promise<T> {
  for (const [index, side] of sides.entries()) {
    try { return await render(side); }
    catch (error) { if (index === sides.length - 1) throw error; }
  }
  throw new Error('Aucune taille d’image à essayer.');
}
