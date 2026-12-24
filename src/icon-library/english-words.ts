/** Mots de liaison de l’anglais, qui ne comptent pas dans une recherche. */
// hors traduction : mots de recherche, jamais affichés.
export const englishSmallWords = 'a an and at by for from in into is it its my of on or our the their to with your'.split(' ');

/** Même clé au singulier et au pluriel : box et boxes, battery et batteries, face et faces. */
export function englishSingular(word: string) {
  if (word.length < 4) return word;
  const bare = word.replace(/ies$/u, 'y').replace(/(s|x|z|ch|sh)es$/u, '$1').replace(/([^s])s$/u, '$1');
  return bare.length < 4 ? bare : bare.replace(/e$/u, '').replace(/y$/u, 'i');
}
