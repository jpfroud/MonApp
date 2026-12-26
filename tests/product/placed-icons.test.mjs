import assert from 'node:assert/strict';
import test from 'node:test';
import { zlibSync } from 'fflate';
import { drawingOffset, pictogramPalette, pictogramPrefix } from '../../server/icons/color.mjs';
import { iconRows, iconSize, rowBytes } from '../../server/icons/drawing.mjs';
import { iconPathsAnswer } from '../../server/icons/http.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { iconDrawing } from '../../server/icons/png.mjs';
import { pictogramIdsByMask } from '../../server/pictogram-masks.mjs';
import { drawingFingerprint, firstIcons } from '../../src/icon-library/first-icons.ts';
import { loadPlacedIcons, onPlacedIcons, placedIcon, placedIconMarkup, sharpSource } from '../../src/icon-library/placed-icons.ts';
import { drawPdfIcons, iconSteps } from '../../src/icon-library/pdf-icons.ts';
import { recognizeIcon, sameDrawing } from '../../src/icon-library/recognize-icon.ts';
import { renderBoardPdf } from '../../src/board-pdf.ts';
import { firstIcon, firstIds, libraryIcon } from '../support/icons.mjs';

const drawingOf = url => url.slice(drawingOffset);
const answer = ids => iconPathsAnswer(new URL('http://canevif.test/api/icons?ids=' + ids));
const image = url => ({ type: 'image', url });
/** Remplace le serveur le temps d’un essai et note les identifiants demandés. */
async function withServer(reply, run) {
  const { fetch } = globalThis;
  const asked = [];
  globalThis.fetch = async path => { asked.push(new URL(path, 'http://canevif.test').searchParams.get('ids')); return reply(path); };
  try { await run(asked); } finally { globalThis.fetch = fetch; }
}
const serve = path => { const { body } = iconPathsAnswer(new URL(path, 'http://canevif.test')); return new Response(body); };

test('les 81 premières icônes se reconnaissent à leur empreinte', () => {
  assert.equal(firstIcons.size, pictogramIdsByMask.size);
  for (const [mask, id] of pictogramIdsByMask) {
    assert.equal(firstIcons.get(drawingFingerprint(mask)), id);
    assert.ok(iconPaths.has(id), id);
  }
});

test('chaque icône de la bibliothèque se reconnaît, et seulement avec son propre tracé', () => {
  for (const [id, path] of [...iconPaths].filter((_, index) => index % 20 === 0)) {
    const data = drawingOf(libraryIcon(id, '#243e52'));
    assert.equal(recognizeIcon(data), id);
    assert.ok(sameDrawing(data, id, path), id);
  }
  assert.equal(sameDrawing(drawingOf(libraryIcon('rocket', '#243e52')), 'rocket', iconPaths.get('star')), false);
});

test('une icône retouchée, piégée ou mal formée garde son image', () => {
  const path = iconPaths.get('rocket');
  const refuses = pixels => assert.equal(sameDrawing(iconDrawing('rocket', pixels), 'rocket', path), false);
  const rows = iconRows(path);
  const retouched = rows.slice();
  retouched[90 * rowBytes + 40] ^= 0x10;
  refuses(zlibSync(retouched));
  refuses(zlibSync(new Uint8Array(iconSize * rowBytes * 200)));
  refuses(zlibSync(rows.subarray(0, -1)));
  refuses(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8));
  const data = drawingOf(libraryIcon('rocket', '#243e52'));
  assert.equal(sameDrawing(data.slice(0, -4) + 'AAAA', 'rocket', path), false);
});

test('le serveur ne donne que les tracés demandés de sa liste fermée', () => {
  const { body, cache } = answer('rocket,star,rocket');
  assert.deepEqual(JSON.parse(body), { paths: { rocket: iconPaths.get('rocket'), star: iconPaths.get('star') } });
  assert.match(cache, /immutable/u);
  const partial = answer('rocket,constructor,icone-de-demain');
  assert.deepEqual(Object.keys(JSON.parse(partial.body).paths), ['rocket']);
  assert.equal(partial.cache, 'no-store');
  for (const ids of ['', 'rocket,', '../secret', 'Rocket', 'a'.repeat(61), Array(65).fill('a').join(','), 'rocket&ids=star', 'rocket&x=1']) {
    assert.equal(answer(ids), undefined, ids);
  }
});

test('les icônes posées demandent ensemble leurs seuls tracés, une fois', async () => {
  await withServer(serve, async asked => {
    const urls = [libraryIcon('anchor', '#243e52'), libraryIcon('anchor', '#ff0000'), firstIcon(firstIds[0], '#243e52')];
    assert.equal(placedIcon(urls[0]), undefined);
    assert.equal(sharpSource(urls[0]), urls[0]);
    await loadPlacedIcons([...urls.map(image), { type: 'text' }, image('data:image/png;base64,AAAA')]);
    assert.deepEqual(asked, [['anchor', firstIds[0]].sort().join(',')]);
    assert.equal(placedIcon(urls[1]).color, '#ff0000');
    assert.match(placedIconMarkup(placedIcon(urls[0])), /^<path d="[^"<>&]+" fill="none" stroke="#243e52"/u);
    assert.match(sharpSource(urls[2]), /^data:image\/svg\+xml,/u);
  });
});

