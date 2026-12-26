import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliDecompress, gzip } from 'node:zlib';

/** Ce qu’un dessin d’émoji a le droit de contenir : des formes et leurs réglages, ni texte, ni script, ni adresse extérieure. */
export const emojiDrawingPattern = /^(?:<\/?(?:g|path|circle|ellipse|defs|clipPath|use)(?: (?:cx|cy|r|rx|ry|d|id|transform|opacity|fill|fill-rule|fill-opacity|clip-rule|clip-path|clipPathUnits|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|x|y|width|height|href)="[a-zA-Z\d #.,()-]*")*\/?>)+$/u;

const list = /^[a-f\d]{2,6}(?:-[a-f\d]{2,6}){0,9}(?:,[a-f\d]{2,6}(?:-[a-f\d]{2,6}){0,9}){0,47}$/u;
const compress = promisify(gzip);
/** Compressions simultanées : au-delà, la réponse part telle quelle plutôt que d’occuper tous les fils du serveur. */
const mostCompressions = 2;
let compressions = 0;
async function lighter(body) {
  compressions++;
  try { return await compress(body, { level: 1 }); } finally { compressions--; }
}

let read;
/** Dessins par identifiant, lus à la première demande : presque 8 Mo une fois dépliés. */
export function emojiDrawings() {
  return read ??= readFile(new URL('./drawings.json.br', import.meta.url)).then(promisify(brotliDecompress))
    .then(content => new Map(Object.entries(JSON.parse(content.toString('utf8')))))
    .catch(error => { read = undefined; throw error; });
}

/**
 * Dessins des émojis demandés. Comme les tracés d’icônes, ils sont publiés avec l’application : ni le compte ni le tableau ne comptent.
 * `undefined` pour une demande mal formée.
 */
export async function emojiDrawingsAnswer({ searchParams }, compressed) {
  const ids = searchParams.getAll('ids');
  if (searchParams.size !== 1 || ids.length !== 1 || !list.test(ids[0])) return;
  const drawings = await emojiDrawings();
  const asked = [...new Set(ids[0].split(','))];
  const known = asked.filter(id => drawings.has(id));
  const body = Buffer.from(JSON.stringify({ drawings: Object.fromEntries(known.map(id => [id, drawings.get(id)])) }));
  const lightened = compressed && compressions < mostCompressions;
  return {
    body: lightened ? await lighter(body) : body,
    headers: { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding', ...(lightened && { 'Content-Encoding': 'gzip' }),
      'Cache-Control': known.length === asked.length ? 'public, max-age=31536000, immutable' : 'no-store' },
  };
}
