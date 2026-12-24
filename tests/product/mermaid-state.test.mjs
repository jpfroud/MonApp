import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { connectionGeometry, connectionLabelArea, connectionStrokeHit, invalidateConnectionLanes, reuseConnectionLanes } from '../../src/connection-line.ts';
import { projectVersionEmbedFrame } from '../../server/version-embed-scene.mjs';
import { syncedFramePreview } from '../../server/board-synced-copies.mjs';
import { isMermaidState, parseMermaidState } from '../../src/mermaid-state.ts';

const layoutSource = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layoutSource
      ? './shape-geometry.ts' : specifier, context);
  },
});
const { mermaidStateObjects } = await import(layoutSource);
hook.deregister();

const workflow = [
  '\uFEFF%% Circuit de validation',
  'stateDiagram-v2 %% syntaxe',
  'direction LR',
  'state "Vérifier \\"100%%\\" <b>ici</b> & relire" as Révision',
  '[*] --> Révision',
  'Révision --> Révision: À revoir %% une boucle',
  'Révision --> prêt-à-publier: Accepté',
  'prêt-à-publier: Livraison<br/>Terminée',
  'prêt-à-publier --> [*]',
].join('\r\n');

test('state imports retain initial and terminal markers, Unicode names and literal text in validated native objects', () => {
  assert.equal(isMermaidState(workflow), true);
  assert.equal(isMermaidState('%% commentaire\nsequenceDiagram\nAlice->>Bob: Bonjour'), false);
  assert.deepEqual(parseMermaidState('stateDiagram\nA --> B').nodes.map(node => node.label), ['A', 'B']);
  const parsed = parseMermaidState(workflow);
  assert.equal(parsed.direction, 'LR');
  assert.equal(parsed.edges.length, 4);
  const objects = mermaidStateObjects(parsed).map(object => boardObjectInput(JSON.parse(JSON.stringify(object))));
  const byText = text => objects.find(object => object.text === text);
  const revision = byText('Vérifier "100%%" <b>ici</b> & relire');
  assert.equal(revision.shape, 'rounded-rectangle');
  assert.equal(revision.url, undefined);
  const done = byText('Livraison\nTerminée');
  const start = byText('Début');
  const end = byText('Fin');
  assert.notEqual(start.id, end.id);
  assert.equal(start.shape, 'ellipse');
  assert.equal(end.shape, 'ellipse');
  assert.ok(start.x < revision.x && revision.x < done.x && done.x < end.x);
  const loop = byText('À revoir');
  assert.equal(loop.fromId, revision.id);
  assert.equal(loop.toId, revision.id);
  const objectMap = new Map(objects.map(object => [object.id, object]));
  const loopPath = connectionGeometry(loop, objectMap).path.points;
  assert.equal(loopPath.length, 4);
  assert.ok(loopPath.some(point => point.x > revision.x + revision.w));
  assert.equal(byText('Accepté').toId, done.id);
});

test('unsupported state statements and overflowing lane families fail on their source line', () => {
  for (const statement of ['state Groupe {', 'note right of A: texte', '%%{init: {"theme":"dark"}}%%', 'direction DIAG']) {
    assert.throws(() => parseMermaidState('stateDiagram-v2\n' + statement + '\nA'), /Ligne 2 —/u, statement);
  }
  for (const lane of [index => index % 2 ? 'A --> B' : 'B --> A', () => 'A --> A']) {
    const source = count => 'stateDiagram-v2\n' + Array.from({ length: count }, (_, index) => lane(index)).join('\n');
    assert.equal(parseMermaidState(source(8)).edges.length, 8);
    assert.throws(() => parseMermaidState(source(9)), /Ligne 10 — Gardez au plus huit transitions/u);
  }
});

