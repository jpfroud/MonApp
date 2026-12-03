import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { atomicLifecycleOperations, boardObjectInput } from '../../server/validation.mjs';
import { connectionGeometry } from '../../src/connection-line.ts';
import { projectDrawioPage, readDrawioPages } from '../../src/drawio-scene.ts';
import { checkDrawioXml, drawioImportLimits, inflateDrawioPage } from '../../src/drawio-xml.ts';

const signal = () => new AbortController().signal;
const tag = (localName, fields = {}, children = [], textContent = '') => ({
  localName, attributes: Object.keys(fields).map(name => ({ name, namespaceURI: null })),
  getAttribute: name => Object.hasOwn(fields, name) ? fields[name] : null,
  hasAttribute: name => Object.hasOwn(fields, name), children, textContent,
});
const cell = (fields, children) => tag('mxCell', fields, children);
const geometry = (fields, children) => tag('mxGeometry', fields, children);
const model = (...cells) => tag('mxGraphModel', {}, [tag('root', {}, [cell({ id: '0' }), cell({ id: 'layer', parent: '0' }), ...cells])]);
const vertex = (id, fields = {}, placement = {}) => cell({
  id, parent: 'layer', vertex: '1', ...fields,
}, [geometry({ x: '20', y: '40', width: '120', height: '60', ...placement })]);
const group = (id, parent = 'layer', placement = {}, fields = {}) => vertex(id,
  { parent, style: 'group', connectable: '0', ...fields }, { as: 'geometry', ...placement });
const connector = (id, parent, source, target, value = id) => cell({ id, edge: '1', parent, source, target, value,
  style: 'edgeStyle=orthogonalEdgeStyle;endArrow=block;' }, [geometry({ relative: '1', as: 'geometry' })]);
const compressed = value => deflateRawSync(Buffer.from(encodeURIComponent(value), 'utf8')).toString('base64');

const linkedCell = (fields = {}, placement = {}) => cell({ parent: 'layer', vertex: '1', ...fields }, [
  geometry({ x: '20', y: '40', width: '120', height: '60', ...placement }),
]);

test('Draw.io preserves validated links on both native wrappers and resolves group and connector IDs from the wrapper', async () => {
  assert.doesNotThrow(() => checkDrawioXml('<mxGraphModel><root><UserObject id="a" link="https://example.test"><mxCell vertex="1"/></UserObject></root></mxGraphModel>'));
  const scene = await readDrawioPages(model(
    group('outer', 'layer', { x: '100', y: '80' }),
    tag('UserObject', { id: 'linked', label: '<b>Documentation</b><br>Phase &amp; détail', link: 'https://EXAMPLE.test/guide', linkTarget: '_blank' },
      [linkedCell({ parent: 'outer', style: 'rounded=1;html=1;' })]),
    tag('object', { id: 'target', label: 'Suivant', link: 'http://example.test' }, [linkedCell({ parent: 'outer' }, { x: '180' })]),
    connector('edge', 'outer', 'linked', 'target'),
  ), 1_000, signal());
  const [frame, linked, target, edge] = scene.objects.map(boardObjectInput);
  assert.equal(linked.text, 'Documentation\nPhase & détail');
  assert.equal(linked.linkUrl, 'https://example.test/guide');
  assert.equal(target.linkUrl, 'http://example.test/');
  assert.equal(linked.shape, 'rounded-rectangle');
  assert.equal(target.x - linked.x, 160);
  assert.ok(linked.groupId && target.groupId === linked.groupId && edge.groupId === linked.groupId);
  assert.deepEqual([edge.fromId, edge.toId], [linked.id, target.id]);
  assert.ok([linked, target, edge].every(object => object.frameParentId === frame.id));
  assert.notEqual(linked.id, 'linked');
});

