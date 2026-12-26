import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { bytesOf, chunk, latin } from '../../server/icons/color.mjs';
import { emojiDrawingPattern, emojiDrawings, emojiDrawingsAnswer } from '../../server/emojis/drawings.mjs';
import lines from '../../src/emoji/emoji-data.ts';
import { emojiId } from '../../src/emoji/emoji-id.ts';
import { awaitedEmojis, emojiIdOf, placedEmoji } from '../../src/emoji/placed-emojis.ts';
import { difference } from '../../src/emoji/recognize-emoji.ts';
import { tonedEmoji } from '../../src/emoji/skin-tone.ts';

const answer = (query, compressed = false) => emojiDrawingsAnswer(new URL('http://canevif.test/api/emojis?' + query), compressed);

test('chaque émoji proposé a son dessin, dans chaque teinte, sauf les plus récents', async () => {
  const drawings = await emojiDrawings();
  const missing = lines.flatMap(family => family.split('\n')).filter(line => {
    const [emoji, , , notes] = line.split('|');
    return (notes.endsWith('t') ? [0, 1, 2, 3, 4, 5] : [0]).some(tone => !drawings.has(emojiId(tonedEmoji(emoji, tone))));
  });
  assert.ok(missing.length < 20, missing.join('\n'));
  assert.ok(missing.every(line => Number.parseFloat(line.split('|')[3]) > 17));
});

test('un dessin ne contient que des formes', async () => {
  for (const [id, drawing] of await emojiDrawings()) {
    assert.match(id, /^[a-f\d]+(?:-[a-f\d]+)*$/u);
    assert.match(drawing, emojiDrawingPattern);
  }
  for (const hostile of ['<script/>', '<path onload="a"/>', '<use href="https://a.test/b"/>', '<image href="#a"/>', '<path d="M0 0"/>texte', '<path fill="url(data:a)"/>', '']) {
    assert.doesNotMatch(hostile, emojiDrawingPattern);
  }
});

test('le serveur ne rend que les dessins demandés de sa liste fermée', async () => {
  const drawings = await emojiDrawings();
  const { body, headers } = await answer('ids=1f600,2764,1f600');
  assert.deepEqual(JSON.parse(body), { drawings: { '1f600': drawings.get('1f600'), 2764: drawings.get('2764') } });
  assert.match(headers['Cache-Control'], /immutable/u);
  const partial = await answer('ids=1f600,abcdef', true);
  assert.deepEqual(Object.keys(JSON.parse(gunzipSync(partial.body)).drawings), ['1f600']);
  assert.equal(partial.headers['Cache-Control'], 'no-store');
  assert.equal(partial.headers['Content-Encoding'], 'gzip');
  for (const query of ['', 'ids=', 'ids=../secret', 'ids=1f600&ids=2764', 'ids=1f600&x=1', 'ids=1F600', `ids=${Array(49).fill('1f600')}`]) assert.equal(await answer(query), undefined, query);
});

test('seule une image qui porte un identifiant d’émoji est reconnue', () => {
  const header = chunk('IHDR', Uint8Array.of(0, 0, 0, 144, 0, 0, 0, 144, 8, 6, 0, 0, 0));
  const file = (...blocks) => 'data:image/png;base64,' + btoa('\x89PNG\r\n\x1a\n' + blocks.map(latin).join(''));
  const png = (...blocks) => file(header, ...blocks);
  const pixels = chunk('IDAT', new Uint8Array(200).fill(97));
  for (const id of ['1f600', '2764', '1f468-200d-1f469-200d-1f467-200d-1f466', '1f9d1-1f3fe-200d-1f91d-200d-1f9d1-1f3fe']) {
    assert.equal(emojiIdOf(png(chunk('tEXt', bytesOf('Emoji\0' + id)), pixels)), id);
  }
  assert.equal(emojiIdOf(png(pixels)), undefined);
  assert.equal(emojiIdOf(png(chunk('tEXt', bytesOf('Icon\0rocket')), pixels)), undefined);
  assert.equal(emojiIdOf(png(chunk('tEXt', bytesOf('Emoji\0<svg>')), pixels)), undefined);
  // Refusé par le serveur, un identifiant forgé priverait ses voisins de leur dessin.
  for (const id of ['--', '1234567', '1f600-', '1f600,2764', Array(11).fill('1f600').join('-')]) assert.equal(emojiIdOf(png(chunk('tEXt', bytesOf('Emoji\0' + id)), pixels)), undefined, id);
  const giant = chunk('IHDR', Uint8Array.of(0, 0, 15, 160, 0, 0, 15, 160, 8, 6, 0, 0, 0));
  assert.equal(emojiIdOf(file(giant, chunk('tEXt', bytesOf('Emoji\x001f600')), pixels)), undefined);
  assert.equal(emojiIdOf('data:image/svg+xml,<svg/>'), undefined);
  assert.equal(placedEmoji(png(pixels)), undefined);
});

test('une retouche se voit, un bord un peu différent non', () => {
  const drawing = new Uint8ClampedArray(144 * 144 * 4).fill(200);
  const softer = drawing.map(value => value - 20);
  assert.equal(difference(drawing, softer), 0);
  const retouched = drawing.slice();
  retouched.fill(0, 0, 4 * 144 * 6);
  assert.ok(difference(drawing, retouched) > 0.03);
  // La couleur d’un pixel transparent ne compte pas.
  const hidden = drawing.map((value, index) => index % 4 === 3 ? 0 : value), other = hidden.map((value, index) => index % 4 === 3 ? 0 : 10);
  assert.equal(difference(hidden, other), 0);
});

test('la licence des dessins accompagne l’application', () => {
  const notice = readFileSync(new URL('../../public/licenses/iconify-twemoji-1.2.5.txt', import.meta.url), 'utf8');
  assert.match(notice, /Twitter/u);
  assert.match(notice, /creativecommons\.org\/licenses\/by\/4\.0/u);
});

test('cinq cents variantes d’un émoji partagent un seul dessin, comparées par petits groupes', async t => {
  const { fetch } = globalThis;
  let drawings = 0, open = 0, most = 0;
  globalThis.fetch = async path => new Response((await emojiDrawingsAnswer(new URL(path, 'http://canevif.test'))).body);
  globalThis.Image = class {
    naturalWidth = 144; naturalHeight = 144;
    async decode() {
      if (this.src.startsWith('data:image/svg')) drawings++;
      most = Math.max(most, ++open);
      await new Promise(resolve => { setImmediate(resolve); });
      open--;
    }
  };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(144 * 144 * 4) }) }) }) };
  t.after(() => { globalThis.fetch = fetch; delete globalThis.Image; delete globalThis.document; });
  const header = chunk('IHDR', Uint8Array.of(0, 0, 0, 144, 0, 0, 0, 144, 8, 6, 0, 0, 0));
  const urls = Array.from({ length: 500 }, (_, index) => 'data:image/png;base64,' + btoa('\x89PNG\r\n\x1a\n'
    + [header, chunk('tEXt', bytesOf('Emoji\x001f680')), chunk('IDAT', new Uint8Array(200).fill(index % 256)), chunk('tEXt', bytesOf('n\0' + index))].map(latin).join('')));
  await Promise.all(awaitedEmojis(urls));
  assert.equal(new Set(urls.map(placedEmoji)).size, 1);
  assert.ok(placedEmoji(urls[0]));
  assert.equal(drawings, 1);
  assert.ok(most <= 16, String(most));
});
