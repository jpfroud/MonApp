export const stickyTagLimit = 20;
export const stickyTagLength = 32;

export function stickyTagLabel(value, allowTokenless = false) {
  if (typeof value !== 'string') return null;
  const label = value.normalize('NFC').trim();
  if (!label || label.length > stickyTagLength || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)) return null;
  if (!allowTokenless && !/[\p{L}\p{N}]/u.test(label)) return null;
  return label;
}

export function stickyTagKey(label) {
  return label.trim().toLowerCase().normalize('NFC');
}
