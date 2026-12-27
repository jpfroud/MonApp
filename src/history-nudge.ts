type Update = { kind: string; objectId?: string; patch?: object; expectedFrameLayout?: unknown };
type Step = { undo: readonly Update[]; redo: readonly Update[]; press?: number; order: number; absorbed?: readonly number[]; atomic: boolean; area?: true; gridLines?: unknown; raised?: unknown; ranks?: unknown; follows?: number };

/** Objets touchés, chacun avec sa façon d’être écrit : un pas qui change de zone porte une garde que les autres n’ont pas. */
const targets = (bodies: readonly Update[]) => bodies.map(({ kind, objectId, expectedFrameLayout }) => `${kind}:${objectId}:${Boolean(expectedFrameLayout)}`).sort().join();
const plain = ({ press, gridLines, raised, ranks, follows }: Step) => press !== undefined && !gridLines && !raised && !ranks && follows === undefined;

/**
 * Une flèche tenue ne fait qu’une étape : chaque pas rejoint celle du même appui, qui rend la place d’avant l’appui.
 * Les gardes d’une annulation décrivent la dernière place, celles d’un rétablissement la première.
 */
export function withNudge<T extends Step>(history: readonly T[], step: T): T[] {
  if (plain(step)) for (let index = history.length - 1; index >= 0 && history[index].press === step.press; index -= 1) {
    const first = history[index];
    if (!plain(first) || first.atomic !== step.atomic || first.area !== step.area || targets(first.undo) !== targets(step.undo)) {
      // Le même objet écrit autrement entre-temps : la suite forme une étape à part, sinon elle passerait avant lui.
      if (first.undo.some(({ objectId }) => step.undo.some(body => body.objectId === objectId))) break;
      continue;
    }
    const joined = (kept: readonly Update[], patches: readonly Update[]) => kept.map(body => ({ ...body,
      patch: { ...body.patch, ...patches.find(({ objectId }) => objectId === body.objectId)!.patch } }));
    return [...history.slice(0, index), ...history.slice(index + 1), { ...step, absorbed: [...first.absorbed ?? [], first.order], undo: joined(step.undo, first.undo), redo: joined(first.redo, step.redo) }];
  }
  return [...history, step];
}