test('implicit state labels and real graph size obey their entry bounds', () => {
  const maxIdentifier = 'É'.repeat(240);
  assert.equal(parseMermaidState('stateDiagram\n' + maxIdentifier + ' --> A').nodes[0].label, maxIdentifier);
  assert.throws(() => parseMermaidState('stateDiagram\n' + maxIdentifier + 'e --> A'), /240 caractères/u);
  assert.throws(() => parseMermaidState('stateDiagram\nA: ' + '😊'.repeat(241)), /240 caractères/u);
  const nodes = Array.from({ length: 200 }, (_, index) => 'S' + index).join('\n');
  assert.equal(parseMermaidState('stateDiagram\n' + nodes).nodes.length, 200);
  assert.throws(() => parseMermaidState('stateDiagram\n' + nodes + '\nAutre'), /200 formes/u);
  const edges = Array.from({ length: 300 }, (_, index) => 'A' + Math.floor(index / 20) + ' --> B' + index % 20).join('\n');
  assert.equal(parseMermaidState('stateDiagram\n' + edges).edges.length, 300);
  assert.throws(() => parseMermaidState('stateDiagram\n' + edges + '\nNouveau --> Fin'), /300 transitions/u);
});

test('native transitions use distinct directed paths, labels, and stroke hit regions', () => {
  const parsed = parseMermaidState('stateDiagram-v2\nA --> B: Partir\nA --> B: Repartir\nB --> A: Retour\nA --> A: Attente\nA --> A: Relance');
  let id = 0;
  const objects = mermaidStateObjects(parsed, () => 'object-' + String(id++).padStart(2, '0')).map(boardObjectInput);
  const a = objects.find(object => object.text === 'A');
  const b = objects.find(object => object.text === 'B');
  Object.assign(a, { x: 0, y: 0, w: 100, h: 80 });
  Object.assign(b, { x: 480, y: 0, w: 100, h: 80 });
  const scene = new Map(objects.map(object => [object.id, object]));
  const arrows = objects.filter(object => object.type === 'connector' && object.fromId !== object.toId);
  const curves = arrows.map(object => connectionGeometry(object, scene));
  assert.equal(curves.length, 3);
  assert.ok(curves.every(geometry => geometry.path.kind === 'curve'));
  assert.equal(new Set(curves.map(geometry => geometry.labelCenter.y)).size, 3);
  for (const [index, geometry] of curves.entries()) {
    assert.equal(geometry.start.x, arrows[index].fromId === a.id ? a.x + a.w : b.x);
    assert.equal(geometry.end.x, arrows[index].toId === b.id ? b.x : a.x + a.w);
    assert.deepEqual(geometry.heads[0][1], geometry.end);
    assert.ok(connectionStrokeHit(geometry.labelCenter, geometry, 1));
    for (const other of curves.filter(item => item !== geometry)) assert.equal(connectionStrokeHit(geometry.labelCenter, other, 1), false);
    const label = connectionLabelArea(arrows[index], geometry.start, geometry.end, 1, geometry.loopRight, geometry.labelCenter);
    assert.deepEqual(label.center, geometry.labelCenter);
  }

  const loops = objects.filter(object => object.type === 'connector' && object.fromId === object.toId)
    .map(object => connectionGeometry(object, scene));
  assert.equal(loops.length, 2);
  assert.equal(new Set(loops.map(geometry => geometry.loopRight)).size, 2);
  for (const loop of loops) {
    const point = { x: loop.loopRight, y: a.y + a.h / 2 };
    assert.ok(connectionStrokeHit(point, loop, 1));
    assert.equal(connectionStrokeHit(point, loops.find(other => other !== loop), 1), false);
    assert.ok(connectionStrokeHit(loop.labelCenter, loop, 1));
    assert.equal(connectionStrokeHit(loop.labelCenter, loops.find(other => other !== loop), 1), false);
  }
  assert.notDeepEqual(loops[0].labelCenter, loops[1].labelCenter);
});

