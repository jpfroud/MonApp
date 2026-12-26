import type { BoardObject } from '../model';
import { countKinds, objectKind, objectKindLabels, type ObjectKind } from '../object-kinds';

export type WalkStep = 'previous' | 'next' | 'first' | 'last';
/** Famille parcourue, telle qu’elle s’affiche en bas du tableau. */
export type WalkedKind = { kind: ObjectKind; label: string; count: number };

/** Type suivant ou précédent parmi ceux du tableau. « Tous les objets », rendu par `undefined`, fait partie du tour. */
export function nextKind(objects: readonly BoardObject[], current: ObjectKind | undefined, back: boolean): WalkedKind | undefined {
  const counts = countKinds(objects);
  const turn = [undefined, ...counts.keys()];
  const at = Math.max(0, turn.indexOf(current));
  const kind = turn[(at + (back ? -1 : 1) + turn.length) % turn.length];
  return kind && { kind, label: objectKindLabels[kind], count: counts.get(kind)! };
}

/** Objet atteint depuis `from`, en faisant le tour et en ne gardant que la famille choisie. */
export function walkTo(objects: readonly BoardObject[], from: number, step: WalkStep, kind?: ObjectKind) {
  const back = step === 'previous' || step === 'last';
  const start = step === 'first' ? 0 : step === 'last' ? objects.length - 1
    : from < 0 ? back ? objects.length - 1 : 0 : from + (back ? -1 : 1);
  const kept = objects.filter(object => !kind || objectKind(object) === kind);
  for (let passed = 0; passed < objects.length; passed++) {
    const object = objects[(start + (back ? -passed : passed) + objects.length * 2) % objects.length];
    if (!kind || objectKind(object) === kind) return { object, rank: { at: kept.indexOf(object) + 1, of: kept.length } };
  }
  return undefined;
}
