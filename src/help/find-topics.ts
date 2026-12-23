import { foldSearch } from '../board-panels/fold-search';
import { keyName, mac } from './key-names';
import type { HelpTopic } from './topics';

export type FoundTopic = { topic: HelpTopic; /** Phrase qui répond le mieux, avec le nom des touches sur cet ordinateur. */ excerpt: string };

/** Mots d’une question qui ne disent rien du sujet. */
const fillers = new Set(('a ai au aux avec c ce ces cet cette chose comment d dans de des deux dois du elle en est et etre faire fait faut il it j je l la le les leur ma me mes moi mon n ne nos notre on'
  + ' ou par pas peut peux plus pour pourquoi puis qu quand que quel quelle quelqu quelque qui quoi rien s sa se ses si son sont suis sur ta te tes ton tu un une veux vos votre voudrais y').split(' '));

/** Sans accents ni majuscules ; « nœud » se tape aussi « noeud ». */
const fold = (text: string) => foldSearch(text).replaceAll('œ', 'oe').replaceAll('æ', 'ae');
/** « notes » retrouve « note », et l’inverse. Un x n’est un pluriel qu’après « au », « eu » ou « ou » : « voix » reste « voix ». */
const singular = (word: string) => word.length > 3 ? word.replace(/s$|(?<=[aeo]u)x$/u, '') : word;

export function searchWords(query: string): string[] {
  const all = fold(query).split(/[^\p{L}\p{N}+-]+|(?<!\p{L})-|-(?!\p{L})/u).filter(Boolean);
  const telling = all.filter(word => !fillers.has(word));
  return [...new Set((telling.length ? telling : all).map(singular))];
}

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
const holds = (text: string, words: readonly string[]) => {
  const folded = [...fold(text)];
  return words.filter(word => starts(folded, word).length);
};
/** 0 : absent ; 1 : début d’un mot plus long ; 2 : le mot lui-même. */
function found(text: string, word: string) {
  const folded = [...fold(text)];
  const at = starts(folded, word);
  return at.some(index => wholeEnd(folded, index, [...word].length) >= 0) ? 2 : at.length ? 1 : 0;
}

/**
 * Rubriques qui contiennent tous les mots ; à défaut, celles qui en contiennent le plus et celles qui ont le plus rare.
 * Un mot compte selon l’endroit où il se trouve, et d’autant plus que peu de rubriques l’emploient : dans « relier deux post-it », c’est « relier » qui guide.
 */
export function findTopics(topics: readonly HelpTopic[], query: string): FoundTopic[] {
  const words = searchWords(query);
  const read = topics.map(topic => {
    const lines = [topic.summary, ...topic.parts.flatMap(part => part.lines), topic.who ?? ''].map(plain).filter(Boolean);
    const places = [[6, topic.title], [3, `${topic.also ?? ''} ${topic.parts.map(part => part.title).join(' ')}`], [2, topic.summary], [1, lines.join(' ')]] as const;
    const weights = words.map(word => Math.max(...places.map(([weight, text]) => weight * found(text, word))));
    const excerpt = lines.reduce((found, line) => holds(line, words).length > holds(found, words).length ? line : found, lines[0]);
    return { topic, excerpt, weights, held: weights.filter(Boolean).length };
  });
  const most = Math.max(0, ...read.map(({ held }) => held));
  if (!most) return [];
  const users = words.map((_, index) => read.filter(({ weights }) => weights[index]).length);
  const rarest = users.indexOf(Math.min(...users.filter(Boolean)));
  const score = ({ weights }: { weights: number[] }) => weights.reduce((total, weight, index) => total + (weight && weight / users[index]), 0);
  return read.filter(({ held, weights }) => held === most || most < words.length && weights[rarest])
    .sort((first, second) => score(second) - score(first))
    .map(({ topic, excerpt }) => ({ topic, excerpt }));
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
  for (const word of words) {
    const size = [...word].length;
    for (const at of starts(folded, word)) hits.fill(true, from[at], from[Math.max(at + size, wholeEnd(folded, at, size)) - 1] + 1);
  }
  const pieces: { text: string; hit: boolean }[] = [];
  letters.forEach((letter, index) => {
    const last = pieces.at(-1);
    if (last && last.hit === hits[index]) last.text += letter;
    else pieces.push({ text: letter, hit: hits[index] });
  });
  return pieces;
}
