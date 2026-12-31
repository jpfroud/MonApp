import { textWidth } from '../../tests/product/letter-widths.mjs';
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

/** Les cases que touche un objet posé sur un tableau sont vides. */
function onEmptyCells(table, object) {
  const rows = parseTableText(table.text), { sizes } = readTableStyle(table.points);
  let y = table.y;
  return rows.every((row, r) => {
    const h = sizes?.rows?.[r] ?? table.h / rows.length;
    let x = table.x;
    const free = row.every((cell, c) => {
      const w = sizes?.columns?.[c] ?? table.w / row.length;
      const clear = !cell || !meets({ x, y, w, h }, object);
      x += w;
      return clear;
    });
    y += h;
    return free;
  });
}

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
const inset = ({ x, y, w, h }, by) => ({ x: x + by, y: y + by, w: w - 2 * by, h: h - 2 * by });

/** `objects` : dans l’ordre où ils se peignent. Rend une phrase par défaut. */
export function overlaps(objects) {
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
      return;
    }
    // Hors d’une zone, l’encre suit le fond du tableau, pas la forme : sur « Nuit », elle s’y perdrait.
    if (over.type === 'text' && !over.frameParentId) found.push(`${named(over)} s’écrit sur une forme sans être dans une zone.`);
    if (!speaks(under)) return;
    if (under.type === 'table' && onEmptyCells(under, over)) return;
    found.push(`${named(over)} couvre ${named(under)}.`);
  }));
  objects.forEach((line, rank) => {
    if (!isConnectionLine(line)) return;
    const geometry = connectionGeometry(line, known);
    const { points } = geometry.path;
    const words = line.text && connectionLabelArea(line, geometry.start, geometry.end, 1, geometry.loopRight, geometry.labelCenter);
    if (line.text) {
      const label = words && layoutConnectionLabel(words, text => textWidth(text, words.size));
      if (!label || label.rows.some(({ text }) => text.includes('…'))) found.push(`Le mot « ${line.text} » n’a pas la place de s’écrire sur sa liaison.`);
      else if (solids.some(object => object.type !== 'frame' && speaks(object) && meets(object, label))) found.push(`Le mot « ${line.text} » d’une liaison couvre un autre texte.`);
    }
    objects.forEach((object, place) => {
      if (isConnectionLine(object) || ['frame', 'table'].includes(object.type) || !speaks(object) || object.id === line.fromId || object.id === line.toId) return;
      // Un trait peint avant une forme pleine passe derrière elle.
      if (place > rank && object.type !== 'text') return;
      if (points.some((point, index) => index && crosses(points[index - 1], point, inset(object, touch)))) found.push(`Un trait barre ${named(object)}.`);
    });
  });
  return found;
}