test('seul un tracé de la liste, montré par l’image, est dessiné', async () => {
  const rows = iconRows(iconPaths.get('sailboat'));
  rows[1_000] ^= 1;
  const url = libraryIcon('sailboat', '#243e52');
  const forged = url.slice(0, drawingOffset) + iconDrawing('sailboat', zlibSync(rows));
  const others = ['data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', 'https://exemple.test/a.svg', forged,
    url.slice(0, drawingOffset) + iconDrawing('icone-inconnue', zlibSync(rows))];
  await withServer(serve, async () => {
    await loadPlacedIcons(others.map(image));
    for (const other of others) assert.equal(placedIcon(other), undefined);
  });
  const hostile = libraryIcon('tent', '#243e52');
  await withServer(() => Response.json({ paths: { tent: 'M0 0"/><script>' } }), async () => {
    await loadPlacedIcons([image(hostile)]);
    assert.equal(placedIcon(hostile), undefined);
  });
});

test('sans réponse, l’image reste, puis un export redemande le tracé', async () => {
  const url = libraryIcon('mountain', '#243e52');
  await withServer(() => { throw new TypeError('hors ligne'); }, async asked => {
    await loadPlacedIcons([image(url)]);
    assert.equal(placedIcon(url), undefined);
    await new Promise(resolve => { setTimeout(resolve, 5); });
    assert.equal(asked.length, 1, 'le canevas ne redemande pas à chaque dessin');
  });
  await withServer(serve, async () => {
    await loadPlacedIcons([image(url)]);
    assert.ok(placedIcon(url));
  });
});

test('le PDF suit chaque tracé de la bibliothèque, au pixel près', () => {
  for (const [id, path] of iconPaths) {
    const absolute = iconSteps(path).map(([kind, ...values]) => kind + values.map(value => value.toFixed(2)).join(' ')).join('');
    assert.deepEqual(iconRows(absolute), iconRows(path), id);
  }
  for (const wrong of ['M0', 'A1 2 3', 'zz', 'zM0 0z1']) assert.throws(() => iconSteps(wrong), /illisible/u, wrong);
});

test('une icône se trace sur la page du PDF, tournée autour de son centre et à la bonne échelle', () => {
  const calls = [];
  const pdf = new Proxy({}, { get: (_, name) => (...values) => { calls.push([name, ...values.map(value => typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value)]); } });
  drawPdfIcons(pdf, [{ id: 'a', d: 'M12 0h12', color: '#243e52', x: 100, y: 200, side: 48, angle: 90 }], { x: 40, y: 80 }, .5);
  assert.deepEqual(calls, [['setLineWidth', 2], ['setLineCap', 'round'], ['setLineJoin', 'round'], ['setDrawColor', '#243e52'],
    ['moveTo', 54, 72], ['lineTo', 54, 84], ['stroke']]);
});

test('le PDF exporté trace l’icône devant l’image de la page', async () => {
  const jpeg = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 5, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9])], { type: 'image/jpeg' });
  const pdf = await renderBoardPdf([], { x: 0, y: 0, w: 480, h: 300 }, async () => ({ image: jpeg, width: 8, height: 5,
    icons: [{ id: 'a', d: 'M0 0L24 24', color: '#243e52', x: 0, y: 0, side: 240, angle: 0 }] }));
  const text = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(text, /\bDo\b[^]*\bS\b/u, 'le tracé passe devant l’image de la page');
  assert.equal(text.match(/^S$/gmu)?.length, 1);
});

test('une image illisible ne prive pas les autres icônes de leur tracé', async () => {
  const sound = libraryIcon('umbrella', '#243e52');
  await withServer(serve, async () => {
    await loadPlacedIcons([image(sound.slice(0, -4) + '=A=A'), image(sound)]);
    assert.ok(placedIcon(sound));
  });
});

test('plus d’icônes différentes que la réserve : le tableau cesse de se redessiner', async () => {
  const data = libraryIcon('trophy', '#000000').slice(drawingOffset);
  const urls = Array.from({ length: 5_200 }, (_, index) => pictogramPrefix + pictogramPalette('#' + index.toString(16).padStart(6, '0')) + data);
  await withServer(serve, async () => {
    let drawings = 0;
    const stop = onPlacedIcons(() => { drawings += 1; for (const url of urls) placedIcon(url); });
    for (const url of urls) placedIcon(url);
    await new Promise(resolve => { setTimeout(resolve, 400); });
    const settled = drawings;
    await new Promise(resolve => { setTimeout(resolve, 300); });
    stop();
    assert.equal(drawings, settled);
    assert.ok(settled <= 3, String(settled));
  });
});
