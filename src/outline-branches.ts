import type { BoardObject } from './model';
import type { PresentationOutlineState } from './PresentationOutline';

type Step = PresentationOutlineState['steps'][number];
export type OutlineRow = Step & { note: BoardObject };
export type BranchRow = OutlineRow & {
  key: string;
  level: number;
  siblings: number[];
  rank: number;
  /** Numéro affiché sur la carte : 2, puis 2.1 pour sa première sous-étape. */
  number: string;
  branchEnd: number;
  expandable: boolean;
  expanded: boolean;
};

// Walk the negotiated parent-first order. A filtered or obsolete parent hides its entire branch.
export function outlineSources(plan: PresentationOutlineState | undefined, generations: Map<string, number | null> | undefined,
  nesting: boolean, source: (id: string, parentId?: string) => BoardObject | undefined) {
  const sources = new Map<string, OutlineRow>();
  if (!plan) return sources;
  for (const step of plan.steps) {
    const generation = generations?.get(step.id);
    if (generation !== undefined && generation !== step.generation) continue;
    if (step.parentId !== undefined) {
      if (!nesting || !plan.nestingSupported || step.kind !== 'frame') continue;
      const parent = sources.get(step.parentId);
      if (parent?.kind !== 'frame' || (parent.parentId && sources.get(parent.parentId)?.parentId)) continue;
    }
    const note = source(step.id, step.parentId);
    // L’étape suit un objet converti ; un service précédent ne connaît que le type d’origine.
    if (note && (plan.objectsSupported || note.type === (step.kind ?? 'sticky'))) sources.set(step.id, { ...step, note });
  }
  return sources;
}

export function visibleBranches(sources: OutlineRow[], expandedKeys: Set<string>, tiles: boolean) {
  const children = new Set(sources.map(step => step.parentId).filter(Boolean));
  const groups = new Map<string | undefined, number[]>();
  const visible = new Map<string, BranchRow>();
  const rows: BranchRow[] = [];
  for (const step of sources) {
    const parent = step.parentId ? visible.get(step.parentId) : undefined;
    if (step.parentId && !parent?.expanded) continue;
    const siblings = groups.get(step.parentId) ?? [];
    const key = JSON.stringify([step.id, step.generation]);
    const expandable = !tiles && children.has(step.id);
    const row = { ...step, key, level: parent ? parent.level + 1 : 1, siblings, rank: siblings.length,
      number: `${parent ? `${parent.number}.` : ''}${siblings.length + 1}`,
      branchEnd: rows.length, expandable, expanded: expandable && expandedKeys.has(key) };
    siblings.push(rows.length);
    groups.set(step.parentId, siblings);
    visible.set(step.id, row);
    // Two levels below the root. A drop after a parent follows its last displayed child.
    if (parent) {
      parent.branchEnd = rows.length;
      const root = parent.parentId && visible.get(parent.parentId);
      if (root) root.branchEnd = rows.length;
    }
    rows.push(row);
  }
  return rows;
}
