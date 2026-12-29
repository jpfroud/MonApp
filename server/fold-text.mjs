/**
 * Forme comparable d’un texte cherché, la même partout : sans accents ni casse, « œ » et « æ » en deux lettres,
 * une seule apostrophe, et tout blanc (espace insécable, retour à la ligne) ramené à une espace.
 */
export function foldText(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr').replaceAll('œ', 'oe').replaceAll('æ', 'ae')
    .replace(/[‘’ʼʹ＇]/gu, '\'').replace(/\s+/gu, ' ');
}
