import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { visioJpegFixture, visioPngFixture } from '../browser/fixtures/visio.mjs';

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const useSource = specifier === './board-files' && context.parentURL?.endsWith('/src/visio-images.ts');
    return nextResolve(useSource ? './board-files.ts' : specifier, context);
  },
});
const { visioImageReader } = await import('../../src/visio-images.ts');
hook.deregister();

test('Visio bounds each bitmap and cumulatively reserves distinct parts before decoding', async context => {
  const encoded = 'data:image/png;base64,AA==';
  let decoded = 0;
  const image = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.Image = class {
    naturalWidth = 24;
    naturalHeight = 18;

    async decode() {
      decoded++;
    }
  };
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => encoded }),
  };
  context.after(() => {
    if (image) Object.defineProperty(globalThis, 'Image', image);
    else delete globalThis.Image;
    if (document) Object.defineProperty(globalThis, 'document', document);
    else delete globalThis.document;
  });

  // The fake visual decoder observes each admitted decode. The zlib stream is checked with real scanlines.
  const imageAtLimit = visioPngFixture({ width: 4_000, height: 5_000 });
  const overSide = visioPngFixture({ width: 1, height: 8_001 });
  const overPixels = visioPngFixture({ width: 4_001, height: 5_000 });
  const images = new Map([
    ['first.png', imageAtLimit], ['second.png', imageAtLimit], ['third.png', imageAtLimit], ['fourth.png', imageAtLimit],
    ['side.png', overSide], ['pixels.png', overPixels],
  ]);
  const reads = [];
  const archive = {
    read(path, maximum) {
      assert.equal(maximum, 12 * 1024 ** 2);
      reads.push(path);
      return images.get(path);
    },
  };
  const signal = new AbortController().signal;
  const read = visioImageReader(archive, signal, 14 * 1024 ** 2);
  await assert.rejects(read('side.png', 1, 8_001), /limite de dimensions/u);
  await assert.rejects(read('pixels.png', 4_001, 5_000), /limite de dimensions/u);
  assert.equal(decoded, 0);

  for (const path of ['first.png', 'first.png', 'second.png', 'third.png']) {
    assert.equal(await read(path, 4, 5), encoded);
  }
  await assert.rejects(read('fourth.png', 4, 5), /limite de pixels du dessin/u);
  assert.deepEqual(reads, ['side.png', 'pixels.png', 'first.png', 'second.png', 'third.png', 'fourth.png']);
  assert.equal(decoded, 3);

  const tightScene = visioImageReader(archive, signal, encoded.length * 2 - 1);
  assert.equal(await tightScene('first.png', 4, 5), encoded);
  await assert.rejects(tightScene('first.png', 4, 5), /capacité du tableau/u);
  assert.equal(decoded, 4);
});

test('Visio applies one shared PNG and JPEG budget and checks JPEG headers before decoding', async context => {
  const encoded = 'data:image/png;base64,AA==';
  const decoded = [];
  const before = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.Image = class {
    naturalWidth = 18;
    naturalHeight = 24;

    async decode() {
      decoded.push((await fetch(this.src)).headers.get('Content-Type'));
    }
  };
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => encoded }),
  };
  context.after(() => {
    if (before) Object.defineProperty(globalThis, 'Image', before);
    else delete globalThis.Image;
    if (document) Object.defineProperty(globalThis, 'document', document);
    else delete globalThis.document;
  });

  const large = visioJpegFixture({ width: 4_000, height: 5_000 });
  const parts = new Map([
    ['image.jpg', visioJpegFixture({ orientation: 6 })],
    ['progressive.jpg', visioJpegFixture({ progressive: true })],
    ['truncated.jpg', visioJpegFixture({ truncated: true })],
    ['bad-exif.jpg', visioJpegFixture({ orientation: 9 })],
    ['bad-quantizer.jpg', visioJpegFixture({ orientation: 6, invalidQuantizer: true })],
    ['side.jpg', visioJpegFixture({ width: 8_001, height: 1 })],
    ['pixels.jpg', visioJpegFixture({ width: 4_001, height: 5_000 })],
    ['large-a.jpg', large], ['large-b.jpg', large], ['large-c.jpg', large],
    ['large.png', visioPngFixture({ width: 4_000, height: 5_000 })],
  ]);
  const reads = [];
  const archive = {
    read(path, maximum) {
      assert.equal(maximum, 12 * 1024 ** 2);
      reads.push(path);
      return parts.get(path);
    },
  };
  const signal = new AbortController().signal;
  const read = visioImageReader(archive, signal, 14 * 1024 ** 2);
  const jpeg = (path, w, h) => read(path, w, h, 'image/jpeg');

  assert.equal(await jpeg('progressive.jpg', 4, 3), undefined);
  await assert.rejects(jpeg('truncated.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('bad-exif.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('bad-quantizer.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('side.jpg', 8_001, 1), /limite de dimensions/u);
  await assert.rejects(jpeg('pixels.jpg', 4_001, 5_000), /limite de dimensions/u);
  assert.deepEqual(decoded, []);
  assert.equal(await jpeg('image.jpg', 4, 3), undefined);
  assert.equal(await jpeg('image.jpg', 3, 4), encoded);
  assert.equal(await jpeg('image.jpg', 3, 4), encoded);
  assert.equal(reads.filter(path => path === 'image.jpg').length, 2);
  assert.deepEqual(decoded, ['image/jpeg']);

  // Only header dimensions enter the budget. The visual decode here is a local stub.
  const budget = visioImageReader(archive, signal, 14 * 1024 ** 2);
  assert.equal(await budget('large.png', 4, 5), encoded);
  assert.equal(await budget('large-a.jpg', 4, 5, 'image/jpeg'), encoded);
  assert.equal(await budget('large-b.jpg', 4, 5, 'image/jpeg'), encoded);
  await assert.rejects(budget('large-c.jpg', 4, 5, 'image/jpeg'), /limite de pixels du dessin/u);
  assert.deepEqual(decoded, ['image/jpeg', 'image/png', 'image/jpeg', 'image/jpeg']);

  const tightScene = visioImageReader(archive, signal, encoded.length * 2 - 1);
  assert.equal(await tightScene('image.jpg', 3, 4, 'image/jpeg'), encoded);
  await assert.rejects(tightScene('image.jpg', 3, 4, 'image/jpeg'), /capacité du tableau/u);
  assert.deepEqual(decoded, ['image/jpeg', 'image/png', 'image/jpeg', 'image/jpeg', 'image/jpeg']);
});
