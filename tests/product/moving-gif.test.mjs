import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animatedGif, movingGif, stillImage } from '../../src/images/gif.ts';
import { plainGif } from '../support/gif.mjs';

const urlOf = bytes => 'data:image/gif;base64,' + bytes.toString('base64');
const bytesOf = url => Buffer.from(url.split(',')[1], 'base64');
const two = plainGif(20, 10, [[255, 0, 0], [0, 0, 255]], { comment: 'Photo de Camille' });

test('an animated GIF keeps its frames and its loop, never the words hidden in the file', async () => {
  const { url } = await animatedGif(new Blob([two]), 1400, 750_000);
  assert.deepEqual(bytesOf(url), plainGif(20, 10, [[255, 0, 0], [0, 0, 255]]));
  assert.equal(movingGif(url), true);
});

test('a GIF too heavy or too large only says that it moves; a still one or a cut one does not move', async () => {
  assert.deepEqual(await animatedGif(new Blob([two]), 1400, 100), {});
  assert.deepEqual(await animatedGif(new Blob([two]), 19, 750_000), {});
  assert.equal(await animatedGif(new Blob([plainGif(4, 4, [[1, 2, 3]])]), 1400, 750_000), undefined);
  assert.equal(await animatedGif(new Blob([two.subarray(0, -40)]), 1400, 750_000), undefined);
  assert.equal(await animatedGif(new Blob(['GIF89a']), 1400, 750_000), undefined);
});

test('the still picture is the first frame alone; another format is left as it is', () => {
  const still = stillImage(urlOf(two));
  assert.equal(movingGif(still), false);
  assert.equal(bytesOf(still).length, plainGif(20, 10, [[255, 0, 0]]).length);
  assert.equal(stillImage('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(stillImage('data:image/gif;base64,AAAA'), 'data:image/gif;base64,AAAA');
});
