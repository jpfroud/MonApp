import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { boardSelectionVisio, visioExportMime } from '../../src/board-visio-export.ts';
import { visioExportSelection } from '../browser/fixtures/visio-export.mjs';

const parts = ['[Content_Types].xml', '_rels/.rels', 'visio/document.xml', 'visio/_rels/document.xml.rels',
  'visio/pages/pages.xml', 'visio/pages/_rels/pages.xml.rels', 'visio/pages/page1.xml'];
const pagePath = parts.at(-1);
const partText = (selection, path = pagePath) => strFromU8(unzipSync(boardSelectionVisio(selection))[path]);

test('Visio file contains native local shapes and fixed glue, leaving literal text and colors intact', () => {
  const selection = visioExportSelection().slice(0, 4);
  const bytes = boardSelectionVisio(selection);
  assert.deepEqual(boardSelectionVisio(selection), bytes);
  assert.equal(visioExportMime, 'application/vnd.ms-visio.drawing');
  const archive = unzipSync(bytes);
  assert.deepEqual(Object.keys(archive), parts);
  const xml = Object.values(archive).map(strFromU8).join('\n');
  assert.doesNotMatch(xml, /source-private|excluded\.invalid|TargetMode|<!DOCTYPE|<!ENTITY/u);
  const page = partText(selection);
  assert.match(page, /Choisir "ici" 🚀\n&lt;b&gt;décider&lt;\/b&gt; &amp; garder &amp;#34;/u);
  assert.match(page, /Consulter &lt;projet&gt; &amp; valider/u);
  assert.match(page, /N="FillForegnd" V="#79dec7".*N="FillForegndTrans" V="0\.749019608"/u);
  assert.equal((page.match(/<Row T="EllipticalArcTo"/gu) ?? []).length, 4);
  assert.match(page, /<Row T="Ellipse" IX="1">/u);
  assert.match(page, /<Shape ID="1" Type="Shape"><Cell N="BeginX" V="[^"]+" F="PAR\(PNT\(Sheet\.2!Connections\.X1,Sheet\.2!Connections\.Y1\)\)"\/>/u);
  assert.match(page, /<Connect FromSheet="1" FromCell="BeginX" FromPart="9" ToSheet="2" ToCell="Connections.X1" ToPart="100"\/>/u);
  assert.match(page, /<Connect FromSheet="1" FromCell="EndX" FromPart="12" ToSheet="3" ToCell="Connections.X1" ToPart="100"\/>/u);
  assert.match(page, /<Cell N="BeginArrow" V="0"\/><Cell N="EndArrow" V="1"\/>/u);
  assert.match(page, /<Row T="LineTo" IX="2"><Cell N="X" V="[^"]+" F="Width"\/>/u);
  assert.match(page, /<Cell N="Angle" V="[^"]+" F="ATAN2\(EndY-BeginY,EndX-BeginX\)"\/>/u);
});

test('an elbow connector keeps its right angles between the two shapes it is glued to', () => {
  const [from, to, , edge] = visioExportSelection();
  const cells = row => Object.fromEntries([...row.matchAll(/N="(\w+)" V="([^"]+)"/gu)].map(([, name, value]) => [name, Number(value)]));
  for (const [place, handRoute] of [[{ x: from.x + 600, y: from.y + 400 }], [{ x: from.x - 600, y: from.y - 400 }], [{ x: from.x + 600, y: from.y }],
    [{ x: from.x + 600, y: from.y + 400 }, { axis: 'x', turns: [[.3, 0]] }]]) {
    const elbow = { ...edge, lineRoute: 'elbow', ...(handRoute && { handRoute, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }] }) };
    const page = partText([from, { ...to, w: from.w, h: from.h, ...place }, elbow]);
    const shape = page.match(/<Shape ID="1".*?<\/Shape>/u)[0];
    const [, geometry] = shape.split('<Section N="Geometry" IX="0">');
    const points = [...geometry.matchAll(/<Row T="(?:MoveTo|LineTo)"[^>]*>.*?<\/Row>/gu)].map(([row]) => cells(row));
    const { BeginX, BeginY, EndX, EndY, Width, Height } = cells(shape.split('<Section')[0]);
    assert.ok(Math.abs(EndX - BeginX - Width) < 1e-6);
    assert.deepEqual([points[0].X, points[0].Y], [0, 0]);
    // Alignées, les deux formes gardent un lien droit, écrit comme avant.
    if (points.length === 2) { assert.equal(place.y, from.y); continue; }
    assert.ok(Math.abs(EndY - BeginY - Height) < 1e-6);
    assert.ok(Math.abs(points.at(-1).X - Width) < 1e-6 && Math.abs(points.at(-1).Y - Height) < 1e-6);
    for (const [index, { X, Y }] of points.entries()) if (index) {
      assert.equal(Math.abs(X - points[index - 1].X) < 1e-6 || Math.abs(Y - points[index - 1].Y) < 1e-6, true, 'angle droit');
    }
    if (handRoute) assert.ok(Math.abs(points[1].X / Width - .3) < 1e-6);
    assert.match(page, /<Connect FromSheet="1" FromCell="EndX"/u);
  }
});

