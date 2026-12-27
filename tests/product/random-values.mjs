/** Propriétés des calculs du tableau, sur des valeurs quelconques. Joué par random-values.test.mjs dans un fil à part : un calcul sans fin se voit alors. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { dice, randomScene, someText } from '../browser/random-play.mjs';

const sources = new URL('../../src/', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sources) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return next(typescript.href, context);
    }
    return next(specifier, context);
  },
});
const load = name => import(`../../src/${name}.ts`);
const { freePlace } = await load('free-place');
const { arrange } = await load('arrange');
const { alignMovement, buildAlignmentTargets } = await load('alignment-guides');
const { snapGridPoint, visibleGridSpacing } = await load('grid-settings');
const { recognizeSmartStroke } = await load('smart-stroke');
const { cutStroke, strokePieces } = await load('drawing/stroke-cut');
const { stickyTextLayout } = await load('sticky-text-layout');
const { fittedShapeTextSize } = await load('shape-text-size');
const { connectionGeometry, connectionPointAt, connectionPositionAt, connectionLineBounds } = await load('connection-line');
const { bendGrip, draggedBend } = await load('line-bend');
const { scaledFromMiddle, scaledSelection, selectionBounds, stretchedSelection } = await load('selection-scale');
const { turnedSelection } = await load('turn-selection');
const { spacedPositions, spacingGrid } = await load('selection-spacing');
const { canvasAroundContent } = await load('canvas-bounds');
const { areaAround, areaScene, createArea, joinAreas, prepareAreaDrag, releaseAreas, resizeArea, resolveAreaDrag } = await load('frame-layout');
const { layerSteps } = await load('layer-step');
const { placeMindMapBranch, attachedMindMapMoves, resizeMindMapNode } = await load('mind-map-tools/branch-layout');
const { parseTableCsv, tableToCsv } = await load('table');
const { duplicateTableLine, insertTableLine, moveTableLine, pasteTableRange, removeTableLines } = await load('table-structure');
const { parseTableText, serializeTableText } = await import('../../server/table-text.mjs');
const { boardObjectInput } = await import('../../server/validation.mjs');
const { mergeTextEdits } = await load('text-edit-merge');
const { boardTextCsv } = await load('board-text-csv');
const { renderBoardSvg } = await load('board-svg');
const { boardSelectionVisio } = await load('board-visio-export');

const { prepareMermaidScene } = await load('mermaid-scene');
const { boardSelectionMermaid } = await load('board-mermaid-export');
const { normalizeImportedObjects } = await import('../../server/board-batch-import-plan.mjs');
const { orgChartFromCsv, boardSelectionOrgChartCsv } = await load('org-chart-csv');
const { convertMural } = await import('../../server/mural/convert.mjs');
const { oversizedPicture } = await import('../../server/picture-size.mjs');

const numbers = (value, path = '') => {
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new assert.AssertionError({ message: `nombre impossible en ${path} : ${value}` }); }
  else if (value instanceof Map) for (const [key, item] of value) numbers(item, `${path}.${key}`);
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) numbers(item, `${path}.${key}`);
};
const close = (a, b, message, margin = 1e-6) => assert.ok(Math.abs(a - b) <= margin * Math.max(1, Math.abs(a), Math.abs(b)), `${message} : ${a} et ${b}`);
/** Le serveur accepterait-il l’objet ainsi changé ? */
const accepted = (object, patch) => { const { frameParentId, ...next } = { ...object, ...patch }; boardObjectInput(JSON.parse(JSON.stringify(next))); };
const scene = (roll, count = roll.whole(2, 25), options) => randomScene(roll.whole(1, 1e9), count, options);
const point = roll => ({ x: roll.between(-900, 900), y: roll.between(-900, 900) });
/** Des refus écrits pour la personne : tout autre message est une panne du calcul. */
const spoken = work => { try { return work(); } catch (error) { if (error?.constructor !== Error && !(error instanceof RangeError) || /Cannot|undefined|not a function|Invalid array|call stack/iu.test(error.message)) throw error; return undefined; } };

