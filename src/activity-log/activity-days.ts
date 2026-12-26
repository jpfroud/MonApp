import type { BoardObject, BoardOperation } from '../model.ts';
import { locale, t } from '../i18n/text.ts';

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
  object?: { type: BoardObject['type']; shape?: BoardObject['shape']; mindMap?: true; color?: string };
}

/** Une ligne du journal : une action, ou plusieurs modifications de suite du même objet par la même personne, depuis la révision `since`. */
export type ActivityRow = ActivityEntry & { changes: number; since: number; recovered: boolean };
/** Plusieurs objets ajoutés ou supprimés d’un même geste : une ligne, qui se déplie. */
export type ActivityBatch = { batch: ActivityRow[] };
export type ActivityDay = { key: string; label: string; rows: ActivityRow[] };

const actions = { create: t('a ajouté un objet'), update: t('a modifié un objet'), delete: t('a supprimé un objet') };
const visitorActions = { undo: t('a annulé une contribution'), redo: t('a rétabli une contribution') };
const sameGestureMs = 10 * 60_000;
const longDay = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });

export function activityAction(entry: ActivityEntry) {
  if (entry.visitorHistoryAction) return visitorActions[entry.visitorHistoryAction];
  return entry.restoredFromRevision === undefined ? actions[entry.kind] : t('a récupéré un objet');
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
      day = { key, label: key === today ? t('Aujourd’hui') : key === yesterday ? t('Hier') : longDay.format(date), rows: [] };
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

const batchGapMs = 1500;
const smallestBatch = 3;

function sameBatch(newer: ActivityRow, older: ActivityRow) {
  return newer.kind !== 'update' && newer.kind === older.kind && newer.userId === older.userId && newer.authorName === older.authorName
    && !newer.visitorHistoryAction && !older.visitorHistoryAction
    && (newer.restoredFromRevision === undefined) === (older.restoredFromRevision === undefined)
    && Date.parse(newer.createdAt) - Date.parse(older.createdAt) <= batchGapMs;
}

/** Réunit les ajouts ou les suppressions qui se suivent sans pause, par la même personne : coller vingt objets fait une seule ligne. */
export function activityBatches(rows: readonly ActivityRow[]): (ActivityRow | ActivityBatch)[] {
  const result: (ActivityRow | ActivityBatch)[] = [];
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && sameBatch(rows[end - 1], rows[end])) end++;
    if (end - start >= smallestBatch) result.push({ batch: rows.slice(start, end) });
    else result.push(...rows.slice(start, end));
    start = end;
  }
  return result;
}

export function batchAction([{ kind, restoredFromRevision }]: readonly ActivityRow[], count: number) {
  return kind === 'delete' ? t('a supprimé {count} objets', { count })
    : restoredFromRevision === undefined ? t('a ajouté {count} objets', { count }) : t('a récupéré {count} objets', { count });
}
