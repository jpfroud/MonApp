import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderBoardPdf, renderFramesPdf, renderSelectedFramesPdf } from '../../src/board-pdf.ts';
import { objectsOutsidePages, outsidePagesText } from '../../src/export-coverage.ts';
import { pageTiles } from '../../src/pdf-page-tiles.ts';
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

const contents = async pdf => Buffer.from(await pdf.arrayBuffer()).toString('latin1');
const imageCount = async pdf => (await contents(pdf)).match(/\/Subtype \/Image\b/g)?.length ?? 0;
const sameArea = (actual, expected) => {
  for (const side of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(actual[side] - expected[side]) < 1e-6, `${side}: ${actual[side]} au lieu de ${expected[side]}`);
};

test('the board PDF keeps everything on one page, inside or outside its areas', async () => {
  const objects = [
    { type: 'frame', id: 'first', x: 120, y: -20, w: 320, h: 200 },
    { type: 'frame', id: 'second', x: -250, y: 85, w: 200, h: 320 },
    { type: 'text', id: 'outside', x: 520, y: 0, w: 100, h: 40, linkUrl: 'https://exemple.invalid/lien' },
  ];
  const board = { x: -282, y: -87, w: 934, h: 524 };
  const areas = [];
  const pdf = await renderBoardPdf(objects, board, async (source, area, reference) => {
    assert.equal(source, objects);
    assert.equal(reference, objects);
    areas.push(area);
    return landscape;
  });
  assert.deepEqual(areas, [board]);
  assert.deepEqual(await pageSizes(pdf), [[6, 3.75]]);
  assert.doesNotMatch(await contents(pdf), /\/Annots\b|exemple\.invalid/);
});

test('a large board is cut into images that cover all of it and stay sharp', async () => {
  // Cent vingt post-it sur 8 860 unités : une seule image de 2 048 pixels n’en laissait que 37 par note.
  const board = { x: -430, y: 75, w: 8860, h: 4692 };
  const { width, height, tiles } = pageTiles(board, 14_000 ** 2);
  assert.deepEqual([width, height], [17720, 9384]);
  assert.ok(width / board.w >= 2);
  for (const tile of tiles) assert.ok(tile.width <= 2048 && tile.height <= 2048);

  // Chaque bord intérieur est recouvert par l’image voisine, et les bords extérieurs sont ceux du tableau.
  const columns = tiles.filter(tile => tile.y === 0).sort((a, b) => a.x - b.x);
  const rows = tiles.filter(tile => tile.x === 0).sort((a, b) => a.y - b.y);
  assert.equal(tiles.length, columns.length * rows.length);
  for (let index = 1; index < columns.length; index++) assert.ok(columns[index].x < columns[index - 1].x + columns[index - 1].width);
  for (let index = 1; index < rows.length; index++) assert.ok(rows[index].y < rows[index - 1].y + rows[index - 1].height);
  assert.equal(columns.at(-1).x + columns.at(-1).width, width);
  assert.equal(rows.at(-1).y + rows.at(-1).height, height);
  sameArea(tiles[0].area, { x: board.x, y: board.y, w: tiles[0].width / 2, h: tiles[0].height / 2 });
  const last = tiles.at(-1).area;
  sameArea({ x: last.x + last.w, y: last.y + last.h, w: 0, h: 0 }, { x: board.x + board.w, y: board.y + board.h, w: 0, h: 0 });

  const seen = [];
  const pdf = await renderBoardPdf([], board, async (_objects, area) => { seen.push(area); return landscape; });
  assert.deepEqual(seen, tiles.map(tile => tile.area));
  assert.deepEqual(await pageSizes(pdf), [[13290, 7038]]);
  assert.equal(await imageCount(pdf), tiles.length);
});

