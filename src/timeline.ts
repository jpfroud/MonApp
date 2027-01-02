import type { CardFields } from './card-fields';
import { locale, t } from './i18n/text.ts';

export type TimelineScale = 'week' | 'month' | 'quarter';
export interface TimelineRange { startDay: number; endDay: number }

type TimelineDates = Pick<CardFields, 'cardDueDate'> & { cardStartDate?: string | null };
type TimelineObject = TimelineDates & { type: string };
type TimelinePosition = { leftPercent: number; widthPercent: number };

export type TimelineColumn = TimelineRange & TimelinePosition & { label: string };
export type TimelineRow<T> = TimelineRange & TimelinePosition & { card: T; clippedStart: boolean; clippedEnd: boolean };

const dayMs = 24 * 60 * 60 * 1000;
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const longestWindow: Record<TimelineScale, number> = { week: 7, month: 31, quarter: 92 };
const dateLabel = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const weekdayLabel = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekLabel = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });

function dateAtDay(day: number) {
  return new Date(day * dayMs);
}

function dayAtDate(year: number, month: number, date: number) {
  const utc = new Date(0);
  utc.setUTCFullYear(year, month, date);
  return utc.getTime() / dayMs;
}

/** Le jour d’ici : à Los Angeles ou à Tokyo, ce n’est pas toujours celui du temps universel. */
export const localToday = (now = new Date()) => dayAtDate(now.getFullYear(), now.getMonth(), now.getDate());

const minimumDay = dayAtDate(1, 0, 1);
const maximumDay = dayAtDate(9999, 11, 31);

function validDay(day: number) {
  return Number.isSafeInteger(day) && day >= minimumDay && day <= maximumDay;
}

type WeekInfo = { firstDay?: number };
/** Premier jour de la semaine de cette région, de 1 (lundi) à 7 (dimanche) ; lundi quand le navigateur ne le sait pas, comme Firefox. */
export function firstWeekday(region: string) {
  try {
    const known = new Intl.Locale(region) as Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };
    return (known.getWeekInfo?.() ?? known.weekInfo)?.firstDay ?? 1;
  } catch { return 1; }
}
/** La semaine suit le pays de la personne, même si elle lit une autre langue : dimanche au Japon, samedi en Égypte. */
const weekStart = firstWeekday(typeof document === 'undefined' ? locale : navigator.languages?.find(tag => tag.includes('-')) ?? locale);

/** Jours écoulés depuis le début de la semaine. L’époque d’Unix a commencé un jeudi, le quatrième jour. */
export function weekOffset(day: number, first = weekStart) {
  return ((day + 4 - first) % 7 + 7) % 7;
}

export function parseCalendarDay(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || value.length !== 10) return null;
  const parts = datePattern.exec(value);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]) - 1;
  const date = Number(parts[3]);
  const day = dayAtDate(year, month, date);
  return calendarDate(day) === value ? day : null;
}

export function calendarDate(day: number): string | null {
  return validDay(day) ? dateAtDay(day).toISOString().slice(0, 10) : null;
}

export function formatTimelineDate(day: number): string {
  return validDay(day) ? dateLabel.format(dateAtDay(day)) : '';
}

export function timelineWindow(anchorDay: number, scale: TimelineScale, step = 0): TimelineRange | null {
  if (!validDay(anchorDay) || !Number.isSafeInteger(step)) return null;
  if (scale === 'week') {
    const first = anchorDay - weekOffset(anchorDay) + step * 7;
    const startDay = Math.max(minimumDay, first);
    const endDay = Math.min(maximumDay, first + 6);
    return startDay <= endDay ? { startDay, endDay } : null;
  }

  const anchor = dateAtDay(anchorDay);
  const stride = scale === 'quarter' ? 3 : 1;
  const year = anchor.getUTCFullYear();
  const firstMonth = Math.floor(anchor.getUTCMonth() / stride) * stride + step * stride;
  const monthIndex = (year - 1) * 12 + firstMonth;
  if (monthIndex < 0 || monthIndex >= 9999 * 12) return null;
  return { startDay: dayAtDate(year, firstMonth, 1), endDay: dayAtDate(year, firstMonth + stride, 1) - 1 };
}

