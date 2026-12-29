import { locale } from './i18n/text.ts';
import type { BoardSummary } from './model';

export type BoardLibraryOwnership = 'all' | 'owned' | 'others' | `person:${string}`;
export type BoardLibrarySort = 'modified' | 'created' | 'name';

const boardNames = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });

/** Les autres personnes qui possèdent ces tableaux, par nom ; un serveur d’avant ne donne pas les noms. */
export function boardOwners(boards: readonly BoardSummary[], accountId: string) {
  const names = new Map(boards.flatMap(({ ownerId, ownerName }) => ownerId !== accountId && ownerName ? [[ownerId, ownerName] as const] : []));
  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => boardNames.compare(a.name, b.name));
}

export function organizeLibraryBoards(boards: readonly BoardSummary[], { accountId, ownership, sort }: {
  accountId: string; ownership: BoardLibraryOwnership; sort: BoardLibrarySort;
}): readonly BoardSummary[] {
  const visible = ownership === 'all' ? boards : ownership.startsWith('person:') ? boards.filter(board => board.ownerId === ownership.slice(7)) : boards.filter(board => (board.ownerId === accountId) === (ownership === 'owned'));
  if (sort === 'name') return [...visible].sort((a, b) => boardNames.compare(a.name, b.name));
  if (sort === 'created') {
    const dated = visible.map(board => {
      const time = Date.parse(board.createdAt);
      return { board, time: Number.isNaN(time) ? -Infinity : time };
    });
    return dated.sort((a, b) => a.time === b.time ? 0 : b.time - a.time).map(({ board }) => board);
  }
  return visible;
}
