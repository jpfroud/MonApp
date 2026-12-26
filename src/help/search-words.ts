import { foldSearch } from '../board-panels/fold-search';
import { language, t } from '../i18n/text.ts';
import { keyName, keyWords } from './key-names';

/** Mots d’une question qui ne disent rien du sujet, sans accents. Chaque langue écrit les siens. */
const fillers = new Set(t('a ai au aux avec c ce ces cet cette chose comment d dans de des deux dois du elle en est et etre faire fait faut il it j je l la le les leur ma me mes moi mon n ne nos notre on ou par pas peut peux plus pour pourquoi puis qu quand que quel quelle quelqu quelque qui quoi rien s sa se ses si son sont suis sur ta te tes ton tu un une veux vos votre voudrais y').split(' '));
/** Annoncent une touche sans dire laquelle, comme dans « touche espace ». */
const announcers = new Set(t('touche touches raccourci raccourcis').split(' '));

/** Sans accents ni majuscules ; « nœud » se tape aussi « noeud ». */
export const fold = (text: string) => foldSearch(text).replaceAll('œ', 'oe').replaceAll('æ', 'ae');
/** Le mot et ses autres nombres. En français, un x n’est un pluriel qu’après « au », « eu » ou « ou » : « voix » reste « voix ». */
const frenchForms = (word: string) => [word, word.length > 3 ? word.replace(/s$|(?<=[aeo]u)x$/u, '') : word];
/** « boxes » vient de « box », « replies » de « reply » ; « canvas » et « status » ne sont pas des pluriels. */
const englishForms = (word: string) => [word, word.length > 3 ? /[^aeiou]y$/u.test(word) ? word.replace(/y$/u, 'ies')
  : word.replace(/ies$/u, 'y').replace(/(?<=x|ch|sh|ss)es$|(?<![sui]|canva)s$/u, '') : word];
const forms = (word: string) => [...new Set(language === 'en' ? englishForms(word) : frenchForms(word))];
const plural = language === 'en' ? /s/u : /[sx]/u;

const inWord = /[\p{L}\p{N}]/u;
const outside = (text: string, index: number) => !inWord.test(text[index] ?? ' ');
/** Un mot trouvé dans un texte plié. `whole` : le mot lui-même, pluriel compris, et non le début d’un autre, comme « son » dans « sondage ». */
type Place = { from: number; to: number; whole: boolean };
/** « it » ne se trouve pas dans « trait » ; « notes » retrouve aussi « note », mais pas « noter ». Une lettre seule est une touche, jamais un mot. */
export function places(folded: string, word: string): Place[] {
  if (word.length === 1) return [];
  return forms(word).flatMap(wanted => {
    const at: Place[] = [];
    for (let from = folded.indexOf(wanted); from >= 0; from = folded.indexOf(wanted, from + 1)) {
      const end = from + wanted.length;
      const to = outside(folded, end) ? end : plural.test(folded[end]) && outside(folded, end + 1) ? end + 1 : 0;
      if (outside(folded, from - 1) && (to || wanted === word)) at.push({ from, to: to || end, whole: to > 0 });
    }
    return at;
  });
}

/** Un texte prêt à être cherché : ses lettres pliées et les touches qu’il nomme. */
export type Searchable = { folded: string; keys: ReadonlySet<string> };
export const searchable = (text: string, onMac: boolean): Searchable => ({
  folded: fold(text.replace(/`([^`]+)`/gu, (_, key: string) => keyName(key, onMac))), keys: new Set(keyWords(text, onMac)),
});
/** 0 : absent ; 1 : début d’un mot plus long ; 2 : le mot lui-même, ou une touche. */
export function found({ folded, keys }: Searchable, word: string) {
  if (keys.has(word)) return 2;
  const at = places(folded, word);
  return at.some(({ whole }) => whole) ? 2 : at.length ? 1 : 0;
}

/**
 * Les mots et les touches qu’une recherche demande. Coupée aux espaces, aux apostrophes et aux « + » de « ctrl+z » ; une touche tapée comme elle s’affiche, « ? » ou « 1. », se cherche telle quelle.
 * Une lettre seule, ou à côté d’autres touches comme dans « ctrl d », désigne une touche ; dans « revenir à 100 », elle ne compte pas.
 * Un mot composé qui n’est écrit nulle part se cherche par ses parties, comme « copier-coller ».
 */
export function searchWords(query: string, texts: readonly Searchable[]): string[] {
  const typed = fold(query).trim();
  const split = texts.some(({ keys }) => keys.has(typed)) ? [] : typed.split(/[^\p{L}\p{N}-]+|(?<!\p{L})-|-(?!\p{L})/u).filter(Boolean);
  const all = split.length ? split : [typed].filter(Boolean);
  const told = all.filter(word => !announcers.has(word));
  const asked = told.length ? told : all;
  const words = asked.filter(word => word.length > 1);
  if (words.every(word => texts.some(({ keys }) => keys.has(word)))) return [...new Set(asked)];
  const telling = words.filter(word => !fillers.has(word));
  return [...new Set(telling.length ? telling : words)].flatMap(word => {
    const parts = word.split('-').filter(part => part.length > 1 && !fillers.has(part));
    return parts.length && !texts.some(text => found(text, word)) ? parts : [word];
  });
}
