// Réglages ajoutés aux tableaux dynamiques par la 1.0.6 : types de colonnes nouveaux, choix réglés et vues.
// Rangés dans `points` à partir de l’adresse 40000, qu’une page plus ancienne ignore. Toujours x = adresse × 256 + 1.
// 40000 : y = version du format + 16 × longueur en octets. 40001 et plus : un JSON en UTF-8, trois octets par point.
// { c: [null | { k: type, o: [[nom, couleur]] }], v: [{ i: identifiant, t: 't' | 'l', n: nom, g: colonne, s: [colonne, sens], f: [[colonne, test, valeur]], h: [colonnes] }],
//   w: [[ligne, colonne, empreinte du texte, [[début, fin, drapeaux, couleur, lien]]]] }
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
export function reorderTableExtras({ c = [], v = [], w = [] }, columns) {
  const to = rank => columns.indexOf(rank);
  return { ...(w.length && { w: w.filter(cell => to(cell[1]) >= 0).map(([row, column, ...words]) => [row, to(column), ...words]) }), c: columns.map(from => from === null ? null : c[from] ?? null), v: v.map(({ g, s, f, h, ...view }) => ({ ...view,
    ...(to(g) >= 0 && { g: to(g) }), ...(Array.isArray(s) && to(s[0]) >= 0 && { s: [to(s[0]), s[1]] }),
    ...(Array.isArray(f) && { f: f.filter(entry => to(entry?.[0]) >= 0).map(([column, ...test]) => [to(column), ...test]) }),
    ...(Array.isArray(h) && { h: h.map(to).filter(rank => rank >= 0) }) })) };
}

/** Rang d’origine de chaque colonne, d’après son contenu : une page ancienne déplace, ajoute ou retire des colonnes entières. */
function columnOrder(before, after) {
  const content = rows => rows[0].map((_, column) => JSON.stringify(rows.map(row => row[column])));
  const old = content(before), next = content(after), used = new Set();
  const take = found => { if (found >= 0) used.add(found); return found >= 0 ? found : null; };
  const even = before[0].length === after[0].length;
  // Deux colonnes vides se ressemblent : celle qui n’a pas bougé garde d’abord son rang.
  const stayed = next.map((value, index) => even && old[index] === value ? take(index) : null);
  const order = next.map((value, index) => stayed[index] ?? take(old.findIndex((other, rank) => !used.has(rank) && other === value)));
  if (order.some(from => from === null) && even) return order.map((from, index) => from ?? (used.has(index) ? null : take(index)));
  // Une ligne ajoutée ou une cellule changée en même temps : le titre désigne encore la colonne.
  return order.map((from, index) => from ?? take(before[0].findIndex((head, column) => !used.has(column) && head.trim() && head === after[0][index])));
}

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
    const order = columnOrder(before, after);
    const same = order.length === before[0].length && order.every((from, index) => from === index);
    if (same && patch.points === undefined) return operation;
    const block = table.points.filter(isTableExtra);
    try { kept = same ? block : writeTableExtras(reorderTableExtras(extras, order)); } catch { kept = block; }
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
