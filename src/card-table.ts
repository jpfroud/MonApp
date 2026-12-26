import { cardFields, cardPriorities, cardPriorityLabels, cardStatuses, cardStatusLabels, defaultCardFields, type CardPriority, type CardStatus } from './card-fields';
import { isPlanningCard } from './card-mirrors.ts';
import type { BoardObject } from './model';
import { tableToCsv } from './table';
import { locale, t } from './i18n/text.ts';

export type CardTableSortKey = 'title' | 'estimate' | 'status' | 'start-date' | 'due-date';
export type CardTableGroupBy = 'none' | 'status' | 'priority';

export interface CardTableOptions {
  query: string;
  status: CardStatus | '';
  groupBy: CardTableGroupBy;
  sort: CardTableSortKey;
  direction: 'asc' | 'desc';
}

export interface CardTableStats {
  count: number;
  estimated: number;
  sum: number;
  mean: number | null;
  minimum: number | null;
  maximum: number | null;
  median: number | null;
}

export interface CardTableGroup {
  key: 'all' | CardStatus | CardPriority;
  label: string | null;
  cards: BoardObject[];
  stats: CardTableStats;
}

export interface CardTableProjection {
  cards: BoardObject[];
  groups: CardTableGroup[];
  stats: CardTableStats;
}

const pageSize = 24;
const csvByteLimit = 8 * 1024 * 1024;
const titleCollator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase(locale);
const compare = (left: number | string, right: number | string) => left < right ? -1 : left > right ? 1 : 0;

export function cardTableTitle(card: BoardObject): string {
  return card.text?.trim() || t('Carte sans titre');
}

function estimate(card: BoardObject): number | null {
  const value = card.cardEstimate;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000 ? value : null;
}

function comparePresent<T>(left: T | null, right: T | null, direction: number, compareValues: (left: T, right: T) => number) {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return compareValues(left, right) * direction;
}

function orderCards(left: BoardObject, right: BoardObject, sort: CardTableSortKey, direction: number) {
  switch (sort) {
    case 'title': return comparePresent(left.text?.trim() || null, right.text?.trim() || null, direction, titleCollator.compare);
    case 'estimate': return comparePresent(estimate(left), estimate(right), direction, compare);
    case 'status': return direction * (cardStatuses.indexOf(left.cardStatus ?? defaultCardFields.cardStatus)
      - cardStatuses.indexOf(right.cardStatus ?? defaultCardFields.cardStatus));
    case 'start-date': return comparePresent(left.cardStartDate ?? null, right.cardStartDate ?? null, direction, compare);
    case 'due-date': return comparePresent(left.cardDueDate ?? null, right.cardDueDate ?? null, direction, compare);
  }
}

function summarize(cards: BoardObject[]): CardTableStats {
  const estimates = cards.map(estimate).filter(value => value !== null).sort(compare);
  const estimated = estimates.length;
  const sum = estimates.reduce((total, value) => total + value, 0);
  const middle = Math.floor(estimated / 2);
  return {
    count: cards.length,
    estimated,
    sum,
    mean: estimated ? sum / estimated : null,
    minimum: estimates[0] ?? null,
    maximum: estimates.at(-1) ?? null,
    median: !estimated ? null : estimated % 2 ? estimates[middle] : (estimates[middle - 1] + estimates[middle]) / 2,
  };
}

const statusGroups = cardStatuses.map(key => ({ key, label: cardStatusLabels[key] }));
const priorityGroups = cardPriorities.map(key => ({ key, label: cardPriorityLabels[key] }));

export function projectCardTable(objects: readonly BoardObject[], options: CardTableOptions): CardTableProjection {
  const query = fold(options.query.trim());
  const direction = options.direction === 'desc' ? -1 : 1;
  const cards = objects.filter(object => isPlanningCard(object)
    && (!options.status || (object.cardStatus ?? defaultCardFields.cardStatus) === options.status)
    && (!query || fold(cardTableTitle(object)).includes(query) || fold(object.cardDescription ?? '').includes(query)));
  cards.sort((left, right) => orderCards(left, right, options.sort, direction) || compare(left.id, right.id));
  const stats = summarize(cards);
  if (!cards.length) return { cards, groups: [], stats };
  if (options.groupBy === 'none') return { cards, groups: [{ key: 'all', label: null, cards, stats }], stats };

  const groupByStatus = options.groupBy === 'status';
  const groupKey = groupByStatus ? (card: BoardObject) => card.cardStatus ?? defaultCardFields.cardStatus
    : (card: BoardObject) => card.cardPriority ?? defaultCardFields.cardPriority;
  const groups: CardTableGroup[] = [];
  for (const { key, label } of groupByStatus ? statusGroups : priorityGroups) {
    const matching = cards.filter(card => key === groupKey(card));
    if (matching.length) groups.push({ key, label, cards: matching, stats: summarize(matching) });
  }
  return { groups, stats, cards: groups.flatMap(group => group.cards) };
}

export function cardTablePage(projection: CardTableProjection, requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(projection.cards.length / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pageCount)) : 1;
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const groups: CardTableGroup[] = [];
  let position = 0;
  for (const group of projection.groups) {
    const from = Math.max(0, start - position);
    const to = Math.min(group.cards.length, end - position);
    if (from < to) groups.push({ ...group, cards: group.cards.slice(from, to) });
    position += group.cards.length;
    if (position >= end) break;
  }
  return { page, pageCount, groups };
}

export function cardTableCsv(projection: CardTableProjection): string {
  const encoder = new TextEncoder();
  const chunks = [tableToCsv([[t('Titre'), t('Description'), t('État'), t('Priorité'), t('Début'), t('Échéance'), t('Estimation')]])];
  let bytes = encoder.encode(chunks[0]).byteLength;
  for (const card of projection.cards) {
    const { cardStatus, cardPriority, cardStartDate, cardDueDate } = cardFields(card);
    const row = [card.text ?? '', card.cardDescription ?? '', cardStatusLabels[cardStatus], cardPriorityLabels[cardPriority],
      cardStartDate ?? '', cardDueDate ?? '', String(estimate(card) ?? '')];
    const line = tableToCsv([row]).slice(1);
    bytes += encoder.encode(line).byteLength;
    if (bytes > csvByteLimit) throw new Error(t('Le CSV dépasse 8 Mio. Affinez les filtres avant de l’exporter.'));
    chunks.push(line);
  }
  return chunks.join('');
}