test('redo and clipboard remapping keep the geometry of each transition and loop', t => {
  const parsed = parseMermaidState('stateDiagram-v2\nA --> B: Partir\nB --> A: Retour\nA --> A: Une attente avec un libellé plus large\nA --> A: Relance');
  const uuid = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
  let originalId = 0;
  const frame = { id: uuid(++originalId), type: 'frame', text: 'Atelier', x: -100, y: -100, w: 1200, h: 1200 };
  const groupId = uuid(++originalId);
  const objects = mermaidStateObjects(parsed, () => uuid(++originalId)).map(object =>
    boardObjectInput({ ...object, frameParentId: frame.id, groupId }));
  // Exercise an inverted lane order on redo and an inverted anchor order on paste.
  const replacements = [510, 520, 560, 550, 540, 530, 570, 600, 620, 610, 630, 640, 650, 660, 670];
  t.mock.method(crypto, 'randomUUID', () => uuid(replacements.shift()));

  const usedIds = new Set([frame.id, ...objects.map(object => object.id)]);
  function checkGeometry(copies, dx, dy) {
    const originals = new Map(objects.map(object => [object.id, { ...object, x: object.x + dx, y: object.y + dy }]));
    const remapped = new Map(copies.map(object => [object.id, object]));
    const byText = new Map(copies.map(object => [object.text, object]));
    assert.equal(remapped.size, copies.length);
    for (const original of originals.values()) {
      const copy = byText.get(original.text);
      assert.ok(copy);
      assert.ok(!usedIds.has(copy.id));
      usedIds.add(copy.id);
      assert.deepEqual([copy.x, copy.y], [original.x, original.y]);
      if (original.type === 'connector') {
        assert.equal(copy.fromId, byText.get(originals.get(original.fromId).text).id);
        assert.equal(copy.toId, byText.get(originals.get(original.toId).text).id);
        assert.deepEqual(connectionGeometry(copy, remapped), connectionGeometry(original, originals), original.text);
      }
    }
    assert.equal(new Set(copies.map(object => object.groupId)).size, 1);
    assert.ok(copies.every(object => object.groupId && object.groupId !== groupId));
  }

  const x = (Math.min(...objects.map(object => object.x)) + Math.max(...objects.map(object => object.x + object.w))) / 2;
  const y = (Math.min(...objects.map(object => object.y)) + Math.max(...objects.map(object => object.y + object.h))) / 2;
  const redone = copyObjects(objects, { x, y }, { restoreExternalFrameParents: true });
  checkGeometry(redone, 0, 0);
  assert.ok(redone.every(object => object.frameParentId === frame.id));

  const data = new Map();
  const clipboard = { setData: (key, value) => data.set(key, value), getData: key => data.get(key) ?? '' };
  writeSelection(clipboard, [frame, ...objects]);
  const [copiedFrame, ...pasted] = copyObjects(readSelection(clipboard, ''));
  // Sans point visé, la copie se pose à droite de toute la sélection.
  const right = Math.max(...[frame, ...objects].map(({ x, w }) => x + w)), left = Math.min(...[frame, ...objects].map(object => object.x));
  checkGeometry(pasted, right - left + 24, 0);
  assert.ok(!usedIds.has(copiedFrame.id));
  assert.ok(pasted.every(object => object.frameParentId === copiedFrame.id));
});

test('one scan serves a scene and its move snapshots, while topology changes reroute surviving labels', () => {
  let scans = 0;
  class CountedScene extends Map {
    values() { scans++; return super.values(); }
  }
  const objects = mermaidStateObjects(parseMermaidState('stateDiagram\nA --> B: Un\nB --> A: Deux\nA --> B: Trois'));
  const box = objects.find(object => object.text === 'A');
  const arrows = objects.filter(object => object.type === 'connector');
  const scene = new CountedScene(objects.map(object => [object.id, object]));
  const start = arrows.map(object => connectionGeometry(object, scene));
  assert.equal(scans, 1);
  const moved = new CountedScene(scene);
  moved.set(box.id, { ...box, x: box.x + 95, y: box.y + 250 });
  reuseConnectionLanes(scene, moved);
  for (const [index, edge] of arrows.entries()) {
    const changed = connectionGeometry(edge, moved);
    assert.notDeepEqual(changed.path, start[index].path);
    assert.equal(edge.fromId === box.id || edge.toId === box.id, true);
  }
  assert.equal(scans, 1);
  moved.delete(arrows[1].id);
  invalidateConnectionLanes(moved);
  const remaining = connectionGeometry(arrows[0], moved);
  assert.equal(scans, 2);
  assert.notDeepEqual(remaining.labelCenter, connectionGeometry(arrows[0], scene).labelCenter);
  moved.delete(arrows[2].id);
  invalidateConnectionLanes(moved);
  assert.equal(connectionGeometry(arrows[0], moved).labelCenter, undefined);
  assert.equal(scans, 3);
});

