import { expect, test } from '@playwright/test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { powerPointFixture } from './fixtures/powerpoint.mjs';
import { visioFixture } from './fixtures/visio.mjs';
import { syntheticXlsx } from './fixtures/xlsx.mjs';

// Fichiers permis par leur taille, mais faits pour occuper la page : le travail suit la taille du fichier, pas son carré.
const entry = fileURLToPath(new URL('./fixtures/office-readers.ts', import.meta.url));
let bundle;
test.beforeAll(async () => {
  const result = await build({ configFile: false, logLevel: 'silent', build: {
    lib: { entry, name: 'Readers', formats: ['iife'] }, write: false, minify: false,
  } });
  bundle = [result].flat().flatMap(item => item.output).find(item => item.type === 'chunk').code;
});

test.beforeEach(async ({ page }) => {
  const url = 'http://127.0.0.1:4197/hostile-office-files';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' }));
  await page.goto(url);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => {
    const read = Element.prototype.getAttribute;
    window.attributeReads = 0;
    window.childReads = 0;
    const list = Object.getOwnPropertyDescriptor(Element.prototype, 'children');
    Object.defineProperty(Element.prototype, 'children', { ...list, get() { const found = list.get.call(this); window.childReads += found.length; return found; } });
    Element.prototype.getAttribute = function getAttribute(name) { window.attributeReads += 1; return read.call(this, name); };
  });
});

function edited(bytes, path, change) {
  const parts = unzipSync(bytes);
  const before = strFromU8(parts[path]), after = change(before);
  expect(after).not.toBe(before);
  return Array.from(zipSync({ ...parts, [path]: strToU8(after) }));
}
const repeat = (count, content) => Array.from({ length: count }, (_, index) => content(index)).join('');

test('a Visio master is read once, however many shapes use it', async ({ page }) => {
  const shapes = repeat(190, index => `<Shape ID="${index + 100}" Type="Shape" Master="7"><Cell N="PinX" V="1"/><Cell N="PinY" V="1"/></Shape>`);
  const heavy = edited(Uint8Array.from(edited(visioFixture(), 'visio/masters/master1.xml',
    xml => xml.replace('</Shape>', repeat(12_000, index => `<Cell N="u${index}" V="1"/>`) + '</Shape>'))),
  'visio/pages/page1.xml', xml => xml.replace('</Shapes>', shapes + '</Shapes>'));
  const result = await page.evaluate(async bytes => {
    const { objects } = await window.Readers.readVisioImport(Uint8Array.from(bytes), new AbortController().signal);
    return { objects: objects.length, reads: window.attributeReads };
  }, heavy);
  expect(result.objects).toBeGreaterThan(190);
  expect(result.reads).toBeLessThan(200_000);
});

test('hidden shapes and repeated geometry do not multiply the reading of a Visio master', async ({ page }) => {
  // Les formes écartées échappent à la limite d’une page ; les sections d’une seule forme se lisent sans rendre la main.
  const shapes = repeat(3000, index => `<Shape ID="${index + 100}" Type="Shape" Master="7"><Cell N="LayerMember" V="0"/></Shape>`)
    // Visibles, mais sans position : elles ne comptent pas non plus, après la lecture de leur dessin.
    + repeat(3000, index => `<Shape ID="${index + 4000}" Type="Shape" Master="7"/>`)
    + `<Shape ID="9000" Type="Shape" Master="7">${repeat(3000, index => `<Section N="Geometry" IX="${index + 9000}"/>`)}</Shape>`;
  const heavy = edited(Uint8Array.from(edited(visioFixture(), 'visio/masters/master1.xml',
    xml => xml.replace('</Shape>', repeat(6000, index => `<Section N="Geometry" IX="${index + 1}"/>`) + '</Shape>'))),
  'visio/pages/page2.xml', xml => xml.replace('</Shapes>', shapes + '</Shapes>'));
  const result = await page.evaluate(async bytes => {
    await window.Readers.readVisioImport(Uint8Array.from(bytes), new AbortController().signal);
    return { attributes: window.attributeReads, children: window.childReads };
  }, heavy);
  expect(result.attributes).toBeLessThan(300_000);
  expect(result.children).toBeLessThan(1_000_000);
});

