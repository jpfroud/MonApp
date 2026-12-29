/**
 * Un navigateur montre la moitié reçue d’une photo coupée, sans rien dire. Un PNG va jusqu’à son morceau IEND, un JPEG jusqu’à la fin de sa
 * dernière passe. Ce qui suit (vidéo d’une photo animée, vignette) ne compte pas ; un autre format n’est pas jugé.
 * Un JPEG arrêté dans sa dernière passe, sans marque de fin, peut être entier. Rend alors le même fichier avec sa marque, puis avec deux suites
 * de points quelconques : s’il en manquait, elles changent l’image (`sameWith`).
 */
export function isWholeImage(bytes: Uint8Array): boolean | Uint8Array<ArrayBuffer>[] {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return wholePng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return wholeJpeg(bytes);
  return true;
}

function wholePng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 12 <= bytes.length;) {
    const end = at + 12 + view.getUint32(at);
    if (view.getUint32(at + 4) === 0x49454e44) return end <= bytes.length; // IEND
    at = end;
  }
  return false;
}

/** Le début de ces deux suites. */
const guesses = [[0x35, 0xca, 0x59, 0xa6, 0x93, 0x6c, 0xd2, 0x2d], [0xc3, 0x1e, 0x78, 0xe1, 0x4b, 0xb4, 0x87, 0x5a]];

function wholeJpeg(bytes: Uint8Array) {
  let at = 2, scanning = false, restarts = 0;
  // Un JPEG progressif affine chaque fréquence en plusieurs passes : zéro quand la dernière est venue.
  const left = new Map<number, Uint8Array>();
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) { at += 1; continue; } // Données d’une passe, ou remplissage.
    const marker = bytes[at + 1];
    if (marker === 0xd9) return true;
    if (marker >= 0xd0 && marker <= 0xd7) restarts += 1;
    // Octet échappé, reprise ou bourrage : la passe continue.
    if (marker === 0 || marker === 0xff || marker === 1 || marker >= 0xd0 && marker <= 0xd8) { at += marker === 0xff ? 1 : 2; continue; }
    if (at + 3 >= bytes.length) return false;
    const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
    scanning = marker === 0xda && end < bytes.length;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      for (let part = 0; part < bytes[at + 9]; part += 1) left.set(bytes[at + 10 + part * 3], new Uint8Array(64).fill(255));
    }
    if (scanning) {
      restarts = 0;
      const parts = bytes[at + 4], [first, last, bits] = bytes.subarray(at + 5 + parts * 2, at + 8 + parts * 2);
      for (let part = 0; part < parts; part += 1) left.get(bytes[at + 5 + part * 2])?.fill(bits & 15, first, last + 1);
    }
    at = end;
  }
  if (!scanning || !left.size || [...left.values()].some(rest => rest.some(Boolean))) return false;
  const received = bytes.at(-1) === 0xff ? bytes.subarray(0, -1) : bytes;
  return [[], ...guesses.map(guess => {
    const more = Array.from({ length: 8 }, () => guess).flat();
    return [...more, 0xff, 0xd0 + restarts % 8, ...more];
  })].map(points => {
    const more = [...points, 0xff, 0xd9];
    const whole = new Uint8Array(received.length + more.length);
    whole.set(received);
    whole.set(more, received.length);
    return whole;
  });
}

/** Vrai si l’image reste la même avec ces suites : elle était entière. Comparée par carrés, pour ne pas la garder trois fois en mémoire. */
export async function sameWith(image: HTMLImageElement, variants: readonly Uint8Array<ArrayBuffer>[]): Promise<boolean> {
  const side = 1024, canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  const square = (source: HTMLImageElement, x: number, y: number) => {
    context.clearRect(0, 0, side, side);
    context.drawImage(source, -x, -y);
    return new Uint32Array(context.getImageData(0, 0, side, side).data.buffer);
  };
  for (const bytes of variants) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })), other = new Image();
    other.src = url;
    try {
      await other.decode();
      if (other.naturalWidth !== image.naturalWidth || other.naturalHeight !== image.naturalHeight) return false;
      for (let y = 0; y < image.naturalHeight; y += side) for (let x = 0; x < image.naturalWidth; x += side) {
        const [before, after] = [square(image, x, y), square(other, x, y)];
        if (before.some((point, index) => point !== after[index])) return false;
      }
    } catch { return false; } finally { URL.revokeObjectURL(url); }
  }
  return true;
}

/** Texte d’un dessin SVG : sa marque d’ordre, puis l’encodage qu’il déclare, sinon UTF-8. */
export function decodeVector(bytes: Uint8Array): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be'
    : bytes[0] === 0x3c && bytes[1] === 0 ? 'utf-16le' : bytes[0] === 0 && bytes[1] === 0x3c ? 'utf-16be' : undefined;
  const head = String.fromCharCode(...bytes.subarray(0, 200));
  const declared = mark ?? /^(?:\u00ef\u00bb\u00bf)?\s*<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/iu.exec(head)?.[1] ?? 'utf-8';
  let text: string;
  try { text = new TextDecoder(!mark && /^utf-?16/iu.test(declared) ? 'utf-8' : declared).decode(bytes); }
  catch { text = new TextDecoder().decode(bytes); }
  // Le texte est maintenant en Unicode : sa déclaration d’origine le ferait relire de travers.
  return text.replace(/^(\uFEFF?\s*<\?xml[^>]*?)\s+encoding\s*=\s*["'][^"']*["']/iu, '$1');
}