test('Draw.io rejects non-web destinations, ambiguous wrappers and non-leaf placement', () => {
  const link = 'https://example.test/guide';
  const wrapped = (fields, children = [linkedCell()]) => tag('UserObject', { id: 'linked', link, ...fields }, children);
  for (const page of [
    ...['', '/relative', '//example.test', 'mailto:local@example.test', 'data:page/id,autre', 'data:action/json,{}',
      'https://user@example.test/', 'https://example.test/a%zz'].map(url => model(wrapped({ link: url }))),
    model(wrapped({ linkTarget: '_self' })), model(wrapped({ tooltip: 'unexpected' })), model(wrapped({}, [])),
    model(wrapped({}, [linkedCell(), linkedCell()])), model(wrapped({}, [connector('edge', 'layer', 'a', 'b')])),
    model(wrapped({}, [linkedCell({ id: 'shadow' })])), model(wrapped({}, [linkedCell({ value: 'shadow' })])),
    model(wrapped({}, [linkedCell({ style: 'group;' })])), model(wrapped({}, [linkedCell({ style: `link=${link}` })])),
    model(wrapped({}, [linkedCell({ parent: '0' })])), model(wrapped({ id: '0' })),
    model(wrapped({}), vertex('linked')), model(wrapped({}), vertex('nested', { parent: 'linked' })),
    model(wrapped({ label: '<a href="https://example.test">active</a>' }, [linkedCell({ style: 'html=1;' })])),
  ]) {
    assert.throws(() => projectDrawioPage(page, 'Page'), { name: 'Error' });
  }
});

test('Draw.io creates frames and native shapes, preserves literal labels, and remaps attached lines', async () => {
  const box = vertex('source-rectangle', { value: 'Réseau <literal> & "exact"\n2e ligne', style: 'rounded=1;fillColor=#fff4cc;whiteSpace=wrap;' },
    { x: '-17.5', y: '23' });
  const ellipse = vertex('source-ellipse', { value: '<b>Équipe</b><br>Phase &amp; détail', style: 'ellipse;html=1;' }, { x: '250', y: '84' });
  const diamond = vertex('source-decision', { value: 'Vérifier', style: 'rhombus;' }, { x: '360' });
  const text = vertex('source-texte', { value: 'Simple', style: 'text;strokeColor=none;' }, { x: '310', y: '150' });
  const edge = cell({ id: 'source-edge', edge: '1', parent: 'layer', source: 'source-rectangle', target: 'source-ellipse',
    style: 'edgeStyle=orthogonalEdgeStyle;endArrow=block;startArrow=none;dashed=1;', value: 'Relier | valider' }, [
    geometry({ relative: '1' }, [tag('Array', { as: 'points' }, [tag('mxPoint', { x: '150', y: '90' })])]),
  ]);
  const index = tag('mxfile', { host: 'indicateur-source' }, [
    tag('diagram', { id: 'source-page', name: 'Vue principale' }, [model(edge, box, ellipse, diamond, text)]),
    tag('diagram', { id: 'source-page-autre', name: 'Suivi' }, [model(vertex('source-rectangle', { value: 'Autre page' }))]),
  ]);
  const scene = await readDrawioPages(index, 1_000, signal());
  assert.deepEqual(scene.titles, ['Vue principale', 'Suivi']);
  assert.equal(scene.objects.length, 8);
  assert.equal(scene.approximated, 1);
  const items = scene.objects.map(boardObjectInput);
  const [page, rectangle, round, decision, label, connection, other, otherItem] = items;
  assert.equal(page.type, 'frame');
  assert.equal(other.type, 'frame');
  assert.notEqual(rectangle.id, otherItem.id);
  assert.equal(rectangle.text, box.getAttribute('value'));
  assert.equal(rectangle.shape, 'rounded-rectangle');
  assert.equal(rectangle.fill, '#fff4cc');
  assert.equal(round.type, 'ellipse');
  assert.equal(round.text, 'Équipe\nPhase & détail');
  assert.equal(decision.shape, 'diamond');
  assert.equal(label.type, 'text');
  assert.deepEqual([connection.fromId, connection.toId], [rectangle.id, round.id]);
  assert.equal(connection.text, 'Relier | valider');
  assert.equal(connection.lineRoute, 'elbow');
  assert.equal(connection.linePattern, 'dashed');
  assert.deepEqual([connection.lineStartArrow, connection.lineEndArrow], ['none', 'arrow']);
  assert.ok(items.slice(1, 6).every(item => item.frameParentId === page.id));
  assert.equal(otherItem.frameParentId, other.id);
  assert.doesNotMatch(JSON.stringify(items), /source-|indicateur-source|&lt;|<mxCell/u);

  const lookup = new Map(items.map(item => [item.id, item]));
  const before = connectionGeometry(connection, lookup);
  lookup.set(rectangle.id, { ...rectangle, x: rectangle.x + 73 });
  assert.notDeepEqual(connectionGeometry(connection, lookup).start, before.start);
});

