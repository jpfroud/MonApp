import { t } from './i18n/text.ts';
export { hasCardDates, stripCardAssignee } from '../server/validation.mjs';

export const cardStatuses = ['todo', 'doing', 'done'] as const;
export const cardPriorities = ['low', 'normal', 'high'] as const;

export type CardStatus = typeof cardStatuses[number];
export type CardPriority = typeof cardPriorities[number];

export interface CardFields {
  cardStatus?: CardStatus;
  cardPriority?: CardPriority;
  cardStartDate?: string | null;
  cardDueDate?: string | null;
}

export interface CardDetails {
  cardDescription?: string | null;
  cardEstimate?: number | null;
}

export type CardTableEdit =
  | { field: 'title'; before: string | null; next: string }
  | { field: 'description'; before: string | null; next: string | null }
  | { field: 'estimate'; before: number | null; next: number | null };

export type CardDates = Pick<Required<CardFields>, 'cardStartDate' | 'cardDueDate'>;

export const cardStatusLabels: Record<CardStatus, string> = {
  todo: t('À faire'), doing: t('En cours'), done: t('Terminé'),
};

export const cardPriorityLabels: Record<CardPriority, string> = {
  low: t('Faible'), normal: t('Normale'), high: t('Haute'),
};

export const defaultCardFields: Readonly<Required<CardFields>> = {
  cardStatus: 'todo', cardPriority: 'normal', cardStartDate: null, cardDueDate: null,
};

export function cardDates(object: CardFields): CardDates {
  return { cardStartDate: object.cardStartDate ?? null, cardDueDate: object.cardDueDate ?? null };
}

export function cardFields(object: CardFields): Required<CardFields> {
  return {
    cardStatus: object.cardStatus ?? defaultCardFields.cardStatus,
    cardPriority: object.cardPriority ?? defaultCardFields.cardPriority,
    ...cardDates(object),
  };
}

export function isCard<T extends { type: string }>(object: T | null | undefined): object is T & { type: 'card' } {
  return object?.type === 'card';
}
