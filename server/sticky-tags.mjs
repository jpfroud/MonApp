export const stickyTagLimit = 20;
export const stickyTagLength = 32;

/** Blancs de suite et signes sans largeur : deux étiquettes que rien ne distingue à l’œil. Les liants des émojis et du persan restent. */
const plainSpaces = value => value.replace(/[\u00ad\u200b\u2060\ufeff]/gu, '').replace(/[\p{Zs}\t]+/gu, ' ').trim();

export function stickyTagLabel(value, allowTokenless = false) {
  if (typeof value !== 'string') return null;
  const label = (allowTokenless ? value : plainSpaces(value)).normalize('NFC').trim(); // une étiquette déjà enregistrée se compare telle quelle
  if (!label || label.length > stickyTagLength || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) return null;
  if (!allowTokenless && !/[\p{L}\p{N}]/u.test(label)) return null;
  return label;
}

export function stickyTagKey(label) {
  return label.trim().toLowerCase().normalize('NFC');
}