test('unsupported and partial Visio selections fail before writing any file', () => {
  const [from, to, other, edge, excluded] = visioExportSelection();
  const inputs = [
    [[edge], /deux formes/u],
    [[from, edge], /deux formes/u],
    [[from, to, { ...edge, toId: from.id }], /sans boucle/u],
    [[from, to, edge, { ...edge, id: 'reverse', fromId: to.id, toId: from.id }], /par paire/u],
    [[from, to, { ...edge, lineRoute: 'curve' }], /connecteur plein/u],
    [[from, to, { ...edge, linePattern: 'dotted' }], /connecteur plein/u],
    [[from, { ...to, rotation: 20 }], /rotations/u],
    [[from, { ...to, groupId: 'native-group' }], /groupes/u],
    [[from, { ...to, fill: 'hsl(1,2%,3%)' }], /couleur/u],
    [[from, { ...to, text: '\u0000' }], /caractère interdit en XML/u],
    [[from, { ...to, text: '\uD800' }], /caractère interdit en XML/u],
    [[from, { ...to, text: '🚀'.repeat(4097) }], /taille permise/u],
    [[from, { ...to, x: from.x, y: from.y, w: from.w, h: from.h }, edge], /suffisamment long/u],
    [[from, { ...to, x: 20000 }], /trop étendue/u],
    [[from, excluded], /connecteurs compatibles/u],
    [[from, from], /en double/u],
    [[], /199 éléments/u],
    [Array.from({ length: 200 }, (_, index) => ({ ...other, id: String(index) })), /199 éléments/u],
    [Array.from({ length: 16 }, (_, index) => ({ ...other, id: String(index), text: '&'.repeat(8192) })), /contenu de la page/u],
  ];
  for (const [selection, expected] of inputs) assert.throws(() => boardSelectionVisio(selection), expected);
});

test('a mind map leaves with its branches, and a label with the frame the board gives it', () => {
  const node = (id, x, more) => ({ id, type: 'rect', shape: 'rounded-rectangle', text: id, x, y: 0, w: 160, h: 60, ...more });
  const page = partText([node('racine', 0), node('fille', 300, { mindMapParentId: 'racine' }), node('autre', 300, { y: 200, mindMapParentId: 'racine' }), node('seule', 700, { mindMapParentId: 'absente' })]);
  assert.equal((page.match(/<Connect FromSheet="\d+" FromCell="BeginX"/gu) ?? []).length, 2);
  const diamond = partText([node('choix', 0, { shape: 'diamond', w: 192, h: 96 })]);
  assert.match(diamond, /N="TxtWidth" V="(?!2")[^"]+" F="Width\*0\.\d+"/u);
  assert.match(diamond, /N="LeftMargin"/u);
});
