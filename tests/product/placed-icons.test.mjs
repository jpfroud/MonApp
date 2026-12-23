import assert from 'node:assert/strict';
import test from 'node:test';
import { zlibSync } from 'fflate';
import { drawingOffset } from '../../server/icons/color.mjs';
import { iconRows, iconSize, rowBytes } from '../../server/icons/drawing.mjs';
import { iconPathsAnswer } from '../../server/icons/http.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { iconDrawing } from '../../server/icons/png.mjs';
import { pictogramIdsByMask } from '../../server/pictogram-masks.mjs';
import { drawingFingerprint, firstIcons } from '../../src/icon-library/first-icons.ts';
import { loadPlacedIcons, placedIcon, placedIconMarkup, sharpSource } from '../../src/icon-library/placed-icons.ts';
import { recognizeIcon, sameDrawing } from '../../src/icon-library/recognize-icon.ts';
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
