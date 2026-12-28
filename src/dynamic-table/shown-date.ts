import { isCalendarDate } from '../../server/table-field-data.mjs';
import { locale } from '../i18n/text.ts';

const formats = new Map<string, Intl.DateTimeFormat>();
/** Une date enregistrée « 2027-03-02 » se lit dans la langue de la personne, à l’écran et dans ses exports. Tout autre texte reste tel quel. */
export function shownDate(value: string) {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text) || !isCalendarDate(text)) return value;
  let format = formats.get(locale);
  if (!format) formats.set(locale, format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
  return format.format(new Date(`${text}T00:00:00Z`));
}