export function timelineCardRange(card: TimelineDates): TimelineRange | null {
  const start = parseCalendarDay(card.cardStartDate);
  const end = parseCalendarDay(card.cardDueDate);
  if ((card.cardStartDate != null && start === null) || (card.cardDueDate != null && end === null)) return null;
  if (start === null) return end === null ? null : { startDay: end, endDay: end };
  if (end !== null && end < start) return null;
  return { startDay: start, endDay: end ?? start };
}

export function resizeTimelineRange(range: TimelineRange, edge: 'start' | 'end', days: number): TimelineRange | null {
  if (!Number.isSafeInteger(days)) return null;
  const startDay = edge === 'start' ? range.startDay + days : range.startDay;
  const endDay = edge === 'end' ? range.endDay + days : range.endDay;
  return validDay(startDay) && validDay(endDay) && startDay <= endDay ? { startDay, endDay } : null;
}

export function shiftTimelineRange({ startDay, endDay }: TimelineRange, days: number): TimelineRange | null {
  if (!Number.isSafeInteger(days) || !validDay(startDay) || !validDay(endDay) || startDay > endDay) return null;
  const start = startDay + days;
  const end = endDay + days;
  return validDay(start) && validDay(end) ? { startDay: start, endDay: end } : null;
}

function position(window: TimelineRange, startDay: number, endDay: number): TimelinePosition {
  const days = window.endDay - window.startDay + 1;
  return { leftPercent: (startDay - window.startDay) / days * 100, widthPercent: (endDay - startDay + 1) / days * 100 };
}

function endOfColumn(day: number, scale: TimelineScale) {
  if (scale === 'week') return day;
  if (scale === 'month') return day + 6 - weekOffset(day);
  const date = dateAtDay(day);
  return dayAtDate(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - 1;
}

function columnLabel(first: number, last: number, scale: TimelineScale) {
  const start = dateAtDay(first);
  if (scale === 'week') return weekdayLabel.format(start);
  if (scale === 'month') return weekLabel.formatRange(start, dateAtDay(last));
  return monthLabel.format(start);
}

export function buildTimeline<T extends TimelineObject>(cards: readonly T[], window: TimelineRange, scale: TimelineScale) {
  const { startDay, endDay } = window;
  if (!validDay(startDay) || !validDay(endDay) || startDay > endDay || endDay - startDay + 1 > longestWindow[scale]) {
    throw new RangeError(t('La fenêtre de chronologie dépasse l’échelle choisie.'));
  }

  const columns: TimelineColumn[] = [];
  for (let start = startDay; start <= endDay;) {
    const end = Math.min(endDay, endOfColumn(start, scale));
    columns.push({ startDay: start, endDay: end, label: columnLabel(start, end, scale), ...position(window, start, end) });
    start = end + 1;
  }

  const rows: TimelineRow<T>[] = [];
  const unscheduled: T[] = [];
  let outsideCount = 0;
  let extent: TimelineRange | null = null;
  for (const card of cards) {
    if (card.type !== 'card') continue;
    const range = timelineCardRange(card);
    if (!range) {
      unscheduled.push(card);
      continue;
    }
    extent = extent ? { startDay: Math.min(extent.startDay, range.startDay), endDay: Math.max(extent.endDay, range.endDay) } : range;
    const start = Math.max(range.startDay, startDay);
    const end = Math.min(range.endDay, endDay);
    if (start > end) {
      outsideCount++;
      continue;
    }
    rows.push({ card, ...range, ...position(window, start, end), clippedStart: start !== range.startDay, clippedEnd: end !== range.endDay });
  }
  rows.sort((left, right) => left.startDay - right.startDay || left.endDay - right.endDay);
  return { columns, rows, unscheduled, outsideCount, extent };
}
