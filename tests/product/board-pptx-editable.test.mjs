import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { editableBoardPresentationPptxLimits as limits, renderEditableBoardPresentationPptx } from '../../src/board-pptx.ts';
import { openPowerPointPackage } from '../../src/pptx-package.ts';

const rect = { kind: 'rect', x: 20, y: 40, width: 220, height: 100 };
const slide = (title, shapes, width = 500, height = 1000) => ({ title, width, height, shapes });

test('editable PowerPoint writes ordered, native shape and text objects with local coordinates and references', async () => {
  const firstText = '  Déjà 🏷 & <projet> "A"\n\n東京\rfin  ';
  const slides = [
    slide('Départ « 🏷 » & <plan>', [
      { ...rect, id: 'internal-board-object', linkUrl: 'https://example.test/never-exported',
        fill: '#7051A720', stroke: '#5b92', strokeWidth: 2, fontSize: 18, textColor: '#123', text: firstText },
      { ...rect, kind: 'ellipse', x: 70, y: 85, fill: '#abcdefFF', stroke: '#abcdef00' },
      { ...rect, kind: 'text', x: 50, y: 115, fill: null, stroke: 'transparent', text: 'Annotation', textAlign: 'center' },
    ]),
    slide('Suite', [
      { ...rect, kind: 'diamond', fill: '#fff', stroke: '#123456', strokeWidth: 0 },
      { ...rect, kind: 'triangle', x: 80, fill: '#abcd' },
    ], 1600, 900),
  ];
  const file = await renderEditableBoardPresentationPptx(slides);
  assert.equal(file.type, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const archive = await openPowerPointPackage(bytes);
  const entries = unzipSync(bytes);
  const read = path => strFromU8(entries[path]);
  assert.deepEqual([...archive.paths].sort(), Object.keys(entries).sort());
  assert.match(read('ppt/presentation.xml'), /<p:sldSz cx="12192000" cy="6858000" type="screen16x9"\/>/u);
  assert.match(read('ppt/_rels/presentation.xml.rels'), /rId2"[^>]+slide1\.xml"\/>.*rId3"[^>]+slide2\.xml"\/>/u);
  const first = read('ppt/slides/slide1.xml');
  const second = read('ppt/slides/slide2.xml');
  assert.match(first, /<p:cSld name="Départ « 🏷 » &amp; &lt;plan&gt;">/u);
  assert.match(second, /<p:cSld name="Suite">/u);
  const parts = markup => Array.from(markup.matchAll(/<p:sp>[\s\S]+?<\/p:sp>/gu), ([shape]) => shape);
  const [rectangle, ellipse, text] = parts(first);
  const [diamond, triangle] = parts(second);
  assert.equal(parts(first).length, 3);
  assert.equal(parts(second).length, 2);
  assert.deepEqual(Array.from(first.matchAll(/<p:cNvPr id="(\d+)"/gu), ([, id]) => id), ['1', '2', '3', '4']);
  assert.deepEqual(Array.from(second.matchAll(/<p:cNvPr id="(\d+)"/gu), ([, id]) => id), ['1', '2', '3']);
  assert.match(rectangle, /<a:off x="4518660" y="274320"\/><a:ext cx="1508760" cy="685800"\/>/u);
  assert.match(rectangle, /<a:prstGeom prst="rect">/u);
  assert.match(rectangle, /<a:srgbClr val="7051A7"><a:alpha val="12549"\/><\/a:srgbClr>/u);
  assert.match(rectangle, /<a:ln w="13716"><a:solidFill><a:srgbClr val="55BB99"><a:alpha val="13333"\/>/u);
  assert.match(rectangle, /<a:rPr sz="972"><a:solidFill><a:srgbClr val="112233"\/>/u);
  assert.deepEqual(Array.from(rectangle.matchAll(/<a:t>(.*?)<\/a:t>/gu), ([, line]) => line), [
    '  Déjà 🏷 &amp; &lt;projet&gt; &quot;A&quot;', '', '東京&#13;fin  ',
  ]);
  assert.match(ellipse, /<a:prstGeom prst="ellipse">.*<a:srgbClr val="ABCDEF"\/>.*<a:ln><a:noFill\/><\/a:ln>/u);
  assert.match(text, /<p:cNvSpPr txBox="1"\/>.*<a:noFill\/><a:ln><a:noFill\/><\/a:ln>.*<a:pPr algn="ctr"\/>.*<a:t>Annotation<\/a:t>/u);
  assert.match(diamond, /<a:prstGeom prst="diamond">.*<a:ln><a:noFill\/><\/a:ln>/u);
  assert.match(triangle, /<a:prstGeom prst="triangle">.*<a:srgbClr val="AABBCC"><a:alpha val="86667"\/>/u);

  assert.ok(!Object.keys(entries).some(name => /media\/|notes|embedding|vba/iu.test(name)));
  assert.doesNotMatch(read('[Content_Types].xml'), /image\/jpeg/u);
  for (const entry of Object.keys(entries).filter(name => name.endsWith('.rels'))) {
    const sourceFolder = posix.dirname(posix.dirname(entry));
    assert.doesNotMatch(read(entry), /TargetMode="External"|\/image"|\/hyperlink"/u);
    for (const [, target] of read(entry).matchAll(/Target="([^"]+)"/gu)) {
      assert.ok(Object.hasOwn(entries, posix.normalize(posix.join(sourceFolder, target))), `${entry} → ${target}`);
    }
  }
  for (const markup of [first, second]) assert.doesNotMatch(markup, /<p:pic>|internal-board-object|never-exported|hlinkClick/u);
  const again = await renderEditableBoardPresentationPptx(slides);
  assert.deepEqual(new Uint8Array(await again.arrayBuffer()), bytes);
});

