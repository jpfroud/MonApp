import { locale, t } from '../i18n/text.ts';
const timeOnly = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
const dayAndTime = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** L’heure seule aujourd’hui, le jour et l’heure avant. */
export function formatMoment(value: string, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '';
  if (date >= startOfDay(now)) return timeOnly.format(date);
  const text = dayAndTime.format(date);
  // hors traduction : en anglais des États-Unis, la première virgule est celle de l’année.
  return locale.startsWith('fr') ? text.replace(', ', ' à ') : text;
}

/** « Aujourd’hui », « 7 derniers jours », « Plus ancien » : l’ordre reçu est gardé, un groupe vide n’apparaît pas. */
export function byPeriod<Item extends { createdAt: string }>(items: readonly Item[], now = new Date()) {
  const today = startOfDay(now);
  const week = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7);
  const groups: { title: string; items: Item[] }[] = [{ title: t('Aujourd’hui'), items: [] }, { title: t('7 derniers jours'), items: [] }, { title: t('Plus ancien'), items: [] }];
  for (const item of items) {
    const date = new Date(item.createdAt);
    groups[date >= today ? 0 : date >= week ? 1 : 2].items.push(item);
  }
  return groups.filter(group => group.items.length);
}