test('Draw.io imports ordinary groups, sums nested translations and keeps crossing links attached', async () => {
  const project = model(
    vertex('source-a', { parent: 'source-inner', value: 'A' }, { x: '12', y: '6', width: '40', height: '24' }),
    vertex('source-d', { value: 'D' }, { x: '410', y: '110', width: '40', height: '24' }),
    connector('source-across', 'layer', 'source-c', 'source-e', 'Entre groupes'),
    group('source-outer', 'layer', { x: '120', y: '80', width: '270', height: '110' }),
    group('source-inner', 'source-outer', { x: '-10', y: '30', width: '126', height: '70' }),
    vertex('source-b', { parent: 'source-inner', value: 'B', style: 'ellipse;' }, { x: '72', y: '40', width: '40', height: '24' }),
    connector('source-inside', 'source-inner', 'source-a', 'source-b', 'Intérieur'),
    vertex('source-c', { parent: 'source-outer', value: 'C' }, { x: '220', y: '10', width: '40', height: '24' }),
    connector('source-outside', 'layer', 'source-a', 'source-d', 'Sortant'),
    cell({ id: 'source-layer-two', parent: '0' }),
    group('source-other', 'source-layer-two', { x: '480', y: '100' }),
    vertex('source-e', { parent: 'source-other', value: 'E' }, { x: '12', y: '6', width: '40', height: '24' }),
    vertex('source-f', { parent: 'source-other', value: 'F' }, { x: '64', y: '6', width: '40', height: '24' }),
  );
  const scene = await readDrawioPages(project, 2_000, signal());
  const items = scene.objects.map(boardObjectInput);
  assert.equal(items.length, 10);
  const [frame] = items;
  const find = value => items.find(object => object.text === value);
  const [a, b, c, d, e, f] = ['A', 'B', 'C', 'D', 'E', 'F'].map(find);
  assert.deepEqual([a.x - d.x, a.y - d.y], [-288, 6]);
  assert.deepEqual([b.x - a.x, b.y - a.y], [60, 34]);
  assert.deepEqual([c.x - a.x, c.y - a.y], [218, -26]);
  assert.ok(d.layer < a.layer && a.layer < b.layer && b.layer < c.layer && c.layer < e.layer);
  assert.ok(a.groupId && a.groupId === b.groupId && a.groupId === c.groupId);
  assert.ok(e.groupId && e.groupId === f.groupId && e.groupId !== a.groupId);
  assert.equal(d.groupId, undefined);
  assert.equal(b.type, 'ellipse');
  assert.equal(frame.type, 'frame');
  assert.ok(items.slice(1).every(object => object.frameParentId === frame.id));
  const [inside, outside, across] = ['Intérieur', 'Sortant', 'Entre groupes'].map(find);
  assert.deepEqual([inside.fromId, inside.toId, inside.groupId], [a.id, b.id, a.groupId]);
  assert.deepEqual([outside.fromId, outside.toId, outside.groupId], [a.id, d.id, undefined]);
  assert.deepEqual([across.fromId, across.toId, across.groupId], [c.id, e.id, undefined]);
  assert.ok(d.layer < across.layer && across.layer < a.layer);
  const lookup = new Map(items.map(item => [item.id, item]));
  const before = connectionGeometry(outside, lookup);
  lookup.set(a.id, { ...a, x: a.x + 14 });
  const after = connectionGeometry(outside, lookup);
  assert.notDeepEqual(after.start, before.start);
  assert.doesNotMatch(JSON.stringify(items), /source-/u);
});

test('unsupported nesting, hidden shapes, missing targets and active styles fail the whole page', () => {
  for (const [page, error] of [
    [model(vertex('container'), vertex('child', { parent: 'container' })), /couche ou un groupe/u],
    [model(vertex('special', { style: 'shape=mxgraph.circuit.source' })), /forme Draw.io n’est pas prise en charge/u],
    [model(vertex('hidden', { visible: 'false' })), /couches masquées/u],
    [model(vertex('hidden', { style: 'textOpacity=0.0;' })), /libellés masqués/u],
    [model(vertex('same'), vertex('same')), /cellules en double/u],
    [model(vertex('remote', { style: 'image=http://127.0.0.1/test' })), /contenus actifs/u],
    [model(vertex('html', { style: 'html=1;', value: '<span style="display:none">contenu</span>' })), /balise ou un attribut/u],
    [model(vertex('before'), cell({ id: 'edge', edge: '1', parent: 'layer', source: 'before', target: 'inconnue' })), /attaché à deux formes/u],
    [model(...Array.from({ length: 200 }, (_, index) => vertex('element-' + index))), /199 objets/u],
  ]) assert.throws(() => projectDrawioPage(page, 'Page'), error);
});

