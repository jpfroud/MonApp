import type { BoardObject } from '../src/model';

export type NoteTagClusterPlan = {
  groups: Array<{ tag: string | null; frame: BoardObject; originalCount: number; copyCount: number }>;
  notes: Array<{ id: string; x: number; y: number; parentId: string; before: { x: number; y: number; parentId: null } }>;
  copies: Array<{ id: string; sourceId: string; x: number; y: number; parentId: string }>;
};

export function planNoteTagClusters(notes: readonly BoardObject[], options: { requestId: string }): NoteTagClusterPlan;
