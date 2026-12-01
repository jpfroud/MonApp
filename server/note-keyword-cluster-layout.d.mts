import type { BoardObject } from '../src/model';

export type NoteKeywordClusterPlan = {
  groups: Array<{ keyword: string | null; noteCount: number; frame: BoardObject }>;
  notes: Array<{ id: string; x: number; y: number; parentId: string; before: { x: number; y: number; parentId: null } }>;
  copies: [];
};

export function planNoteKeywordClusters(notes: readonly BoardObject[], options: { requestId: string }): NoteKeywordClusterPlan;
