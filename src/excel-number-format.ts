import { locale } from './i18n/text.ts';

/** Ce qu’Excel affiche et que la valeur seule perdrait : les zéros de tête d’un code, et le pourcentage. */
export type NumberDisplay = { percent: true } | { digits: readonly { place?: '0' | '#'; text?: string }[] };

/** Rien pour les autres formats : la valeur enregistrée, exacte, reste utilisable dans un calcul. */
export function numberDisplay(id: number, custom: string | undefined): NumberDisplay | undefined {
  if (custom === undefined) return id === 9 || id === 10 ? { percent: true } : undefined;
  // Un guillemet jamais refermé ne fait pas un format lisible.
  const parts: string[] = custom.match(/"(?:[^"]|"")*"|\\.|[_*].|\[[^[\]]*\]|[\s\S]/gu) ?? [];
  const end = parts.indexOf(';');
  const tokens = (end < 0 ? parts : parts.slice(0, end)).filter(part => !/^(?:[_*].|\[.*\])$/su.test(part));
  if (tokens.filter(token => token === '%').length === 1) return { percent: true };
  const digits = tokens.map(token => token === '0' || token === '#' ? { place: token } as const
    : { text: token.length > 1 && token[0] === '"' ? token.slice(1, -1).replaceAll('""', '"') : token.length > 1 && token[0] === '\\' ? token.slice(1) : token, plain: token.length === 1 });
  if (digits.some(token => token.text !== undefined && token.plain && !/^[ \-+():]$/u.test(token.text))) return undefined;
  const places = digits.flatMap(({ place }) => place ?? []);
  // Un zéro placé avant un autre chiffre en impose l’affichage : c’est un code, pas une quantité.
  return places.slice(0, -1).includes('0') ? { digits: digits.map(({ place, text }) => place ? { place } : { text }) } : undefined;
}

export function shownNumber(text: string, display: NumberDisplay): string {
  const value = Number(text);
  if ('percent' in display) {
    const percent = Number((value * 100).toPrecision(15));
    if (Math.abs(percent) >= 1e15) return text;
    return percent.toLocaleString(locale, { maximumFractionDigits: 15, useGrouping: false }) + (locale.startsWith('fr') ? ' %' : '%');
  }
  if (!Number.isSafeInteger(value) || value < 0) return text;
  let left = String(value), written = '';
  const first = display.digits.findIndex(({ place }) => place);
  for (let index = display.digits.length - 1; index >= 0; index--) {
    const { place, text: literal = '' } = display.digits[index];
    if (!place) { written = literal + written; continue; }
    const digits = index === first ? left : left.slice(-1);
    left = left.slice(0, left.length - digits.length);
    written = (digits || (place === '0' ? '0' : '')) + written;
  }
  return written.trim();
}
