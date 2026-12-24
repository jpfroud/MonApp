import type { StickyReactionCount } from './model';
import { locale, t } from './i18n/text.ts';

/** Réaction d’un post-it, avec les personnes lorsque le serveur les donne. */
export type StickyReaction = StickyReactionCount & {
  mine?: boolean;
  /** Les autres personnes, en nombre borné par le serveur. */
  names?: readonly string[];
};

const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });

/** « Vous, Ana et 3 autres personnes » : soi d’abord, puis les noms, puis le nombre de ceux qui manquent. */
export function reactionNameParts({ count, mine, names = [] }: StickyReaction, shown = 10) {
  const self = mine ? [t('Vous')] : [];
  const others = names.slice(0, shown);
  const people = [...self, ...others];
  const missing = count - people.length;
  const person = missing > 1 ? 'personnes' : 'personne';
  if (missing > 0) people.push(people.length ? `${missing} ${missing > 1 ? 'autres' : 'autre'} ${person}` : `${missing} ${person}`);
  let position = -1;
  return list.formatToParts(people).map(({ type, value }) => {
    if (type === 'element') position++;
    return { text: value, person: type === 'element' && position >= self.length && position < self.length + others.length };
  });
}
