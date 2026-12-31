import { createHash } from 'node:crypto';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { mindMapBranchStyles } from '../../server/mind-map-branch-style.mjs';
import { columnPoints, newPlanner } from '../../server/planner.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { connectorSidePoints } from '../../src/connector-route.ts';
import { shapeTextAreas } from '../../src/shape-geometry.ts';
import { writeTableStyle } from '../../src/table-style.ts';
import { textWidth } from '../../tests/product/letter-widths.mjs';

// De quoi dessiner un modèle livré. Chaque texte s’écrit 'français|anglais' ou [français, anglais] ; un texte sans mot (« 1 ») s’écrit seul.

/** Les deux langues d’un texte. */
export const pair = text => Array.isArray(text) ? text : text.includes('|') ? text.split('|') : [text, text];
/** En français, une ponctuation double, une unité ou les milliers ne passent pas seuls à la ligne. */
const unbroken = text => text.replace(/ (?=[?!:;»%€])|(?<=«) |(?<=\d) (?=(?:h|min)\b|\d)/gu, '\u00a0');
/** Les deux langues d’un texte à dessiner. */
export const both = text => { const [french, english] = pair(text); return [unbroken(french), text === french ? unbroken(french) : english]; };
/** Teinte assez foncée pour un aplat à texte blanc. */
export const strong = hue => hue === 'yellow' ? hues.yellow.ink : hues[hue].line;
export const blank = (rows, columns) => Array.from({ length: rows }, () => Array(columns).fill(''));

const span = (value, one) => [value].flat().map(one);
const minutes = value => value < 60 ? `${value} min` : `${Math.floor(value / 60)} h${value % 60 ? ` ${String(value % 60).padStart(2, '0')}` : ''}`;
const englishMinutes = value => value < 60 ? `${value} min` : `${Math.floor(value / 60)} h${value % 60 ? ` ${value % 60} min` : ''}`;
/**
 * Durée et nombre de personnes conseillés, dans les deux langues. `time` : minutes, [de, à] ou 'ongoing' ; `people` : un nombre ou [de, à].
 */
export function guidance(time, people) {
  const most = [people].flat().at(-1);
  // « 30 à 45 min » : l’unité se dit une fois quand elle est la même.
  const short = Array.isArray(time) && time[1] < 60;
  const [french, english] = time === 'ongoing' ? ['Au fil de l’eau', 'Ongoing']
    : [short ? `${time[0]} à ${minutes(time[1])}` : span(time, minutes).join(' à '), short ? `${time[0]}–${minutes(time[1])}` : span(time, englishMinutes).join(' to ')];
  return [`${french} · ${[people].flat().join(' à ')} personne${most > 1 ? 's' : ''}`, `${english} · ${[people].flat().join('–')} ${most > 1 ? 'people' : 'person'}`];
}

/** Fond de zone, post-it, trait et texte d’une même teinte. Le texte se lit sur le fond, sur le post-it et sur le blanc. */
export const hues = {
  yellow: { zone: '#fffbe6', note: '#fff2a8', line: '#d9b200', ink: '#5c4a00' },
  orange: { zone: '#fff5eb', note: '#ffdcb8', line: '#c25700', ink: '#7a3b00' },
  pink: { zone: '#fdf3f6', note: '#f9d3e0', line: '#c2255c', ink: '#8a1c46' },
  purple: { zone: '#f7f3fd', note: '#e2d6f9', line: '#6f45c9', ink: '#4a2a8c' },
  blue: { zone: '#f0f6fe', note: '#cfe4fb', line: '#1c65c2', ink: '#143f78' },
  teal: { zone: '#ecfaf8', note: '#c2ece6', line: '#0e7a6f', ink: '#0b544c' },
  green: { zone: '#f1faf2', note: '#c9edcf', line: '#2a7f3f', ink: '#1d5b2c' },
  gray: { zone: '#f5f7f9', note: '#e3e9ee', line: '#5b7083', ink: '#33475a' },
};
export const ink = '#1f3547';
export const side = 168;
export const gap = 24;
const titleBand = 53;
const leading = 1.35;
export const widthMargin = .94;

export function countLines(text, width, size) {
  return text.split('\n').reduce((total, paragraph) => {
    let used = 0;
    let lines = 1;
    for (const word of paragraph.split(' ')) {
      const length = textWidth(word, size);
      if (length > width) return Infinity;
      if (used && used + textWidth(' ', size) + length > width) { lines += 1; used = length; }
      else used += (used ? textWidth(' ', size) : 0) + length;
    }
    return total + lines;
  }, 0);
}

export class Drawing {
  objects = [];
  gridAreas = [];
  texts = {};

  constructor(slug, guide) { this.slug = slug; this.guide = guide; }

