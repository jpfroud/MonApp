import { t } from './i18n/text.ts';

/** Le serveur nomme un invité classé « Invité » et un code tiré au sort. Seul le mot se traduit. */
export function pseudonymText(pseudonym: string) {
  const code = /^Invité ([0-9a-f]{16})$/u.exec(pseudonym)?.[1];
  return code ? t('Invité {code}', { code }) : pseudonym;
}
