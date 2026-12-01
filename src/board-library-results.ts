import type { BoardSummary } from './model';

export type BoardLibraryOwnership = 'all' | 'owned' | 'others';
export type BoardLibrarySort = 'modified' | 'created' | 'name';

const frenchBoardNames = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

export function organizeLibraryBoards(boards: readonly BoardSummary[], { accountId, ownership, sort }: {
  accountId: string; ownership: BoardLibraryOwnership; sort: BoardLibrarySort;
}): readonly BoardSummary[] {
  const visible = ownership === 'all' ? boards : boards.filter(board => (board.ownerId === accountId) === (ownership === 'owned'));
  if (sort === 'name') return [...visible].sort((a, b) => frenchBoardNames.compare(a.name, b.name));
  if (sort === 'created') {
    const dated = visible.map(board => {
      const time = Date.parse(board.createdAt);
      return { board, time: Number.isNaN(time) ? -Infinity : time };
    });
    return dated.sort((a, b) => a.time === b.time ? 0 : b.time - a.time).map(({ board }) => board);
  }
  return visible;
}
