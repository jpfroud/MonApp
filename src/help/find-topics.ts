import { foldSearch } from '../board-panels/fold-search';
import { keyName, mac } from './key-names';
import type { HelpTopic } from './topics';

export type FoundTopic = {
  topic: HelpTopic;
  /** Phrase qui répond le mieux, avec le nom des touches sur cet ordinateur. */
  excerpt: string;
  /** Mots retenus, à surligner. */
  words: readonly string[];
};

/** Mots d’une question qui ne disent rien du sujet. */
const fillers = new Set(('a ai au aux avec c ce ces cet cette chose comment d dans de des deux dois du elle en est et etre faire fait faut il it j je l la le les leur ma me mes moi mon n ne nos notre on'
  + ' ou par pas peut peux plus pour pourquoi puis qu quand que quel quelle quelqu quelque qui quoi rien s sa se ses si son sont suis sur ta te tes ton tu un une veux vos votre voudrais y').split(' '));

/** Sans accents ni majuscules ; « nœud » se tape aussi « noeud ». */
const fold = (text: string) => foldSearch(text).replaceAll('œ', 'oe').replaceAll('æ', 'ae');
/** Un x n’est un pluriel qu’après « au », « eu » ou « ou » : « voix » reste « voix ». */
const singular = (word: string) => word.length > 3 ? word.replace(/s$|(?<=[aeo]u)x$/u, '') : word;

/** Coupe aux espaces, aux apostrophes et aux « + » de « ctrl+z ». Un signe tapé seul, comme « ? », se cherche tel quel. */
export function splitQuery(query: string): string[] {
  const words = fold(query).split(/[^\p{L}\p{N}-]+|(?<!\p{L})-|-(?!\p{L})/u).filter(Boolean);
  return words.length ? words : [query.trim()].filter(Boolean);
}
export function searchWords(query: string): string[] {
  const all = splitQuery(query);
  const telling = all.filter(word => !fillers.has(word));
  return [...new Set(telling.length ? telling : all)];
}
/** Un mot composé qui n’est écrit nulle part se cherche par ses parties, comme « copier-coller ». */
export const knownWords = (words: readonly string[], texts: readonly string[]) => words.flatMap(word => {
  const parts = word.split('-').filter(part => !fillers.has(part));
  return parts.length && !texts.some(text => holds(text, word)) ? parts : [word];
});

