/** Ce tableau ou cet objet, chaque élément passé par `change` ; il est rendu tel quel quand rien ne change. */
export function rebuilt(value: object, change: (item: unknown, key: string) => unknown): unknown {
  const entries = Object.entries(value).map(([key, item]) => [key, item, change(item, key)] as const);
  if (entries.every(([, item, next]) => item === next)) return value;
  return Array.isArray(value) ? entries.map(([, , next]) => next) : Object.fromEntries(entries.map(([key, , next]) => [key, next]));
}

/** La même valeur, chaque original remplacé par sa copie. */
function withCopies(value: unknown, copies: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return copies.get(value) ?? value;
  return value !== null && typeof value === 'object' ? rebuilt(value, item => withCopies(item, copies)) : value;
}

/**
 * Rétablir une création pose des copies. Les étapes qu’il reste à rétablir (déplacer, espacer, changer la forme d’un collage)
 * visent alors ces copies ; sans cela, elles chercheraient les objets d’origine, disparus.
 */
export function followCopies<T extends object>(history: T[], copies: ReadonlyMap<string, string>): T[] {
  return history.map(step => withCopies(step, copies) as T);
}
