import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { visioJpegFixture, visioPngFixture, visioProgressiveColorScansFixture, visioProgressiveGrayFixture } from '../browser/fixtures/visio.mjs';
import { inspectVisioJpeg } from '../../src/visio-jpeg.ts';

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

  const large = visioJpegFixture({ progressive: true, width: 4_000, height: 5_000 });
  const parts = new Map([
    ['image.jpg', visioJpegFixture({ orientation: 6 })],
    ['progressive.jpg', visioJpegFixture({ progressive: true })],
    ['late-scan.jpg', visioJpegFixture({ progressive: true, invalidProgressiveScan: true })],
    ['truncated.jpg', visioJpegFixture({ truncated: true })],
    ['bad-exif.jpg', visioJpegFixture({ orientation: 9 })],
    ['bad-quantizer.jpg', visioJpegFixture({ orientation: 6, invalidQuantizer: true })],
    ['side.jpg', visioJpegFixture({ width: 8_001, height: 1 })],
    ['pixels.jpg', visioJpegFixture({ width: 4_001, height: 5_000 })],
    ['progressive-pixels.jpg', visioJpegFixture({ progressive: true, width: 4_001, height: 5_000 })],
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

  assert.equal(await jpeg('progressive.jpg', 3, 4), undefined);
  await assert.rejects(jpeg('truncated.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('bad-exif.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('bad-quantizer.jpg', 4, 3), /image JPEG.*invalide/u);
  await assert.rejects(jpeg('side.jpg', 8_001, 1), /limite de dimensions/u);
  await assert.rejects(jpeg('pixels.jpg', 4_001, 5_000), /limite de dimensions/u);
  await assert.rejects(jpeg('progressive-pixels.jpg', 4_001, 5_000), /limite de dimensions/u);
  await assert.rejects(jpeg('late-scan.jpg', 3, 4), /image JPEG.*invalide/u);
  assert.deepEqual(decoded, []);
  assert.equal(await jpeg('progressive.jpg', 4, 3), encoded);
  assert.equal(await jpeg('progressive.jpg', 4, 3), encoded);
  assert.equal(reads.filter(path => path === 'progressive.jpg').length, 2);
  assert.equal(await jpeg('image.jpg', 4, 3), undefined);
  assert.equal(await jpeg('image.jpg', 3, 4), encoded);
  assert.equal(await jpeg('image.jpg', 3, 4), encoded);
  assert.equal(reads.filter(path => path === 'image.jpg').length, 2);
  assert.deepEqual(decoded, ['image/jpeg', 'image/jpeg']);

  // Only header dimensions enter the budget. The visual decode here is a local stub.
  const budget = visioImageReader(archive, signal, 14 * 1024 ** 2);
  assert.equal(await budget('large.png', 4, 5), encoded);
  assert.equal(await budget('large-a.jpg', 4, 5, 'image/jpeg'), encoded);
  assert.equal(await budget('large-b.jpg', 4, 5, 'image/jpeg'), encoded);
  await assert.rejects(budget('large-c.jpg', 4, 5, 'image/jpeg'), /limite de pixels du dessin/u);
  assert.deepEqual(decoded, ['image/jpeg', 'image/jpeg', 'image/png', 'image/jpeg', 'image/jpeg']);

  const tightScene = visioImageReader(archive, signal, encoded.length * 2 - 1);
  assert.equal(await tightScene('image.jpg', 3, 4, 'image/jpeg'), encoded);
  await assert.rejects(tightScene('image.jpg', 3, 4, 'image/jpeg'), /capacité du tableau/u);
  assert.deepEqual(decoded, ['image/jpeg', 'image/jpeg', 'image/png', 'image/jpeg', 'image/jpeg', 'image/jpeg']);
});

test('Visio admits a complete progressive JPEG and checks late scans separately from truncation', () => {
  const limit = 12 * 1024 ** 2;
  const dimensions = (width, height) => assert.deepEqual([width, height], [24, 18]);
  const read = bytes => inspectVisioJpeg(bytes, limit, dimensions);
  const color = visioJpegFixture({ progressive: true, orientation: 6 });
  const scans = [...color].filter((value, index) => value === 0xda && color[index - 1] === 0xff);
  assert.equal(scans.length, 10);
  assert.deepEqual(read(color), { width: 24, height: 18, orientation: 6 });
  assert.deepEqual(read(visioProgressiveGrayFixture()), { width: 24, height: 18, orientation: 1 });

  const invalidScan = visioJpegFixture({ progressive: true, invalidProgressiveScan: true });
  assert.deepEqual([...invalidScan.subarray(-2)], [0xff, 0xd9]);
  assert.throws(() => read(invalidScan), /image JPEG.*invalide/u);
  assert.throws(() => read(visioJpegFixture({ progressive: true, truncated: true })), /image JPEG.*invalide/u);
  assert.throws(() => read(visioJpegFixture({ progressive: true, orientation: 9 })), /image JPEG.*invalide/u);

  // The precision field is enough to classify this fixture into an unadmitted profile.
  const precision12 = Buffer.from(color);
  precision12[precision12.indexOf(Buffer.from([0xff, 0xc2])) + 4] = 12;
  assert.equal(read(precision12), undefined);
});


test('Visio admits a partial first color scan and permits identical DQT and component-local slot reuse', () => {
  const bytes = visioProgressiveColorScansFixture();
  const firstScan = bytes.indexOf(Buffer.from([0xff, 0xda]));
  assert.equal(bytes[firstScan + 4], 1);
  const size = inspectVisioJpeg(bytes, 12 * 1024 ** 2, (width, height) => assert.deepEqual([width, height], [24, 18]));
  assert.deepEqual(size, { width: 24, height: 18, orientation: 1 });
});

for (const [label, firstComponentQuantizers] of [['changed', [2]], ['changed and restored', [2, 1]]]) {
  test(`Visio refuses a progressive component whose quantization table is ${label} between scans`, () => {
    const bytes = visioProgressiveColorScansFixture({ firstComponentQuantizers });
    assert.throws(() => inspectVisioJpeg(bytes, 12 * 1024 ** 2, () => {}), /image JPEG.*invalide/u);
  });
}

test('Visio serializes native conversions across readers and drops a cancelled queued draw', { timeout: 2000 }, async context => {
  const encoded = 'data:image/png;base64,AA==';
  const image = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const attempts = [];
  const decodes = [];
  const controllers = [new AbortController(), new AbortController(), new AbortController()];
  const bytes = visioJpegFixture({ progressive: true });
  let active = 0;
  let peak = 0;

  globalThis.Image = class {
    naturalWidth = 24;
    naturalHeight = 18;

    async decode() {
      const completion = Promise.withResolvers();
      decodes.push(completion);
      peak = Math.max(peak, ++active);
      try { await completion.promise; }
      finally { active--; }
    }
  };
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => encoded }),
  };
  context.after(async () => {
    for (const controller of controllers) controller.abort();
    for (const decode of decodes) decode.resolve();
    await Promise.allSettled(attempts);
    if (image) Object.defineProperty(globalThis, 'Image', image);
    else delete globalThis.Image;
    if (document) Object.defineProperty(globalThis, 'document', document);
    else delete globalThis.document;
  });

  function read(controller) {
    const reader = visioImageReader({ read: () => bytes }, controller.signal, 14 * 1024 ** 2);
    const attempt = reader('one.jpg', 4, 3, 'image/jpeg');
    attempts.push(attempt);
    return attempt;
  }

  // Le fichier se lit avant de se décoder : attendre ce départ, puis laisser à un autre le temps de partir à tort.
  const started = async count => {
    while (decodes.length < count) await new Promise(setImmediate);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(decodes.length, count);
  };
  const first = read(controllers[0]);
  await started(1);
  controllers[0].abort();
  const superseded = read(controllers[1]);
  const latest = read(controllers[2]);
  await started(1); // Only the first native conversion has acquired the slot.

  controllers[1].abort();
  await assert.rejects(superseded, { name: 'AbortError' });
  assert.equal(active, 1, 'cancelling readers leaves the original native conversion in progress');

  decodes[0].reject(new Error('Native decode failed after cancellation'));
  await assert.rejects(first, { name: 'AbortError' });
  await started(2); // The latest reader acquires the slot after the failed conversion finishes.
  decodes[1].resolve();
  assert.equal(await latest, encoded);
  assert.equal(peak, 1);
});