const plain = (text: string) => text.replace(/`([^`]+)`/gu, (_, key: string) => keyName(key, mac));
const inWord = /[\p{L}\p{N}]/u;
/** Débuts de mot où `word` commence dans un texte déjà plié : « it » ne se trouve pas dans « trait ». */
function starts(folded: readonly string[], word: string) {
  const wanted = [...word];
  const at: number[] = [];
  for (let index = 0; index + wanted.length <= folded.length; index++) {
    if ((index === 0 || !inWord.test(folded[index - 1])) && wanted.every((letter, offset) => folded[index + offset] === letter)) at.push(index);
  }
  return at;
}
/** Fin du mot trouvé, pluriel compris ; -1 quand il continue, comme « son » dans « sondage ». */
function wholeEnd(folded: readonly string[], at: number, size: number) {
  const ends = (index: number) => !inWord.test(folded[index] ?? ' ');
  return ends(at + size) ? at + size : /[sx]/u.test(folded[at + size]) && ends(at + size + 1) ? at + size + 1 : -1;
}
type Place = { from: number; to: number; whole: boolean };
/** Où un mot cherché se trouve. « notes » retrouve aussi « note », mais pas « noter » ; une lettre seule est une touche, pas un début de mot. */
function places(folded: readonly string[], word: string): Place[] {
  const at = (wanted: string) => starts(folded, wanted).map(from => {
    const size = [...wanted].length;
    const end = wholeEnd(folded, from, size);
    return { from, to: end < 0 ? from + size : end, whole: end >= 0 };
  });
  const single = singular(word);
  return [...at(word).filter(({ whole }) => whole || word.length > 1), ...(single === word ? [] : at(single).filter(({ whole }) => whole))];
}
/** Les textes de l’aide ne changent pas : une fois pliés, ils servent à chaque frappe. */
const foldedTexts = new Map<string, readonly string[]>();
/** 0 : absent ; 1 : début d’un mot plus long ; 2 : le mot lui-même. */
function found(text: string, word: string) {
  const folded = foldedTexts.get(text) ?? [...fold(text)];
  foldedTexts.set(text, folded);
  const at = places(folded, word);
  return at.some(({ whole }) => whole) ? 2 : at.length ? 1 : 0;
}
export const holds = (text: string, word: string) => found(text, word) > 0;

/**
 * Rubriques qui contiennent tous les mots ; à défaut, celles qui en contiennent le plus et celles qui ont le plus rare.
 * Un mot compte selon l’endroit où il se trouve, et d’autant plus que peu de rubriques l’emploient : dans « relier deux post-it », c’est « relier » qui guide.
 */
export function findTopics(topics: readonly HelpTopic[], query: string): FoundTopic[] {
  const texts = topics.map(topic => {
    const lines = [topic.summary, ...topic.parts.flatMap(part => part.lines), topic.who ?? ''].map(plain).filter(Boolean);
    return { topic, lines, weighed: [[6, topic.title], [3, `${topic.also ?? ''} ${topic.parts.map(part => part.title).join(' ')}`], [2, topic.summary], [1, lines.join(' ')]] as const };
  });
  const words = knownWords(searchWords(query), texts.flatMap(({ weighed }) => weighed.map(([, text]) => text)));
  const count = (line: string) => words.filter(word => holds(line, word)).length;
  const ranked = texts.map(({ topic, lines, weighed }) => {
    const weights = words.map(word => Math.max(...weighed.map(([weight, text]) => weight * found(text, word))));
    const excerpt = lines.reduce((best, line) => count(line) > count(best) ? line : best, lines[0]);
    return { topic, excerpt, weights, held: weights.filter(Boolean).length };
  });
  const most = Math.max(0, ...ranked.map(({ held }) => held));
  if (!most) return [];
  const users = words.map((_, index) => ranked.filter(({ weights }) => weights[index]).length);
  const rarest = users.indexOf(Math.min(...users.filter(Boolean)));
  const score = ({ weights }: { weights: number[] }) => weights.reduce((total, weight, index) => total + (weight && weight / users[index]), 0);
  /** À égalité, la rubrique dont une même phrase réunit plusieurs des mots. */
  const together = ({ excerpt }: { excerpt: string }) => Math.max(1, count(excerpt));
  return ranked.filter(({ held, weights }) => held === most || most < words.length && weights[rarest])
    .sort((first, second) => score(second) - score(first) || together(second) - together(first))
    .map(({ topic, excerpt }) => ({ topic, excerpt, words }));
}

/** Découpe un texte autour des mots cherchés, sans tenir compte des accents. */
export function highlighted(text: string, words: readonly string[]): { text: string; hit: boolean }[] {
  const letters = [...text.normalize('NFC')];
  // « œ » donne deux lettres pliées : `from` retient de quelle lettre du texte vient chacune.
  const folded: string[] = [];
  const from: number[] = [];
  letters.forEach((letter, index) => {
    for (const part of fold(letter) || letter) { folded.push(part); from.push(index); }
  });
  const hits = letters.map(() => false);
  for (const word of words) for (const at of places(folded, word)) hits.fill(true, from[at.from], from[at.to - 1] + 1);
  const pieces: { text: string; hit: boolean }[] = [];
  letters.forEach((letter, index) => {
    const last = pieces.at(-1);
    if (last && last.hit === hits[index]) last.text += letter;
    else pieces.push({ text: letter, hit: hits[index] });
  });
  return pieces;
}