test('pages stay within the resolution of Mural and the size every PDF reader opens', async () => {
  const vast = pageTiles({ x: 0, y: 0, w: 60_000, h: 40_000 }, 14_000 ** 2);
  assert.ok(vast.width * vast.height <= 14_001 ** 2);
  assert.ok(Math.abs(vast.width / vast.height - 1.5) < 0.001);
  assert.deepEqual(pageTiles({ x: 3, y: 4, w: 300, h: 200 }, 14_000 ** 2),
    { width: 600, height: 400, tiles: [{ area: { x: 3, y: 4, w: 300, h: 200 }, x: 0, y: 0, width: 600, height: 400 }] });
  assert.throws(() => pageTiles({ x: 0, y: 0, w: 0, h: 10 }, 100), /positives/);
  assert.throws(() => pageTiles({ x: 0, y: Number.NaN, w: 5, h: 10 }, 100), /positives/);

  const ribbon = await renderBoardPdf([], { x: 0, y: 0, w: 30_000, h: 600 }, async () => landscape);
  assert.deepEqual(await pageSizes(ribbon), [[14400, 288]]);
});

test('the per-area PDF renders one exact crop per area, in presentation order', async () => {
  const frames = [
    { type: 'frame', id: 'first', x: 120, y: -20, w: 320, h: 200 },
    { type: 'frame', id: 'second', x: -250, y: 85, w: 200, h: 320 },
  ];
  const objects = [...frames, { type: 'text', id: 'outside', x: 2000, y: 0, w: 100, h: 40, linkUrl: 'https://exemple.invalid/lien' }];
  const areas = [];
  const pdf = await renderFramesPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return area.w > area.h ? landscape : portrait;
  });
  assert.deepEqual(areas, frames.map(({ x, y, w, h }) => ({ x, y, w, h })));
  assert.deepEqual(await pageSizes(pdf), [[6, 3.75], [3.75, 6]]);
  assert.doesNotMatch(await contents(pdf), /\/Annots\b|exemple\.invalid/);
});

test('the per-area PDF uses explicit sequence membership and current geometry, rejecting an all-omitted deck', async () => {
  const first = { type: 'frame', id: 'first', x: 120, y: -20, w: 320, h: 200 };
  const second = { type: 'frame', id: 'second', x: -250, y: 85, w: 200, h: 320 };
  const omitted = { ...first, id: 'omitted', x: 530 };
  const moved = { ...second, x: -290, y: 10, w: 150, h: 300 };
  const objects = [first, moved, omitted];
  const sequence = { frames: [{ id: second.id, omitted: false }, { id: omitted.id, omitted: true }, { id: first.id, omitted: false }] };
  const ordered = orderedPresentationFrames([first, second, omitted], sequence);
  const areas = [];
  const pdf = await renderFramesPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return area.w > area.h ? landscape : portrait;
  }, [{ id: 'deleted' }, ...ordered, ordered[0]]);
  assert.deepEqual(areas, [{ x: -290, y: 10, w: 150, h: 300 }, { x: 120, y: -20, w: 320, h: 200 }]);
  assert.deepEqual(await pageSizes(pdf), [[3.75, 6], [6, 3.75]]);

  await assert.rejects(renderFramesPdf(objects, () => assert.fail('An all-omitted deck rendered a page'), []), /Aucune zone incluse/);
  await assert.rejects(renderFramesPdf([], () => assert.fail('A board without areas rendered a page'), []), /pas de zone/);
});

test('nested frames are included inside the root crop without taking their own PDF pages', async () => {
  const root = { type: 'frame', id: 'root', x: 20, y: 10, w: 320, h: 200 };
  const child = { type: 'frame', id: 'child', x: 55, y: 45, w: 110, h: 65, frameParentId: root.id };
  const objects = [root, child];
  const sequence = { frames: [{ id: child.id, omitted: false }, { id: root.id, omitted: false }] };
  assert.deepEqual(orderedPresentationFrames(objects, sequence), [root]);
  const areas = [];
  const pdf = await renderFramesPdf(objects, async (source, area) => {
    assert.equal(source, objects);
    areas.push(area);
    return landscape;
  }, sequence.frames);
  assert.deepEqual(areas, [{ x: 20, y: 10, w: 320, h: 200 }]);
  assert.deepEqual(await pageSizes(pdf), [[6, 3.75]]);
});

