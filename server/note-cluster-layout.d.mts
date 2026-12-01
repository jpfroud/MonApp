import type { BoardObject } from '../src/model';

export const maximumClusterNotes: number;
export function planNoteCluster(notes: readonly BoardObject[], options: { frameId: string; title: string }): {
  frame: BoardObject;
  notes: Array<{ id: string; x: number; y: number; parentId: null }>;
};
