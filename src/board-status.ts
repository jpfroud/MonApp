import type { BoardStatus } from './model';
import { t } from './i18n/text.ts';

export const boardStatusLabels: Record<BoardStatus, string> = {
  draft: t('Brouillon'), 'in-review': t('En révision'), approved: t('Approuvé'), done: t('Terminé'), outdated: t('Obsolète'),
};

export const boardStatuses = Object.keys(boardStatusLabels) as BoardStatus[];

export function isBoardStatus(value: unknown): value is BoardStatus {
  return typeof value === 'string' && Object.hasOwn(boardStatusLabels, value);
}
