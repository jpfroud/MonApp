import { frameTitleText, gridTitleBand, newFrameTitleRoom } from './frame-appearance.mjs';
import { stickyTagKey, stickyTagLabel, stickyTagLength } from './sticky-tags.mjs';

/**
 * Planificateur : une zone libre qui contient des colonnes, chacune une zone en grille. Leur marque tient dans `points`, que les zones
 * n’emploient pas et que les versions d’avant (21e63d8, e45dd7c) gardent sans rien en faire : elles y voient une zone et des grilles.
 * `x` dit la nature, `y` la hauteur : celle que la personne a donnée aux colonnes, sur la zone ; leur hauteur commune, sur une colonne.
 */
const zoneMark = 39002;
const columnMark = 39001;
export const plannerMarks = [columnMark, zoneMark];

export const plannerLimit = 20;
export const plannerNames = Object.freeze(['À faire', 'En cours', 'Fait']);
const margin = 20;
const gap = 16;
const columnWidth = 200;
const columnHeight = 440;
const minimumHeight = 120;
const titleSize = 20;
const fills = ['#f1f3f9', '#e8f0fe', '#e7f6ec', '#fdf1dc', '#f5ebfb', '#fdeaea'];

const mark = object => object?.type === 'frame' ? object.points?.[0] : undefined;
export const isPlanner = object => mark(object)?.x === zoneMark && !object.gridArea;
export const isPlannerColumn = object => mark(object)?.x === columnMark && Boolean(object.gridArea);
/** Hauteur demandée, bornée : elle vient d’une page. */
const heightOf = ({ y }) => Math.min(Math.max(y, minimumHeight), 20_000);
/** Hauteur sous laquelle une colonne ne se resserre pas. Lue par le rangement des grilles, qui ne reçoit parfois que cette place. */
export const columnFloor = ({ points }) => points?.[0]?.x === columnMark ? heightOf(points[0]) : 0;
export const columnPoints = height => [{ x: columnMark, y: height }];
const zonePoints = height => [{ x: zoneMark, y: height }];

/** Étiquette que donne une colonne ; aucune si son titre est vide. */
export function columnTag(text) {
  const title = frameTitleText(text ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim();
  return stickyTagLabel(title.length > stickyTagLength ? title.slice(0, stickyTagLength).toWellFormed().replace('\uFFFD', '') : title);
}

const columnStyle = index => ({ shape: 'rectangle', fill: fills[index % fills.length], stroke: '#cfd2e4', fontSize: titleSize, fontWeight: 'bold' });
const zoneStyle = { shape: 'rectangle', fill: '#ffffff', fontSize: 28, fontWeight: 'bold' };

/** Haut des post-it et place prise par les titres, communs à toutes les colonnes. */
function rooms(zone, columns) {
  const top = (zone.frameTitleHidden ? margin : newFrameTitleRoom - 12) + Math.max(0, ...columns.map(gridTitleBand));
  return { top, extra: top + margin };
}

/** Planificateur neuf : la zone, puis ses colonnes, sans post-it. `origin` est le coin de la zone. */
export function newPlanner({ x, y }, makeId, names = plannerNames, title = 'Planificateur') {
  const columns = names.map((text, index) => ({ id: makeId(), type: 'frame', text, ...columnStyle(index), points: columnPoints(columnHeight),
    x: x + margin + index * (columnWidth + gap), y: 0, w: columnWidth, h: columnHeight, gridArea: { version: 1, noteIds: [] } }));
  const { top, extra } = rooms(zoneStyle, columns);
  const zone = { id: makeId(), type: 'frame', text: title, ...zoneStyle, points: zonePoints(columnHeight),
    x, y, w: 2 * margin + names.length * columnWidth + (names.length - 1) * gap, h: columnHeight + extra };
  return { zone, columns: columns.map(column => ({ ...column, y: y + top })) };
}

/** Colonne à créer au bout d’un planificateur ; le serveur agrandit la zone. */
export function nextColumn(zone, columns, id, text) {
  const last = columns.at(-1);
  const { top } = rooms(zone, columns.length ? columns : [{ ...columnStyle(0), gridArea: {} }]);
  const w = last?.w ?? columnWidth;
  const h = last?.h ?? heightOf(mark(zone));
  return { id, type: 'frame', text, ...columnStyle(columns.length), points: columnPoints(h),
    x: last ? last.x + w + gap : zone.x + margin, y: last?.y ?? zone.y + top, w, h };
}

const middle = ({ x, w }) => x + w / 2;
/** Écart, de 0 à 1, entre une colonne et le rang le plus proche de cette zone : un planificateur range les siennes exactement. */
const offRank = (zone, { x, w }) => { const rank = (x - zone.x - margin) / (w + gap); return Math.abs(rank - Math.round(rank)) < 1e-6 && rank > -0.5 ? 0 : 1; };

/**
 * Colonnes de chaque planificateur, de gauche à droite. Une colonne tombée à moins d’une largeur du bord en fait encore partie ;
 * entre un planificateur et sa copie superposée, elle va à celui dont elle tient la ligne, puis le rang.
 */
export function plannersOf(frames) {
  const zones = frames.filter(isPlanner);
  const held = new Map(zones.map(zone => [zone.id, []]));
  for (const column of frames.filter(isPlannerColumn)) {
    const x = middle(column);
    const within = (zone, reach) => x >= zone.x - reach && x <= zone.x + zone.w + reach && column.y >= zone.y && column.y <= zone.y + zone.h;
    const near = zones.filter(zone => within(zone, column.w));
    // D’abord ceux où elle tient exactement un rang, sinon ceux qui la couvrent, sinon les voisins.
    const exact = near.filter(zone => !offRank(zone, column));
    const inside = near.filter(zone => within(zone, 0));
    const [home] = (exact.length ? exact : inside.length ? inside : near).map(zone => ({ zone, away: Math.round(Math.abs(column.y - zone.y - rooms(zone, [column]).top)), outside: Number(!within(zone, 0)) }))
      .sort((a, b) => a.away - b.away || a.outside - b.outside || (a.zone.id < b.zone.id ? -1 : 1));
    if (home) held.get(home.zone.id).push(column);
  }
  return zones.map(zone => ({ zone, columns: held.get(zone.id).sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : 1)) }));
}

