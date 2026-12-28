// Réglages ajoutés aux tableaux dynamiques par la 1.0.6 : types de colonnes nouveaux, choix réglés et vues.
// Rangés dans `points` à partir de l’adresse 40000, qu’une page plus ancienne ignore. Toujours x = adresse × 256 + 1.
// 40000 : y = version du format + 16 × longueur en octets. 40001 et plus : un JSON en UTF-8, trois octets par point.
// { c: [null | { k: type, o: [[nom, couleur]] }], v: [{ i: identifiant, t: 't' | 'l', n: nom, g: colonne, s: [colonne, sens], f: [[colonne, test, valeur]], h: [colonnes] }],
//   w: [[ligne, colonne, empreinte du texte, [[début, fin, drapeaux, couleur, lien]]]] }
import { normalizeBoardTextFormat, readBoardRichTextLinks } from './board-rich-text.mjs';
import { parseTableText } from './table-text.mjs';
import { RequestError } from './validation.mjs';

const first = 40_000, end = 42_048, version = 1;
export const tableExtrasLimit = (end - first - 1) * 3;
export const isTableExtra = ({ x }) => x >= first * 256 && x < end * 256;
const at = (address, y) => ({ x: address * 256 + 1, y });

/** Le contenu du bloc ; `newer` : écrit par une version plus récente, à garder tel quel. */
export function readTableExtras(points) {
  const block = (points ?? []).filter(isTableExtra);
  const header = block.find(({ x }) => x === first * 256 + 1)?.y;
  if (!Number.isInteger(header) || header < 1) return {};
  if (header % 16 !== version) return { newer: block };
  const size = Math.floor(header / 16);
  if (size > tableExtrasLimit) return {};
  const bytes = new Uint8Array(Math.ceil(size / 3) * 3);
  for (const { x, y } of block) {
    const place = ((x - 1) / 256 - first - 1) * 3;
    if (Number.isInteger(place) && place >= 0 && place < bytes.length && y >= 0 && y <= 0xffffff) bytes.set([y >> 16, y >> 8 & 255, y & 255], place);
  }
  try {
    const found = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
    const record = value => value && typeof value === 'object' && !Array.isArray(value), list = value => Array.isArray(value) ? value : [];
    // Un bloc importé peut porter n’importe quoi : seules les formes attendues entrent.
    return { extras: { w: list(found?.w).filter(Array.isArray), c: list(found?.c).map(column => record(column) ? column : null), v: list(found?.v).filter(record).map(({ s, f, h, ...view }) => ({ ...view,
      ...(Array.isArray(s) && { s }), ...(Array.isArray(f) && { f: f.filter(Array.isArray) }), ...(Array.isArray(h) && { h }) })) } };
  } catch { return {}; }
}

export function writeTableExtras({ c = [], v = [], w = [] }) {
  if (!c.some(Boolean) && !v.length && !w.length) return [];
  const bytes = new TextEncoder().encode(JSON.stringify({ c: Array.from(c, column => column ?? null), v, ...(w.length && { w }) }));
  if (bytes.length > tableExtrasLimit) throw new RangeError('table_extras_full');
  const points = [at(first, version + 16 * bytes.length)];
  for (let index = 0; index < bytes.length; index += 3) points.push(at(first + 1 + index / 3, (bytes[index] << 16) + ((bytes[index + 1] ?? 0) << 8) + (bytes[index + 2] ?? 0)));
  return points;
}