test('Draw.io rejects invalid group ownership, geometry and unsupported group styles', () => {
  for (const [page, error] of [
    [model(group('a', 'b'), group('b', 'a')), /contient un cycle/u],
    [model(group('a', 'ghost')), /couche ou un groupe/u],
    [model(group('group'), vertex('other'), connector('attached-to-group', 'layer', 'group', 'other')), /attaché à deux formes/u],
    [model(group('group'), vertex('inside', { parent: 'group' }), vertex('outside'), connector('crossing', 'group', 'inside', 'outside')),
      /même groupe extérieur/u],
    [model(group('group', 'layer', { relative: '1' })), /géométrie.*sans transformation/u],
    [model(group('group', 'layer', {}, { value: 'Groupe annoté' })), /sans libellé/u],
    [model(group('group', 'layer', {}, { style: 'group;rotation=10;' })), /style supplémentaire/u],
    [model(group('group', 'layer', {}, { style: 'group;transparentBounds=1;' })), /style supplémentaire/u],
    [model(group('group', 'layer', {}, { style: 'group;image=valeur-synthétique;' })), /contenus actifs/u],
    [model(group('group', 'layer', {}, { collapsed: '1' })), /groupes repliés/u],
    [model(group('group', 'layer', { x: '99999' }), vertex('child', { parent: 'group' }, { x: '2' })), /coordonnée cumulée/u],
    [model(group('root', 'layer', { y: '-80000' }), group('child', 'root', { y: '-21000' })), /coordonnée cumulée/u],
  ]) assert.throws(() => projectDrawioPage(page, 'Page'), error);
});

test('Draw.io keeps the graphics-cell limit and bounds nested groups before traversal', () => {
  function nested(count) {
    return model(...Array.from({ length: count }, (_value, index) => group(`g${index}`, index ? `g${index - 1}` : 'layer')),
      vertex('leaf', { parent: `g${count - 1}` }, { x: '1', y: '3' }));
  }
  const [leaf] = projectDrawioPage(nested(8), 'Page').objects;
  assert.deepEqual([leaf.x, leaf.y], [161, 323]);
  assert.ok(leaf.groupId);
  assert.throws(() => projectDrawioPage(nested(9), 'Page'), /8 niveaux de groupes imbriqués/u);

  function groupedLeaves(count) {
    return model(group('group'), ...Array.from({ length: count }, (_value, index) => vertex(`shape${index}`, { parent: 'group' })));
  }
  assert.equal(projectDrawioPage(groupedLeaves(198), 'Page').objects.length, 198);
  assert.throws(() => projectDrawioPage(groupedLeaves(199), 'Page'), /199 objets/u);
});

test('a full Draw.io page and its native frame fit exactly one 200-object creation batch', async () => {
  const cells = Array.from({ length: 199 }, (_, index) => vertex(`shape${index}`));
  const { objects } = await readDrawioPages(model(...cells), 1_000, signal());
  const [frame, ...members] = objects;
  assert.equal(frame.type, 'frame');
  assert.equal(members.length, 199);
  assert.ok(members.every(object => object.frameParentId === frame.id));
  const operations = objects.map((object, index) => ({ id: `operation-${index}`, kind: 'create', object }));
  assert.equal(atomicLifecycleOperations(operations, 'create').length, 200);
  assert.throws(() => atomicLifecycleOperations([...operations, operations[0]], 'create'), /200 objets/u);
  await assert.rejects(readDrawioPages(model(...cells, vertex('excess')), 1_000, signal()), /199 objets/u);
});

