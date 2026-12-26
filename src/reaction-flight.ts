import type { BoardReaction } from './model';

/** Émojis en vol au plus ; à la moitié, chaque envoi n’en montre plus qu’un, pour que tout le monde se voie. */
const flyingLimit = 120;

export type Admission = { person: string; shown: number; named: boolean };
/**
 * Décide une seule fois combien d’émojis d’une réaction montent : ceux qui volent finissent leur course, même quand
 * cinquante personnes cliquent vite. Le nom accompagne le premier d’une série de la même personne.
 */
export function admitReactions(reactions: readonly BoardReaction[], admitted: Map<string, Admission>) {
  const current = new Set(reactions.map(({ id }) => id));
  for (const id of admitted.keys()) if (!current.has(id)) admitted.delete(id);
  let flying = 0;
  const named = new Set<string>();
  for (const { person, shown } of admitted.values()) {
    flying += shown;
    if (shown) named.add(person);
  }
  for (const { id, userId, name, kind, count = 1 } of reactions) {
    if (kind === 'confetti' || admitted.has(id)) continue;
    const person = userId || name;
    const shown = flying >= flyingLimit ? 0 : flying >= flyingLimit / 2 ? 1 : count;
    admitted.set(id, { person, shown, named: shown > 0 && !named.has(person) });
    flying += shown;
    if (shown) named.add(person);
  }
  return admitted;
}
