import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { connectionEndpoints, connectionGeometry, connectionStyle } from '../../src/connection-line.ts';
import { parseMermaidFlowchart } from '../../src/mermaid-flowchart.ts';
import { boardObjectInput } from '../../server/validation.mjs';

const layoutSource = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layoutSource
      ? './shape-geometry.ts' : specifier, context);
  },
});
const { mermaidFlowchartObjects } = await import(layoutSource);
hook.deregister();

const outline = [
  '%% Impacts et décisions',
  'flowchart TD;',
  'Départ["Préparer l’étape & relire"]-->|"Oui|encore;"|B{Décision}-.->|À revoir|C(Révision)==>D((Terminé))---Départ',
  'D-->|Relire|D',
].join('\r\n');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

test('flowcharts preserve French labels, shape variants, edge styles and compact chains', () => {
  assert.deepEqual(parseMermaidFlowchart(`\uFEFF${outline}`), {
    direction: 'TB',
    nodes: [
      { id: 'Départ', label: 'Préparer l’étape & relire', shape: 'rect' },
      { id: 'B', label: 'Décision', shape: 'diamond' },
      { id: 'C', label: 'Révision', shape: 'rounded' },
      { id: 'D', label: 'Terminé', shape: 'ellipse' },
    ],
    edges: [
      { from: 'Départ', to: 'B', style: 'arrow', label: 'Oui|encore;' },
      { from: 'B', to: 'C', style: 'dashed', label: 'À revoir' },
      { from: 'C', to: 'D', style: 'thick' },
      { from: 'D', to: 'Départ', style: 'plain' },
      { from: 'D', to: 'D', style: 'arrow', label: 'Relire' },
    ],
  });
  assert.deepEqual(parseMermaidFlowchart('graph LR;A-->B;A(Nouvelle étape);B-->A').nodes, [
    { id: 'A', label: 'Nouvelle étape', shape: 'rounded' },
    { id: 'B', label: 'B', shape: 'rect' },
  ]);
});

test('unsupported and active syntax is rejected while a label is kept as literal native text', () => {
  for (const statement of [
    "%%{init: {'theme': 'default'}}%%",
    'subgraph Groupe\nA-->B\nend',
    'click A "https://example.test/"',
    'style A fill:#ffffff',
    'classDef actif fill:#ffffff',
    '<b>Ne pas interpréter</b>',
  ]) {
    assert.throws(() => parseMermaidFlowchart(`flowchart LR\nA\n${statement}\nB`), /^Error: Ligne 3 — /u, statement);
  }
  assert.throws(() => parseMermaidFlowchart('flowchart TD\n%% Aucun nœud'), /au moins un nœud/u);
  assert.throws(() => parseMermaidFlowchart('sequenceDiagram\nA-->B'), /Ligne 1/u);
  assert.throws(() => parseMermaidFlowchart('flowchart TD\nA--xB'), /Ligne 2/u);
  const text = 'Afficher <b>ce texte</b> & relire';
  const ast = parseMermaidFlowchart(`flowchart TD\nA["${text}"]`);
  const [object] = mermaidFlowchartObjects(ast);
  const native = boardObjectInput(JSON.parse(JSON.stringify(object)));
  assert.equal(native.text, text);
  assert.equal(native.type, 'rect');
  assert.equal(native.url, undefined);
  assert.equal(native.linkUrl, undefined);
});

test('source, label and graph limits count UTF-8 bytes, Unicode points and actual entries', () => {
  const prefix = 'flowchart TB\nA\n%%';
  const rest = 65_536 - Buffer.byteLength(prefix);
  const limit = prefix + 'é'.repeat(Math.floor(rest / 2)) + 'x'.repeat(rest % 2);
  assert.equal(Buffer.byteLength(limit), 65_536);
  assert.equal(parseMermaidFlowchart(limit).nodes.length, 1);
  assert.throws(() => parseMermaidFlowchart(limit + 'x'), /64 Kio/u);

  const label = 'é🚀'.repeat(120);
  assert.equal(parseMermaidFlowchart(`flowchart TB\nA[${label}]`).nodes[0].label, label);
  assert.throws(() => parseMermaidFlowchart(`flowchart TB\nA[${label}a]`), /240 caractères/u);
  assert.throws(() => parseMermaidFlowchart(`flowchart TB\nA-->|"${label}a"|B`), /240 caractères/u);

  const nodes = Array.from({ length: 200 }, (_, index) => `N${index}`);
  const edges = [
    ...nodes.map((id, index) => `${id}-->N${(index + 1) % nodes.length}`),
    ...nodes.slice(0, 100).map((id, index) => `${id}-->N${index + 2}`),
  ];
  const source = ['graph LR', ...nodes, ...edges].join('\n');
  const maximum = parseMermaidFlowchart(source);
  assert.equal(maximum.nodes.length, 200);
  assert.equal(maximum.edges.length, 300);
  assert.throws(() => parseMermaidFlowchart(`${source}\nN200`), /200 nœuds/u);
  assert.throws(() => parseMermaidFlowchart(`${source}\nN100-->N102`), /300 liens/u);
  const objects = mermaidFlowchartObjects(maximum);
  assert.equal(objects.length, 500);
  assert.equal(new Set(objects.map(object => object.id)).size, 500);
  for (const { x, y, w, h } of objects) assert.ok([x, y, w, h].every(Number.isFinite));
});

