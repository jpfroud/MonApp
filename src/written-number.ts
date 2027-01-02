import { locale } from './i18n/text.ts';

let known: { locale: string; point: boolean } | undefined;
/** Vrai si la personne écrit 1.5 et non 1,5 : pour elle, « 1,200 » vaut mille deux cents. */
export function writesDecimalPoint() {
  if (known?.locale !== locale) {
    known = { locale, point: new Intl.NumberFormat(locale).formatToParts(1.5).some(({ type, value }) => type === 'decimal' && value === '.') };
  }
  return known.point;
}

/** Chiffres et signes pleine chasse, tels qu’un clavier japonais ou chinois les écrit, ramenés aux ordinaires. */
export const halfWidth = (text: string) => text.replace(/[\uff01-\uff5e\uffe5]/gu, sign => sign.normalize('NFKC'));

/** Milliers séparés par des virgules : 1,200 ou 1,234,567.5 ; en Inde, 12,34,567. « 0,125 » n’en a pas. */
const commaGroups = /^[+-]?[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/u;
/** Milliers séparés par des points, comme en Allemagne ou au Brésil : 1.234.567,5. */
const pointGroups = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/u;

/**
 * Nombre sans ses séparateurs de milliers. Deux signes différents, ou deux fois le même, ne laissent pas de doute ; une seule virgule suivie de
 * trois chiffres se lit comme la personne écrit ses nombres. Un seul point reste une décimale : aucune langue de l’application ne l’emploie autrement.
 */
export function withoutGroups(written: string) {
  if (commaGroups.test(written) && (writesDecimalPoint() || /[.]|,\d+,/u.test(written))) return written.replaceAll(',', '');
  // 192.168.100.200 est une adresse.
  const address = written.split('.').length === 4 && written.split('.').every(part => Number(part) <= 255);
  if (pointGroups.test(written) && !address && /,|\.\d+\./u.test(written)) return written.replaceAll('.', '');
  return written;
}
