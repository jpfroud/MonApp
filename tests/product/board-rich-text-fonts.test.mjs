import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { boardRichTextFontFamilies, boardRichTextFontFamily, loadBoardRichTextFont } from '../../src/board-rich-text-fonts.ts';

const assets = new URL('../../public/', import.meta.url);
const inventory = JSON.parse(readFileSync(new URL('fonts/Noto-rich-text-manifest.json', assets), 'utf8'));
const expectedFaces = ['sans:normal', 'sans:italic', 'serif:normal', 'serif:italic', 'mono:normal'];
const sha256 = value => createHash('sha256').update(value).digest('hex');

function woff2Tables(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'wOF2');
  assert.equal(bytes.readUInt32BE(8), bytes.length);
  let cursor = 48;
  const length = () => {
    let result = 0;
    for (let index = 0; index < 5; index++) {
      const octet = bytes[cursor++];
      result = result * 128 + (octet & 127);
      if (octet < 128) return result;
    }
    throw new Error('WOFF2 table length exceeds Base128');
  };
  const tables = [];
  let tableOffset = 0;
  for (let index = 0; index < bytes.readUInt16BE(12); index++) {
    const flags = bytes[cursor++];
    const key = flags & 63;
    const tag = key === 63 ? bytes.toString('ascii', cursor, cursor + 4) : { 0: 'cmap', 1: 'head', 2: 'hhea', 47: 'fvar' }[key];
    if (key === 63) cursor += 4;
    const original = length();
    const glyphs = key === 10 || key === 11 || tag === 'glyf' || tag === 'loca';
    const transformed = (flags >>> 6) !== (glyphs ? 3 : 0);
    const stored = transformed ? length() : original;
    tables.push({ tag, start: tableOffset, end: tableOffset + stored });
    tableOffset += stored;
  }
  const raw = brotliDecompressSync(bytes.subarray(cursor, cursor + bytes.readUInt32BE(20)));
  assert.equal(raw.length, tableOffset);
  return tag => {
    const match = tables.find(entry => entry.tag === tag);
    assert.ok(match, tag);
    return raw.subarray(match.start, match.end);
  };
}

function woff2Metrics(table) {
  const head = table('head'), hhea = table('hhea'), fvar = table('fvar');
  const axes = {};
  for (let index = 0; index < fvar.readUInt16BE(8); index++) {
    const start = fvar.readUInt16BE(4) + fvar.readUInt16BE(10) * index;
    axes[fvar.toString('ascii', start, start + 4)] = [4, 8, 12].map(offset => fvar.readInt32BE(start + offset) / 65536);
  }
  return { unitsPerEm: head.readUInt16BE(18), ascent: hhea.readInt16BE(4), descent: hhea.readInt16BE(6), lineGap: hhea.readInt16BE(8), axes };
}

function cmapCodePoints(cmap) {
  const supported = new Set();
  for (let index = 0; index < cmap.readUInt16BE(2); index++) {
    const offset = cmap.readUInt32BE(8 + 8 * index);
    const format = cmap.readUInt16BE(offset);
    if (format === 4) {
      const count = cmap.readUInt16BE(offset + 6) / 2;
      const ends = offset + 14;
      const starts = ends + 2 * count + 2;
      const deltas = starts + 2 * count;
      const offsets = deltas + 2 * count;
      for (let segment = 0; segment < count * 2; segment += 2) {
        const first = cmap.readUInt16BE(starts + segment);
        const last = Math.min(0xFFFE, cmap.readUInt16BE(ends + segment));
        const delta = cmap.readUInt16BE(deltas + segment);
        const range = cmap.readUInt16BE(offsets + segment);
        for (let code = first; code <= last; code++) {
          const glyph = range ? cmap.readUInt16BE(offsets + segment + range + (code - first) * 2) : code;
          if ((!range || glyph) && ((glyph + delta) & 0xFFFF)) supported.add(code);
        }
      }
    }
    if (format === 12) {
      for (let group = 0; group < cmap.readUInt32BE(offset + 12); group++) {
        const start = offset + 16 + group * 12;
        const first = cmap.readUInt32BE(start), last = cmap.readUInt32BE(start + 4);
        const firstGlyph = cmap.readUInt32BE(start + 8);
        for (let code = firstGlyph ? first : first + 1; code <= last; code++) supported.add(code);
      }
    }
  }
  return Array.from(supported).sort((a, b) => a - b);
}

function unicodeRange(codePoints) {
  const ranges = [];
  for (const point of codePoints) {
    const tail = ranges.at(-1);
    if (tail && tail[1] + 1 === point) tail[1] = point;
    else ranges.push([point, point]);
  }
  const hex = point => point.toString(16).toUpperCase();
  return ranges.map(([first, last]) => `U+${hex(first)}${first === last ? '' : `-${hex(last)}`}`).join(', ');
}

test('all rich-text fonts and their OFL notice match their immutable inventory', () => {
  assert.equal(inventory.license, 'OFL-1.1');
  const license = readFileSync(new URL(inventory.licensePath.slice(1), assets), 'utf8').replace(/\r\n/g, '\n');
  assert.match(license, /Copyright 2022 The Noto Project Authors/);
  assert.match(license, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.equal(sha256(license), inventory.licenseSha256);
  assert.deepEqual(inventory.fonts.map(face => `${face.family}:${face.style}`), expectedFaces);
  for (const { file, source, sourceVersion, bytes, sha256: expected, ...face } of inventory.fonts) {
    assert.match(file, /^Noto(Sans|Serif|SansMono)(-Italic)?-VF\.woff2$/);
    const upstream = new URL(source);
    assert.equal(upstream.origin, 'https://fonts.gstatic.com');
    assert.equal(upstream.searchParams.get('v'), sourceVersion);
    const font = readFileSync(new URL(`fonts/${file}`, assets));
    assert.equal(font.length, bytes, file);
    assert.equal(sha256(font), expected, file);
    const tables = woff2Tables(font);
    const metrics = woff2Metrics(tables);
    for (const property of Object.keys(metrics)) assert.deepEqual(metrics[property], face[property], `${file}: ${property}`);
    assert.deepEqual(metrics.axes.wght, [100, 400, 900]);
    const coverage = cmapCodePoints(tables('cmap'));
    assert.equal(coverage.length, face.codePoints, file);
    assert.equal(unicodeRange(coverage), face.unicodeRange, file);
    assert.ok(Array.from('ÉéèàçœÀŸ’…•\u0301\u0308').every(letter => coverage.includes(letter.codePointAt(0))), file);
  }
});

test('family tokens resolve to fixed CSS stacks and unknown values cannot select a resource', async () => {
  for (const [family, fallback] of Object.entries({ sans: 'sans-serif', serif: 'serif', mono: 'monospace' })) {
    assert.equal(boardRichTextFontFamily(family), `"${boardRichTextFontFamilies[family]}", ${fallback}`);
  }
  assert.equal(boardRichTextFontFamily('url(https://example.test/font)'), boardRichTextFontFamily('sans'));
  assert.equal(boardRichTextFontFamily('__proto__'), boardRichTextFontFamily('sans'));
  assert.equal(await loadBoardRichTextFont('sans'), false);
});