/** Les réglages suivent leurs colonnes. `columns` : pour chaque colonne d’arrivée, son rang d’origine, ou null si elle est neuve. */
export function reorderTableExtras({ c = [], v = [], w = [] }, columns, rows) {
  const to = rank => columns.indexOf(rank), line = rank => rows ? rows.indexOf(rank) : rank;
  return { ...(w.length && { w: w.filter(cell => to(cell[1]) >= 0 && line(cell[0]) >= 0).map(([row, column, ...words]) => [line(row), to(column), ...words]) }), c: columns.map(from => from === null ? null : c[from] ?? null), v: v.map(({ g, s, f, h, ...view }) => ({ ...view,
    ...(to(g) >= 0 && { g: to(g) }), ...(Array.isArray(s) && to(s[0]) >= 0 && { s: [to(s[0]), s[1]] }),
    ...(Array.isArray(f) && { f: f.filter(entry => to(entry?.[0]) >= 0).map(([column, ...test]) => [to(column), ...test]) }),
    ...(Array.isArray(h) && { h: h.map(to).filter(rank => rank >= 0) }) })) };
}

/** Rang d’origine de chaque ligne ou colonne, d’après son contenu : une page ancienne en déplace, en ajoute ou en retire d’entières. */
function lineOrder(before, after, titles) {
  const old = before.map(line => JSON.stringify(line)), next = after.map(line => JSON.stringify(line)), used = new Set();
  const take = found => { if (found >= 0) used.add(found); return found >= 0 ? found : null; };
  const even = old.length === next.length;
  // Deux lignes vides se ressemblent : celle qui n’a pas bougé garde d’abord son rang.
  const stayed = next.map((value, index) => even && old[index] === value ? take(index) : null);
  const order = next.map((value, index) => stayed[index] ?? take(old.findIndex((other, rank) => !used.has(rank) && other === value)));
  if (even) return order.map((from, index) => from ?? (used.has(index) ? null : take(index)));
  // Une cellule changée en même temps : le titre désigne encore la colonne.
  return titles ? order.map((from, index) => from ?? take(before.findIndex((line, rank) => !used.has(rank) && line[0].trim() && line[0] === after[index][0]))) : order;
}
const turned = rows => rows[0].map((_, column) => rows.map(row => row[column]));

/** Une page 1.0.5 récrit `points` sans ce bloc : le serveur le lui rend, chaque réglage avec sa colonne. */
export function keepTableExtras(operation, readObject) {
  const { kind, patch, objectId } = operation;
  if (kind !== 'update' || patch.points === undefined && patch.text === undefined || patch.points?.some(isTableExtra)) return operation;
  const table = readObject(objectId);
  if (table?.type !== 'table' || !(table.points ?? []).some(isTableExtra)) return operation;
  const { extras, newer } = readTableExtras(table.points);
  if (patch.points === undefined && !extras) return operation;
  let kept = newer ?? [];
  if (extras) {
    const before = parseTableText(table.text), after = patch.text === undefined ? before : parseTableText(patch.text);
    const order = lineOrder(turned(before), turned(after), true);
    // Les lignes se comparent colonnes remises en place : une colonne ajoutée ne les fait pas toutes changer.
    const rows = lineOrder(before.map(row => order.map(from => from === null ? '' : row[from])), after.map(row => row.map((cell, column) => order[column] === null ? '' : cell)));
    const still = (ranks, count) => ranks.length === count && ranks.every((from, index) => from === index);
    const same = still(order, before[0].length) && still(rows, before.length);
    if (same && patch.points === undefined) return operation;
    const block = table.points.filter(isTableExtra);
    try { kept = same ? block : writeTableExtras(reorderTableExtras(extras, order, rows)); } catch { kept = block; }
  }
  return { ...operation, patch: { ...patch, points: [...(patch.points ?? table.points.filter(point => !isTableExtra(point))), ...kept] } };
}

/** Empreinte des réglages d’un tableau : une page dit sur quel état elle a calculé les siens. */
export function tableExtrasMark(points) {
  let first = 2166136261, second = 5381;
  for (const { x, y } of (points ?? []).filter(isTableExtra).sort((a, b) => a.x - b.x)) for (const value of [x, y]) {
    first = Math.imul(first ^ value, 16777619);
    second = Math.imul(second, 33) + value | 0;
  }
  return `${first >>> 0}.${second >>> 0}`;
}

