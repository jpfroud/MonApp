/**
 * Longues listes de mots d’une autre langue, comme les noms des icônes : `src/i18n/<langue>/words/<liste>.json`.
 * Elles ne se chargent qu’avec ce qui s’en sert, par `loadWords` de `language.ts`. Ce fichier ne dépend de rien, pour servir aussi aux essais Node.
 */
export type Words = Readonly<Record<string, string>>;

const lists = new Map<string, Words>();
export const installWords = (list: string, words: Words) => { lists.set(list, words); };

/** Vide en français, dont les mots sont écrits dans le code. */
export const words = (list: string): Words => lists.get(list) ?? {};
