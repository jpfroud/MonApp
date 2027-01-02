import { isCalendarDate } from '../server/table-field-data.mjs';
import { compareNumericCells, numericCell } from './table.ts';
import { halfWidth } from './written-number.ts';
import { locale } from './i18n/text.ts';

const words = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
const months = [['janvier', 'january'], ['fevrier', 'february'], ['mars', 'march'], ['avril', 'april'], ['mai', 'may'], ['juin', 'june'],
  ['juillet', 'july'], ['aout', 'august'], ['septembre', 'september'], ['octobre', 'october'], ['novembre', 'november'], ['decembre', 'december']];
const weekday = /^(?:lun|mar|mer|jeu|ven|sam|dim|mon|tue|wed|thu|fri|sat|sun)\p{L}*[.,]?\s+(?=\d{1,2}(?:(?:er|st|nd|rd|th)?\s+\p{L}|[/.-]))/u;

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Rang du mois écrit en entier ou en abrégé, en français ou en anglais ; 0 s’il n’en est pas un, ou s’il en désigne deux. */
function monthOf(word: string) {
  const text = word.replace(/\.$/u, '');
  const found = text.length < 3 ? [] : months.flatMap((names, index) => names.some(name => name.startsWith(text)) ? [index + 1] : []);
  return found.length === 1 ? found[0] : 0;
}

function dayNumber(year: number, month: number, day: number, minutes = 0) {
  if (month < 1 || month > 12 || day < 0 || day > new Date(Date.UTC(year || 2000, month, 0)).getUTCDate()) return undefined;
  return year * 10_000 + month * 100 + day + minutes / 1440;
}

const fullYear = (digits: string) => digits.length > 2 ? Number(digits) : Number(digits) + (Number(digits) < 70 ? 2000 : 1900);

/** Place d’une date dans le temps, telle qu’on l’écrit dans une cellule ; sans année, seuls le mois et le jour comptent. */
function writtenDay(value: string, monthFirst: boolean) {
  const text = fold(value).replace(weekday, '');
  const timed = /^(.*\d)(?:t|\s+(?:a\s+|at\s+)?)([01]?\d|2[0-3])[:h]([0-5]\d)?(?::[0-5]\d)?$/u.exec(text);
  const minutes = timed ? Number(timed[2]) * 60 + Number(timed[3] ?? 0) : 0, date = timed ? timed[1] : text;
  if (isCalendarDate(date)) return Number(date.replaceAll('-', '')) + minutes / 1440;
  const digits = /^(\d{1,2})(?:\/(\d{1,2})\/(\d{4}|\d{2})|-(\d{1,2})-(\d{4})|\.(\d{1,2})\.(\d{4}))$/u.exec(date);
  if (digits) {
    const first = Number(digits[1]), second = Number(digits[2] ?? digits[4] ?? digits[6]), year = fullYear(digits[3] ?? digits[5] ?? digits[7]);
    return monthFirst ? dayNumber(year, first, second, minutes) : dayNumber(year, second, first, minutes);
  }
  const dayFirst = /^(\d{1,2})(?:er|st|nd|rd|th)?\s+(\p{L}+\.?)(?:\s+(\d{4}))?$/u.exec(date);
  if (dayFirst) return dayNumber(Number(dayFirst[3] ?? 0), monthOf(dayFirst[2]), Number(dayFirst[1]), minutes);
  const named = /^(\p{L}+\.?)(?:\s+(\d{1,2})(?:st|nd|rd|th)?)?(?:,?\s+(\d{4}))?$/u.exec(date);
  return named && (named[2] || named[3]) ? dayNumber(Number(named[3] ?? 0), monthOf(named[1]), Number(named[2] ?? 0), minutes) : undefined;
}

/** Nombre écrit seul ou avec son unité, d’un côté ou de l’autre : « 1 200 », « -12 % », « 45 € », « $45 », « ₹1,20,000 ». */
const measured = (value: string) => numericCell(halfWidth(value).replace(/^\u2212/u, '-').replace(/^([+-]?)\p{Sc}\s*/u, '$1').replace(/\s*[%\p{Sc}]$/u, ''));

/**
 * Ordre des valeurs d’une colonne : les nombres par grandeur, les dates dans le temps, puis les textes. 03/02 est le 3 février, sauf si une
 * date de la colonne ne se lit que mois en tête.
 */
export function cellOrder(values: readonly string[]): (first: number, second: number) => number {
  const texts = values.map(value => value.trim());
  const slashed = texts.filter(text => /^\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})(?:\s|$)/u.test(text));
  const monthFirst = slashed.some(text => writtenDay(text, false) === undefined) && slashed.every(text => writtenDay(text, true) !== undefined);
  const keys = texts.map((text, index) => {
    const number = measured(text);
    const day = number ? undefined : writtenDay(text, monthFirst);
    return { rank: number ? 0 : day === undefined ? 2 : 1, number, day, text: values[index] };
  });
  return (first, second) => {
    const left = keys[first], right = keys[second];
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.number && right.number) return compareNumericCells(left.number, right.number);
    return left.day !== undefined && right.day !== undefined ? left.day - right.day : words.compare(left.text, right.text);
  };
}
