import type { BoardObject } from '../src/model';

export type NoteAuthorAttribution = { kind: 'active'; key: string; name: string } | { kind: 'anonymous' | 'unknown' };
export type NoteAuthorClusterPlan = {
  groups: Array<{ kind: 'active' | 'anonymous' | 'unknown'; displayName?: string; noteCount: number; frame: BoardObject }>;
  notes: Array<{ id: string; x: number; y: number; parentId: string; before: { x: number; y: number; parentId: null } }>;
  copies: [];
};

export function planNoteAuthorClusters(notes: readonly BoardObject[], attributions: ReadonlyMap<string, NoteAuthorAttribution>, options: {
  requestId: string;
  publishNames?: boolean;
}): NoteAuthorClusterPlan;
