import { deriveMindMapBranches } from '../../src/mind-map.ts';
import { textWidth } from '../../tests/product/letter-widths.mjs';
import { frameContentTop } from '../../server/frame-appearance.mjs';
import { parseTableText } from '../../server/table-text.mjs';
import { readTableStyle } from '../../src/table-style.ts';
import { connectionGeometry, connectionLabelArea, isConnectionLine, layoutConnectionLabel } from '../../src/connection-line.ts';

// Ce qui se recouvre dans un modèle livré : un texte caché, un post-it à cheval sur le bord d’une zone, un trait qui barre des mots.

/** Contact toléré : l’épaisseur d’un trait. */
const touch = 3;
const named = ({ type, text }) => `${type} « ${(type === 'table' ? parseTableText(text).flat().find(Boolean) ?? '' : text ?? '').slice(0, 50)} »`;
const meets = (a, b, margin = touch) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > margin && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > margin;
const holds = (a, b) => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.w <= a.x + a.w + 1 && b.y + b.h <= a.y + a.h + 1;
/** Une forme sans texte est un décor : elle passe derrière ce qui se lit. */
const speaks = ({ type, text }) => ['sticky', 'table', 'frame', 'chart'].includes(type) || Boolean(text);

/** Les cases écrites d’un tableau. */
function writtenCells(table) {
  const rows = parseTableText(table.text), { sizes } = readTableStyle(table.points);
  let y = table.y;
  return rows.flatMap((row, r) => {
    const h = sizes?.rows?.[r] ?? table.h / rows.length, top = y;
    let x = table.x;
    y += h;
    return row.flatMap((cell, c) => {
      const w = sizes?.columns?.[c] ?? table.w / row.length, left = x;
      x += w;
      return cell ? [{ x: left, y: top, w, h }] : [];
    });
  });
}
/** La place du titre d’une zone libre ; celui d’une zone en grille s’écrit au-dessus d’elle. */
const titleOf = (zone, grids) => {
  const h = frameContentTop(zone) - zone.y;
  return { x: zone.x, y: grids.has(zone.id) ? zone.y - h : zone.y, w: 16 + textWidth(zone.text ?? '', zone.fontSize), h };
};

function crosses(from, to, { x, y, w, h }) {
  let [enter, leave] = [0, 1];
  for (const [start, step, low, high] of [[from.x, to.x - from.x, x, x + w], [from.y, to.y - from.y, y, y + h]]) {
    if (Math.abs(step) < 1e-9) { if (start <= low || start >= high) return false; continue; }
    const [near, far] = [(low - start) / step, (high - start) / step].sort((a, b) => a - b);
    enter = Math.max(enter, near);
    leave = Math.min(leave, far);
  }
  return leave - enter > 1e-6;
}
/** Une courbe se suit en vingt pas. */
const traced = ({ kind, points }) => kind !== 'curve' ? points : Array.from({ length: 21 }, (_, index) => {
  const t = index / 20, shares = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
  const along = axis => points.reduce((sum, point, rank) => sum + point[axis] * shares[rank], 0);
  return { x: along('x'), y: along('y') };
});
const inset = ({ x, y, w, h }, by) => ({ x: x + by, y: y + by, w: w - 2 * by, h: h - 2 * by });