test('editable PowerPoint refuses a whole affected frame when an element cannot be represented', async () => {
  const single = shape => [slide('Zone de recette', [shape])];
  for (const shape of [
    { ...rect, x: -1 }, { ...rect, x: 300 }, { ...rect, height: Infinity },
    { ...rect, width: Number.MIN_VALUE }, { ...rect, kind: 'unsupported' },
  ]) {
    await assert.rejects(renderEditableBoardPresentationPptx(single(shape)), /Zone « Zone de recette »/u);
  }
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, text: '\u0000' })), /interdit en XML/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, text: '\uD800' })), /interdit en XML/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, text: 'a'.repeat(limits.textUnits + 1) })), /longueur permise/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, kind: 'text', text: ' \t ' })), /texte vide/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, text: 'Ada', textColor: '#1234' })), /hexadécimal/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, paint: 'none', fill: 'url(https://example.test)' })), /hexadécimal/u);
  await assert.rejects(renderEditableBoardPresentationPptx(single({ ...rect, text: 'Ada', fontSize: 0 })), /taille de texte/u);
  // La taille d’un post-it « Auto » est un calcul : une lettre minuscule ne fait pas refuser tout l’export.
  await renderEditableBoardPresentationPptx(single({ ...rect, text: 'Ada', fontSize: 0.2, automaticSize: true }));
  await assert.rejects(renderEditableBoardPresentationPptx([slide('\uFFFF', [rect])]), /titre.*interdit en XML/u);
});

test('editable PowerPoint checks slide, object and XML budgets and cancellation', async () => {
  const valid = slide('Zone', [rect]);
  await assert.rejects(renderEditableBoardPresentationPptx([]), /Aucune zone/u);
  await assert.rejects(renderEditableBoardPresentationPptx(Array(limits.slides + 1).fill(valid)), /30 diapositives/u);
  await assert.rejects(renderEditableBoardPresentationPptx([slide('Beaucoup', Array(limits.objects).fill(rect))]), /512 objets/u);
  await assert.rejects(renderEditableBoardPresentationPptx([slide('Trop grand', [], limits.maxFrameSide + 1)]), /dimensions de la zone/u);
  await assert.rejects(renderEditableBoardPresentationPptx([slide('Trop de texte',
    Array(18).fill({ ...rect, text: 'x\n'.repeat(limits.textUnits / 2) }))]), /taille de l’export/u);
  await assert.rejects(renderEditableBoardPresentationPptx([valid], AbortSignal.abort()), { name: 'AbortError' });
});

test('une espace insécable tient le signe à son mot, même entre deux passages mis en forme', async () => {
  const run = (text, extra) => ({ text, color: '#29263d', ...extra });
  const bytes = await renderEditableBoardPresentationPptx([slide('Zone', [{ ...rect, text: 'Vraiment ? Oui',
    paragraphs: () => [{ runs: [run('Vraiment', { fontWeight: 700 }), run(' ? Oui')] }] }])]);
  const xml = strFromU8(unzipSync(new Uint8Array(bytes instanceof Blob ? await bytes.arrayBuffer() : bytes))['ppt/slides/slide1.xml']);
  assert.match(xml, /<a:t>\u00a0\? Oui<\/a:t>/u);
});
