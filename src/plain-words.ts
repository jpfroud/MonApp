/** Sans accents ni casse, pour que « ecran » retrouve « Écran » et « coeur » « Cœur ». */
export const plainWords = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').replaceAll('’', '\''); // hors traduction : une recherche plie les lettres de la même façon dans toutes les langues.