test('version and synchronized frame projections use only the authorized members of a bundle', () => {
  const frame = { id: 'public-frame', type: 'frame', x: -100, y: -100, w: 1300, h: 1200 };
  const graph = mermaidStateObjects(parseMermaidState('stateDiagram\nA --> B: Publié\nB --> A: Retour public\nA --> B: Privé'));
  const scene = [frame, ...graph.map(object => object.text === 'Privé' ? object : { ...object, frameParentId: frame.id })];
  const projected = projectVersionEmbedFrame(scene, frame.id);
  assert.ok(projected);
  assert.equal(projected.some(object => object.text === 'Privé'), false);
  const versionScene = new Map(projected.map(object => [object.id, object]));
  const curves = projected.filter(object => object.type === 'connector');
  assert.equal(curves.length, 2);
  assert.notDeepEqual(connectionGeometry(curves[0], versionScene).labelCenter, connectionGeometry(curves[1], versionScene).labelCenter);

  const descendants = scene.filter(object => object.frameParentId === frame.id).map(object => ({ ...object, generation: 0 }));
  const materials = new Map(descendants.map(object => [object.id, JSON.stringify(object)]));
  const { preview } = syncedFramePreview(frame, descendants, 128 * 1024, child => materials.get(child.id), true);
  assert.equal(preview.objects.length, 4);
  assert.equal(preview.objects.some(object => object.text === 'Privé'), false);
  const linked = preview.objects.map(({ fromIndex, toIndex, ...item }, index) => ({ ...item, id: 'copy-' + index,
    ...(fromIndex !== undefined && { fromId: 'copy-' + fromIndex }), ...(toIndex !== undefined && { toId: 'copy-' + toIndex }) }));
  const linkedScene = new Map(linked.map(object => [object.id, object]));
  const [first, second] = linked.filter(object => object.type === 'connector');
  assert.notDeepEqual(connectionGeometry(first, linkedScene).labelCenter, connectionGeometry(second, linkedScene).labelCenter);
});

test('vertical state imports stagger ordinary label boxes for the entire supported family size', () => {
  for (const count of [2, 8]) {
    const diagram = parseMermaidState('stateDiagram-v2\n' + Array.from({ length: count }, (_item,index) =>
      'Alpha --> Oméga: Transition numéro ' + (index + 1)).join('\n'));
    const objects = mermaidStateObjects(diagram);
    const map = new Map(objects.map(object => [object.id, object]));
    const regions = objects.filter(object => object.type === 'connector').map(edge => {
      const geometry = connectionGeometry(edge,map);
      const area = connectionLabelArea(edge,geometry.start,geometry.end,1,geometry.loopRight,geometry.labelCenter);
      assert.ok(area);
      assert.ok(connectionStrokeHit(area.center, geometry, 1));
      return area;
    }).sort((a,b) => a.y - b.y);
    for (let index = 1; index < count; index++) assert.ok(regions[index - 1].y + regions[index - 1].h <= regions[index].y);
  }
});


test('imports of the same state code retain the labelled routes with a different set of fresh IDs', () => {
  const diagram = parseMermaidState('stateDiagram\nA --> B: Aller\nB --> A: Retour\nA --> A: Pause\nA --> A: Relance');
  const count = diagram.nodes.length + diagram.edges.length;
  let sequential = 100;
  let reverse = 300 + count;
  const first = mermaidStateObjects(diagram, () => 'id-' + sequential++);
  const second = mermaidStateObjects(diagram, () => 'id-' + reverse--);
  const oldIDs = new Set(first.map(object => object.id));
  assert.equal(second.some(object => oldIDs.has(object.id)), false);
  function labelledRoutes(objects) {
    const scene = new Map(objects.map(object => [object.id, object]));
    return objects.filter(object => object.type === 'connector').map(edge => {
      const { path, labelCenter, bounds } = connectionGeometry(edge, scene);
      return { label: edge.text, path, labelCenter, bounds, from: scene.get(edge.fromId).text, to: scene.get(edge.toId).text };
    });
  }
  assert.deepEqual(labelledRoutes(second), labelledRoutes(first));
});
