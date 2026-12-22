import type { StickyReactionCount } from './model';

/** Réaction d’un post-it, avec les personnes lorsque le serveur les donne. */
export type StickyReaction = StickyReactionCount & {
  mine?: boolean;
  /** Les autres personnes, en nombre borné par le serveur. */
  names?: readonly string[];
};

const list = new Intl.ListFormat('fr', { style: 'long', type: 'conjunction' });

/** « Vous, Ana et 3 autres personnes » : soi d’abord, puis les noms, puis le nombre de ceux qui manquent. */
export function reactionNames({ count, mine, names = [] }: StickyReaction, shown = 10) {
  const people = [...(mine ? ['Vous'] : []), ...names.slice(0, shown)];
  const missing = count - people.length;
  const person = missing > 1 ? 'personnes' : 'personne';
  if (missing > 0) people.push(people.length ? `${missing} ${missing > 1 ? 'autres' : 'autre'} ${person}` : `${missing} ${person}`);
  return list.format(people);
}
