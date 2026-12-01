import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { boardSelectionMermaid } from '../../src/board-mermaid-export.ts';
import { connectionGeometry } from '../../src/connection-line.ts';
import { parseMermaidFlowchart } from '../../src/mermaid-flowchart.ts';

const svg = new URL('../../src/board-svg.ts', import.meta.url).href;
const layout = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const svgSource = ['./table', './mind-map', './connection-line', './sticky-tag-badge', './shape-geometry', './code-block',
      './board-document-preview', './board-chart-geometry', './board-chart-view', './board-video-tile'].includes(specifier)
      && context.parentURL === svg;
    const layoutSource = specifier === './shape-geometry' && context.parentURL === layout;
    return nextResolve(svgSource || layoutSource ? specifier + '.ts' : specifier, context);
  },
});
const { renderBoardSvg } = await import(svg);
const { mermaidFlowchartObjects } = await import(layout);
hook.deregister();

const object = (id, fields = {}) => ({ id, type: 'rect', x: 590, y: 120, w: 156, h: 72, ...fields });
const line = (id, fromId, toId, fields = {}) => object(id, { fromId, toId, type: 'connector', ...fields });

test('only the selected graph and labels travel in a round-trip Mermaid file', async () => {
  const title = ' Décider “où” 🚀 "ici" | #34;\r\nRelire <b>avant</b> & finir \\suite ';
  const caption = 'Choix "|" \n • #10; et <em>';
  const items = Object.freeze([
    object('native-private-rect', { text: title, shape: 'rectangle', linkUrl: 'https://example.test/attached',
      groupId: 'native-private-group', fill: '#abcdef' }),
    object('native-private-diamond', { text: 'Validé', type: 'ellipse', shape: 'diamond', frameParentId: 'native-private-frame' }),
    object('native-private-rounded', { text: '' }),
    object('native-private-ellipse', { text: 'Merci', shape: 'ellipse' }),
    line('native-private-arrow', 'native-private-rect', 'native-private-diamond', { text: caption }),
    line('native-private-dashed', 'native-private-diamond', 'native-private-rounded', { linePattern: 'dashed' }),
    line('native-private-thick', 'native-private-rounded', 'native-private-ellipse', { strokeWidth: 4.5 }),
    line('native-private-plain', 'native-private-ellipse', 'native-private-rect', { lineEndArrow: 'none' }),
  ].map(item => Object.freeze(item)));
  const text = boardSelectionMermaid(items);
  assert.match(text, /^flowchart TB\n  N1\["/u);
  assert.match(text, /#34;ici#34; #124; #35;34;#13;#10;/u);
  assert.match(text, /Relire #60;b#62;avant#60;\/b#62; #38;/u);
  assert.equal(text.split('\n').length, 10);
  assert.doesNotMatch(text, /native-private|example\.test|#abcdef|<b>| 590/u);
  const parsed = parseMermaidFlowchart(text);
  assert.deepEqual(parsed.nodes.map(({ label, shape }) => [label, shape]), [
    [title, 'rect'], ['Validé', 'diamond'], ['', 'rounded'], ['Merci', 'ellipse'],
  ]);
  assert.deepEqual(parsed.edges, [
    { from: 'N1', to: 'N2', label: caption, style: 'arrow' },
    { from: 'N2', to: 'N3', style: 'dashed' },
    { from: 'N3', to: 'N4', style: 'thick' },
    { from: 'N4', to: 'N1', style: 'plain' },
  ]);
  const native = mermaidFlowchartObjects(parsed).map(boardObjectInput);
  assert.equal(native[0].text, title);
  const rendered = await renderBoardSvg(native).text();
  assert.match(rendered, /&lt;b&gt;avant&lt;\/b&gt;/u);
  assert.match(rendered, /&amp; finir/u);
  assert.doesNotMatch(rendered, /<b>|attached|native-private/u);
});

test('labels decode decimal characters after scanning, once, and validate decoded length', () => {
  const parsed = parseMermaidFlowchart('flowchart TB\nN1["#34;] #35;60; #9829; #128640; #55296; #0;"] -->|"#124; #10; \\n #38;lt;"| N2');
  assert.equal(parsed.nodes[0].label, '"] #60; ♥ 🚀 #55296; #0;');
  assert.equal(parsed.edges[0].label, '| \n \\n &lt;');
  const mermaidSentinels = 'ﬂ°°35¶ß style:#42;';
  const roundTrip = boardSelectionMermaid([object('n', { text: mermaidSentinels })]);
  assert.match(roundTrip, /#64258;°°35#182;ß style#58;#35;42;/u);
  assert.equal(parseMermaidFlowchart(roundTrip).nodes[0].label, mermaidSentinels);
  const encoded = '#128640;'.repeat(240);
  assert.equal(parseMermaidFlowchart('flowchart TB\nN1["' + encoded + '"]').nodes[0].label, '🚀'.repeat(240));
  assert.throws(() => parseMermaidFlowchart('flowchart TB\nN1["' + encoded + '#34;"]'), /240 caractères/u);
});

test('flowchart round-trips keep every repeated edge and routes are separate and stable', () => {
  const source = [object('a', { text: 'A' }), object('b', { text: 'B' }),
    line('e1', 'a', 'b', { text: 'Démarrer' }), line('e2', 'a', 'b', { text: 'Poursuivre' }),
    line('e3', 'a', 'a', { text: 'Attendre' }), line('e4', 'a', 'a', { text: 'Recommencer' })];
  const diagram = parseMermaidFlowchart(boardSelectionMermaid(source));
  const animate = values => {
    const objects = mermaidFlowchartObjects(diagram, () => values.shift());
    const index = new Map(objects.map(entry => [entry.id, entry]));
    assert.equal(objects.filter(entry => entry.type === 'connector' && entry.fromId !== entry.toId).length, 2);
    return objects.filter(entry => entry.type === 'connector').map(entry => [entry.text, connectionGeometry(entry, index)]);
  };
  const expected = animate(['m', 'a', 'z', 'f', 'c', 'd']);
  assert.deepEqual(expected.map(([text]) => text), ['Démarrer', 'Poursuivre', 'Attendre', 'Recommencer']);
  assert.notDeepEqual(expected[0][1].path, expected[1][1].path);
  assert.notDeepEqual(expected[2][1].labelCenter, expected[3][1].labelCenter);
  assert.deepEqual(animate(['d1', 'd5', 'd2', 'd6', 'd4', 'd3']), expected);
});

test('incomplete or unsupported selections fail without a partial Mermaid serialization', () => {
  const a = object('private-a');
  const b = object('private-b');
  assert.throws(() => boardSelectionMermaid([a, line('e', a.id, b.id)]), /les deux formes/u);
  assert.throws(() => boardSelectionMermaid([a, line('e', a.id)]), /les deux formes/u);
  assert.throws(() => boardSelectionMermaid([a, object('s', { type: 'sticky' })]), /rectangles/u);
  assert.throws(() => boardSelectionMermaid([object('t', { shape: 'triangle' })]), /rectangles/u);
  assert.throws(() => boardSelectionMermaid([a, b, line('e', a.id, b.id, { lineStartArrow: 'arrow' })]), /flèches/u);
  assert.throws(() => boardSelectionMermaid([a, b, line('e', a.id, b.id, { cardDependency: true })]), /type de lien/u);
  assert.throws(() => boardSelectionMermaid([a, b, line('e', a.id, b.id, { linePattern: 'dotted' })]), /type de lien/u);
  assert.throws(() => boardSelectionMermaid([a, a]), /en double/u);
  assert.throws(() => boardSelectionMermaid([]), /200 éléments/u);
  assert.throws(() => boardSelectionMermaid(Array.from({ length: 201 }, (_, index) => object('p' + index))), /200 éléments/u);
  assert.throws(() => boardSelectionMermaid([object('n', { text: '🚀'.repeat(241) })]), /240 caractères/u);
  assert.throws(() => boardSelectionMermaid([object('n', { text: 'invalide\u0000' })]), /caractère non pris en charge/u);
  const large = Array.from({ length: 200 }, (_, index) => object('large' + index, { text: '🚀'.repeat(240) }));
  assert.throws(() => boardSelectionMermaid(large), /64 Kio/u);
});
