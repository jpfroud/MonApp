import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPptxPictures } from '../../src/pptx-media.ts';

const url = size => `data:image/png;base64,${Buffer.alloc(size, size).toString('base64')}`;

test('les images d’un PowerPoint se lisent l’une après l’autre, s’arrêtent à la limite et à l’annulation', async t => {
  let open = 0, most = 0, read = 0;
  globalThis.createImageBitmap = async () => {
    open += 1; read += 1; most = Math.max(most, open);
    await new Promise(resolve => { setTimeout(resolve, 5); });
    return { width: 4, height: 3, close: () => { open -= 1; } };
  };
  t.after(() => { delete globalThis.createImageBitmap; });
  const objects = [...Array.from({ length: 6 }, (_, index) => ({ id: `i${index}`, url: url(10 + index % 3) })), { id: 'sans' }, { id: 'illisible', url: 'data:image/png;base64,?' }];
  const found = await readPptxPictures(objects, { limit: 100 });
  assert.deepEqual([[...found.keys()], most, read, open], [['i0', 'i1', 'i2', 'i3', 'i4', 'i5'], 1, 3, 0]);
  assert.equal(found.get('i0'), found.get('i3'));
  read = 0;
  await assert.rejects(readPptxPictures(objects, { limit: 20 }), /dépassent/u);
  assert.equal(read, 2);
  const stopped = new AbortController();
  read = 0;
  const reading = readPptxPictures(objects, { limit: 100, signal: stopped.signal });
  stopped.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(read, 1);
});