/** Deux réglages faits en même temps : le second se recalcule sur le premier au lieu de l’effacer. Lu dans la transaction, une fois écarté un envoi déjà enregistré. */
export function checkTableExtras({ expectedTableExtras: expected, patch }, table) {
  if (expected !== undefined && table.type === 'table' && patch?.points && tableExtrasMark(table.points) !== expected) {
    throw new RequestError(409, 'table_extras_changed', 'Les réglages de ce tableau viennent de changer. Réessayez.');
  }
}

const styleOf = ([, , flags, color, link]) => JSON.stringify([flags, color ?? '', link ?? '']);
const runsOf = (w, rows) => w.flatMap(([row, column, , runs]) => (Array.isArray(runs) ? runs : []).filter(Array.isArray).map(run => ({ style: styleOf(run), link: run[4], text: String(rows[row]?.[column] ?? '').slice(run[0], run[1]) })));

/**
 * Un visiteur écrit dans les cellules sans régler types, choix, vues ni mots mis en forme. Sa page fait suivre les mots quand il tape autour :
 * n’entrent que des styles déjà présents, et un lien seulement sous le même mot. Le reste vient du tableau enregistré.
 */
export function visitorTablePatch(patch, table) {
  if (table.type !== 'table' || patch.points === undefined && patch.text === undefined) return patch;
  const asked = (patch.points ?? []).filter(isTableExtra);
  const plain = { ...patch, ...(patch.points && { points: patch.points.filter(point => !isTableExtra(point)) }) };
  const kept = keepTableExtras({ kind: 'update', objectId: table.id, patch: plain }, () => table).patch;
  const sent = asked.length ? readTableExtras(asked).extras : undefined, own = readTableExtras(kept.points ?? table.points).extras;
  if (!sent?.w.length || !own?.w.length) return kept;
  const known = runsOf(readTableExtras(table.points).extras?.w ?? [], parseTableText(table.text)), rows = parseTableText(patch.text ?? table.text);
  const w = sent.w.filter(cell => runsOf([cell], rows).every(run => known.some(other => other.style === run.style && (!run.link || other.text === run.text))));
  try { return { ...kept, points: [...(kept.points ?? table.points).filter(point => !isTableExtra(point)), ...writeTableExtras({ ...own, w })] }; } catch { return kept; }
}

/** Un tableau qu’un visiteur crée ou colle n’apporte pas de lien caché sous un mot. */
export function withoutWordLinks(object) {
  const extras = object.type === 'table' && object.points?.some(isTableExtra) ? readTableExtras(object.points).extras : undefined;
  if (!extras?.w.some(([, , , runs]) => Array.isArray(runs) && runs.some(run => Array.isArray(run) && run.length > 4))) return object;
  const w = extras.w.map(([row, column, hash, runs]) => [row, column, hash, (Array.isArray(runs) ? runs : []).filter(Array.isArray).map(run => run.slice(0, 4))]);
  return { ...object, points: [...object.points.filter(point => !isTableExtra(point)), ...writeTableExtras({ ...extras, w })] };
}

/** Empreinte du texte d’une cellule, notée avec ses mots mis en forme. */
export function textHash(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

/** Liens posés sur des mots de cette cellule. Un lien douteux écarte toute sa mise en forme, comme à l’écran. */
export function wordLinks({ points }, column, text) {
  const hash = textHash(text), entry = readTableExtras(points).extras?.w.find(cell => cell[1] === column && cell[2] === hash && Array.isArray(cell[3]));
  const runs = entry?.[3].filter(Array.isArray).flatMap(([start, end, , , link]) => link ? [{ start, end, link }] : []) ?? [];
  if (!runs.length) return [];
  try { return readBoardRichTextLinks(text, normalizeBoardTextFormat({ version: 1, label: { basis: text, runs } }, { kind: 'label', text })); }
  catch { return []; }
}