  id() {
    const hash = createHash('sha256').update(`${this.slug}:${this.objects.length + this.reserved++}`).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }
  reserved = 0;
  /** Textes trop longs pour leur place, tous signalés d’un coup. */
  problems = [];

  /** Garde la traduction et rend le français. */
  say(text) {
    if (!text) return '';
    const [french, english] = both(text);
    if (this.texts[french] !== undefined && this.texts[french] !== english) throw new Error(`« ${french} » a deux traductions.`);
    this.texts[french] = english;
    return french;
  }
  /** Lignes dans la langue la plus longue. Selon le navigateur et l’échelle, une police s’élargit un peu : une ligne presque pleine en compte deux. */
  lines(text, width, size) { return Math.max(...both(text).map(value => countLines(value, width * widthMargin, size))); }

  textHeight(text, w, size) { return Math.ceil(this.lines(text, w - 4, size) * size * leading + 4); }

  /**
   * Objets dans l’ordre où ils se peignent, sans rang : un rang laissé dans le modèle ferait passer derrière lui tout ce que l’on ajoute ensuite.
   */
  painted() {
    return [...this.objects].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0)).map(({ layer: _layer, ...object }) => object);
  }

  add(object) { this.objects.push(object); return object; }

  /** Hors d’une zone, l’encre reste automatique : le texte se lit sur tous les fonds du tableau, « Nuit » compris. */
  text(x, y, w, text, { size = 20, bold, color = ink, align, zone } = {}) {
    const h = this.textHeight(text, w, size);
    return this.add({ id: this.id(), type: 'text', x, y, w, h, text: this.say(text), fontSize: size, ...(bold && { fontWeight: 'bold' }), ...(zone && { textColor: color }),
      ...(align && { textAlign: align }), ...(zone && { frameParentId: zone.id, layer: 1 }) });
  }

  /** Nom du modèle, à quoi il sert, puis durée et nombre de personnes. Le contenu commence à y = 0. */
  header(w, title, lead) {
    const leadHeight = this.textHeight(lead, w, 24);
    const top = -44 - 44 - 20 - leadHeight;
    this.text(0, top - 84, w, title, { size: 56, bold: true });
    this.text(0, top, w, lead, { size: 24 });
    this.shape(0, -88, Math.ceil(Math.max(...this.guide.map(text => textWidth(text, 18))) + 48), 44, this.guide, { fill: '#e6edf4', color: ink, size: 18, bold: true });
  }

  /** Étapes numérotées, côte à côte ; rend le bas de la rangée. */
  steps(x, y, w, steps, hue = 'blue') {
    const width = (w - (steps.length - 1) * 32) / steps.length;
    const made = steps.map((text, index) => {
      const left = x + index * (width + 32);
      this.badge(left, y, index + 1, hue);
      return this.text(left + 56, y + 6, width - 56, text, { size: 20 });
    });
    return y + Math.max(44, ...made.map(({ h }) => h + 6));
  }

  badge(x, y, number, hue = 'blue', zone) {
    return this.shape(x, y, 44, 44, String(number), { shape: 'ellipse', fill: strong(hue), color: '#ffffff', size: 20, bold: true, zone });
  }

  shape(x, y, w, h, text, { shape = 'rounded-rectangle', fill = '#ffffff', stroke = fill, strokeWidth = 2, color = ink, size = 20, bold, align = 'center', zone, layer, ...more } = {}) {
    const inset = Math.max(4, Math.min(15, Math.min(w, h) * 0.16));
    const area = shapeTextAreas[more.figure ?? shape];
    const room = area ? { w: area[2] * w - 2 * Math.min(inset, area[2] * w * 0.1), h: area[3] * h - 2 * Math.min(inset, area[3] * h * 0.1) } : { w: w - 2 * inset, h: h - 2 * inset };
    if (text && this.lines(text, room.w, size) * size * leading > room.h + size * 0.3) this.problems.push(`« ${both(text)[0]} » ne tient pas dans ${w} × ${h}.`);
    return this.add({ id: this.id(), type: shape === 'ellipse' ? 'ellipse' : 'rect', shape, x, y, w, h, text: this.say(text), fill, stroke, strokeWidth, textColor: color,
      fontSize: size, ...(bold && { fontWeight: 'bold' }), textAlign: align, ...(zone && { frameParentId: zone.id, layer: layer ?? 1 }), ...(layer !== undefined && { layer }), ...more });
  }

  /** Zone libre : chacun y place ses post-it où il veut. */
  zone(x, y, w, h, title, hue = 'gray', { fill = hues[hue].zone, ...more } = {}) {
    if (this.lines(title, w - 40, 28) > 1) this.problems.push(`Le titre « ${both(title)[0]} » ne tient pas dans ${w}.`);
    return this.add({ id: this.id(), type: 'frame', x, y, w, h, text: this.say(title), fill, stroke: hues[hue].note, strokeWidth: 2, shape: 'rectangle', fontSize: 28, fontWeight: 'bold', ...more });
  }

  note(x, y, text, hue = 'yellow', { zone, w = side, h = side } = {}) {
    return this.add({ id: this.id(), type: 'sticky', x, y, w, h, text: this.say(text), fill: hues[hue].note, ...(zone && { frameParentId: zone.id, layer: 1 }) });
  }

  /** Une rangée de post-it dans une zone libre, sous son titre. */
  notes(zone, x, y, texts, hue, columns = texts.length, step = side + gap) {
    return texts.map((text, index) => this.note(x + index % columns * step, y + Math.floor(index / columns) * step, text, hue, { zone }));
  }

  /** Zone en grille : elle range ses post-it. `y` est le haut que l’on voit, titre compris. Rend aussi son bas, `bottom`. */
  grid(x, y, columns, title, hue, texts) {
    const w = 40 + columns * side + (columns - 1) * gap;
    const frame = this.zone(x, y + titleBand, w, 80, title, hue);
    const notes = texts.map(text => this.note(0, 0, text, hue, { zone: frame }));
    const { h, placements } = layoutGridArea(frame, notes);
    frame.h = h;
    placements.forEach((place, index) => Object.assign(notes[index], { x: place.x, y: place.y }));
    this.gridAreas.push({ objectId: frame.id, noteIds: notes.map(({ id }) => id) });
    return { ...frame, top: y, bottom: frame.y + h, notes };
  }

  /** Planificateur : ses colonnes rangent les post-it et leur donnent une étiquette. */
  planner(x, y, title, names, notes, height, tints) {
    const { zone, columns } = newPlanner({ x, y }, () => { this.reserved += 1; return this.id(); }, names.map(name => both(name)[0]), both(title)[0]);
    this.say(title);
    names.forEach(name => this.say(name));
    const widen = 2 * side + gap + 40 - columns[0].w;
    columns.forEach((column, index) => {
      column.x += index * widen;
      column.w += widen;
      column.points = columnPoints(height);
      column.fill = hues[tints[index]].zone;
    });
    zone.w += columns.length * widen;
    zone.h += height - columns[0].h;
    zone.points = [{ ...zone.points[0], y: height }];
    this.add(zone);
    for (const [index, { gridArea, ...column }] of columns.entries()) {
      this.add(column);
      const held = notes[index].map(text => ({ ...this.note(0, 0, text, tints[index], { zone: column }), tags: [both(names[index])[0]] }));
      const { h, placements } = layoutGridArea(column, held);
      column.h = h;
      held.forEach((note, rank) => Object.assign(this.objects.find(({ id }) => id === note.id), note, { x: placements[rank].x, y: placements[rank].y }));
      this.gridAreas.push({ objectId: column.id, noteIds: held.map(({ id }) => id) });
    }
    return zone;
  }

  /** Liaison attachée à ses deux objets : elle les suit. `sides` : côtés de départ et d’arrivée, 'n', 'e', 's' ou 'w'. */
  link(from, to, { color = '#5b7083', route = 'elbow', width = 3, start = 'none', end = 'arrow', text, pattern, sides = [], tips = [], layer = Math.max(from.layer ?? 0, to.layer ?? 0) } = {}) {
    const [a, b] = [from, to].map(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 }));
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return this.add({ id: this.id(), type: 'connector', x, y, w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), fromId: from.id, toId: to.id, lineAnchors: 'outline',
      points: [...[a, b].map(point => ({ x: point.x - x, y: point.y - y })), ...connectorSidePoints(...sides)], lineRoute: route, lineStartArrow: start, lineEndArrow: end, stroke: color, strokeWidth: width,
      ...(layer && { layer }), ...(tips[0] && { startTip: tips[0] }), ...(tips[1] && { endTip: tips[1] }), ...(pattern && { linePattern: pattern }), ...(text && { text: this.say(text) }) });
  }

  line(x1, y1, x2, y2, { color = '#5b7083', width = 3, end = 'none', start = 'none', pattern, zone, layer, bend } = {}) {
    const x = Math.min(x1, x2), y = Math.min(y1, y2);
    return this.add({ id: this.id(), type: 'line', x, y, w: Math.abs(x1 - x2), h: Math.abs(y1 - y2), points: [{ x: x1 - x, y: y1 - y }, { x: x2 - x, y: y2 - y }],
      stroke: color, strokeWidth: width, lineStartArrow: start, lineEndArrow: end, ...(pattern && { linePattern: pattern }), ...(bend && { lineRoute: 'curve', bend: { x: 0, y: bend } }), ...(zone && { frameParentId: zone.id }), ...(layer !== undefined && { layer }) });
  }

  /** Tableau : largeur des colonnes, hauteur des lignes, couleur de l’en-tête, fonds de cases `ligne:colonne`. */
  table(x, y, widths, heights, rows, { hue = 'blue', size = 18, fills = {}, center = [], merges = [], firstBold = false, header = true, zone } = {}) {
    const dark = strong(hue);
    const style = { fills: new Map(), merges, formats: new Map(), sizes: { columns: widths, rows: heights }, fixed: true };
    const cells = rows.map((row, r) => row.map((cell, c) => {
      const covered = merges.find(merge => merge.row === r && merge.column === c);
      const width = widths.slice(c, c + (covered?.columns ?? 1)).reduce((sum, value) => sum + value, 0);
      if (cell && this.lines(cell, width - 18, size) * size * leading > heights[r] - 16) this.problems.push(`« ${both(cell)[0]} » ne tient pas dans sa case de ${width} × ${heights[r]}.`);
      if (!r && header) { style.fills.set(`0:${c}`, dark); style.formats.set(`0:${c}`, { color: '#ffffff', bold: true, ...(center.includes(c) && { align: 'center' }) }); }
      else {
        if (!c && (firstBold || !header)) style.formats.set(`${r}:0`, { bold: true });
        else if (!r) style.formats.set(`0:${c}`, { bold: false });
        if (center.includes(c)) style.formats.set(`${r}:${c}`, { ...style.formats.get(`${r}:${c}`), align: 'center' });
        if (fills[`${r}:${c}`]) style.fills.set(`${r}:${c}`, fills[`${r}:${c}`]);
      }
      return this.say(cell);
    }));
    const total = list => list.reduce((sum, value) => sum + value, 0);
    return this.add({ id: this.id(), type: 'table', x, y, w: total(widths), h: total(heights), text: serializeTableText(cells), points: writeTableStyle(style), fill: '#ffffff', stroke: '#b9c6d1', strokeWidth: 1,
      fontSize: size, textColor: ink, ...(zone && { frameParentId: zone.id }) });
  }

  /** Bandeau de couleur à texte blanc. */
  band(x, y, w, h, text, hue = 'blue', more = {}) { return this.shape(x, y, w, h, text, { fill: strong(hue), color: '#ffffff', size: 24, bold: true, ...more }); }

  /** Encadré clair, au contour et au texte de sa teinte. */
  box(x, y, w, h, text, hue = 'gray', more = {}) { return this.shape(x, y, w, h, text, { fill: hues[hue].zone, stroke: hues[hue].line, color: hues[hue].ink, ...more }); }

  /** « Ce que nous décidons », qui et quand : la fin de beaucoup d’ateliers. */
  actions(y, w, { x = 0, rows = 3, hue = 'gray', example = 'Une action, pas une intention|An action, not an intention' } = {}) {
    return this.table(x, y, [w - 640, 340, 300], [56, ...Array(rows).fill(68)], [['Ce que nous décidons|What we decide', 'Qui s’en charge|Who takes it on', 'Pour quand|By when'],
      ...blank(rows, 3).map((row, index) => index ? row : [example, '', ''])], { hue, size: 20 });
  }

  /** Graphique dont les données se modifient ; `rows` : [libellé, valeur]. */
  chart(x, y, w, h, { kind = 'bar', title = '', series = '', unit = '', rows }, { zone } = {}) {
    const text = [0, 1].map(language => encodeBoardChart({ kind, title: both(title)[language], series: both(series)[language], unit: both(unit)[language],
      rows: rows.map(([label, value]) => ({ label: both(label)[language], value })) }));
    return this.add({ id: this.id(), type: 'chart', x, y, w, h, text: this.say(text), fill: '#ffffff', stroke: '#b9c6d1', ...(zone && { frameParentId: zone.id, layer: 1 }) });
  }

  /** Chaque nœud prend la couleur que l’application donne d’elle-même à sa branche. */
  colorBranches() {
    for (const [id, { stroke }] of mindMapBranchStyles(this.objects)) this.objects.find(object => object.id === id).stroke = stroke;
  }

  /** Nœud de carte mentale ; sans parent, il en commence une. */
  node(x, y, w, text, parent, { h = 64, fill = '#ffffff', stroke = '#5b7083', size = 20, bold } = {}) {
    if (this.lines(text, w - 24, size) * size * leading > h - 16) this.problems.push(`« ${both(text)[0]} » ne tient pas dans son nœud.`);
    return this.add({ id: this.id(), type: 'rect', mindMapParentId: parent?.id ?? null, x, y, w, h, shape: 'rounded-rectangle', fill, stroke, strokeWidth: 2, text: this.say(text),
      fontSize: size, ...(bold && { fontWeight: 'bold' }), textColor: ink, textAlign: 'center' });
  }
}
