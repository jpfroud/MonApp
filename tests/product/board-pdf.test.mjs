import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderBoardPdf } from '../../src/board-pdf.ts';
import { orderedPresentationFrames } from '../../src/presentation-sequence.ts';

// Solid JPEG fixtures. The marker tables are shared between the two sizes.
const jpegStart = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAA';
const jpegTables = 'DASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD';
const landscape = {
  width: 8,
  height: 5,
  image: new Blob([Buffer.from(jpegStart + 'FAAg' + jpegTables + 'xqiiivuz+VD//2Q==', 'base64')], { type: 'image/jpeg' }),
};
const portrait = {
  width: 5,
  height: 8,
  image: new Blob([Buffer.from(jpegStart + 'IAAU' + jpegTables + 'Eooor9dPyQ//Z', 'base64')], { type: 'image/jpeg' }),
};

async function pageSizes(pdf) {
  assert.equal(pdf.type, 'application/pdf');
  const contents = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(contents, /^%PDF-/);
  assert.match(contents, /%%EOF\s*$/);
  return [...contents.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)]
    .map(([, width, height]) => [Number(width), Number(height)]);
}

test('PDF renders one exact crop per frame, in presentation order', async () => {
  const frames = [
    { type: 'frame', id: 'first', x: 120, y: -20, w: 320, h: 200 },
    { type: 'frame', id: 'second', x: -250, y: 85, w: 200, h: 320 },
  ];
  const objects = [...frames, { type: 'text', id: 'outside', x: 2000, y: 0, w: 100, h: 40, linkUrl: 'https://exemple.invalid/lien' }];
  const areas = [];
  const pdf = await renderBoardPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return area.w > area.h ? landscape : portrait;
  });
  assert.deepEqual(areas, frames.map(({ x, y, w, h }) => ({ x, y, w, h })));
  assert.deepEqual(await pageSizes(pdf), [[6, 3.75], [3.75, 6]]);
  assert.doesNotMatch(Buffer.from(await pdf.arrayBuffer()).toString('latin1'), /\/Annots\b|exemple\.invalid/);
});

test('PDF uses the full content bounds once when there are no frames, including an empty board', async () => {
  for (const objects of [[], [{ type: 'text', id: 'text', x: 17, y: -80, w: 135, h: 38 }]]) {
    let pages = 0;
    const pdf = await renderBoardPdf(objects, async (source, area) => {
      assert.equal(source, objects);
      assert.equal(area, undefined);
      pages++;
      return landscape;
    });
    assert.equal(pages, 1);
    assert.deepEqual(await pageSizes(pdf), [[6, 3.75]]);
  }
});

test('PDF uses explicit sequence membership and current geometry, rejecting an all-omitted deck', async () => {
  const first = { type: 'frame', id: 'first', x: 120, y: -20, w: 320, h: 200 };
  const second = { type: 'frame', id: 'second', x: -250, y: 85, w: 200, h: 320 };
  const omitted = { ...first, id: 'omitted', x: 530 };
  const moved = { ...second, x: -290, y: 10, w: 150, h: 300 };
  const objects = [first, moved, omitted];
  const sequence = { frames: [{ id: second.id, omitted: false }, { id: omitted.id, omitted: true }, { id: first.id, omitted: false }] };
  const ordered = orderedPresentationFrames([first, second, omitted], sequence);
  const areas = [];
  const pdf = await renderBoardPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return area.w > area.h ? landscape : portrait;
  }, [{ id: 'deleted' }, ...ordered, ordered[0]]);
  assert.deepEqual(areas, [{ x: -290, y: 10, w: 150, h: 300 }, { x: 120, y: -20, w: 320, h: 200 }]);
  assert.deepEqual(await pageSizes(pdf), [[3.75, 6], [6, 3.75]]);

  await assert.rejects(renderBoardPdf(objects, () => assert.fail('An all-omitted deck rendered a page'), []), /Aucune zone incluse/);
  const overview = await renderBoardPdf([], async (_source, area) => {
    assert.equal(area, undefined);
    return landscape;
  }, []);
  assert.deepEqual(await pageSizes(overview), [[6, 3.75]]);
});

test('nested frames are included inside the root crop without taking their own PDF pages', async () => {
  const root = { type: 'frame', id: 'root', x: 20, y: 10, w: 320, h: 200 };
  const child = { type: 'frame', id: 'child', x: 55, y: 45, w: 110, h: 65, frameParentId: root.id };
  const objects = [root, child];
  const sequence = { frames: [{ id: child.id, omitted: false }, { id: root.id, omitted: false }] };
  assert.deepEqual(orderedPresentationFrames(objects, sequence), [root]);
  const areas = [];
  const pdf = await renderBoardPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return landscape;
  }, sequence.frames);
  assert.deepEqual(areas, [{ x: 20, y: 10, w: 320, h: 200 }]);
  assert.deepEqual(await pageSizes(pdf), [[6, 3.75]]);
});

test('PDF stops before encoding an excessive page count or image budget', async () => {
  const frames = Array.from({ length: 31 }, (_, i) => ({ type: 'frame', id: `${i}`, x: 0, y: 0, w: 30, h: 50 }));
  await assert.rejects(renderBoardPdf(frames, async () => assert.fail('PDF rendered too many pages')), /30 zones/);

  const largeJpeg = new Blob([new Uint8Array(25 * 1024 ** 2)], { type: 'image/jpeg' });
  await assert.rejects(renderBoardPdf(frames.slice(0, 2), async () => {
    // The first JPEG still needs to decode. Trailing bytes model its size after valid image data.
    return { ...landscape, image: new Blob([landscape.image, largeJpeg], { type: 'image/jpeg' }) };
  }), /48 Mio/);
});
