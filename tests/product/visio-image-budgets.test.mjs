import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { visioPngFixture } from '../browser/fixtures/visio.mjs';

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