test('Draw.io safety checks declarations and the strict XML vocabulary before DOM parsing', () => {
  assert.doesNotThrow(() => checkDrawioXml('<?xml version="1.0"?><mxGraphModel><root><mxCell value="&lt;script&gt;" /></root></mxGraphModel>'));
  for (const source of [
    '<!DOCTYPE mxfile SYSTEM "http://127.0.0.1/unresolved"><mxfile/>',
    '<!DOCTYPE mxfile [<!ENTITY pending "test">]><mxfile/>',
    '<?xml version="1.0"?><?xml-stylesheet href="http://127.0.0.1/unresolved"?><mxfile/>',
    '<mxfile><![CDATA[<script>contenu</script>]]></mxfile>',
    '<mxfile><diagram><script>exemple</script></diagram></mxfile>',
    '<mxGraphModel><root><objectMetadata><mxCell/></objectMetadata></root></mxGraphModel>',
  ]) assert.throws(() => checkDrawioXml(source), /déclarations XML|non pris en charge/u);
  assert.throws(() => checkDrawioXml('<mxGraphModel><root>' + '<mxCell/>'.repeat(4_097) + '</root></mxGraphModel>'),
    /trop d’éléments/u);
});

test('raw DEFLATE import bounds the actual output and supports cancellation', async () => {
  const source = '<mxGraphModel><root><mxCell id="0" value="L’été ☀️"/></root></mxGraphModel>';
  const bytes = Buffer.byteLength(encodeURIComponent(source));
  assert.deepEqual(await inflateDrawioPage(compressed(source), bytes, signal()), { source, bytes });
  await assert.rejects(() => inflateDrawioPage(compressed(source), bytes - 1, signal()), /taille décompressée/u);
  const large = compressed('a'.repeat(drawioImportLimits.inflatedPageBytes + 1));
  assert.ok(large.length < 2_000);
  await assert.rejects(() => inflateDrawioPage(large, drawioImportLimits.expandedBytes, signal()), /taille décompressée/u);
  const corrupt = deflateRawSync(Buffer.from(encodeURIComponent(source))).subarray(0, 3).toString('base64');
  await assert.rejects(() => inflateDrawioPage(corrupt, bytes, signal()), /compressée est illisible/u);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => inflateDrawioPage(compressed(source), bytes, controller.signal), { name: 'AbortError' });
});

test('expanded budget accumulates across compressed Draw.io pages before a scene can escape', async t => {
  const root = model(vertex('unique'));
  let parsed = 0;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: class {
    parseFromString(source) {
      assert.ok(source.startsWith('<mxGraphModel>'));
      parsed++;
      return { doctype: null, documentElement: root, getElementsByTagName: () => [] };
    }
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'DOMParser', previous);
    else delete globalThis.DOMParser;
  });

  // Feed actual compressed bytes. The DOM adapter is partial because Node has no DOMParser.
  const source = '<mxGraphModel><!--' + 'a'.repeat(500_000) + '--></mxGraphModel>';
  const encoded = compressed(source);
  const pages = Array.from({ length: 8 }, (_, position) => tag('diagram', { name: 'Page ' + position }, [], encoded));
  const fileBytes = encoded.length * pages.length + 500;
  const capacity = Math.floor((drawioImportLimits.expandedBytes - fileBytes) / encodeURIComponent(source).length);
  assert.ok(capacity >= 1 && capacity < pages.length);
  await assert.rejects(() => readDrawioPages(tag('mxfile', {}, pages), fileBytes, signal()), /taille décompressée/u);
  assert.equal(parsed, capacity);
});

test('Draw.io limits the number of pages, cumulative cells, and total projected objects', async () => {
  const page = (count, prefix) => tag('diagram', { name: prefix },
    [model(...Array.from({ length: count }, (_value, index) => vertex(prefix + index)))]);
  await assert.rejects(() => readDrawioPages(tag('mxfile', {}, Array.from({ length: 31 }, () => page(0, 'vide'))), 100, signal()), /30 pages/u);
  await assert.rejects(() => readDrawioPages(tag('mxfile', {}, [page(199, 'a'), page(199, 'b'), page(112, 'c')]), 100, signal()), /512 objets/u);
  const fullLayers = tag('mxGraphModel', {}, [tag('root', {}, [
    cell({ id: '0' }), ...Array.from({ length: 385 }, (_, index) => cell({ id: 'c' + index, parent: '0' })),
  ])]);
  await assert.rejects(() => readDrawioPages(tag('mxfile', {}, [tag('diagram', {}, [fullLayers]), tag('diagram', {}, [fullLayers])]),
    100, signal()), /trop de cellules/u);
});
