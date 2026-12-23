import type { BoardObject, BoardOperation } from '../model.ts';

export interface ActivityEntry {
  revision: number;
  kind: BoardOperation['kind'];
  objectId: string;
  authorName: string;
  userId: string | null;
  createdAt: string;
  restorable?: boolean;
  restoredFromRevision?: number;
  visitorHistoryAction?: 'undo' | 'redo';
  /** Type de l’objet, donné par le serveur quand l’action le crée ou le supprime. */
  object?: { type: BoardObject['type']; shape?: BoardObject['shape']; mindMap?: true };
}

/** Une ligne du journal : une action, ou plusieurs modifications de suite du même objet par la même personne, depuis la révision `since`. */
export type ActivityRow = ActivityEntry & { changes: number; since: number; recovered: boolean };
export type ActivityDay = { key: string; label: string; rows: ActivityRow[] };

const actions = { create: 'a ajouté un objet', update: 'a modifié un objet', delete: 'a supprimé un objet' };
const visitorActions = { undo: 'a annulé une contribution', redo: 'a rétabli une contribution' };
const sameGestureMs = 10 * 60_000;
const longDay = new Intl.DateTimeFormat('fr', { weekday: 'long', day: 'numeric', month: 'long' });

export function activityAction(entry: ActivityEntry) {
  if (entry.visitorHistoryAction) return visitorActions[entry.visitorHistoryAction];
  return entry.restoredFromRevision === undefined ? actions[entry.kind] : 'a récupéré un objet';
}

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

function continues(row: ActivityRow | undefined, entry: ActivityEntry, oldest: number) {
  return row !== undefined && row.kind === 'update' && entry.kind === 'update' && !row.visitorHistoryAction && !entry.visitorHistoryAction
    && row.objectId === entry.objectId && row.userId === entry.userId && row.authorName === entry.authorName
    && oldest - Date.parse(entry.createdAt) < sameGestureMs;
}

/** Journal par jour, du plus récent au plus ancien, comme le serveur le rend. */
export function activityDays(entries: readonly ActivityEntry[], now = new Date()): ActivityDay[] {
  const recovered = new Set(entries.flatMap(({ restoredFromRevision }) => restoredFromRevision ?? []));
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const days: ActivityDay[] = [];
  let oldest = Infinity;
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const key = dayKey(date);
    let day = days.at(-1);
    if (day?.key !== key) {
      day = { key, label: key === today ? 'Aujourd’hui' : key === yesterday ? 'Hier' : longDay.format(date), rows: [] };
      days.push(day);
    }
    const last = day.rows.at(-1);
    if (last && continues(last, entry, oldest)) {
      last.changes++;
      last.since = entry.revision;
    } else day.rows.push({ ...entry, changes: 1, since: entry.revision, recovered: recovered.has(entry.revision) });
    oldest = date.valueOf();
  }
  return days;
}