/** Colonnes tenues par un planificateur : il se présente d’un bloc, elles n’en sont pas des étapes. Une colonne restée seule en est une. */
export function heldColumns(frames) {
  return new Set(frames.some(isPlanner) ? plannersOf(frames).flatMap(({ columns }) => columns.map(({ id }) => id)) : []);
}

/** Ce que `heldColumns` lit d’une zone, depuis la base. */
export const plannerColumnFields = `${['x', 'y', 'w', 'h', 'points', 'gridArea', 'frameTitleHidden', 'text', 'fontSize'].map(field => `json_extract(payload, '$.${field}') AS ${field}`).join(', ')}`;
export const plannerFrame = row => ({ ...row, type: 'frame', points: row.points ? JSON.parse(row.points) : undefined, gridArea: row.gridArea ? JSON.parse(row.gridArea) : undefined });

/** Ordre des colonnes quand une seule vient de bouger : elle prend le rang le plus proche, les autres gardent le leur. */
function ranked(zone, columns, movedId, width) {
  const moved = columns.find(({ id }) => id === movedId);
  if (!moved) return columns;
  const others = columns.filter(column => column !== moved);
  const rank = Math.round((middle(moved) - zone.x - margin - width / 2) / (width + gap));
  others.splice(Math.min(Math.max(rank, 0), others.length), 0, moved);
  return others;
}

/**
 * Place de tout le planificateur. `layout(column, frame)` range le contenu d’une colonne et rend `{ w, h }` ; `before` donne la zone et
 * les colonnes changées telles qu’elles étaient. Rend la zone et les colonnes à écrire, dans l’ordre.
 */
export function arrangePlanner({ zone, columns }, before, layout) {
  if (!columns.length) return undefined;
  const touched = columns.filter(({ id }) => before.has(id));
  const [only] = touched.length === 1 ? touched : [];
  const formerly = only && before.get(only.id);
  const { top, extra } = rooms(zone, columns);
  const wasZone = before.get(zone.id);
  const spacing = (columns.length - 1) * gap + 2 * margin;
  const kept = columns.find(column => column !== only) ?? columns[0];
  const chosen = wasZone && Math.abs(wasZone.w - zone.w) > 1e-6 ? (zone.w - spacing) / columns.length
    : formerly && formerly.w !== only.w ? only.w : kept.w;
  const base = Math.max(minimumHeight, wasZone && Math.abs(wasZone.h - zone.h) > 1e-6 ? zone.h - extra : heightOf(mark(zone)));
  // Une colonne ne coupe pas son plus grand post-it : toutes prennent sa largeur.
  const w = Math.max(minimumHeight, ...columns.map(column => layout(column, { ...column, w: Math.max(1, chosen), points: undefined }).w));
  const moved = only && (!formerly || formerly.x !== only.x) ? only.id : undefined;
  const order = ranked(zone, columns, moved, w).map((column, index) =>
    ({ column, frame: { ...column, x: zone.x + margin + index * (w + gap), y: zone.y + top, w, points: undefined } }));
  const h = Math.max(base, ...order.map(({ column, frame }) => layout(column, frame).h));
  return { zone: { w: spacing + columns.length * w, h: h + extra, points: zonePoints(base) },
    columns: order.map(({ column, frame: { x, y } }) => ({ column, next: { x, y, w, h, points: columnPoints(h) } })) };
}

/** Étiquettes d’un post-it qui entre dans la colonne `add` ou quitte celles de `remove`. Au-delà de la limite, rien ne s’ajoute. */
export function movedTags(tags = [], remove, add, limit) {
  const wanted = add && stickyTagKey(add);
  const dropped = new Set(remove.flatMap(label => label ? [stickyTagKey(label)] : []));
  const next = tags.filter(tag => stickyTagKey(tag) === wanted || !dropped.has(stickyTagKey(tag)));
  if (add && next.length < limit && !next.some(tag => stickyTagKey(tag) === wanted)) next.push(add);
  return next.length === tags.length && next.every((tag, index) => tag === tags[index]) ? undefined : next;
}
