import { locale } from '../i18n/text.ts';
export function foldSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase(locale);
}