test('PDF stops before encoding an excessive page count', async () => {
  const frames = Array.from({ length: 31 }, (_, i) => ({ type: 'frame', id: `${i}`, x: 0, y: 0, w: 30, h: 50 }));
  await assert.rejects(renderFramesPdf(frames, async () => assert.fail('PDF rendered too many pages')), /30 zones/);
  await assert.rejects(renderSelectedFramesPdf(frames, frames, async () => assert.fail('PDF rendered too many pages')), /30 zones/);
});

test('images over the budget make the PDF less fine, and fail only when no resolution fits', async () => {
  // The first JPEG still needs to decode. Trailing bytes model its size after valid image data.
  const heavy = mebibytes => ({ ...landscape, image: new Blob([landscape.image, new Uint8Array(mebibytes * 1024 ** 2)], { type: 'image/jpeg' }) });
  const board = { x: 0, y: 0, w: 8000, h: 6000 };
  const passes = [];
  const pdf = await renderBoardPdf([], board, async (_objects, area) => {
    if (area.x === 0 && area.y === 0) passes.push(area.w);
    return heavy(3);
  });
  assert.ok(passes.length > 1 && passes.every((width, index) => !index || width > passes[index - 1]), `largeurs ${passes}`);
  assert.ok(pdf.size < 49 * 1024 ** 2);
  assert.ok(await imageCount(pdf) <= 16);

  const frames = [1, 2].map(id => ({ type: 'frame', id: `${id}`, x: 0, y: 0, w: 30, h: 50 }));
  await assert.rejects(renderFramesPdf(frames, async () => heavy(25)), /48 Mio/);
});

test('two pages whose image files start alike keep their own content', async () => {
  const page = mark => ({ ...landscape, image: new Blob([landscape.image, new Uint8Array(4000), mark], { type: 'image/jpeg' }) });
  const frames = ['A', 'B'].map(id => ({ type: 'frame', id, x: 0, y: 0, w: 320, h: 200 }));
  let index = 0;
  const pdf = await renderFramesPdf(frames, async () => page(['bas de la page un', 'bas de la page 2.'][index++]));
  assert.equal(await imageCount(pdf), 2);
  const text = await contents(pdf);
  assert.ok(text.includes('bas de la page un') && text.includes('bas de la page 2.'));
});

test('the per-area export counts what its pages leave out', () => {
  const area = { type: 'frame', id: 'area', x: 0, y: 0, w: 600, h: 400 };
  const omitted = { type: 'frame', id: 'omitted', x: 1000, y: 0, w: 600, h: 400 };
  const note = (id, x, y, extra) => ({ type: 'sticky', id, x, y, w: 160, h: 160, ...extra });
  const inside = note('inside', 40, 40, { frameParentId: area.id });
  const across = note('across', 520, 40);
  const beside = note('beside', 700, 40);
  const hidden = note('hidden', 800, 900, { opacity: 0 });
  const skipped = note('skipped', 1040, 40, { frameParentId: omitted.id });
  const link = { type: 'connector', id: 'link', x: 200, y: 120, w: 500, h: 0, fromId: inside.id, toId: beside.id };
  const objects = [area, omitted, inside, across, beside, hidden, skipped, link];
  const ids = pages => objectsOutsidePages(objects, pages).map(object => object.id);
  assert.deepEqual(ids([area]), ['omitted', 'across', 'beside', 'skipped', 'link']);
  assert.deepEqual(ids([area, omitted]), ['across', 'beside', 'link']);
  assert.deepEqual(ids([{ x: -10, y: -10, w: 2000, h: 1000 }]), []);
  assert.equal(outsidePagesText(1), 'un objet reste en dehors du fichier.');
  assert.equal(outsidePagesText(3), '3 objets restent en dehors du fichier.');
});