test('layout orients the ranks in either direction and gives cycles and isolated nodes room', () => {
  const examples = [
    ['graph TD', 'y', 1],
    ['flowchart TB', 'y', 1],
    ['graph BT', 'y', -1],
    ['flowchart LR', 'x', 1],
    ['graph RL', 'x', -1],
  ];
  for (const [header, forward, sign] of examples) {
    const graph = parseMermaidFlowchart(`${header}\nA-->B-->C\nB-->A\nC-->C\nD`);
    const objects = mermaidFlowchartObjects(graph);
    const shapes = Object.fromEntries(objects.filter(object => object.type !== 'connector').map(object => [object.text, object]));
    assert.ok([shapes.A, shapes.B].every(node => (shapes.C[forward] - node[forward]) * sign > 0), header);
    const boxes = Object.values(shapes);
    assert.equal(boxes.length, 4);
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, header);
      }
    }
  }
});

test('validated native JSON retains new IDs, styled connections and movement including a self-loop', () => {
  const graph = parseMermaidFlowchart(outline);
  const objects = mermaidFlowchartObjects(graph);
  const ids = new Set(objects.map(object => object.id));
  assert.equal(ids.size, graph.nodes.length + graph.edges.length);
  const again = mermaidFlowchartObjects(graph);
  assert.deepEqual(again.map(({ x, y, w, h }) => [x, y, w, h]), objects.map(({ x, y, w, h }) => [x, y, w, h]));
  assert.ok(again.every(({ id }) => uuid.test(id) && !ids.has(id)));
  assert.ok(objects.every(({ id }) => uuid.test(id)));
  const native = JSON.parse(JSON.stringify({ name: 'Parcours réutilisable', objects })).objects.map(boardObjectInput);
  const [start, decision, review, complete, arrow, dashed, thick, plain, loop] = native;
  assert.deepEqual([start, decision, review, complete].map(({ type, shape, text }) => [type, shape, text]), [
    ['rect', 'rectangle', 'Préparer l’étape & relire'],
    ['rect', 'diamond', 'Décision'],
    ['rect', 'rounded-rectangle', 'Révision'],
    ['ellipse', 'ellipse', 'Terminé'],
  ]);
  assert.deepEqual([arrow, dashed, thick, plain, loop].map(({ type, fromId, toId }) => [type, fromId, toId]), [
    ['connector', start.id, decision.id], ['connector', decision.id, review.id], ['connector', review.id, complete.id],
    ['connector', complete.id, start.id], ['connector', complete.id, complete.id],
  ]);
  assert.equal(arrow.text, 'Oui|encore;');
  assert.equal(dashed.text, 'À revoir');
  assert.equal(loop.text, 'Relire');
  assert.equal(connectionStyle(plain).lineEndArrow, 'none');
  assert.equal(connectionStyle(arrow).lineEndArrow, 'arrow');
  assert.equal(connectionStyle(dashed).linePattern, 'dashed');
  assert.ok((thick.strokeWidth ?? 2.5) > (arrow.strokeWidth ?? 2.5));
  assert.ok([arrow, dashed, thick, plain, loop].every(edge => edge.lineAnchors === 'outline'));

  const byId = new Map(native.map(object => [object.id, object]));
  const [source, target] = connectionEndpoints(arrow, byId);
  const shiftX = (decision.x + decision.w / 2 - start.x - start.w / 2) / 3;
  const shiftY = (decision.y + decision.h / 2 - start.y - start.h / 2) / 3;
  assert.ok(Math.hypot(shiftX, shiftY) > 1);
  byId.set(decision.id, { ...decision, x: decision.x + shiftX, y: decision.y + shiftY });
  const [sameSource, shifted] = connectionEndpoints(arrow, byId);
  assert.ok(Math.hypot(sameSource.x - source.x, sameSource.y - source.y) < 1e-6);
  assert.ok(Math.hypot(shifted.x - target.x - shiftX, shifted.y - target.y - shiftY) < 1e-6);
  assert.equal(arrow.toId, decision.id);

  const before = connectionGeometry(loop, byId);
  assert.ok(before.bounds.w > before.strokeWidth && before.bounds.h > before.strokeWidth);
  assert.ok(before.path.points.some(point => point.x !== before.start.x || point.y !== before.start.y));
  byId.set(complete.id, { ...complete, x: complete.x + 86, y: complete.y + 130 });
  const moved = connectionGeometry(loop, byId);
  const expected = { ...before.bounds, x: before.bounds.x + 86, y: before.bounds.y + 130 };
  for (const key of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(moved.bounds[key] - expected[key]) < 1e-6, key);
  assert.equal(loop.fromId, loop.toId);
});

test('outline connectors meet an ellipse and keep the elbow aligned with its attachment side', () => {
  const a = { id: 'ellipse', type: 'ellipse', x: 0, y: 0, w: 160, h: 100 };
  const b = { id: 'target', type: 'rect', x: 180, y: 150, w: 160, h: 100 };
  const byId = new Map([[a.id, a], [b.id, b]]);
  const edge = { id: 'link', type: 'connector', fromId: a.id, toId: b.id, lineAnchors: 'outline', x: 0, y: 0, w: 180, h: 150 };
  const [anchor] = connectionEndpoints(edge, byId);
  const x = (anchor.x - 80) / 80;
  const y = (anchor.y - 50) / 50;
  assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-9);
  const { path } = connectionGeometry({ ...edge, lineRoute: 'elbow' }, byId);
  assert.deepEqual(path.points, [{ x: 160, y: 50 }, { x: 170, y: 50 }, { x: 170, y: 200 }, { x: 180, y: 200 }]);
});
