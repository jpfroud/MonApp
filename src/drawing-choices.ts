import type { BoardObject } from './model';
import { drawingLookFields } from '../server/drawing-looks.mjs';

/** Champs qu’une version précédente ne connaît pas ; le `snapshot` les annonce ensemble par `drawingChoices`. */
export const drawingChoiceFields = ['turned', ...drawingLookFields.filter(field => field !== 'handRoute')] as const;

type Written = { kind: string; object?: BoardObject; patch?: object };

/** Pour un serveur qui ne connaît pas les tracés façonnés : le connecteur part sans le sien, avec ses deux bouts et ses côtés. */
export function withoutHandRoute<T>(operation: T): T {
  const { object, patch } = operation as Written;
  const without = <V extends object>(value: V) => { const { handRoute: _unknown, ...known } = value as V & { handRoute?: unknown }; return known; };
  if (object && Object.hasOwn(object, 'handRoute')) return { ...operation, object: without(object) };
  return patch && Object.hasOwn(patch, 'handRoute') ? { ...operation, patch: without(patch) } : operation;
}
