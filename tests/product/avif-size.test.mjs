import assert from 'node:assert/strict';
import test from 'node:test';
import { oversizedPicture } from '../../server/picture-size.mjs';

/** De vraies images unies, codées par libavif : 120 × 80, puis 8 000 × 8 000, fixes et animées. */
const pictures = {
  small: 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAOgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAeAAAAFAAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAQm1kYXQSAAoJGBm7z2iAhoNCMisT/eHhRXf///iz8CDPyikSyfdf5n06HeGiGWNhqlnIbzW2ds7pYprZ99eA',
  smallMoving: 'AAAALGZ0eXBhdmlzAAAAAGF2aWZhdmlzbXNmMWlzbzhtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAPlAAAAPQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAeAAAAFAAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAACxm1vb3YAAAB4bXZoZAEAAAAAAAAA51fGRgAAAADnV8ZGAAAD6P//////////AAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAJGdHJhawAAAGh0a2hkAQAAAQAAAADnV8ZGAAAAAOdXxkYAAAABAAAAAP//////////AAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAB4AAAAUAAAAAAALGVkdHMAAAAkZWxzdAEAAAEAAAABAAAAAAAAAAIAAAAAAAAAAAABAAAAAAGqbWRpYQAAACxtZGhkAQAAAAAAAADnV8ZGAAAAAOdXxkYAAAPoAAAAAAAAAAJVxAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAABVW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAARVzdGJsAAAAlXN0c2QAAAAAAAAAAQAAAIVhdjAxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAHgAUABIAAAASAAAAAAAAAABCkFPTSBDb2RpbmcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABBjY3N0AAAAAHwAAAAAAAAYc3R0cwAAAAAAAAABAAAAAgAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAIAAAABAAAAHHN0c3oAAAAAAAAAAAAAAAIAAAA9AAAAKAAAABRzdGNvAAAAAAAAAAEAAAPlAAAAFHN0c3MAAAAAAAAAAQAAAAEAAABtbWRhdBIACg0AAAADN3nm18iAhoNCMioQAJ0Af///izsOtIGx+N2Cwzfj7B5PEZ6WMOvLEQNWbVsxbd9YoZyo2CASADIkMAOAgP34OnQBxxxwLFTaAACaPq9XETNutlPkNZsO8zYv/Bu+',
  large: 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAADJwAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAfQAAAH0AAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBHwwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAADL21kYXQSAAoLH/M+f/P2iAhoNCAylQYYD/eHhRXf///iz8AAAGDPyinHlSOLehoSY+FGW5Q8OgCltowDP4Iy4538Y+Mplwx87Da8q71Iouwm6OFGHl7VymVbNKHOKm0xFvHUhWrfMQXoXlsfVXp+6TffjU82EidhrE7jmdLjcLBWsxPskZLAYM/KRFtAgq1Nw+4/amekATKahlWFtkVc4sYG5MdrBPnwRatGTYskOUhpUuDdjbJP22Z32yIofpdQXNgWjfHAVxUOaC9C8tj6q9P3Sb78anmwkTsNYncczpcbhYK1mJ9kjJZgz8pEW0CCrU3D7j9qZ6QBMpqGVYW2RVzixgbkx2sE+fBFq0ZNiyQ5SGlS4N2Nsk/bZnfbIih+l1Bc2BaN8cBXFQ5oL0Ly2Pqr0/dJvvxqebCROw1idxzOlxuFgrWYn2SMllzPykRbQIKtTcPuP2pnpAEymoZVhbZFXOLGBuTHawT58EWrRk2LJDlIaVjSLcXjLeVk/dAMBJnWkxw0J9+ML9j7D4v32RO7269cvWFwf8Uog3jE3xHZXyyikALazYNgz8pEW0CCrU3D7j9qZ6QBMpqGVYW2RVzixgbkx2sE+fBFq0ZNiyQ5SGlS4N2Nsk/bZnfbIih+l1Bc2BaN8cBXFQ5oL0Ly2Pqr0/dJvvxqebCROw1idxzOlxuFgrWYn2SMgGDPykRbQIKtTcPuP2pnpAEymoZVhbZFXOLGBuTHawT58EWrRk2LJDlIaVLg3Y2yT9tmd9siKH6XUFzYFo3xwFcVDmgvQvLY+qvT90m+/Gp5sJE7DWJ3HM6XG4WCtZifZIyAYM/KRFtAgq1Nw+4/amekATKahlWFtkVc4sYG5MdrBPnwRatGTYskOUhpUuDdjbJP22Z32yIofpdQXNgWjfHAVxUOaC9C8tj6q9P3Sb78anmwkTsNYncczpcbhYK1mJ9kjIDPykRbQIKtTcPuP2pnpAEymoZVhbZFXOLGBuTHawT58EWrRk2LJDlIaVjSLcXjLeVk/dAMBJnWkxw0J9+ML9j7D4v32RO7269cvWFwf8Uog3jE3xHZXyyikALazWA=',
  largeMoving: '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',
};
const read = name => Buffer.from(pictures[name], 'base64');
const refused = bytes => oversizedPicture(`data:image/avif;base64,${Buffer.from(bytes).toString('base64')}`);
/** Écrit de petites dimensions dans toutes les boîtes qui en annoncent. */
function lying(name) {
  const bytes = read(name);
  const each = (kind, write) => { for (let at = bytes.indexOf(kind); at >= 0; at = bytes.indexOf(kind, at + 4)) write(at); };
  each('ispe', at => { bytes.writeUInt32BE(100, at + 8); bytes.writeUInt32BE(100, at + 12); });
  each('tkhd', at => { const size = at + (bytes[at + 4] ? 92 : 80); bytes.writeUInt32BE(100 << 16, size); bytes.writeUInt32BE(100 << 16, size + 4); });
  each('av01\0\0\0\0\0\0', at => { if (bytes.readUInt16BE(at + 10) === 1) { bytes.writeUInt16BE(100, at + 28); bytes.writeUInt16BE(100, at + 30); } });
  return bytes;
}

