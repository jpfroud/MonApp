import type { BoardObject } from './model';

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update' | 'delete'; objectId: string };
type Step = { undo: readonly Body[]; redo: readonly Body[]; pasteChange?: unknown };

/** Refus qui peuvent cesser : le mode privé se termine, un droit ou un outil revient. Après tout autre refus, l’étape ne passera plus. */
const passingRefusals = new Set(['paste_change_private_workshop', 'workshop_tool_restricted', 'forbidden']);
export const pasteChangeLost = (code?: string) => code !== undefined && !passingRefusals.has(code);

/**
 * Historique quand un changement de forme ne peut plus être rejoué : la forme qu’il aurait rendue ne reviendra pas. Les étapes qui
 * portaient sur elle partent aussi, de proche en proche ; laissées là, elles bloqueraient toutes celles d’avant. Sans `lost`,
 * aucun changement de forme n’est rejouable.
 */
export function withoutLostForms<T extends Step>(entries: readonly T[], action: 'undo' | 'redo', lost?: T): T[] {
  const gone = new Set<string>();
  const kept: T[] = [];
  for (const entry of [...entries].reverse()) {
    const leaves = (lost ? entry === lost : entry.pasteChange)
      || [...entry.undo, ...entry.redo].some(body => gone.has(body.kind === 'create' ? body.object.id : body.objectId));
    if (!leaves) kept.unshift(entry);
    else if (entry.pasteChange) for (const body of entry[action]) if (body.kind === 'create') gone.add(body.object.id);
  }
  return kept;
}
