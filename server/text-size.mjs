/** Bornes d’une taille de texte choisie, communes au serveur et à la page. */
export const minimumTextSize = 8;
export const maximumTextSize = 256;

export function isChosenTextSize(value) {
  return typeof value === 'number' && value >= minimumTextSize && value <= maximumTextSize;
}
