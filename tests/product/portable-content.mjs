import { randomUUID } from 'node:crypto';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { applyTableFormulas, parseTableFormula } from '../../server/table-formula.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { portableTableFields } from '../../server/table-field-data.mjs';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
export const picture = characters => `data:image/png;base64,${'A'.repeat(characters)}`;

/** Un objet de chaque famille que la bibliothèque doit rendre à l’identique, avec ce qui les relie. */
export function fullContent() {
  const make = (type, more) => ({ id: randomUUID(), type, x: 0, y: 0, w: 160, h: 160, ...more });
  const zone = make('frame', { w: 600, h: 420, text: 'Atelier', fill: '#eef3ff' });
  const inner = make('frame', { x: 20, y: 20, w: 320, h: 260, text: 'Constats', frameParentId: zone.id });
  const sketched = make('sticky', { x: 40, y: 60, text: 'Croquis', fill: '#fff2a8', stickySketch: [[[100, 100], [900, 900]]], frameParentId: inner.id });
  const tagged = make('sticky', { x: 380, y: 60, text: 'À trier', fill: '#c9f0d8', tags: ['Terrain'], frameParentId: zone.id });
  const image = make('image', { x: 380, y: 240, w: 120, h: 90, url: pixel, imageAlt: 'Schéma du parcours', frameParentId: zone.id });
  const title = make('text', { x: 0, y: -70, w: 320, h: 44, text: 'Plan du mois', fontSize: 28 });
  const shape = make('rect', { x: 700, y: 0, text: 'Début', shape: 'diamond', groupId: 'groupe-1' });
  const ellipse = make('ellipse', { x: 980, y: 0, text: 'Fin', groupId: 'groupe-1' });
  // Accroché au bas de la première forme et au haut de la seconde.
  const connector = make('connector', { x: 780, y: 80, w: 280, h: 0, fromId: shape.id, toId: ellipse.id, text: 'puis', color: '#3355aa',
    points: [{ x: 0, y: 0 }, { x: 280, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }] });
  const drawing = make('pen', { x: 700, y: 220, w: 100, h: 60, points: [{ x: 0, y: 0 }, { x: 40, y: 60 }, { x: 100, y: 10 }], color: '#aa3355', strokeWidth: 3 });
  const root = make('rect', { x: 0, y: 520, w: 180, h: 64, text: 'Sujet', mindMapParentId: null });
  const branch = make('rect', { x: 260, y: 520, w: 180, h: 64, text: 'Idée', mindMapParentId: root.id });
  const leaf = make('rect', { x: 520, y: 520, w: 180, h: 64, text: 'Détail', mindMapParentId: branch.id });
  const first = make('card', { x: 0, y: 700, w: 240, h: 120, text: 'Cadrer', cardStatus: 'doing', cardStartDate: '2026-12-01', cardDueDate: '2026-12-04' });
  const next = make('card', { x: 300, y: 700, w: 240, h: 120, text: 'Livrer', cardStatus: 'todo' });
  const dependency = make('connector', { x: 240, y: 760, w: 60, h: 0, fromId: first.id, toId: next.id, cardDependency: true });
  const mirror = make('card', { x: 600, y: 700, w: 240, h: 120, cardMirrorOf: first.id });
  const code = make('code', { x: 900, y: 500, w: 320, h: 120, text: 'const réponse = 42;' });

  const screen = make('frame', { x: 1400, y: 0, w: 320, h: 240, text: 'Écran 1' });
  const accepted = make('frame', { x: 1760, y: 0, w: 320, h: 240, text: 'Écran 2' });
  const other = make('frame', { x: 2120, y: 0, w: 320, h: 240, text: 'Écran 3' });
  const box = make('rect', { x: 1420, y: 30, w: 80, h: 30, text: 'Option', prototypeControl: 'checkbox', frameParentId: screen.id });
  const box2 = make('rect', { x: 1420, y: 80, w: 80, h: 30, text: 'Sûr', prototypeControl: 'checkbox', frameParentId: screen.id });
  const button = make('rect', { x: 1420, y: 160, w: 120, h: 40, text: 'Continuer', frameParentId: screen.id, prototypeTargetId: null,
    prototypeBranch: { checkboxId: box.id, andCheckboxId: box2.id, checkedTargetId: accepted.id, uncheckedTargetId: other.id } });

  const grid = make('frame', { x: 1400, y: 400, w: 560, h: 240, text: 'Grille' });
  const cells = Array.from({ length: 5 }, (_, index) => make('sticky', { text: `Case ${index + 1}`, fill: '#ffd9e6', frameParentId: grid.id }));
  const layout = layoutGridArea(grid, cells);
  Object.assign(grid, { w: layout.w, h: layout.h });
  for (const { id, x, y } of layout.placements) Object.assign(cells.find(cell => cell.id === id), { x, y });

  const columns = ['text', 'decimal', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));
  columns[2].formula = parseTableFormula('B * 2', columns, 2);
  const table = make('table', { x: 0, y: 900, w: 520, h: 180,
    text: serializeTableText(applyTableFormulas([['Tâche', 'Jours', 'Double', 'Fin'], ['Cadrer', '3', '', '2026-12-04'], ['Livrer', '5', '', '2026-12-18']], columns)) });
  const plainTable = make('table', { x: 600, y: 900, w: 320, h: 120, text: serializeTableText([['A', 'B'], ['1', '2']]) });
  // Titre sur les deux colonnes et fond jaune sous « 1 », rangés comme src/table-style.ts.
  const mergedTable = make('table', { x: 960, y: 900, w: 320, h: 120, text: serializeTableText([['Bilan', ''], ['1', '2']]),
    points: [{ x: 0, y: -102 }, { x: 100 * 256 + 255, y: 0xffe08a }] });
  const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
  return {
    objects: [zone, inner, sketched, tagged, image, title, shape, ellipse, connector, drawing, root, branch, leaf, first, next, dependency, mirror,
      code, screen, accepted, other, box, box2, button, grid, ...cells, table, plainTable, mergedTable],
    textFormats: [
      { objectId: title.id, format: { version: 1, label: { basis: title.text, runs: [{ start: 0, end: 4, bold: true, link: 'https://exemple.test/plan' }] } } },
      { objectId: tagged.id, format: { version: 1, label: { basis: tagged.text, runs: [{ start: 0, end: 7, color: '#803090', italic: true }] } } },
      { objectId: shape.id, format: { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 5, bold: true }] } } },
    ],
    gridAreas: [{ objectId: grid.id, noteIds: cells.map(({ id }) => id) }],
    ...portableTableFields([{ objectId: table.id, fields: columns, rowLayout }]),
    tableTextFormats: [{ objectId: table.id, format: { version: 1, cells: [
      { rowId: rowLayout.ids[1], columnId: columns[0].id, format: { basis: 'Livrer', runs: [{ start: 0, end: 6, bold: true }] } }] } }],
    stickyTags: [{ label: 'Terrain', color: '#2266cc' }],
    textBackgrounds: [{ objectId: title.id, color: '#ffe08a' }],
  };
}

/** La même scène sous de nouveaux identifiants d’objets, décalée d’un même pas. */
export function copiedContent({ objects, ...scene }, dx = 0, dy = 0) {
  const ids = new Map(objects.map(({ id }) => [id, randomUUID()]));
  const swapped = JSON.parse(JSON.stringify({ objects, ...scene }).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, id => ids.get(id) ?? id));
  for (const object of swapped.objects) { object.x += dx; object.y += dy; }
  return { scene: swapped, ids };
}