test('an AVIF picture is judged on the size of its coded stream, whatever its boxes announce', () => {
  for (const name of ['small', 'smallMoving']) { assert.equal(refused(read(name)), false, name); assert.equal(refused(lying(name)), false, name); }
  for (const name of ['large', 'largeMoving']) {
    assert.equal(refused(read(name)), true, name);
    const bytes = lying(name);
    for (const brand of ['avif', 'avis', 'mif1', 'msf1']) { bytes.write(brand, 8, 'latin1'); assert.equal(refused(bytes), true, `${name} ${brand}`); }
  }
});

const u16 = value => [value >> 8 & 255, value & 255];
const u32 = value => [...u16(value >>> 16), ...u16(value & 0xffff)];
const box = (type, ...body) => { const content = body.flat(); return [...u32(content.length + 8), ...Buffer.from(type), ...content]; };

test('an assembled picture counts its output size, and one whose stream cannot be read is refused', () => {
  const picture = (type, data, method = 1) => [...box('ftyp', [...Buffer.from('avif')], u32(0)), ...box('meta', u32(0),
    box('iinf', u32(0), u16(1), box('infe', [2, 0, 0, 0], u16(1), u16(0), [...Buffer.from(type)], [0])),
    box('iloc', [1, 0, 0, 0, 0x44, 0], u16(1), u16(1), u16(method), u16(0), u16(1), u32(0), u32(data.length)),
    box('idat', data), box('ispe', u32(0), u32(100), u32(100)))];
  assert.equal(refused(picture('grid', [0, 0, 1, 1, ...u16(400), ...u16(300)])), false);
  assert.equal(refused(picture('grid', [0, 0, 1, 1, ...u16(8000), ...u16(8000)])), true);
  assert.equal(refused(picture('grid', [0, 1, 1, 1, ...u32(8000), ...u32(8000)])), true);
  assert.equal(refused(picture('av01', [0x12, 0])), true);
  // Une unité au bit interdit, ou plus longue que le flux, ne cache pas la suite.
  const honest = read('small');
  const sequence = [...honest.subarray(honest.indexOf(Buffer.from([0x12, 0, 0x0a])) + 2)];
  assert.equal(refused(picture('av01', sequence)), false);
  assert.equal(refused(picture('av01', [...sequence, 0x8a, 1, 0])), true);
  assert.equal(refused(picture('av01', [...sequence, 0x0a, 0x7f, 0])), true);
  assert.equal(refused(picture('av01', [0x0a, 1, 0])), true);
  assert.equal(refused(picture('av01', [0x12, 0], 2)), true);
});

