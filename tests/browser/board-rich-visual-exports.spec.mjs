import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const link = 'https://example.test/guide-interne';
const purple = '#be168e';
const green = '#087065';

async function openRichBoard(page) {
  await registerByApi(page, 'Anne Exports visuels');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const frame = { id: randomUUID(), type: 'frame', text: 'Cadre enrichi', x: -250, y: -170, w: 500, h: 340 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Équipe\nDécision', x: -215, y: -130, w: 200, h: 160, frameParentId: frame.id };
  const free = { id: randomUUID(), type: 'text', text: 'Résumé signé', x: 16, y: 30, w: 195, h: 110, frameParentId: frame.id };
  const outside = { id: randomUUID(), type: 'text', text: 'Note extérieure', x: 800, y: 0, w: 194, h: 105 };
  const format = (basis, range, list) => ({ version: 1, label: { basis, runs: [range], ...(list && { list }) } });
  const response = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id }, data: {
    format: 'canevif-board', version: 2, name: 'Tableau enrichi', scene: { objects: [frame, note, free, outside], textFormats: [
      { objectId: note.id, format: format(note.text, { start: 0, end: 6, family: 'serif', bold: true, italic: true, color: purple, link },
        [{ start: 0, kind: 'ordered', depth: 1 }, { start: 7, kind: 'ordered', depth: 1 }]) },
      { objectId: free.id, format: format(free.text, { start: 0, end: free.text.length, family: 'mono', strikethrough: true, color: green }) },
    ] },
  } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}#object=${frame.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  if (!await properties.isVisible()) await button(page, 'Propriétés').click();
  await expect(button(properties, 'Exporter le cadre en JPEG')).toBeVisible();
  return properties;
}

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  return readFile(await file.path());
}

async function boardExport(page, name) {
  await button(page, 'Options du tableau').click();
  return download(page, button(await showBoardOptionsGroup(page, 'Exporter'), name));
}

async function assertRichSvg(page, bytes, full) {
  const source = bytes.toString('utf8');
  expect(source).not.toContain(link);
  expect(source).not.toMatch(/<(?:a|script|foreignObject)\b/u);
  const layout = await page.evaluate(svg => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const tags = [...doc.querySelectorAll('text')];
    const first = tags.find(item => item.textContent === 'Équipe');
    const free = tags.find(item => item.textContent === 'Résumé signé');
    return { valid: !doc.querySelector('parsererror'), font: first?.getAttribute('font-family'), weight: first?.getAttribute('font-weight'),
      style: first?.getAttribute('font-style'), firstColor: first?.getAttribute('fill'), freeColor: free?.getAttribute('fill'),
      list: tags.map(item => item.textContent).filter(text => /^[12]\.$/u.test(text)),
      decorations: [...doc.querySelectorAll('g[clip-path] rect')].map(item => item.getAttribute('fill')),
      embeddedFaces: (doc.querySelector('style')?.textContent.match(/data:font\/woff2;base64,/gu) ?? []).length,
      outside: tags.some(label => {
        const lines = [...label.querySelectorAll('tspan')];
        const text = lines.length ? lines.map(line => line.textContent).join(' ') : label.textContent;
        return text === 'Note extérieure';
      }) };
  }, source);
  expect(layout).toMatchObject({ valid: true, font: expect.stringContaining('Canevif Noto Serif'), weight: '700', style: 'italic',
    firstColor: purple, freeColor: green, list: ['1.', '2.'], decorations: expect.arrayContaining([purple, green]), outside: full });
  expect(layout.embeddedFaces).toBeGreaterThanOrEqual(2);
}

async function assertStandaloneFonts(browser, bytes) {
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  const address = 'https://export.example.test/plan.svg';
  const unexpected = [];
  try {
    await viewer.route('**/*', route => {
      const url = route.request().url();
      if (url === address) return route.fulfill({ contentType: 'image/svg+xml', body: bytes });
      if (!url.endsWith('/favicon.ico') && !url.startsWith('data:')) unexpected.push(url);
      return route.abort();
    });
    const page = await viewer.newPage();
    await page.goto(address);
    const text = page.locator('text').filter({ hasText: /^Équipe$/u });
    await expect(text).toBeVisible();
    const font = await text.evaluate(async node => {
      const style = getComputedStyle(node);
      const faces = await document.fonts.load(`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, 'Équipe');
      return { drawn: node.getComputedTextLength() > 0, loaded: faces.some(face => face.status === 'loaded' && /Canevif Noto Serif/u.test(face.family)) };
    });
    expect(font).toEqual({ drawn: true, loaded: true });
    expect(unexpected).toEqual([]);
  } finally { await viewer.close(); }
}

async function pdfInk(page, bytes) {
  const content = bytes.toString('latin1');
  expect(content).toMatch(/^%PDF-/u);
  expect(content).not.toContain(link);
  expect(content).not.toMatch(/\/Annots\b/u);
  const image = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(content);
  expect(image?.[1]).toContain('/DCTDecode');
  const start = image.index + image[0].length;
  const length = Number(/\/Length\s+(\d+)/u.exec(image[1])?.[1]);
  return page.evaluate(async encoded => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${encoded}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    const width = canvas.width = image.naturalWidth;
    const height = canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    let purple = 0, green = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 145 && pixels[i + 1] < 62 && pixels[i + 2] > 105) purple++;
      if (pixels[i] < 40 && pixels[i + 1] > 75 && pixels[i + 1] < 145 && pixels[i + 2] > 70 && pixels[i + 2] < 135) green++;
    }
    return { purple, green };
  }, bytes.subarray(start, start + length).toString('base64'));
}

test('board and selected frame SVG keep rich styles and lists without exporting link destinations', async ({ page, browser }) => {
  const properties = await openRichBoard(page);
  const full = await boardExport(page, 'Exporter en SVG');
  await assertRichSvg(page, full, true);
  await assertStandaloneFonts(browser, full);
  await assertRichSvg(page, await download(page, button(properties, 'Exporter le cadre en SVG')), false);
});

test('board and selected frame PDFs embed the rich ink in their actual JPEG pages', async ({ page }) => {
  const properties = await openRichBoard(page);
  const full = await pdfInk(page, await boardExport(page, 'Exporter en PDF'));
  const frame = await pdfInk(page, await download(page, button(properties, 'Exporter les cadres sélectionnés en PDF')));
  for (const result of [full, frame]) {
    expect(result.purple).toBeGreaterThan(200);
    expect(result.green).toBeGreaterThan(200);
  }
});
