/**
 * Un navigateur montre la moitié reçue d’une photo coupée, sans rien dire. Un PNG va jusqu’à son morceau IEND, un JPEG jusqu’à la fin de sa
 * dernière passe. Ce qui suit (vidéo d’une photo animée, vignette) ne compte pas ; un autre format n’est pas jugé.
 */
export function isWholeImage(bytes: Uint8Array): boolean {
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

function wholeJpeg(bytes: Uint8Array) {
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) { at += 1; continue; } // Données d’une passe, ou remplissage.
    const marker = bytes[at + 1];
    if (marker === 0xd9) return true;
    // Octet échappé, reprise ou bourrage : la passe continue.
    if (marker === 0 || marker === 0xff || marker === 1 || marker >= 0xd0 && marker <= 0xd8) { at += marker === 0xff ? 1 : 2; continue; }
    if (at + 3 >= bytes.length) return false;
    at += 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
  }
  return false;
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