export const properties = {
  'une place libre ne recouvre rien': roll => {
    const taken = scene(roll).map(({ x, y, w, h }) => ({ x, y, w, h }));
    const { w, h } = roll.pick(taken);
    const view = roll.chance(0.6) ? { ...point(roll), w: roll.between(200, 3000), h: roll.between(200, 2000) } : undefined;
    const spacing = roll.chance(0.3) ? roll.between(4, 60) : 0;
    const place = freePlace({ ...point(roll), w, h }, taken, { view, spacing });
    numbers(place);
  },
  'ranger une sélection garde des places acceptées': roll => {
    const objects = scene(roll);
    const chosen = objects.filter(() => roll.chance(0.6));
    const action = roll.pick(['left', 'center', 'right', 'top', 'middle', 'bottom', 'spread-x', 'spread-y', 'front', 'back', 'pack-row', 'pack-column', 'pack-grid', 'pack-type']);
    const patches = spoken(() => arrange(objects, chosen, action)) ?? [];
    numbers(patches);
    const next = new Map(objects.map(object => [object.id, object]));
    for (const { objectId, patch } of patches) next.set(objectId, { ...next.get(objectId), ...patch });
    // Ranger deux fois ne bouge plus rien.
    if (patches.length && !['front', 'back'].includes(action)) {
      const again = arrange([...next.values()], chosen.map(({ id }) => next.get(id)), action);
      for (const { objectId, patch } of again) for (const [key, value] of Object.entries(patch)) if (typeof value === 'number') close(value, next.get(objectId)[key], `${action} rejoué bouge ${key}`, 1e-5);
    }
  },
  'un alignement ne dépasse pas sa portée': roll => {
    const boxes = scene(roll).map(({ x, y, w, h }) => ({ x, y, w, h }));
    const delta = point(roll), reach = roll.between(0, 30);
    const moved = alignMovement(boxes[0], delta, buildAlignmentTargets(boxes.slice(1)), reach);
    numbers(moved);
    for (const axis of ['x', 'y']) assert.ok(Math.abs(moved.delta[axis] - delta[axis]) <= reach + 1e-6, `décalage ${moved.delta[axis] - delta[axis]} pour ${reach}`);
  },
  'la grille reste visible et stable': roll => {
    const spacing = visibleGridSpacing(roll.pick([roll.between(0.0001, 0.05), roll.between(0.05, 4)]));
    numbers(spacing);
    const once = snapGridPoint(point(roll), spacing);
    assert.deepEqual(snapGridPoint(once, spacing), once);
  },
  'un tracé reconnu a des mesures finies': roll => {
    const count = roll.whole(1, 80), size = roll.between(0.1, 900), turn = roll.chance(0.5);
    const points = Array.from({ length: count }, (_, at) => turn ? { x: Math.cos(at / count * 6.4) * size + roll.between(-3, 3), y: Math.sin(at / count * 6.4) * size + roll.between(-3, 3) }
      : roll.chance(0.2) && at ? { x: 5, y: 5 } : point(roll));
    numbers(recognizeSmartStroke(points, roll.between(0.05, 4)));
  },
  'la gomme ne laisse rien sous elle': roll => {
    const points = Array.from({ length: roll.whole(1, 40) }, () => point(roll));
    const [from, to, radius] = [point(roll), point(roll), roll.between(0.5, 60)];
    const pieces = cutStroke(points, from, to, radius);
    numbers(pieces);
    if (pieces?.length) { const { kept, added } = strokePieces({ id: 'a', type: 'pen', x: 3.3, y: -2.2, w: 1, h: 1, points }, pieces); numbers([kept, added]); }
  },
  'le texte ajusté se calcule toujours': roll => {
    const [object] = scene(roll, 1);
    const text = someText(roll);
    const { complete: _, ...layout } = stickyTextLayout({ ...object, type: 'sticky' }, text);
    numbers(layout);
    numbers(fittedShapeTextSize({ ...object, type: 'rect', text, fontSize: undefined }, roll.between(0, 20)));
  },
  'un trait se calcule quels que soient ses bouts': roll => {
    const objects = scene(roll, 12);
    const nodes = objects.filter(({ type }) => ['sticky', 'rect', 'ellipse', 'card'].includes(type));
    const [w, h] = [roll.pick([0, roll.between(0, 900)]), roll.pick([0, roll.between(0, 900)])];
    const side = () => roll.pick([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]);
    const line = { id: 'trait', type: roll.pick(['line', 'arrow', 'connector']), ...point(roll), w, h, points: [{ x: 0, y: 0 }, { x: w, y: h }, ...roll.chance(0.4) ? [side(), side()] : []],
      lineRoute: roll.pick(['straight', 'elbow', 'curve']), lineAnchors: roll.pick(['center', 'outline']), text: someText(roll), labelPosition: roll.next(),
      ...(roll.chance(0.3) && { startTip: 'triangle' }), ...(roll.chance(0.3) && { endTip: 'diamond' }), strokeWidth: roll.between(0, 32),
      ...(nodes.length && roll.chance(0.6) && { fromId: roll.pick(nodes).id }), ...(nodes.length && roll.chance(0.6) && { toId: roll.pick(nodes).id }),
      ...(roll.chance(0.3) && { bend: { x: roll.between(-3, 3), y: roll.between(-3, 3) } }),
      ...(roll.chance(0.3) && { handRoute: { from: roll.next(), to: roll.next(), axis: roll.pick(['x', 'y']), turns: Array.from({ length: roll.whole(1, 4) }, () => [roll.next(), roll.between(-300, 300)]) } }) };
    const all = new Map([...objects, line].map(object => [object.id, object]));
    const geometry = connectionGeometry(line, all);
    numbers(geometry);
    const at = connectionPointAt(geometry, roll.next());
    numbers([at, connectionPositionAt(geometry, at), connectionPositionAt(geometry, point(roll)), connectionLineBounds(line, all, roll.between(0.05, 4))]);
    const grip = bendGrip(line, all, 1);
    if (grip) numbers(draggedBend(line, all, grip.share, point(roll), 1) ?? 0);
  },
  'agrandir et étirer donnent des objets acceptés': roll => {
    const objects = scene(roll, roll.whole(1, 6), { extremes: roll.chance(0.4) });
    const whole = selectionBounds(objects);
    const end = { x: whole.x + whole.w * roll.between(-2, 4), y: whole.y + whole.h * roll.between(-2, 4) };
    const places = roll.pick([() => scaledSelection(objects, roll.pick(['nw', 'ne', 'se', 'sw']), end), () => scaledFromMiddle(objects, roll.between(0.1, 5)),
      () => stretchedSelection(objects, roll.pick(['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w']), end)])();
    numbers(places);
    // Au bord du tableau, à cent millions, un arrondi peut dépasser la limite.
    if (Math.max(Math.abs(whole.x), Math.abs(whole.y), whole.w, whole.h) < 1e6 && places.values().every(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) < 9e7)) for (const object of objects) accepted(object, places.get(object.id));
  },
  'tourner puis revenir retrouve la place': roll => {
    const objects = scene(roll, roll.whole(1, 6), { extremes: false });
    const middle = point(roll), angle = roll.whole(-1800, 1800) / 10;
    const turned = turnedSelection(objects, middle, angle);
    numbers(turned);
    const next = objects.map(object => ({ ...object, ...turned.get(object.id) }));
    for (const [at, object] of next.entries()) accepted(objects[at], turned.get(object.id));
    const back = turnedSelection(next, middle, -angle);
    for (const object of objects) for (const key of ['x', 'y', 'w', 'h']) close(back.get(object.id)[key], object[key], `${object.type} tourné de ${angle} ${key}`, 1e-5);
  },
  'espacer une grille garde ses rangs': roll => {
    const [columns, rows, side] = [roll.whole(1, 4), roll.whole(1, 4), roll.between(20, 300)];
    const objects = Array.from({ length: columns * rows }, (_, at) => ({ id: `n${at}`, type: 'sticky', x: 0.37 + at % columns * (side + 17.3) + roll.between(-0.4, 0.4), y: Math.floor(at / columns) * (side + 9.1) + 0.1, w: side, h: side }));
    const grid = spacingGrid(objects);
    if (grid) numbers(['x', 'y'].map(axis => spacedPositions(grid[axis], axis, roll.between(0, 300))));
  },
  'un canevas entoure son contenu': roll => {
    numbers(canvasAroundContent(scene(roll), { width: roll.whole(1000, 60000), height: roll.whole(1000, 60000) }));
  },
  'les zones suivent leurs objets': roll => {
    const objects = scene(roll, 25);
    const areas = objects.filter(({ type }) => type === 'frame');
    const prepared = areaScene(objects);
    const ids = objects.filter(() => roll.chance(0.3)).map(({ id }) => id);
    const drag = prepareAreaDrag(prepared, ids);
    if (drag.ok) numbers([...resolveAreaDrag(drag.drag, roll.between(-900, 900), roll.between(-900, 900)).parents.keys()]);
    const around = ids.length && areaAround(prepared, ids, roll.between(0, 60));
    if (around) numbers(JSON.parse(JSON.stringify(around)));
    if (areas.length) {
      const [area] = areas;
      resizeArea(prepared, area, { x: area.x + roll.between(-50, 50), y: area.y, w: roll.between(10, 2000), h: roll.between(10, 2000) });
      releaseAreas(objects, new Set([area.id]));
    }
    createArea(prepared, { id: 'zone', type: 'frame', ...point(roll), w: roll.between(1, 2000), h: roll.between(1, 2000) }, ids);
    joinAreas(prepared, [{ id: 'nouveau', type: 'sticky', ...point(roll), w: 100, h: 100 }]);
  },
  'un pas dans l’ordre des plans finit': roll => {
    const objects = scene(roll).map(object => ({ ...object, layer: roll.pick([0, 0, 1, roll.between(-5, 5), roll.between(-1e8, 1e8), Number.EPSILON]) }));
    numbers(JSON.parse(JSON.stringify(layerSteps(objects, roll.pick(objects), 1))));
  },
  'une carte mentale trouve toujours une place': roll => {
    const nodes = [{ id: 'racine', type: 'rect', ...point(roll), w: roll.between(20, 400), h: roll.between(20, 200), mindMapParentId: null }];
    for (let at = 0; at < 14; at++) {
      const placed = placeMindMapBranch(`n${at}`, nodes, roll.pick(nodes).id, roll.pick(['child', 'sibling']), { side: roll.pick([undefined, 'right', 'left', 'top', 'bottom']), fixed: roll.chance(0.2) ? () => true : undefined });
      if (!placed) continue;
      numbers(placed.node);
      for (const node of nodes) Object.assign(node, placed.moves.get(node.id));
      nodes.push({ ...placed.node, w: roll.between(20, 400), h: roll.between(20, 200) });
    }
    if (nodes.length > 3) { numbers(attachedMindMapMoves(nodes, nodes.at(-1).id, 'racine') ?? 0); numbers(resizeMindMapNode(nodes, nodes[1].id, { w: roll.between(1, 900), h: roll.between(1, 900) }) ?? 0); }
  },
  'un tableau de cellules garde son contenu': roll => {
    const rows = Array.from({ length: roll.whole(1, 7) }, () => Array.from({ length: 3 }, () => someText(roll).slice(0, 200)));
    assert.deepEqual(parseTableText(serializeTableText(rows)), rows);
    const table = { id: 't', type: 'table', x: 0, y: 0, w: 300, h: 200, text: serializeTableText(rows) };
    const axis = roll.pick(['row', 'column']), length = axis === 'row' ? rows.length : 3, at = roll.whole(0, length - 1);
    const change = spoken(() => roll.pick([() => insertTableLine(table, axis, at), () => removeTableLines(table, axis, at), () => moveTableLine(table, axis, at, roll.whole(0, length - 1)), () => duplicateTableLine(table, axis, at),
      () => pasteTableRange(table, roll.whole(0, rows.length - 1), roll.whole(0, 2), [['a', 'b'], ['c', 'd']])])());
    if (change && typeof change !== 'string') numbers(JSON.parse(JSON.stringify(change)));
  },
  'un CSV se relit à l’identique': roll => {
    const rows = Array.from({ length: roll.whole(1, 7) }, () => Array.from({ length: 3 }, () => roll.pick(['a;b', 'dit « oui »', '"', '""', 'x,y', '1,5', 'ligne\nsuivante', ' espace ', 'مرحبا', '👩‍👩‍👧‍👦', '']))) ;
    if (rows.some(row => row.every(cell => !cell.trim()))) return;
    assert.deepEqual(parseTableCsv(tableToCsv(rows)), rows);
  },
  'deux textes se réunissent': roll => {
    const base = someText(roll).slice(0, 300), change = text => { const at = roll.whole(0, text.length); return text.slice(0, at) + someText(roll).slice(0, 40) + text.slice(at + roll.whole(0, 20)); };
    const [mine, theirs] = [change(base), change(base)];
    mergeTextEdits(base, mine, theirs);
    assert.equal(mergeTextEdits(base, mine, base), mine);
    assert.equal(mergeTextEdits(base, base, theirs), theirs);
  },
  'un diagramme abîmé se lit ou se refuse, sans jamais tourner sans fin': roll => {
    const sources = ['flowchart TD\n A[Début] -->|oui| B{Choix}\n B -.-> C((Fin))\n subgraph Zone\n D --> E\n end', 'sequenceDiagram\n participant A as Anne\n A->>B: Bonjour\n Note over A,B: صباح\n loop jour\n B-->>A: 👋\n end',
      'classDiagram\n class A{\n +nom String\n +dire()\n }\n A <|-- B : hérite', 'erDiagram\n CLIENT ||--o{ COMMANDE : passe\n CLIENT {\n string nom PK\n }', 'stateDiagram-v2\n [*] --> A\n A --> B : suite\n B --> [*]\n state C {\n D --> E\n }',
      'mindmap\n  racine((Idée))\n    Un\n      Deux\n    Trois'];
    let source = roll.pick(sources);
    for (let left = roll.whole(0, 5); left > 0; left--) {
      const at = roll.whole(0, source.length), size = roll.whole(0, 12);
      source = roll.pick([() => source.slice(0, at) + source.slice(at + size), () => source.slice(0, at) + roll.pick(['"', '[', '(', '{', '-->', '|', '\n', ':', '%%', '👩‍👩‍👧‍👦', ' ', 'end', '#quot;', '<br/>']) + source.slice(at),
        () => source.slice(0, at) + source.slice(at, at + size).repeat(9) + source.slice(at)])();
    }
    const made = spoken(() => prepareMermaidScene(source));
    if (made) { numbers(made.objects); for (const object of made.objects) boardObjectInput(JSON.parse(JSON.stringify(object))); }
  },
  'un organigramme et un Mural abîmés se lisent ou se refusent': roll => {
    const rows = Array.from({ length: roll.whole(1, 9) }, (_, at) => [String(at), someText(roll).replace(/[\n,"]/gu, ' ').slice(0, 40), roll.chance(0.8) ? String(roll.whole(-1, 9)) : ''].join(roll.pick([',', ';'])));
    const made = spoken(() => orgChartFromCsv(['id,name,manager', ...rows].join('\n')));
    if (made) numbers(JSON.parse(JSON.stringify(made)));
    const widget = () => ({ id: roll.id(), type: roll.pick(['sticky note', 'shape', 'text', 'area', 'arrow', 'table', 'comment', 'image', 'icon', 'inconnu', undefined]),
      x: roll.pick([roll.between(-9000, 9000), 'NaN', null, 1e300]), y: roll.between(-9000, 9000), width: roll.pick([roll.between(0, 900), -5, 1e12]), height: roll.between(0, 900), rotation: roll.between(-900, 900),
      text: someText(roll), htmlText: roll.pick([undefined, `<b>${someText(roll)}</b>`, '<p><i>']), title: someText(roll), shape: roll.pick(['circle', 'cloud', 'rectangle', undefined, 3]), style: roll.pick([undefined, {}, { fontSize: roll.between(-9, 900), backgroundColor: roll.pick(['#FFFFFF00', 'rouge', 7]) }]),
      points: roll.pick([undefined, [], [{ x: 1, y: roll.between(-9, 9) }, { x: 90.5, y: 3 }], [null, 3]]), parentId: roll.pick([undefined, 'x']) });
    const { scene: mural } = convertMural({ mural: { title: someText(roll) }, widgets: Array.from({ length: roll.whole(0, 12) }, widget) });
    if (mural.objects.length) normalizeImportedObjects(JSON.parse(JSON.stringify(mural.objects)));
  },
  'une image abîmée se mesure sans tourner sans fin': roll => {
    const heads = [[0xff, 0xd8, 0xff, 0xe0], [...Buffer.from('GIF89a')], [137, 80, 78, 71, 13, 10, 26, 10], [...Buffer.from('RIFF\0\0\0\0WEBPVP8X')], [0, 0, 0, 32, ...Buffer.from('ftypavif')]];
    const kinds = ['jpeg', 'gif', 'png', 'webp', 'avif'], at = roll.whole(0, 4);
    const bytes = Buffer.from([...heads[at], ...Array.from({ length: roll.whole(0, 400) }, () => roll.pick([0, 0xff, 0x2c, 0x21, roll.whole(0, 255)]))]);
    oversizedPicture(`data:image/${kinds[at]};base64,${bytes.toString('base64')}`);
  },
  'les exports se font sans panne': roll => {
    const objects = scene(roll, 20);
    boardTextCsv(objects);
    renderBoardSvg(objects);
    spoken(() => boardSelectionVisio(objects));
  },
  'un diagramme exporté puis relu garde ses libellés': roll => {
    const shapes = Array.from({ length: roll.whole(2, 6) }, (_, at) => ({ id: roll.id(), type: 'rect', shape: roll.pick(['rectangle', 'rounded-rectangle', 'diamond']), x: at * 400 + roll.between(0, 50), y: roll.between(0, 90) + (at % 3) * 300,
      w: roll.between(120, 260), h: roll.between(60, 140), text: `${at} ${roll.pick(['Début', 'dit « oui »', '"cité"', 'a|b [c] {d}', 'مرحبا', '👩‍👩‍👧‍👦', '<b>&amp;</b>', 'fin; suite', 'end', '#35;', 'x --> y', "l'été"])}` }));
    const links = shapes.slice(1).map((shape, at) => ({ id: roll.id(), type: 'connector', fromId: shapes[roll.whole(0, at)].id, toId: shape.id, x: 0, y: 0, w: 10, h: 10, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], lineAnchors: 'outline', lineEndArrow: 'arrow', lineRoute: 'straight' }));
    const said = objects => objects.filter(({ type }) => type !== 'connector').map(({ text }) => text).sort();
    boardSelectionVisio([...shapes, ...links]);
    assert.deepEqual(said(prepareMermaidScene(boardSelectionMermaid([...shapes, ...links])).objects), said(shapes));
    const people = shapes.map(shape => ({ ...shape, shape: 'rounded-rectangle' }));
    const team = spoken(() => boardSelectionOrgChartCsv([...people, ...links]));
    if (team) assert.deepEqual(said(orgChartFromCsv(team).objects), said(people));
  },
};

if (parentPort) {
  const { seeds: [first, last], names = Object.keys(properties) } = workerData;
  for (const name of names) for (let seed = first; seed <= last; seed++) {
    parentPort.postMessage({ name, seed });
    try { await properties[name](dice(seed)); } catch (error) { parentPort.postMessage({ name, seed, failed: `${error.message}\n${error.stack?.split('\n').slice(1, 5).join('\n')}` }); break; }
  }
}
