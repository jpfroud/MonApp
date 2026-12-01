import type { BoardObject } from '../src/model';

export type NoteColorClusterGroup = { color: string; noteCount: number };
export type NoteColorClusterTitle = { color: string; title: string };
export type NoteColorClusterPlan = {
  groups: Array<NoteColorClusterGroup & { frame: BoardObject }>;
  notes: Array<{ id: string; x: number; y: number; parentId: string; color: string; before: { x: number; y: number; parentId: null } }>;
};

export function colorClusterGroups(notes: readonly BoardObject[]): NoteColorClusterGroup[];
export function planNoteColorClusters(notes: readonly BoardObject[], options: {
  requestId: string;
  titles: readonly NoteColorClusterTitle[];
}): NoteColorClusterPlan;
