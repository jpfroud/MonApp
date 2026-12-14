import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { boardObjectInput } from '../../server/validation.mjs';
import { copyObjects } from '../../src/clipboard.ts';
import { identifyPictogram, pictogramById, pictograms, pictogramUrl, searchPictograms } from '../../src/pictograms.ts';

test('le catalogue trie les motifs et retrouve les synonymes français et anglais', () => {
  assert.ok(pictograms.length >= 50);
  assert.equal(new Set(pictograms.map(icon => icon.id)).size, pictograms.length);
  const labels = pictograms.map(icon => icon.label);
  assert.deepEqual(labels, labels.toSorted((a, b) => a.localeCompare(b, 'fr')));
  assert.deepEqual(searchPictograms('   '), pictograms);
  assert.deepEqual(searchPictograms('  IDEE   light-bulb '), [pictogramById('lightbulb')]);
  assert.equal(searchPictograms('COEUR')[0].label, 'Cœur');
  assert.equal(searchPictograms('etoile')[0].label, 'Étoile');
  assert.ok(searchPictograms('team').some(icon => icon.id === 'users'));
  assert.ok(searchPictograms('risque').some(icon => icon.id === 'triangle-exclamation-point'));
  assert.deepEqual(searchPictograms('introuvable'), []);
  assert.deepEqual(searchPictograms('架空'), []);
});

test('les masques publiés gardent leur identité après régénération', () => {
  const signatures = pictograms.map(icon => icon.id + ' ' + pictogramUrl(icon, '#000000')).sort();
  const digest = createHash('sha256').update(signatures.join('\n')).digest('hex');
  assert.equal(digest, 'd73efcbbf08ac2735cfbc8db8395ab5ebeafe152aeb8ff87f2ac43a035c3acfc');
});

test('chaque couleur modifie uniquement la palette du PNG et son CRC', () => {
  const seen = new Set();
  for (const icon of pictograms) {
    const url = pictogramUrl(icon, '#09eAf0');
    assert.equal(url, pictogramUrl(icon, '#09eaf0'));
    assert.ok(url.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADABAMAAACg8nE0'));
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 37, 41), 'PLTE');
    assert.equal(bytes.subarray(41, 89).toString('hex'), '09eaf0'.repeat(16));
    assert.equal(bytes.readUInt32BE(89), crc32(bytes.subarray(37, 89)));
    assert.deepEqual(bytes.subarray(93), Buffer.from(pictogramUrl(icon, '#000000').split(',')[1], 'base64').subarray(93));
    assert.deepEqual(identifyPictogram(url), { pictogram: icon, color: '#09eaf0' });
    seen.add(url);
  }
  assert.equal(seen.size, pictograms.length);
});

test('une image inconnue, modifiée ou surdimensionnée reste une image ordinaire', () => {
  const star = pictogramById('star');
  for (const color of ['red', '#123', '#12345678', '#xxxxxx', 'url(a)', '#123456\n']) {
    assert.throws(() => pictogramUrl(star, color), RangeError);
  }
  assert.equal(pictogramById('__proto__'), undefined);
  assert.throws(() => pictogramUrl({ ...star, id: '__proto__' }, '#123456'), RangeError);
  const url = pictogramUrl(star, '#123456');
  for (const value of [undefined, null, '', 'https://example.invalid/icon.png', url + 'x', url.slice(0, -1), 'a'.repeat(750001)]) {
    assert.equal(identifyPictogram(value), undefined);
  }
  for (const index of [0, 53, 78, 100, 145, 172, url.length - 6]) {
    const replacement = url[index] === 'A' ? 'B' : 'A';
    assert.equal(identifyPictogram(url.slice(0, index) + replacement + url.slice(index + 1)), undefined);
  }
});

test('le PNG traverse le validateur, la copie et le JSON sans dépendre du texte alternatif', () => {
  const icon = pictogramById('users');
  const source = boardObjectInput({ id: 'membres', type: 'image', imageAlt: icon.label, x: 8, y: 16, w: 64, h: 64,
    url: pictogramUrl(icon, '#ffffff'), fill: '#00000000', strokeWidth: 0 });
  const [copy] = copyObjects([source]);
  assert.notEqual(copy.id, source.id);
  const restored = boardObjectInput(JSON.parse(JSON.stringify({ ...copy, imageAlt: 'Atelier', w: 100, h: 100 })));
  assert.deepEqual(identifyPictogram(restored.url), { pictogram: icon, color: '#ffffff' });
  assert.equal(restored.fill, '#00000000');
  assert.equal(restored.strokeWidth, 0);
});
