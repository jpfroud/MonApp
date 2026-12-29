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
    return { extras: { w: list(found?.w).filter(cell => Array.isArray(cell) && Number.isInteger(cell[0]) && cell[0] >= 0 && Number.isInteger(cell[1]) && cell[1] >= 0 && typeof cell[2] === 'string' && Array.isArray(cell[3])).map(([row, column, hash, runs]) => [row, column, hash, runs.filter(Array.isArray)]), c: list(found?.c).map(column => record(column) ? column : null), v: list(found?.v).filter(record).map(({ s, f, h, ...view }) => ({ ...view,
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
export function reorderTableExtras({ c = [], v = [] }, columns) {
  const to = rank => columns.indexOf(rank);
  return { c: columns.map(from => from === null ? null : c[from] ?? null), v: v.map(({ g, s, f, h, ...view }) => ({ ...view,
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

/** Place de chaque cellule en mots : là où elle a été notée, sinon la seule de sa colonne qui porte encore ce texte. */
export function placeWords(w, rows) {
  const placed = new Map(), lost = [];
  for (const entry of w) {
    const [row, column, hash] = entry, text = rows[row]?.[column];
    if (typeof text === 'string' && text && textHash(text) === hash) { if (!placed.has(`${row}:${column}`)) placed.set(`${row}:${column}`, entry); } else lost.push(entry);
  }
  // Les empreintes d’une colonne ne se calculent qu’une fois : un bloc hostile en désignerait des centaines.
  const columns = new Map();
  const placesOf = column => {
    if (!columns.has(column)) {
      const places = new Map();
      rows.forEach((cells, row) => { if (cells[column]) { const hash = textHash(cells[column]); places.set(hash, [...places.get(hash) ?? [], row]); } });
      columns.set(column, places);
    }
    return columns.get(column);
  };
  for (const entry of lost) {
    const [, column, hash] = entry, found = placesOf(column).get(hash) ?? [];
    if (found.length === 1 && !placed.has(`${found[0]}:${column}`)) placed.set(`${found[0]}:${column}`, [found[0], ...entry.slice(1)]);
  }
  return [...placed.values()];
}

/** Plages d’un texte corrigé d’un seul tenant : ce qui l’entoure garde son style, ce qu’on écrit dans une plage le prend. */
function followRuns(runs, before, after) {
  let start = 0, end = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  while (end < shortest - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const until = before.length - end, shift = after.length - before.length;
  return runs.flatMap(([from, to, ...style]) => {
    if (until <= from) return [[from + shift, to + shift, ...style]];
    if (start >= to) return [[from, to, ...style]];
    // Corrigée en partie, une plage prend le texte neuf ; remplacée tout entière, elle disparaît.
    if (from <= start && until <= to && to - from > until - start) return to + shift > from ? [[from, to + shift, ...style]] : [];
    // Le reste d’un mot remplacé n’est plus ce mot.
    const splits = at => /[\p{L}\p{N}]/u.test(before[at - 1] ?? '') && /[\p{L}\p{N}]/u.test(before[at] ?? '');
    if (from < start ? splits(start) && to <= until && !/\s/u.test(before.slice(from, start)) : to > until && splits(until) && !/\s/u.test(before.slice(until, to))) return [];
    const left = from < start ? from : until + shift, right = to > until ? to + shift : start;
    return right > left ? [[left, right, ...style]] : [];
  });
}

/** Mots de ce tableau après une écriture qui ne les connaît pas. `rows` et `columns` : rang d’origine de chaque ligne et de chaque colonne d’arrivée. */
export function followWords(w, before, after, rows, columns) {
  return placeWords(w, before).flatMap(([row, column, , runs]) => {
    const line = rows ? rows.indexOf(row) : row, rank = columns ? columns.indexOf(column) : column;
    const old = before[row][column], text = after[line]?.[rank];
    if (!text) return [];
    const kept = text === old ? runs : followRuns(runs, old, text);
    return kept.length ? [[line, rank, textHash(text), kept]] : [];
  });
}

/** Une page 1.0.5 récrit `points` sans ce bloc, ou seulement le texte : le serveur le lui rend, chaque réglage avec sa colonne et chaque mot avec son texte. */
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
    const block = table.points.filter(isTableExtra), same = order.length === before[0].length && order.every((from, index) => from === index);
    const w = extras.w.length && patch.text !== undefined ? followWords(extras.w, before, after, rows, order) : extras.w;
    const still = same && JSON.stringify(w) === JSON.stringify(extras.w);
    if (still && patch.points === undefined) return operation;
    try { kept = still ? block : writeTableExtras({ ...(same ? extras : reorderTableExtras(extras, order)), w }); } catch { kept = block; }
  }
  return { ...operation, patch: { ...patch, points: [...(patch.points ?? table.points.filter(point => !isTableExtra(point))), ...kept] } };
}

/** Empreinte des réglages d’un tableau : une page dit sur quel état elle a calculé les siens. `all` : de tout son style. */
export function tableExtrasMark(points, all = false) {
  let first = 2166136261, second = 5381;
  for (const { x, y } of (points ?? []).filter(point => all || isTableExtra(point)).sort((a, b) => a.x - b.x || a.y - b.y)) for (const value of [x, y]) {
    first = Math.imul(first ^ value, 16777619);
    second = Math.imul(second, 33) + value | 0;
  }
  return `${first >>> 0}.${second >>> 0}`;
}

/** Deux réglages faits en même temps : le second se recalcule sur le premier au lieu de l’effacer. Lu dans la transaction, une fois écarté un envoi déjà enregistré. */
export function checkTableExtras({ expectedTableExtras: expected, expectedText, joinedPoints, patch }, table) {
  if (expected === undefined || table.type !== 'table' || !patch?.points || tableExtrasMark(table.points, joinedPoints) === expected) return;
  // Le serveur a joint le style d’un tableau qui vient de changer : l’envoi se reprend comme un texte dépassé, ce que toute page sait faire.
  if (joinedPoints) {
    if (expectedText === undefined || (table.text ?? null) === expectedText) throw new RequestError(409, 'text_changed', 'Le texte d’un objet vient de changer. Relisez-le avant de réessayer.');
  } else {
    throw new RequestError(409, 'table_extras_changed', 'Les réglages de ce tableau viennent de changer. Réessayez.');
  }
}

/** Le contenu neuf d’un tableau, et ses mots mis en forme qui le suivent. */
export const followedTable = (table, text) => ({ text, ...keepTableExtras({ kind: 'update', objectId: '', patch: { text } }, () => ({ ...table, type: 'table' })).patch });

/**
 * Un visiteur écrit dans les cellules sans régler types, choix, vues ni mots mis en forme : tout vient du tableau enregistré, quoi que sa page envoie.
 * Le texte d’un mot en lien ne change pas de sa main : l’adresse posée par un membre passerait sous un autre mot, ou se perdrait.
 */
export function visitorTablePatch(patch, table, refuse) {
  if (table.type !== 'table' || patch.points === undefined && patch.text === undefined) return patch;
  const plain = { ...patch, ...(patch.points && { points: patch.points.filter(point => !isTableExtra(point)) }) };
  const kept = keepTableExtras({ kind: 'update', objectId: table.id, patch: plain }, () => table).patch;
  if (patch.text === undefined) return kept;
  const linksOf = (points, text) => {
    const rows = parseTableText(text);
    return placeWords(readTableExtras(points).extras?.w ?? [], rows).flatMap(entry => entryLinks(entry, rows).map(({ start, end, href }) => JSON.stringify([rows[entry[0]][entry[1]].slice(start, end), href]))).sort();
  };
  const before = linksOf(table.points, table.text);
  if (before.length && JSON.stringify(before) !== JSON.stringify(linksOf(kept.points ?? table.points, patch.text))) throw refuse();
  return kept;
}

const stale = 'périmée';
/** Cellules en lien d’un tableau, avec leur texte ; un bloc d’une version plus récente, illisible ici, compte en entier. */
function linkedCells({ text, points }) {
  const { extras, newer } = readTableExtras(points);
  if (newer) return [JSON.stringify(newer.map(({ x, y }) => [x, y]))];
  const linked = (extras?.w ?? []).filter(([, , , runs]) => runs.some(run => run.length > 4));
  if (!linked.length) return [];
  const rows = parseTableText(text);
  // Une entrée dont le texte a changé ne prouve rien : elle ne vaut ni modèle, ni copie.
  return linked.map(([row, column, hash, runs]) => textHash(rows[row]?.[column] ?? '') === hash ? JSON.stringify([rows[row][column], hash, runs]) : stale);
}

/** Vrai si `after`, le même tableau récrit, porte un lien que `before` n’a pas. */
export function gainsWordLinks(before, after) {
  const had = new Set(linkedCells(before));
  return linkedCells(after).some(cell => !had.has(cell));
}

/** Un tableau qu’un visiteur duplique garde ses liens ; il n’en crée pas : chaque cellule en lien existe déjà, identique, dans `known`. */
export const knownLinkedCells = tables => new Set(tables.flatMap(linkedCells).filter(cell => cell !== stale));
export function requireKnownWordLinks(object, known, refuse) {
  const linked = object.type === 'table' ? linkedCells(object) : [];
  if (linked.length && !linked.every(cell => known().has(cell))) throw refuse();
}

/** Empreinte du texte d’une cellule, notée avec ses mots mis en forme. */
export function textHash(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

/** Liens posés sur les mots d’une cellule placée. Un lien douteux écarte toute sa mise en forme, comme à l’écran. */
function entryLinks([row, column, , found], rows) {
  const text = rows[row][column], runs = found.flatMap(([start, end, , , link]) => link ? [{ start, end, link }] : []);
  if (!runs.length) return [];
  try { return readBoardRichTextLinks(text, normalizeBoardTextFormat({ version: 1, label: { basis: text, runs } }, { kind: 'label', text })); }
  catch { return []; }
}

export function wordLinks({ points }, row, column, rows) {
  const entry = placeWords(readTableExtras(points).extras?.w ?? [], rows).find(cell => cell[0] === row && cell[1] === column);
  return entry ? entryLinks(entry, rows) : [];
}

/** Un modèle ne désigne personne : ni mot mis en forme, ni valeur de filtre dans ces colonnes. Un bloc illisible ici n’y entre pas. */
export function extrasWithoutColumns(points, columns) {
  const { extras, newer } = readTableExtras(points), plain = points.filter(point => !isTableExtra(point));
  if (newer || !extras) return plain;
  const v = extras.v.map(view => view.f ? { ...view, f: view.f.filter(([column, , value]) => !value || !columns.has(column)) } : view);
  const c = extras.c.map((column, rank) => column && columns.has(rank) ? { ...column, o: undefined } : column);
  // Récrit, un bloc abîmé peut dépasser sa place : il part plutôt que d’emporter un nom.
  try { return [...plain, ...writeTableExtras({ c, v, w: extras.w.filter(([row, column]) => !row || !columns.has(column)) })]; } catch { return plain; }
}

/** Ce qu’un tableau intégré montre à tous : ni adresse sous un mot, ni vue et ses filtres, ni choix absent des cellules. */
export function publishedTable(table) {
  if (table.type !== 'table' || !(table.points ?? []).some(isTableExtra)) return table;
  const plain = table.points.filter(point => !isTableExtra(point)), { extras } = readTableExtras(table.points);
  if (!extras) return { ...table, points: plain };
  const rows = parseTableText(table.text ?? '');
  const c = extras.c.map((column, rank) => column?.o ? { ...column, o: (Array.isArray(column.o) ? column.o : []).filter(option => typeof option?.[0] === 'string' && rows.some(row => row[rank]?.includes(option[0]))) } : column);
  const w = placeWords(extras.w, rows).map(([row, column, hash, runs]) => [row, column, hash, runs.map(run => run.slice(0, 4))]);
  try { return { ...table, points: [...plain, ...writeTableExtras({ c, w })] }; } catch { return { ...table, points: plain }; }
}

/** Change l’adresse des mots en lien. La place manque : le bloc reste tel quel. */
export function redirectWordLinks(points, redirect) {
  const { extras } = readTableExtras(points);
  if (!extras?.w.some(([, , , runs]) => runs.some(run => typeof run[4] === 'string'))) return points;
  const w = extras.w.map(([row, column, hash, runs]) => [row, column, hash, runs.map(run => typeof run[4] === 'string' ? [...run.slice(0, 4), redirect(run[4])] : run)]);
  try { return [...points.filter(point => !isTableExtra(point)), ...writeTableExtras({ ...extras, w })]; } catch { return points; }
}

/** Vrai si cette cellule porte des mots mis en forme rangés avec le tableau. */
export const hasOwnWords = ({ text, points }, row, column) => placeWords(readTableExtras(points).extras?.w ?? [], parseTableText(text)).some(entry => entry[0] === row && entry[1] === column);
