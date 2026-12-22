/** La même valeur, chaque original remplacé par sa copie ; elle est rendue telle quelle quand elle n’en cite aucun. */
function withCopies(value: unknown, copies: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return copies.get(value) ?? value;
  if (Array.isArray(value)) {
    const next = value.map(item => withCopies(item, copies));
    return next.some((item, index) => item !== value[index]) ? next : value;
  }
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value).map(([key, item]) => [key, item, withCopies(item, copies)] as const);
  return entries.some(([, item, next]) => item !== next) ? Object.fromEntries(entries.map(([key, , next]) => [key, next])) : value;
}

/**
 * Rétablir une création pose des copies. Les étapes qu’il reste à rétablir (déplacer, espacer, changer la forme d’un collage)
 * visent alors ces copies ; sans cela, elles chercheraient les objets d’origine, disparus.
 */
export function followCopies<T extends { undo: unknown[]; redo: unknown[] }>(history: T[], copies: ReadonlyMap<string, string>): T[] {
  return history.map(step => {
    const undo = withCopies(step.undo, copies) as T['undo'];
    const redo = withCopies(step.redo, copies) as T['redo'];
    return undo === step.undo && redo === step.redo ? step : { ...step, undo, redo };
  });
}