/** `objects` : dans l’ordre où ils se peignent ; `grids` : zones en grille, dont le titre s’écrit au-dessus. Rend une phrase par défaut. */
export function overlaps(objects, grids = new Set()) {
  const found = [];
  const known = new Map(objects.map(object => [object.id, object]));
  const inside = (object, zone) => { for (let at = object; at; at = known.get(at.frameParentId)) if (at.frameParentId === zone.id) return true; return false; };
  const solids = objects.filter(object => !isConnectionLine(object));
  solids.forEach((under, index) => solids.slice(index + 1).forEach(over => {
    if (!meets(under, over)) return;
    if (under.type === 'frame' || over.type === 'frame') {
      const [zone, object] = under.type === 'frame' ? [under, over] : [over, under];
      if (zone === over || !holds(zone, object)) found.push(`${named(object)} dépasse de ${named(zone)}, ou passe derrière.`);
      // Un planificateur emporte ses colonnes par sa propre règle.
      else if (!zone.points && !inside(object, zone)) found.push(`${named(object)} ne suit pas ${named(zone)}.`);
      // Dans la bande du titre, seule la place à sa droite est libre.
      else if (!zone.points && !grids.has(zone.id) && zone.text && object.y < frameContentTop(zone) - 1 && object.x < zone.x + 16 + textWidth(zone.text, zone.fontSize)) found.push(`${named(object)} couvre le titre de ${named(zone)}.`);
      return;
    }
    // Hors d’une zone, l’encre suit le fond du tableau, pas la forme : sur « Nuit », elle s’y perdrait.
    if (over.type === 'text' && !over.frameParentId) found.push(`${named(over)} s’écrit sur une forme sans être dans une zone.`);
    if (!speaks(under)) return;
    if (under.type === 'table' && !writtenCells(under).some(cell => meets(cell, over))) return;
    found.push(`${named(over)} couvre ${named(under)}.`);
  }));
  /** Ce qui se lit sur un tableau et sur une zone : un trait ne passe pas dessus. */
  const words = objects.flatMap(object => object.type === 'table' ? writtenCells(object).map(box => ({ object, box }))
    : object.type === 'frame' && object.text && !object.points ? [{ object, box: titleOf(object, grids) }] : []);
  const strikes = (points, box) => points.some((point, index) => index && crosses(points[index - 1], point, inset(box, touch)));
  const struck = ({ fromId, toId }, points) => words.filter(({ object, box }) => object.id !== fromId && object.id !== toId && strikes(points, box)).map(({ object }) => object);
  objects.forEach((line, rank) => {
    if (!isConnectionLine(line)) return;
    const geometry = connectionGeometry(line, known);
    const points = traced(geometry.path);
    const place = line.text && connectionLabelArea(line, geometry.start, geometry.end, 1, geometry.loopRight, geometry.labelCenter);
    if (line.text) {
      const label = place && layoutConnectionLabel(place, text => textWidth(text, place.size));
      if (!label || label.rows.some(({ text }) => text.includes('…'))) found.push(`Le mot « ${line.text} » n’a pas la place de s’écrire sur sa liaison.`);
      else if (solids.some(object => object.type !== 'frame' && speaks(object) && meets(object, label))) found.push(`Le mot « ${line.text} » d’une liaison couvre un autre texte.`);
    }
    if (objects.slice(rank + 1).some(object => object.type !== 'frame' && !isConnectionLine(object) && points.every(({ x, y }) => holds(object, { x, y, w: 0, h: 0 })))) found.push(`Un trait se cache derrière une forme.`);
    for (const object of new Set(struck(line, points))) found.push(`Un trait barre le titre ou une case de ${named(object)}.`);
    objects.forEach((object, order) => {
      if (isConnectionLine(object) || ['frame', 'table'].includes(object.type) || !speaks(object) || object.id === line.fromId || object.id === line.toId) return;
      // Un trait peint avant une forme pleine passe derrière elle.
      if (order > rank && object.type !== 'text') return;
      if (points.some((point, index) => index && crosses(points[index - 1], point, inset(object, touch)))) found.push(`Un trait barre ${named(object)}.`);
    });
  });
  // Les branches d’une carte mentale passent derrière les cases : une case qu’elles traversent les cache.
  for (const branch of deriveMindMapBranches(objects)) {
    const points = traced(connectionGeometry(branch, known).path);
    for (const object of new Set(struck(branch, points))) found.push(`Une branche passe sur le titre ou une case de ${named(object)}.`);
    for (const object of solids) {
      if (['frame', 'table'].includes(object.type) || !speaks(object) || object.id === branch.fromId || object.id === branch.toId) continue;
      if (points.some((point, index) => index && crosses(points[index - 1], point, inset(object, touch)))) found.push(`Une branche passe sous ${named(object)}.`);
    }
  }
  return found;
}
