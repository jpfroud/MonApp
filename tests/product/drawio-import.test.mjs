import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { boardObjectInput } from '../../server/validation.mjs';
import { connectionGeometry } from '../../src/connection-line.ts';
import { projectDrawioPage, readDrawioPages } from '../../src/drawio-scene.ts';
import { checkDrawioXml, drawioImportLimits, inflateDrawioPage } from '../../src/drawio-xml.ts';

const signal = () => new AbortController().signal;
const tag = (localName, fields = {}, children = [], textContent = '') => ({
  localName, getAttribute: name => Object.hasOwn(fields, name) ? fields[name] : null,
  hasAttribute: name => Object.hasOwn(fields, name), children, textContent,
});
const cell = (fields, children) => tag('mxCell', fields, children);
const geometry = (fields, children) => tag('mxGeometry', fields, children);
const model = (...cells) => tag('mxGraphModel', {}, [tag('root', {}, [cell({ id: '0' }), cell({ id: 'layer', parent: '0' }), ...cells])]);
const vertex = (id, fields = {}, placement = {}) => cell({
  id, parent: 'layer', vertex: '1', ...fields,
}, [geometry({ x: '20', y: '40', width: '120', height: '60', ...placement })]);
const compressed = value => deflateRawSync(Buffer.from(encodeURIComponent(value), 'utf8')).toString('base64');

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

test('unsupported groups, nested or hidden shapes, missing targets and active styles fail the whole page', () => {
  for (const [page, error] of [
    [model(vertex('group', { style: 'group;' }), vertex('child', { parent: 'group' })), /formes imbriquées/u],
    [model(vertex('container'), vertex('child', { parent: 'container' })), /formes imbriquées/u],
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

test('Draw.io safety checks declarations and the strict XML vocabulary before DOM parsing', () => {
  assert.doesNotThrow(() => checkDrawioXml('<?xml version="1.0"?><mxGraphModel><root><mxCell value="&lt;script&gt;" /></root></mxGraphModel>'));
  for (const source of [
    '<!DOCTYPE mxfile SYSTEM "http://127.0.0.1/unresolved"><mxfile/>',
    '<!DOCTYPE mxfile [<!ENTITY pending "test">]><mxfile/>',
    '<?xml version="1.0"?><?xml-stylesheet href="http://127.0.0.1/unresolved"?><mxfile/>',
    '<mxfile><![CDATA[<script>contenu</script>]]></mxfile>',
    '<mxfile><diagram><script>exemple</script></diagram></mxfile>',
    '<mxGraphModel><root><UserObject><mxCell/></UserObject></root></mxGraphModel>',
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
