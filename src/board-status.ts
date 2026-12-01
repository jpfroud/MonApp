import type { BoardStatus } from './model';

export const boardStatusLabels: Record<BoardStatus, string> = {
  draft: 'Brouillon', 'in-review': 'En révision', approved: 'Approuvé', done: 'Terminé', outdated: 'Obsolète',
};

export const boardStatuses = Object.keys(boardStatusLabels) as BoardStatus[];

export function isBoardStatus(value: unknown): value is BoardStatus {
  return typeof value === 'string' && Object.hasOwn(boardStatusLabels, value);
}
