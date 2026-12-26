const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
/** Octets que Windows-1252 laisse sans signe : un vrai texte n’en contient pas. */
const unassigned = /[\u0081\u008d\u008f\u0090\u009d]/u;
/** « Ã© » ou « â€™ » : de l’UTF-8 abîmé plus loin, qui se lirait de travers. */
function brokenUtf8(bytes) {
  const follows = at => bytes[at] >= 0x80 && bytes[at] <= 0xbf;
  let pairs = 0, alone = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    if (bytes[at] < 0x80) continue;
    const length = bytes[at] >= 0xc0 && bytes[at] <= 0xdf && follows(at + 1) ? 1 : bytes[at] >= 0xe0 && bytes[at] <= 0xef && follows(at + 1) && follows(at + 2) ? 2 : 0;
    if (length) pairs += 1;
    else alone += 1;
    at += length;
  }
  // « É’ » ou « É » suivi d’une espace insécable y ressemblent, une fois de temps en temps.
  return pairs > 0 && pairs >= alone;
}

function decoded(bytes) {
  try { return strict.decode(bytes); } catch { /* Pas de l’UTF-8 : d’autres logiciels écrivent autrement. */ }
  const mark = bytes[0] << 8 | bytes[1];
  try {
    if (mark === 0xfffe || mark === 0xfeff) return new TextDecoder(mark === 0xfffe ? 'utf-16le' : 'utf-16be', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch { return undefined; }
  if (brokenUtf8(bytes)) return undefined;
  const text = new TextDecoder('windows-1252').decode(bytes);
  return unassigned.test(text) ? undefined : text;
}

/**
 * Texte d’un fichier : UTF-8, sinon UTF-16 annoncé par ses deux premiers octets, sinon Windows-1252, le choix d’Excel en français
 * pour un CSV. Rien si le contenu n’est pas du texte.
 */
export function plainText(bytes) {
  const text = decoded(bytes);
  return text === undefined || controls.test(text) ? undefined : text;
}
