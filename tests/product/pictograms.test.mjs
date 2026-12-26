import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { namesItsIcon, pictogramColor, recolorPictogram } from '../../server/icons/color.mjs';
import { isPictogram, recolorsPictogram } from '../../server/pictogram-png.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { copyObjects } from '../../src/clipboard.ts';
import { firstIcon, firstIds, libraryIcon } from '../support/icons.mjs';

test('les 81 premières icônes gardent leurs octets : des tableaux en contiennent', () => {
  assert.equal(firstIds.length, 81);
  const signatures = firstIds.map(id => id + ' ' + firstIcon(id, '#000000')).sort();
  const digest = createHash('sha256').update(signatures.join('\n')).digest('hex');
  assert.equal(digest, 'd73efcbbf08ac2735cfbc8db8395ab5ebeafe152aeb8ff87f2ac43a035c3acfc');
});

test('chaque couleur modifie uniquement la palette du PNG et son CRC', () => {
  const seen = new Set();
  for (const id of firstIds) {
    const url = firstIcon(id, '#09eAf0');
    assert.equal(url, firstIcon(id, '#09eaf0'));
    assert.ok(url.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADABAMAAACg8nE0'));
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    assert.equal(bytes.toString('ascii', 37, 41), 'PLTE');
    assert.equal(bytes.subarray(41, 89).toString('hex'), '09eaf0'.repeat(16));
    assert.equal(bytes.readUInt32BE(89), crc32(bytes.subarray(37, 89)));
    assert.deepEqual(bytes.subarray(93), Buffer.from(firstIcon(id, '#000000').split(',')[1], 'base64').subarray(93));
    assert.equal(pictogramColor(url), '#09eaf0');
    assert.equal(recolorPictogram(url, '#123456'), firstIcon(id, '#123456'));
    assert.equal(namesItsIcon(url), false);
    assert.equal(isPictogram(url), true);
    assert.equal(recolorsPictogram(url, firstIcon(id, '#123456')), true);
    // Le même sujet, redessiné par la bibliothèque, n’est pas la même image.
    assert.equal(recolorsPictogram(url, libraryIcon(id, '#123456')), false);
    seen.add(url);
  }
  assert.equal(seen.size, firstIds.length);
});

test('une image inconnue, modifiée ou surdimensionnée reste une image ordinaire', () => {
  const url = firstIcon('star', '#123456');
  for (const color of ['red', '#123', '#12345678', '#xxxxxx', 'url(a)', '#123456\n']) {
    assert.throws(() => recolorPictogram(url, color), RangeError);
  }
  for (const value of [undefined, null, '', 'https://example.invalid/icon.png', url + 'x', url.slice(0, -1), 'a'.repeat(750001)]) {
    assert.equal(isPictogram(value), false);
    assert.equal(recolorsPictogram(url, value), false);
    if (typeof value === 'string') assert.equal(recolorsPictogram(value, value), false);
  }
  for (const index of [0, 53, 78, 100, 145, 172, url.length - 6]) {
    const replacement = url[index] === 'A' ? 'B' : 'A';
    const changed = url.slice(0, index) + replacement + url.slice(index + 1);
    assert.equal(isPictogram(changed), false);
    assert.equal(recolorsPictogram(url, changed), false);
    assert.equal(recolorsPictogram(changed, url), false);
  }
});

test('le PNG traverse le validateur, la copie et le JSON sans dépendre du texte alternatif', () => {
  for (const url of [firstIcon('users', '#ffffff'), libraryIcon('users', '#ffffff')]) {
    const source = boardObjectInput({ id: 'membres', type: 'image', imageAlt: 'Équipe', x: 8, y: 16, w: 64, h: 64,
      url, fill: '#00000000', strokeWidth: 0 });
    const [copy] = copyObjects([source]);
    assert.notEqual(copy.id, source.id);
    const restored = boardObjectInput(JSON.parse(JSON.stringify({ ...copy, imageAlt: 'Atelier', w: 100, h: 100 })));
    assert.equal(restored.url, url);
    assert.equal(isPictogram(restored.url), true);
    assert.equal(pictogramColor(restored.url), '#ffffff');
    assert.equal(restored.fill, '#00000000');
    assert.equal(restored.strokeWidth, 0);
  }
});
