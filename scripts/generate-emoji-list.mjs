// Écrit src/emoji/emoji-data.ts : tous les émojis d’Unicode, leurs noms et leurs mots de recherche, en français et en anglais.
// Écrit aussi leurs noms anglais dans src/i18n/en/words/emojis.json.
// Les noms viennent des annotations CLDR d’Unicode, reprises par emojibase. L’archive npm, à la version et à l’empreinte ci-dessous, n’est pas une dépendance :
//   npm pack emojibase-data@18.0.0 && node scripts/generate-emoji-list.mjs emojibase-data-18.0.0.tgz
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { tonedEmoji } from '../src/emoji/skin-tone.ts';

const integrity = 'TPPRRYv2zPd0jKI+pTpMquwWNZXYAsC3IVsCMeg2X8y8fEzKwOks4/5bz0YavF5r6d71aGPpb6oDnUEwSLLMoA==';
const [, , path] = process.argv;
if (!path) throw new Error('Donnez l’archive emojibase-data-18.0.0.tgz.');
const archive = await readFile(path);
if (createHash('sha512').update(archive).digest('base64') !== integrity) throw new Error('Cette archive n’est pas celle attendue.');

/** Contenu d’un fichier de l’archive npm. */
const bytes = gunzipSync(archive);
function unpack(name) {
  for (let at = 0; at + 512 <= bytes.length;) {
    const field = (from, to) => bytes.toString('latin1', at + from, at + to).split('\0', 1)[0].trim();
    const size = Number.parseInt(field(124, 136) || '0', 8);
    if (field(0, 100) === name) return JSON.parse(bytes.toString('utf8', at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error('Fichier absent de l’archive : ' + name);
}

const plain = text => text.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').replaceAll('’', '\'').replace(/[\s|]+/gu, ' ').trim();
const tidy = text => text.replaceAll('\u202f:', ' :').replace(/[\s|]+/gu, ' ').trim();
// Le numéro de famille d’emojibase ; « composants » (2) ne contient que des teintes et des cheveux seuls.
const families = [0, 1, 3, 4, 5, 6, 7, 8, 9];
const english = new Map(unpack('package/en/data.json').map(emoji => [emoji.hexcode, emoji]));
const lines = families.map(family => unpack('package/fr/data.json').filter(({ group }) => group === family).sort((a, b) => a.order - b.order).map(emoji => {
  const other = english.get(emoji.hexcode);
  const label = tidy(emoji.label);
  const known = plain(label).split(/[^\p{L}\p{N}]+/u);
  const words = [...new Set([...emoji.tags ?? [], other.label, ...other.tags ?? []].flatMap(text => plain(text).split(/[^\p{L}\p{N}+-]+/u)))]
    .filter(word => word.length > 1 && !known.includes(word));
  const tones = (emoji.skins ?? []).filter(({ tone }) => typeof tone === 'number' || new Set(tone).size === 1);
  for (const { emoji: expected, tone } of tones) {
    const found = tonedEmoji(emoji.emoji, Array.isArray(tone) ? tone[0] : tone);
    if (found !== expected) throw new Error(`Teinte ${tone} de ${emoji.emoji} : ${found} au lieu de ${expected}`);
  }
  if (tones.length && tones.length !== 5) throw new Error('Teintes incomplètes : ' + emoji.emoji);
  // La version sert à taire ce que le poste ne sait pas encore dessiner.
  return [emoji.emoji, label, words.join(' '), (emoji.version > 14 ? emoji.version : '') + (tones.length ? 't' : '')].join('|');
}).join('\n'));

const signs = lines.flatMap(family => family.split('\n')).map(line => line.split('|', 1)[0]);
const englishNames = new Map([...english.values()].map(({ emoji, label }) => [emoji, tidy(label.replaceAll('\'', '’'))]));
await writeFile(new URL('../src/i18n/en/words/emojis.json', import.meta.url),
  JSON.stringify(Object.fromEntries(signs.map(sign => [sign, englishNames.get(sign)])), null, 1) + '\n');
await writeFile(new URL('../src/emoji/emoji-data.ts', import.meta.url), `// Écrit par scripts/generate-emoji-list.mjs, ne pas modifier. Noms : Unicode CLDR, par emojibase-data 18.0.0 (public/licenses).
/** Une chaîne par famille, une ligne par émoji : signe, nom, autres mots, version récente et « t » s’il a des teintes. */
export default [
${lines.map(family => ` // hors traduction : les autres langues ont leur liste, src/i18n/<code>/words/emojis.json.\n ${JSON.stringify(family)}`).join(',\n')}
];
`);
