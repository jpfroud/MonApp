const gifUrl = /^data:image\/gif;base64,/iu;
export const isGifUrl = (url: string | undefined): url is string => Boolean(url && gifUrl.test(url));

/**
 * Relit la suite de blocs d’un GIF. Les commentaires et les données des logiciels, qui peuvent nommer une personne ou un lieu,
 * ne sont pas gardés ; seul reste le nombre de tours de l’animation. `frames` arrête la lecture après ce nombre d’images.
 */
function readGif(bytes: Uint8Array, frames = Infinity) {
  const text = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (bytes.length < 14 || !/^GIF8[79]a$/u.test(text(0, 6))) return;
  const table = (flags: number) => flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0;
  const width = bytes[6] | bytes[7] << 8, height = bytes[8] | bytes[9] << 8;
  let at = 13 + table(bytes[10]);
  const kept = [bytes.subarray(0, at)];
  /** Fin d’une suite de sous-blocs, absente si le fichier est coupé. */
  const end = (from: number) => {
    let next = from;
    while (next < bytes.length && bytes[next]) next += bytes[next] + 1;
    return next < bytes.length ? next + 1 : undefined;
  };
  let count = 0;
  let blocks = 0;
  while (at < bytes.length && count < frames) {
    // Un fichier fait de blocs vides épuiserait la mémoire.
    if ((blocks += 1) > 50_000) return;
    const kind = bytes[at];
    if (kind === 0x3b) break;
    let next: number | undefined;
    if (kind === 0x21) {
      next = end(at + 2);
      const label = bytes[at + 1];
      if (next && (label === 0xf9 || label === 0x01 || label === 0xff && /^(?:NETSCAPE2\.0|ANIMEXTS1\.0)$/u.test(text(at + 3, 11)))) kept.push(bytes.subarray(at, next));
    } else if (kind === 0x2c && at + 10 < bytes.length) {
      next = end(at + 11 + table(bytes[at + 9]));
      if (next) { kept.push(bytes.subarray(at, next)); count += 1; }
    }
    if (!next) return;
    at = next;
  }
  if (!count || !width || !height) return;
  const size = kept.reduce((total, part) => total + part.length, 1);
  const clean = new Uint8Array(size);
  let offset = 0;
  for (const part of kept) { clean.set(part, offset); offset += part.length; }
  clean[offset] = 0x3b;
  return { bytes: clean, frames: count, width, height };
}

function encode(bytes: Uint8Array) {
  let text = '';
  for (let index = 0; index < bytes.length; index += 8192) text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return 'data:image/gif;base64,' + btoa(text);
}

function decode(url: string) {
  try { return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), letter => letter.charCodeAt(0)); }
  catch { return; }
}

/** Un fichier GIF qui bouge : son adresse si elle tient dans la limite, sinon seulement le fait qu’il bouge. */
export async function animatedGif(file: Blob, side: number, limit: number): Promise<{ url?: string } | undefined> {
  const read = readGif(new Uint8Array(await file.arrayBuffer()));
  if (!read || read.frames < 2) return;
  const fits = read.width <= side && read.height <= side && 22 + Math.ceil(read.bytes.length / 3) * 4 <= limit;
  return fits ? { url: encode(read.bytes) } : {};
}

/** La première image d’un GIF, seule ; toute autre adresse revient telle quelle. */
export function stillImage(url: string) {
  if (!isGifUrl(url)) return url;
  const bytes = decode(url);
  const first = bytes && readGif(bytes, 1);
  return first ? encode(first.bytes) : url;
}

const moving = new Map<string, boolean>();
export function movingGif(url: string | undefined) {
  if (!isGifUrl(url)) return false;
  const known = moving.get(url);
  if (known !== undefined) return known;
  const bytes = decode(url);
  const moves = Boolean(bytes && (readGif(bytes, 2)?.frames ?? 0) > 1);
  // Les adresses pèsent lourd : seules les dernières sont retenues.
  if (moving.size >= 60) moving.clear();
  moving.set(url, moves);
  return moves;
}
