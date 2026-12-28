import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { openPowerPointPackage, powerPointImportLimits } from '../../src/pptx-package.ts';

const presentation = 'ppt/presentation.xml';
const content = strToU8('<presentation/>');

test('PowerPoint package reads bounded, CRC-checked store and deflate entries', async () => {
  for (const level of [0, 6]) {
    const bytes = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), [presentation]: content, 'ppt/media/image1.png': Uint8Array.of(1, 2, 3) }, { level });
    const pkg = await openPowerPointPackage(bytes);
    assert.deepEqual(pkg.paths, ['[Content_Types].xml', presentation, 'ppt/media/image1.png']);
    assert.deepEqual(pkg.read('PPT/PRESENTATION.XML', content.length), content);
    assert.equal(pkg.read('ppt/slides/slide1.xml', 1024), undefined);
    assert.throws(() => pkg.read(presentation, content.length - 1), /dépasse la taille/u);
  }
  const corrupted = zipSync({ [presentation]: content }, { level: 0 });
  corrupted[30 + presentation.length] ^= 1;
  const corruptedPackage = await openPowerPointPackage(corrupted);
  assert.throws(() => corruptedPackage.read(presentation, 1024), /incomplet ou invalide/u);
});

test('PowerPoint package rejects truncated archives, incompatible parts and duplicate path names', async () => {
  const archive = parts => zipSync({ [presentation]: content, ...parts }, { level: 0 });
  await assert.rejects(openPowerPointPackage(archive({}).slice(0, -5)), /incomplet ou invalide/u);
  await assert.rejects(openPowerPointPackage(archive({ 'PPT/PRESENTATION.XML': content })), /incomplet ou invalide/u);
  await assert.rejects(openPowerPointPackage(archive({ 'ppt/%2e%2e/content.xml': content })), /incomplet ou invalide/u);
  await assert.rejects(openPowerPointPackage(archive({ 'ppt/embeddings/content.bin': new Uint8Array() })), /objet incorporé/u);
  await assert.rejects(openPowerPointPackage(archive({ 'ppt/vbaProject.bin': new Uint8Array() })), /macro/u);
  const parts = Object.fromEntries(Array.from({ length: powerPointImportLimits.entries }, (_, n) => [`ppt/asset${n}.xml`, content]));
  await assert.rejects(openPowerPointPackage(archive(parts)), /incomplet ou invalide/u);
});

test('Office archives verify the full deflate length even when the declared prefix has a matching CRC', async () => {
  const prefix = strToU8('<Types/>');
  const expanded = new Uint8Array(120_000);
  expanded.set(prefix);
  const path = '[Content_Types].xml';
  const bytes = zipSync({ [path]: expanded }, { level: 6 });
  const storedPrefix = zipSync({ [path]: prefix }, { level: 0 });
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const control = new DataView(storedPrefix.buffer, storedPrefix.byteOffset, storedPrefix.byteLength);
  const directory = data.getUint32(bytes.length - 6, true);
  const crc = control.getUint32(14, true);
  data.setUint32(14, crc, true);
  data.setUint32(22, prefix.length, true);
  data.setUint32(directory + 16, crc, true);
  data.setUint32(directory + 24, prefix.length, true);
  const archive = await openPowerPointPackage(bytes);
  assert.throws(() => archive.read(path, prefix.length), /incomplet ou invalide/u);
});

test('PowerPoint: a native chart no longer refuses the file, and its workbook can never be read', async () => {
  const book = 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx';
  const bytes = zipSync({ [presentation]: content, [book]: content }, { level: 0 });
  const opened = await openPowerPointPackage(bytes);
  assert.deepEqual(opened.paths, [presentation]);
  assert.equal(opened.read(book, 1024), undefined);
  for (const active of ['ppt/embeddings/oleObject1.bin', 'ppt/embeddings/sheet.xlsm', 'ppt/embeddings/deep/sheet.xlsx', 'word/embeddings/sheet.xlsx']) {
    await assert.rejects(openPowerPointPackage(zipSync({ [presentation]: content, [active]: content }, { level: 0 })), /objet incorporé/u, active);
  }
});
