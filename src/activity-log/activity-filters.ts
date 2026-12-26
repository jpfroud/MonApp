import { objectKind, type ObjectKind } from '../object-kinds.ts';
import type { BoardObject } from '../model.ts';
import type { ActivityEntry } from './activity-days.ts';
import { locale } from '../i18n/text.ts';

export type ActivityPage = { history: ActivityEntry[]; more?: true };
export type ActivityAuthor = { key: string; name: string };

/** Une identité anonyme ou un visiteur n’a pas de compte : son nom affiché le distingue, sans rien révéler de plus. */
export const authorKey = ({ userId, authorName }: Pick<ActivityEntry, 'userId' | 'authorName'>) => userId ?? `:${authorName}`;

export function activityAuthors(entries: readonly ActivityEntry[]): ActivityAuthor[] {
  const authors = new Map<string, string>();
  for (const entry of entries) if (!authors.has(authorKey(entry))) authors.set(authorKey(entry), entry.authorName);
  return Array.from(authors, ([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** Objet réduit à ce que les libellés et les familles regardent. */
export function outlinedObject({ type, shape, mindMap, color }: NonNullable<ActivityEntry['object']>): BoardObject {
  return { id: '', type, x: 0, y: 0, w: 0, h: 0, ...(shape && { shape }), ...(mindMap && { mindMapParentId: null }),
    ...(color && { color, fill: color }) } as BoardObject;
}

/** Type des objets que le journal a vus passer : celui qui a disparu depuis garde le sien. */
export function describedObjects(entries: readonly ActivityEntry[]): Map<string, BoardObject> {
  const known = new Map<string, BoardObject>();
  for (const { objectId, object } of entries) if (object && !known.has(objectId)) known.set(objectId, outlinedObject(object));
  return known;
}

export function filterActivity(entries: readonly ActivityEntry[], { author, kind }: { author: string; kind: ObjectKind | '' },
  objectOf: (id: string) => BoardObject | undefined): readonly ActivityEntry[] {
  if (!author && !kind) return entries;
  return entries.filter(entry => {
    if (author && authorKey(entry) !== author) return false;
    if (!kind) return true;
    const object = objectOf(entry.objectId);
    return object !== undefined && objectKind(object) === kind;
  });
}

/**
 * Rejoint la première page, relue souvent, à celles déjà dépliées. `undefined` : plus de cent changements d’un coup
 * les ont séparées, et montrer les deux sans le trou ferait croire à un journal complet.
 */
export function joinPages(first: ActivityPage, older: readonly ActivityEntry[]): ActivityEntry[] | undefined {
  const oldest = first.history.at(-1)?.revision;
  if (oldest === undefined || !older.length) return [...first.history];
  if (first.more && older[0].revision < oldest - 1) return undefined;
  return [...first.history, ...older.filter(({ revision }) => revision < oldest)];
}
