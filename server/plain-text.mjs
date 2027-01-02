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

/**
 * Codage d’un CSV d’Excel qui n’est pas en UTF-8 : celui de Windows dans la langue de la personne. `script` : ses lettres s’y suivent, alors que les
 * octets d’un texte français, isolés entre des lettres simples, y donneraient des signes épars.
 */
const regional = [
  [/^ja\b/iu, 'shift_jis', '\\p{scx=Han}\\u3040-\\u30ff'], [/^zh\b.*-(?:tw|hk|mo|hant)\b/iu, 'big5', '\\p{scx=Han}'], [/^zh\b/iu, 'gb18030', '\\p{scx=Han}'],
  [/^ko\b/iu, 'euc-kr', '\\p{scx=Hangul}'], [/^(?:ru|uk|be|bg|sr|mk)\b/iu, 'windows-1251', '\\p{Script=Cyrillic}'], [/^el\b/iu, 'windows-1253', '\\p{Script=Greek}'],
  [/^he\b/iu, 'windows-1255', '\\p{Script=Hebrew}'], [/^(?:ar|fa|ur)\b/iu, 'windows-1256', '\\p{Script=Arabic}'], [/^th\b/iu, 'windows-874', '\\p{Script=Thai}'],
  [/^(?:pl|cs|sk|hu|sl|hr|ro|sq|bs)\b/iu, 'windows-1250'], [/^(?:tr|az)\b/iu, 'windows-1254'], [/^(?:lt|lv|et)\b/iu, 'windows-1257'], [/^vi\b/iu, 'windows-1258'],
];

/** Une langue par alphabet : de quoi reconnaître un texte sans savoir qui l’a écrit. */
export const everyScript = ['ja', 'zh', 'zh-TW', 'ko', 'ru', 'el', 'he', 'ar', 'th'];

/** De quoi reconnaître une écriture sans lire deux fois un long fichier. */
const sampleBytes = 32 * 1024;
function showsScript(bytes, encoding, script) {
  const start = bytes.findIndex(byte => byte >= 0x80);
  if (start < 0) return false;
  const letter = new RegExp(`[${script}]`, 'u'), ideographs = script.includes('scx');
  let foreign = 0, words = 0, run = 0;
  const close = () => { if (run >= (ideographs ? 2 : 3)) words += run; run = 0; };
  for (const sign of new TextDecoder(encoding).decode(bytes.subarray(start, start + sampleBytes))) {
    if (sign > '\u007f') foreign += 1;
    if (letter.test(sign)) run += 1;
    else close();
  }
  close();
  // Quelques octets d’UTF-8 abîmé se lisent aussi en thaï : il en faut davantage pour y croire.
  return words * 2 >= foreign && words >= (brokenUtf8(bytes.subarray(start, start + sampleBytes)) ? 6 : 2);
}

function writtenIn(bytes, encoding, script) {
  if (script && !showsScript(bytes, encoding, script)) return undefined;
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); } catch { return undefined; }
}

function decoded(bytes, languages) {
  try { return strict.decode(bytes); } catch { /* Pas de l’UTF-8 : d’autres logiciels écrivent autrement. */ }
  const mark = bytes[0] << 8 | bytes[1];
  try {
    if (mark === 0xfffe || mark === 0xfeff) return new TextDecoder(mark === 0xfffe ? 'utf-16le' : 'utf-16be', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch { return undefined; }
  const places = languages.flatMap(language => regional.filter(([tag]) => tag.test(language)).slice(0, 1));
  for (const [, encoding, script] of places) {
    const text = script && writtenIn(bytes, encoding, script);
    if (text) return text;
  }
  if (brokenUtf8(bytes)) return undefined;
  // Français avant polonais : c’est Windows en français qui a écrit, et « è » y vaut « è ».
  const first = languages[0] && regional.find(([tag]) => tag.test(languages[0])), local = first && !first[2] && writtenIn(bytes, first[1]);
  if (local) return local;
  const text = new TextDecoder('windows-1252').decode(bytes);
  return unassigned.test(text) ? undefined : text;
}

/**
 * Texte d’un fichier : UTF-8, sinon UTF-16 annoncé par ses deux premiers octets, sinon le codage de Windows dans une des `languages` de la personne,
 * sinon Windows-1252, le choix d’Excel en français ou en anglais pour un CSV. Rien si le contenu n’est pas du texte.
 */
export function plainText(bytes, languages = []) {
  const text = decoded(bytes, languages);
  return text === undefined || controls.test(text) ? undefined : text;
}