test('a picture made of endless boxes is judged at once', () => {
  let spent = 0;
  const judge = bytes => {
    const address = `data:image/avif;base64,${Buffer.from(bytes).toString('base64')}`;
    const started = performance.now();
    const answer = oversizedPicture(address);
    spent += performance.now() - started;
    return answer;
  };
  const nested = Buffer.alloc(700_000);
  for (let at = 0; at + 8 <= nested.length; at += 8) { nested.writeUInt32BE(nested.length - at, at); nested.write(at ? 'moov' : 'ftyp', at + 4, 'latin1'); }
  judge(nested);
  judge([...u32(16), ...Buffer.from('ftypavif'), ...u32(0), ...Buffer.from('\0\0\0\x08moov'.repeat(80_000), 'latin1')]);
  const same = read('largeMoving');
  for (let at = same.indexOf('stsz'); at >= 0; at = same.indexOf('stsz', at + 4)) { same.writeUInt32BE(1, at + 8); same.writeUInt32BE(0xffffffff, at + 12); }
  judge(same);
  // Mille éléments, chacun fait de deux moitiés du fichier : tout recopier occuperait le serveur.
  const entries = same => Array.from({ length: 40_000 }, (_, index) => [...u16(same ? 1 : index % 65_000 + 1), ...u16(0), ...u16(2), ...u32(0), ...u32(350_000), ...u32(350_000), ...u32(350_000)]).flat();
  for (const same of [true, false]) {
    const infos = Array.from({ length: 4_000 }, (_, index) => box('infe', [2, 0, 0, 0], u16(index + 1), u16(0), [...Buffer.from('av01')], [0])).flat();
    judge([...box('ftyp', [...Buffer.from('avif')], u32(0)), ...box('meta', u32(0), box('iinf', u32(0), u16(4_000), infos),
      box('iloc', u32(0), [0x44, 0], u16(40_000), entries(same).slice(0, 640_000)))]);
  }
  // Une longue liste de tuiles, puis des milliers d’ajouts vides à la même image.
  const link = tiles => box('dimg', u16(1), u16(tiles.length), tiles.flatMap(u16));
  const long = link(Array(50_000).fill(2));
  const empty = Buffer.from(link([]));
  assert.equal(judge([...box('ftyp', [...Buffer.from('avif')], u32(0)), ...box('meta', u32(0), box('iref', u32(0), long, [...Buffer.concat(Array(23_000).fill(empty))]))]), true);
  assert.ok(spent < 1500);
});

test('a stream whose picture writes its own size is refused, as a decoder would follow it', () => {
  const bytes = read('smallMoving');
  const sequence = bytes.indexOf(Buffer.from([0x12, 0, 0x0a])) + 2;
  const frame = sequence + 2 + bytes[sequence + 1];
  assert.equal(bytes[frame] >> 3 & 15, 6);
  // Le drapeau « frame_size_override » est au vingt-deuxième bit de cette unité, d’après l’analyse de FFmpeg.
  bytes[frame + 2] ^= 0x80 >> 22 % 8;
  assert.equal(refused(bytes), true);
});

test('a preview beside an assembled picture is not one of its tiles', () => {
  const tile = [...read('small').subarray(read('small').indexOf(Buffer.from([0x12, 0, 0x0a])))];
  const grid = [0, 0, 47, 47, ...u16(3000), ...u16(2000)];
  const info = (id, type) => box('infe', [2, 0, 0, 0], u16(id), u16(0), [...Buffer.from(type)], [0]);
  const place = (id, from, length) => [...u16(id), ...u16(1), ...u16(0), ...u16(1), ...u32(from), ...u32(length)];
  const picture = (...references) => [...box('ftyp', [...Buffer.from('avif')], u32(0)), ...box('meta', u32(0), box('iinf', u32(0), u16(2), info(1, 'grid'), info(2, 'av01')),
    box('iloc', [1, 0, 0, 0, 0x44, 0], u16(2), place(1, 0, grid.length), place(2, grid.length, tile.length)), ...references, box('idat', grid, tile))];
  const listed = Array(48 * 48).fill(2).flatMap(u16);
  assert.equal(refused(picture(box('iref', u32(0), box('dimg', u16(1), u16(48 * 48), listed)))), false);
  assert.equal(refused(picture()), false);
});

test('the tiles of an assembled picture add up', () => {
  const assembled = (rows, columns, width, height) => {
    const tile = [...read('small').subarray(read('small').indexOf(Buffer.from([0x12, 0, 0x0a])))];
    const grid = [0, 0, rows - 1, columns - 1, ...u16(width), ...u16(height)];
    const info = (id, type) => box('infe', [2, 0, 0, 0], u16(id), u16(0), [...Buffer.from(type)], [0]);
    const place = (id, from, length) => [...u16(id), ...u16(1), ...u16(0), ...u16(1), ...u32(from), ...u32(length)];
    return [...box('ftyp', [...Buffer.from('avif')], u32(0)), ...box('meta', u32(0), box('iinf', u32(0), u16(2), info(1, 'grid'), info(2, 'av01')),
      box('iloc', [1, 0, 0, 0, 0x44, 0], u16(2), place(1, 0, grid.length), place(2, grid.length, tile.length)), box('idat', grid, tile))];
  };
  assert.equal(refused(assembled(2, 2, 240, 160)), false);
  assert.equal(refused(assembled(100, 100, 240, 160)), true, '10 000 tuiles de 9 600 pixels');
});
