import { language, locale } from './i18n/text.ts';

const local = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
/** « 79 % » en français, « 79% » en anglais. Le bouton de zoom, étroit, garde « 79% » partout. */
export const percentText = (value: number) => language === 'fr' ? `${value} %` : local.format(value / 100);