test('a Visio drawing being read can be cancelled', async ({ page }) => {
  const message = await page.evaluate(async bytes => {
    const controller = new AbortController();
    // Chaque relevé de l’heure avance de 60 ms : la lecture rend la main à chaque forme.
    let time = 0;
    performance.now = () => time += 60;
    const read = window.Readers.readVisioImport(Uint8Array.from(bytes), controller.signal);
    setTimeout(() => controller.abort(new Error('Lecture annulée')));
    return read.then(() => 'terminé', error => error.message);
  }, edited(visioFixture(), 'visio/pages/page1.xml',
    xml => xml.replace('</Shapes>', repeat(190, index => `<Shape ID="${index + 100}" Type="Shape" Master="7"/>`) + '</Shapes>')));
  expect(message).toBe('Lecture annulée');
});

test('a PowerPoint layout is read once, however many frames inherit from it', async ({ page }) => {
  const placed = (index, geometry, body = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${index + 10}" name="Cadre"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="${index + 10}"/></p:nvPr></p:nvSpPr>`
    + `<p:spPr>${geometry}</p:spPr>${body}</p:sp>`;
  const geometry = '<a:xfrm><a:off x="100000" y="100000"/><a:ext cx="900000" cy="300000"/></a:xfrm>';
  const heavy = edited(Uint8Array.from(edited(powerPointFixture(), 'ppt/slideLayouts/slideLayout1.xml',
    xml => xml.replace('</p:spTree>', repeat(1500, index => placed(index, geometry)) + '</p:spTree>'))),
  'ppt/slides/slide1.xml', xml => xml.replace('</p:spTree>', repeat(190, index => placed(index + 1300, '',
    '<p:txBody><a:bodyPr/><a:p><a:r><a:t>Texte</a:t></a:r></a:p></p:txBody>')) + '</p:spTree>'));
  const result = await page.evaluate(async bytes => {
    const { slides } = window.Readers.parsePowerPointScene(await window.Readers.openOfficePackage(Uint8Array.from(bytes), 'PowerPoint'));
    return { items: slides.flatMap(slide => slide.items).filter(item => item.x === 100_000).length, reads: window.attributeReads };
  }, heavy);
  expect(result.items).toBe(190);
  expect(result.reads).toBeLessThan(100_000);
});

test('an Excel date format shared by thousands of styles is read once', async ({ page }) => {
  const styles = `<numFmts count="1"><numFmt numFmtId="200" formatCode="${'['.repeat(1000)}yyyy"/></numFmts><cellXfs count="15000">${repeat(15_000, () => '<xf numFmtId="200"/>')}</cellXfs>`;
  const result = await page.evaluate(async bytes => {
    const started = performance.now();
    const workbook = await window.Readers.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal);
    return { rows: workbook.readSheet('1').rows, time: performance.now() - started };
  }, Array.from(syntheticXlsx({ sheets: [{ name: 'Mesures', rows: '<row r="1"><c r="A1" s="1"><v>61</v></c></row>' }], styles })));
  expect(result.rows).toEqual([['1900-03-01']]);
  expect(result.time).toBeLessThan(5000);
});

test('hidden PowerPoint slides and items are left out and counted', async ({ page }) => {
  let bytes = powerPointFixture({ count: 3 });
  bytes = Uint8Array.from(edited(bytes, 'ppt/slides/slide1.xml', xml => xml.replace('<p:sld ', '<p:sld show="0" ')));
  const read = source => page.evaluate(async source => {
    const scene = window.Readers.parsePowerPointScene(await window.Readers.openOfficePackage(Uint8Array.from(source), 'PowerPoint'));
    return { titles: scene.slides.map(({ title }) => title), items: scene.slides.map(({ items }) => items.length), hiddenSlides: scene.hiddenSlides, hiddenItems: scene.hiddenItems };
  }, Array.from(source));
  const before = await read(bytes);
  expect(before).toMatchObject({ hiddenSlides: 1, hiddenItems: 0 });
  expect(before.titles).toHaveLength(2);
  const masked = await read(edited(bytes, 'ppt/slides/slide2.xml', xml => {
    const at = xml.lastIndexOf('<p:cNvPr ');
    return xml.slice(0, at) + '<p:cNvPr hidden="1" ' + xml.slice(at + 9);
  }));
  expect(masked).toMatchObject({ hiddenSlides: 1, hiddenItems: 1 });
  expect(masked.items.reduce((sum, count) => sum + count)).toBe(before.items.reduce((sum, count) => sum + count) - 1);
});
