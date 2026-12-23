import { keyName, keyWords, mac } from './key-names';
import { fold, found, places, searchable, searchWords, type Searchable } from './search-words';
import type { HelpTopic } from './topics';

export type FoundTopic = {
  topic: HelpTopic;
  /** Phrase qui répond le mieux, avec ses touches entre accents graves. */
  excerpt: string;
  /** Mots et touches retenus, à surligner. */
  words: readonly string[];
};

type Read = { topic: HelpTopic; lines: { text: string; read: Searchable }[]; weighed: readonly (readonly [weight: number, read: Searchable])[] };
/** L’aide ne change pas pendant la visite : lue une fois, elle sert à chaque frappe. */
const readTopics = new WeakMap<readonly HelpTopic[], readonly Read[]>();
function read(topics: readonly HelpTopic[]) {
  const known = readTopics.get(topics) ?? topics.map((topic): Read => {
    const lines = [topic.summary, ...topic.parts.flatMap(part => part.lines), topic.who ?? ''].filter(Boolean);
    const weights = [[6, topic.title], [3, `${topic.also ?? ''} ${topic.parts.map(part => part.title).join(' ')}`], [2, topic.summary], [1, lines.join(' ')]] as const;
    return { topic, lines: lines.map(text => ({ text, read: searchable(text, mac) })), weighed: weights.map(([weight, text]) => [weight, searchable(text, mac)]) };
  });
  readTopics.set(topics, known);
  return known;
}

/**
 * Rubriques qui contiennent tous les mots ; à défaut, celles qui en contiennent le plus et celles qui ont le plus rare.
 * Un mot compte selon l’endroit où il se trouve, et d’autant plus que peu de rubriques l’emploient : dans « relier deux post-it », c’est « relier » qui guide.
 */
export function findTopics(topics: readonly HelpTopic[], query: string): FoundTopic[] {
  const texts = read(topics);
  const words = searchWords(query, texts.flatMap(({ weighed }) => weighed.map(([, text]) => text)));
  const ranked = texts.map(({ topic, lines, weighed }) => {
    const weights = words.map(word => Math.max(...weighed.map(([weight, text]) => weight * found(text, word))));
    const counts = lines.map(line => words.filter(word => found(line.read, word)).length);
    /** À égalité, la rubrique dont une même phrase réunit plusieurs des mots passe devant. */
    const together = Math.max(1, ...counts);
    return { topic, excerpt: lines[Math.max(0, counts.indexOf(together))].text, together, weights, held: weights.filter(Boolean).length };
  });
  const most = Math.max(0, ...ranked.map(({ held }) => held));
  if (!most) return [];
  const users = words.map((_, index) => ranked.filter(({ weights }) => weights[index]).length);
  const rarest = users.indexOf(Math.min(...users.filter(Boolean)));
  const score = ({ weights }: { weights: number[] }) => weights.reduce((total, weight, index) => total + (weight && weight / users[index]), 0);
  return ranked.filter(({ held, weights }) => held === most || most < words.length && weights[rarest])
    .sort((first, second) => score(second) - score(first) || second.together - first.together)
    .map(({ topic, excerpt }) => ({ topic, excerpt, words }));
}

type Piece = { text: string; hit: boolean };
function marked(text: string, words: readonly string[]): Piece[] {
  const letters = [...text.normalize('NFC')];
  // « œ » donne deux lettres pliées : `from` retient de quelle lettre du texte vient chacune.
  let folded = '';
  const from: number[] = [];
  letters.forEach((letter, index) => {
    folded += fold(letter) || letter;
    while (from.length < folded.length) from.push(index);
  });
  const hits = letters.map(() => false);
  for (const word of words) for (const at of places(folded, word)) hits.fill(true, from[at.from], from[at.to - 1] + 1);
  const pieces: Piece[] = [];
  letters.forEach((letter, index) => {
    const last = pieces.at(-1);
    if (last && last.hit === hits[index]) last.text += letter;
    else pieces.push({ text: letter, hit: hits[index] });
  });
  return pieces;
}
/** Découpe un texte autour des mots cherchés, sans tenir compte des accents. Une touche, entre accents graves, prend son nom sur cet ordinateur. */
export const highlighted = (text: string, words: readonly string[]): Piece[] => text.split('`').flatMap((part, index) => index % 2
  ? [{ text: keyName(part, mac), hit: keyWords(`\`${part}\``, mac).some(name => words.includes(name)) }] : marked(part, words));
