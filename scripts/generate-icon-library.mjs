// Écrit les tracés de la bibliothèque d’icônes : server/icons/paths/<catégorie>.mjs, shards.mjs et library.mjs.
// Les noms de src/icon-library/names décident des icônes et de leur catégorie. Les icônes courantes ont leur propre fichier.
// Lucide vient du paquet verrouillé, Tabler de l’archive npm à la version et à l’empreinte ci-dessous, qui n’est pas une dépendance :
//   npm pack @tabler/icons@3.52.0 && node scripts/generate-icon-library.mjs tabler-icons-3.52.0.tgz
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { icons as lucide } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { iconPaths as published } from '../server/icons/library.mjs';
import { encodeIcon, maxIconLength } from '../server/icons/png.mjs';
import { commonIcons, iconCategories } from '../src/icon-library/catalog.ts';

const tablerIntegrity = 'dldKlJNfO/gZnGLcIY0X2EFFKIMGwL/rEvTqglvBgAPFiwj9pZOCN5V3Sf0Gyjq6foX4VQmLdOmsS4w5FdWKAw==';
const round = value => Math.round(value * 100);

/** Contenu d’un fichier de l’archive npm. */
function unpack(archive, name) {
  const bytes = gunzipSync(archive);
  for (let at = 0; at + 512 <= bytes.length;) {
    const field = (from, to) => bytes.toString('latin1', at + from, at + to).split('\0', 1)[0].trim();
    const size = Number.parseInt(field(124, 136) || '0', 8);
    if (field(0, 100) === name) return bytes.toString('utf8', at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error('Fichier absent de l’archive : ' + name);
}

const number = value => {
  const result = Number(value ?? 0);
  if (!Number.isFinite(result)) throw new Error('Nombre illisible : ' + value);
  return result;
};

/** Un arc SVG en courbes de Bézier d’un quart de tour au plus (annexe F.6 de la norme SVG). */
function arc([x0, y0], [rx, ry, tilt, large, sweep, x, y]) {
  if (!rx || !ry) return [['L', x, y]];
  if (x0 === x && y0 === y) return [];
  const angle = tilt * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const px = cos * (x0 - x) / 2 + sin * (y0 - y) / 2, py = cos * (y0 - y) / 2 - sin * (x0 - x) / 2;
  let a = Math.abs(rx), b = Math.abs(ry);
  const excess = (px / a) ** 2 + (py / b) ** 2;
  if (excess > 1) { a *= Math.sqrt(excess); b *= Math.sqrt(excess); }
  const ratio = Math.sqrt(Math.max(0, (a * a * b * b - a * a * py * py - b * b * px * px) / (a * a * py * py + b * b * px * px)));
  const side = large === sweep ? -ratio : ratio;
  const cx = side * a * py / b, cy = -side * b * px / a;
  const middleX = cos * cx - sin * cy + (x0 + x) / 2, middleY = sin * cx + cos * cy + (y0 + y) / 2;
  const start = Math.atan2((py - cy) / b, (px - cx) / a);
  let turn = Math.atan2((-py - cy) / b, (-px - cx) / a) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const count = Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-6);
  const step = turn / count, pull = 4 / 3 * Math.tan(step / 4);
  const place = (u, v) => [cos * a * u - sin * b * v + middleX, sin * a * u + cos * b * v + middleY];
  return Array.from({ length: count }, (_, index) => {
    const t = start + index * step, next = t + step;
    const last = index === count - 1 ? [x, y] : place(Math.cos(next), Math.sin(next));
    return ['C', ...place(Math.cos(t) - pull * Math.sin(t), Math.sin(t) + pull * Math.cos(t)),
      ...place(Math.cos(next) + pull * Math.sin(next), Math.sin(next) - pull * Math.cos(next)), ...last];
  });
}

const operands = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Commandes absolues M, L, C et Z d’un attribut `d`. */
function commands(d) {
  const result = [];
  let at = 0, command = '', x = 0, y = 0, startX = 0, startY = 0, handle, previous = '';
  const blank = /[\s,]*/uy, value = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iuy;
  const skip = () => { blank.lastIndex = at; blank.exec(d); at = blank.lastIndex; };
  const read = flag => {
    skip();
    if (flag) return number(d[at++]); // Deux drapeaux d’arc peuvent se suivre sans séparateur.
    value.lastIndex = at;
    const match = value.exec(d);
    if (!match) throw new Error('Tracé illisible : ' + d);
    at = value.lastIndex;
    return number(match[0]);
  };
  for (skip(); at < d.length; skip()) {
    if (/[a-z]/iu.test(d[at])) command = d[at++];
    const kind = command.toLowerCase(), offsetX = command === kind ? x : 0, offsetY = command === kind ? y : 0;
    if (!Object.hasOwn(operands, kind)) throw new Error('Commande inconnue : ' + command);
    const list = Array.from({ length: operands[kind] }, (_, index) => read(kind === 'a' && (index === 3 || index === 4)));
    const from = [x, y];
    if (kind === 'z') { result.push(['Z']); x = startX; y = startY; }
    else {
      if (kind === 'h') x = offsetX + list[0];
      else if (kind === 'v') y = offsetY + list[0];
      else { x = offsetX + list.at(-2); y = offsetY + list.at(-1); }
      const point = index => [offsetX + list[index], offsetY + list[index + 1]];
      const mirrored = kinds => kinds.includes(previous) ? [2 * from[0] - handle[0], 2 * from[1] - handle[1]] : from;
      if (kind === 'm') { result.push(['M', x, y]); startX = x; startY = y; command = command === 'm' ? 'l' : 'L'; }
      else if ('lhv'.includes(kind)) result.push(['L', x, y]);
      else if (kind === 'a') result.push(...arc(from, [...list.slice(0, 5), x, y]));
      else if (kind === 'c' || kind === 's') {
        const first = kind === 'c' ? point(0) : mirrored('cs');
        handle = point(kind === 'c' ? 2 : 0);
        result.push(['C', ...first, ...handle, x, y]);
      } else {
        handle = kind === 'q' ? point(0) : mirrored('qt');
        const toward = ([a, b]) => [a + (handle[0] - a) * 2 / 3, b + (handle[1] - b) * 2 / 3];
        result.push(['C', ...toward(from), ...toward([x, y]), x, y]);
      }
    }
    previous = kind;
  }
  return result;
}

/** Une forme SVG simple devient un tracé. */
function shape(tag, attributes) {
  const get = name => number(attributes[name]);
  if (tag === 'path') return attributes.d;
  if (tag === 'line') return `M${get('x1')} ${get('y1')}L${get('x2')} ${get('y2')}`;
  if (tag === 'polyline' || tag === 'polygon') return 'M' + attributes.points + (tag === 'polygon' ? 'Z' : '');
  if (tag === 'circle' || tag === 'ellipse') {
    const rx = get(tag === 'circle' ? 'r' : 'rx'), ry = get(tag === 'circle' ? 'r' : 'ry'), left = get('cx') - rx;
    // Plus petit que le demi-trait, un cercle est un point plein : sans ce segment nul, les navigateurs y laissent un trou.
    const center = Math.max(rx, ry) < 1 ? `M${get('cx')} ${get('cy')}h0` : '';
    return `M${left} ${get('cy')}a${rx} ${ry} 0 0 1 ${2 * rx} 0a${rx} ${ry} 0 0 1 ${-2 * rx} 0z${center}`;
  }
  if (tag !== 'rect') throw new Error('Forme inconnue : ' + tag);
  const x = get('x'), y = get('y'), w = get('width'), h = get('height');
  const rx = Math.min(number(attributes.rx ?? attributes.ry), w / 2), ry = Math.min(number(attributes.ry ?? attributes.rx), h / 2);
  if (!rx || !ry) return `M${x} ${y}h${w}v${h}h${-w}z`;
  const corner = (dx, dy) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
  return `M${x + rx} ${y}h${w - 2 * rx}${corner(rx, ry)}v${h - 2 * ry}${corner(-rx, ry)}h${2 * rx - w}${corner(-rx, -ry)}v${2 * ry - h}${corner(rx, -ry)}z`;
}

/** Cercle rempli à un pourcentage. L’aplat de Tabler devient des traits serrés : tout le jeu se dessine avec le même trait. */
function filledCircle(percent) {
  const turn = 2 * Math.PI * percent / 100;
  const place = (angle, along, aside) => `${12 + Math.sin(angle) * along + Math.cos(angle) * aside} ${12 - Math.cos(angle) * along + Math.sin(angle) * aside}`;
  const pieces = ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0'];
  for (const radius of [7.1, 5.3, 3.5, 1.7]) {
    const trim = percent === 100 ? 0 : Math.asin(1 / radius); // Le bout rond s’arrête au bord du secteur.
    const half = (turn - 2 * trim) / 2;
    if (half <= 0) continue;
    const arcTo = angle => `A${radius} ${radius} 0 ${half > Math.PI ? 1 : 0} 1 ${place(angle, radius, 0)}`;
    pieces.push('M' + place(trim, radius, 0) + arcTo(trim + half) + arcTo(trim + 2 * half));
  }
  if (percent === 100) pieces.push('M12 12h0');
  else {
    const near = Math.max(0, 1 / Math.tan(Math.min(turn, Math.PI) / 2));
    pieces.push(`M${place(0, near, 1)}L${place(0, 7, 1)}M${place(turn, near, -1)}L${place(turn, 7, -1)}`);
  }
  return [['path', { d: pieces.join('') }]];
}

/** Écrit le tracé le plus court en M, L, H, V, C, S et Z, à deux décimales. */
function compact(list) {
  let text = '', last = '', x = 0, y = 0, startX = 0, startY = 0, handle;
  const digits = value => {
    const sign = value < 0 ? '-' : '', whole = Math.floor(Math.abs(value) / 100), rest = String(Math.abs(value) % 100).padStart(2, '0').replace(/0+$/u, '');
    return sign + (rest ? (whole || '') + '.' + rest : whole);
  };
  const write = (letter, values) => {
    let result = letter === last && letter !== 'm' && letter !== 'M' ? '' : letter;
    values.map(digits).forEach((value, index) => {
      const before = index ? digits(values[index - 1]) : result ? '' : text.match(/-?[\d.]+$/u)?.[0] ?? '';
      const joined = !before || value[0] === '-' || value[0] === '.' && before.includes('.');
      result += (joined ? '' : ' ') + value;
    });
    return result;
  };
  const emit = (letter, values) => {
    const relative = write(letter.toLowerCase(), values.map((value, index) => value - (letter === 'H' ? x : letter === 'V' ? y : index % 2 ? y : x)));
    const absolute = write(letter, values);
    const chosen = absolute.length < relative.length ? absolute : relative;
    if (/^[a-z]/iu.test(chosen)) last = chosen[0];
    else if (chosen === absolute && absolute !== relative) last = letter;
    text += chosen;
  };
  for (const [kind, ...raw] of list) {
    if (kind === 'Z') { text += 'z'; last = 'z'; x = startX; y = startY; handle = undefined; continue; }
    const values = raw.map(round), [toX, toY] = values.slice(-2);
    // WebKit dessine mal la suite d’un tracé fermé qui ne redit pas son départ.
    if (last === 'z' && kind !== 'M') { emit('M', [x, y]); last = ''; }
    if (kind === 'M') { emit('M', values); startX = toX; startY = toY; handle = undefined; last = ''; }
    else if (kind === 'L') {
      // Un segment nul reste : avec ses bouts ronds, c’est un point.
      if (toY === y) emit('H', [toX]);
      else if (toX === x) emit('V', [toY]);
      else emit('L', values);
      handle = undefined;
    } else {
      const mirror = handle ?? [x, y];
      const short = values[0] === 2 * x - mirror[0] && values[1] === 2 * y - mirror[1];
      emit(short ? 'S' : 'C', short ? values.slice(2) : values);
      handle = values.slice(2, 4);
    }
    x = toX;
    y = toY;
  }
  return text;
}

function lucideNodes(id) {
  const name = id.replace(/(^|-)([a-z\d])/gu, (_, _boundary, letter) => letter.toUpperCase());
  const component = lucide[name] ?? lucide[Object.keys(lucide).find(key => key.toLowerCase() === name.toLowerCase())];
  if (!component) throw new Error('Icône Lucide inconnue : ' + id);
  const inside = renderToStaticMarkup(createElement(component)).replace(/^<svg[^>]*>|<\/svg>$/gu, '');
  return Array.from(inside.matchAll(/<(\w+)((?: [\w-]+="[^"]*")*)(?:\/>|><\/\1>)/gu), ([, tag, attributes]) =>
    [tag, Object.fromEntries(Array.from(attributes.matchAll(/([\w-]+)="([^"]*)"/gu), ([, key, text]) => [key, text]))]);
}

const archive = await readFile(process.argv[2]);
if (createHash('sha512').update(archive).digest('base64') !== tablerIntegrity) throw new Error('L’archive Tabler n’est pas celle attendue.');
const tabler = JSON.parse(unpack(archive, 'package/tabler-nodes-outline.json'));
const tablerInfo = JSON.parse(unpack(archive, 'package/icons.json'));

const output = new URL('../server/icons/', import.meta.url);
const shards = [{ id: 'courantes', icons: commonIcons },
  ...iconCategories.map(({ id, icons }) => ({ id, icons: icons.filter(icon => !commonIcons.includes(icon)) }))];
const kept = [];
let total = 0;
for (const { id: shard, icons } of shards) {
  const lines = icons.map(({ id }) => {
    const name = id.startsWith('tb-') ? id.slice(3) : undefined;
    if (name && (!Object.hasOwn(tabler, name) || tablerInfo[name]?.category === 'Brand')) throw new Error('Icône Tabler inconnue ou de marque : ' + id);
    const percent = Number(/^percentage-([1-9]\d+)$/u.exec(name ?? '')?.[1]);
    const nodes = percent ? filledCircle(percent) : name ? tabler[name] : lucideNodes(id);
    const drawn = compact(nodes.flatMap(([tag, attributes]) => commands(shape(tag, attributes))));
    // Une icône déjà écrite garde son tracé : le serveur compare au pixel près celles que des tableaux contiennent.
    const path = published.get(id) ?? drawn;
    if (path !== drawn) kept.push(id);
    if (!/^M[-\d. mlhvcsz]+$/iu.test(path) || encodeIcon(id, path, '#000000').length > maxIconLength) throw new Error('Tracé inattendu : ' + id);
    return `  ${JSON.stringify(id)}: ${JSON.stringify(path)},`;
  });
  total += lines.length;
  await writeFile(new URL(`paths/${shard}.mjs`, output),
    `// Écrit par scripts/generate-icon-library.mjs. Lucide (ISC et MIT) et Tabler (MIT) : public/licenses.\nexport default {\n${lines.join('\n')}\n};\n`);
}
const ids = shards.map(({ id }) => id);
await writeFile(new URL('shards.mjs', output), `// Écrit par scripts/generate-icon-library.mjs. Le navigateur charge une catégorie à la fois.
const shards = {
${ids.map(id => `  ${id}: () => import('./paths/${id}.mjs'),`).join('\n')}
};

/** Tracés des icônes courantes ou d’une catégorie, par identifiant. */
export async function loadIconPaths(shard) {
  return (await shards[shard]()).default;
}
`);
await writeFile(new URL('library.mjs', output), `// Écrit par scripts/generate-icon-library.mjs. Liste fermée des icônes que le serveur reconnaît.
${ids.map(id => `import ${id} from './paths/${id}.mjs';`).join('\n')}

export const iconPaths = new Map([
${ids.map(id => `  ${id},`).join('\n')}
].flatMap(Object.entries));
`);
console.log(total + ' icônes écrites.' + (kept.length ? ' Redessinées par leur jeu, gardées telles quelles : ' + kept.join(', ') : ''));
