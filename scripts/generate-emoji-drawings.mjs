// Écrit server/emojis/drawings.json.br : le dessin SVG de chaque émoji de src/emoji/emoji-data.ts, teintes comprises.
// Les dessins sont ceux de Twemoji (CC BY 4.0), repris par Iconify. L’archive npm, à la version et à l’empreinte ci-dessous, n’est pas une dépendance :
//   npm pack @iconify-json/twemoji@1.2.5 && node scripts/generate-emoji-drawings.mjs iconify-json-twemoji-1.2.5.tgz
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { brotliCompressSync, constants, gunzipSync } from 'node:zlib';
import { emojiDrawingPattern } from '../server/emojis/drawings.mjs';
import lines from '../src/emoji/emoji-data.ts';
import { emojiId } from '../src/emoji/emoji-id.ts';
import { skinTones, tonedEmoji } from '../src/emoji/skin-tone.ts';

const integrity = 'uKpuIEV0v6K5BW3Mjdyl+XKFVAbbcPxAgifKvEMtZoUZB5+YiY5zaMm2uNNCxyXzAWU9yNLlj41WU6/mvgALsw==';
const [, , path] = process.argv;
if (!path) throw new Error('Donnez l’archive iconify-json-twemoji-1.2.5.tgz.');
const archive = await readFile(path);
if (createHash('sha512').update(archive).digest('base64') !== integrity) throw new Error('Cette archive n’est pas celle attendue.');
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

const { icons, aliases = {} } = unpack('package/icons.json');
const names = new Map(Object.entries(unpack('package/chars.json')).map(([code, name]) => [code.split('-').filter(part => part !== 'fe0f').join('-'), name]));
// Absents de l’index des signes, présents parmi les dessins.
names.set('a9', 'copyright').set('ae', 'registered').set('23-20e3', 'keycap-pound').set('2a-20e3', 'keycap-asterisk');
for (let digit = 0; digit < 10; digit++) names.set(`3${digit}-20e3`, `keycap-${digit}`);

const drawings = {}, missing = [];
for (const line of lines.flatMap(family => family.split('\n'))) {
  const [emoji, label, , notes] = line.split('|');
  for (const tone of notes.endsWith('t') ? skinTones : [0]) {
    const id = emojiId(tonedEmoji(emoji, tone));
    let icon = names.get(id);
    if (aliases[icon]) icon = aliases[icon].parent;
    const drawing = icons[icon];
    if (!drawing) { if (!tone) missing.push(label); continue; }
    const { height = 36 } = drawing;
    const plain = drawing.body.replaceAll(' xmlns="http://www.w3.org/2000/svg"', '');
    const body = height === 36 ? plain : `<g transform="translate(0 ${(36 - height) / 2})">${plain}</g>`;
    if (!emojiDrawingPattern.test(body)) throw new Error('Dessin inattendu : ' + label);
    drawings[id] = body;
  }
}
const content = Buffer.from(JSON.stringify(drawings));
await mkdir(new URL('../server/emojis/', import.meta.url), { recursive: true });
await writeFile(new URL('../server/emojis/drawings.json.br', import.meta.url), brotliCompressSync(content, { params: {
  [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: content.length } }));
console.log(`${Object.keys(drawings).length} dessins. Sans dessin : ${missing.join(', ') || 'aucun'}.`);
