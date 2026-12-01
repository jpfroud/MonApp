export const maxObjectLinkLength = 2048;

const httpAuthority = /^https?:\/\/([^/?#]+)/i;
const ambiguousCharacters = /[\p{White_Space}\p{Cc}\p{Cf}\p{Cs}\\]/u;
const malformedEscape = /%(?![\da-f]{2})/iu;

export function normalizeObjectLink(value) {
  if (typeof value !== 'string' || value.length > maxObjectLinkLength
    || ambiguousCharacters.test(value) || malformedEscape.test(value)) return undefined;
  const authority = httpAuthority.exec(value)?.[1];
  if (!authority || authority.includes('@')) return undefined;

  let url;
  try { url = new URL(value); } catch { return undefined; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  if (!url.hostname || url.username || url.password || url.href.length > maxObjectLinkLength) return undefined;
  return url.href;
}
