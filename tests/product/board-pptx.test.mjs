import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { boardPresentationPptxLimits, renderBoardPresentationPptx } from '../../src/board-pptx.ts';

const jpegType = 'image/jpeg';
// Structural fixture. Browser tests decode images produced by the real renderer.
const imageBytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9);
const jpeg = new Blob([imageBytes], { type: jpegType });
const slide = (title, width, height, image = jpeg) => ({ title, width, height, image });

test('PowerPoint preserves slide order, letterboxes the image and targets internal package parts', async () => {
  const slides = [slide('Deuxième « Déjà » & <décision> "A"', 500, 1000), slide('Ouverture', 1600, 900)];
  const artifact = await renderBoardPresentationPptx(slides);
  assert.equal(artifact.type, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  const bytes = new Uint8Array(await artifact.arrayBuffer());
  const zip = unzipSync(bytes);
  const text = name => strFromU8(zip[name]);
  assert.match(text('ppt/presentation.xml'), /<p:sldSz cx="12192000" cy="6858000" type="screen16x9"/u);
  assert.match(text('ppt/presentation.xml'), /r:id="rId2"\/><p:sldId id="257" r:id="rId3"\//u);
  assert.match(text('ppt/slides/slide1.xml'), /descr="Deuxième « Déjà » &amp; &lt;décision&gt; &quot;A&quot;"/u);
  assert.match(text('ppt/slides/slide1.xml'), /<a:off x="4381500" y="0"\/><a:ext cx="3429000" cy="6858000"/u);
  assert.match(text('ppt/slides/slide2.xml'), /descr="Ouverture"/u);
  assert.match(text('ppt/slides/slide2.xml'), /<a:off x="0" y="0"\/><a:ext cx="12192000" cy="6858000"/u);
  assert.deepEqual(zip['ppt/media/slide1.jpg'], imageBytes);
  assert.deepEqual(zip['ppt/media/slide2.jpg'], imageBytes);
  assert.ok(!Object.keys(zip).some(name => /notes|embedding|vba/i.test(name)));
  for (const entry of Object.keys(zip).filter(name => name.endsWith('.rels'))) {
    const sourceFolder = posix.dirname(posix.dirname(entry));
    assert.doesNotMatch(text(entry), /TargetMode="External"/u);
    for (const [, target] of text(entry).matchAll(/Target="([^"]+)"/gu)) {
      assert.ok(Object.hasOwn(zip, posix.normalize(posix.join(sourceFolder, target))), `${entry} → ${target}`);
    }
  }
  const second = await renderBoardPresentationPptx(slides);
  assert.deepEqual(new Uint8Array(await second.arrayBuffer()), bytes);
});

test('PowerPoint bounds render dimensions, media, file inputs and aborts', async () => {
  const limits = boardPresentationPptxLimits;
  const valid = slide('Zone', 720, 540);
  await assert.rejects(renderBoardPresentationPptx([]), /Aucune zone/u);
  await assert.rejects(renderBoardPresentationPptx(Array(limits.slides + 1).fill(valid)), /30 diapositives/u);
  await assert.rejects(renderBoardPresentationPptx([slide('Grand', limits.maxImageSide + 1, 2)]), /rendu/u);
  const wrongMime = new Blob([imageBytes], { type: 'image/png' });
  const wrongHeader = new Blob([Uint8Array.of(0, 1, 2, 3)], { type: jpegType });
  await assert.rejects(renderBoardPresentationPptx([slide('PNG', 2, 2, wrongMime)]), /rendu/u);
  await assert.rejects(renderBoardPresentationPptx([slide('Inconnu', 2, 2, wrongHeader)]), /rendu/u);
  const large = slide('Volume', 720, 540, new Blob([new Uint8Array(1024 ** 2)], { type: jpegType }));
  await assert.rejects(renderBoardPresentationPptx(Array(25).fill(large)), /24 Mio/u);
  await assert.rejects(renderBoardPresentationPptx([valid], AbortSignal.abort()), { name: 'AbortError' });
});

test('the whole-board image falls back to a smaller size instead of failing', async () => {
  const { boardImageSides, largestImage } = await import('../../src/board-export/largest-image.ts');
  const asked = [];
  assert.equal(await largestImage(async side => {
    asked.push(side);
    if (side > 4096) throw new Error('mémoire');
    return `image ${side}`;
  }), 'image 4096');
  assert.deepEqual(asked, [8192, 4096]);
  await assert.rejects(largestImage(async () => { throw new Error('rendu impossible'); }), /rendu impossible/u);
  assert.equal(boardPresentationPptxLimits.maxImageSide, boardImageSides[0]);
});
