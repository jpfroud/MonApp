import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openExport, expectedDownloadFilename } from './support.mjs';

const inlinePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAARSURBVBhXY3jfYPAfhhlwcgDMFxePR8t90gAAAABJRU5ErkJggg==';

test('the board menu exports a standalone SVG with vector paths, text and an embedded image', async ({ browserName, page, browser }, testInfo) => {
  const account = await page.request.post('/api/auth/register', {
    data: { name: 'Équipe recette', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` },
  });
  expect(account.status()).toBe(201);
  const name = 'Atelier été';
  const signal = { id: 'signal', type: 'rect', x: -120, y: 100, w: 180, h: 100, shape: 'rectangle', fill: '#007c78', strokeWidth: 0 };
  const star = { id: 'star', type: 'rect', x: 80, y: 185, w: 88, h: 68, shape: 'star', fill: '#ffe8a3', stroke: '#23475a' };
  // Une peinture prise ailleurs est refusée à l’entrée ; déjà enregistrée, elle est écartée de l’export (tests/product/board-svg.test.mjs).
  const outside = await page.request.post('/api/boards/import', { data: { name, objects: [{ ...star, stroke: 'url(//lien.example.test/peinture)' }] } });
  expect(outside.status()).toBe(400);
  const fixture = await page.request.post('/api/boards/import', { data: { name, objects: [
    signal,
    star,
    { id: 'frame', type: 'frame', x: -155, y: -48, w: 508, h: 315, text: 'Zone d’essai', layer: 50 },
    { id: 'label', type: 'text', x: -120, y: -15, w: 430, h: 82, fontSize: 28, text: 'Équipe & décision\n<qualité> prête' },
    { id: 'connection', type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: signal.id, toId: star.id, stroke: '#334955', layer: -1 },
    { id: 'image', type: 'image', x: 210, y: 80, w: 84, h: 84, url: inlinePng },
  ] } });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await openExport(page, 'Exporter en SVG');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${name}.svg`, browserName));
  expect(await download.failure()).toBeNull();
  const path = testInfo.outputPath('tableau-export.svg');
  await download.saveAs(path);

  const standalone = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const exportUrl = 'https://export.example.test/tableau.svg';
  const extraRequests = [];
  try {
    await standalone.route('**/*', route => {
      const url = route.request().url();
      if (url === exportUrl) return route.fulfill({ path, contentType: 'image/svg+xml' });
      if (url !== 'https://export.example.test/favicon.ico') extraRequests.push(url);
      return route.abort();
    });
    const viewer = await standalone.newPage();
    await viewer.goto(exportUrl);
    const svg = viewer.locator('svg');
    await expect(svg).toBeVisible();
    await expect(svg.locator('tspan').filter({ hasText: /^Équipe & décision$/ })).toBeVisible();
    await expect(svg.locator('tspan').filter({ hasText: /^<qualité> prête$/ })).toBeVisible();
    await expect(svg.locator('tspan').filter({ hasText: /^Zone d’essai$/ })).toBeVisible();
    await expect(svg.locator('path')).toHaveAttribute('d', /^M -30 150 L 124 219 /);
    expect(await svg.locator('polygon').evaluate(element => element.getBBox().width)).toBe(88);
    await expect(svg.locator('image')).toHaveCount(1);
    await expect(svg.locator('script, foreignObject, a')).toHaveCount(0);

    const rendered = testInfo.outputPath('tableau-svg.png');
    const screenshot = await svg.screenshot({ path: rendered, scale: 'css' });
    await testInfo.attach('tableau-export', { path, contentType: 'image/svg+xml' });
    await testInfo.attach('rendu-svg', { path: rendered, contentType: 'image/png' });
    expect(extraRequests).toEqual([]);

    const origin = await svg.evaluate(element => ({ x: element.viewBox.baseVal.x, y: element.viewBox.baseVal.y }));
    const probe = await standalone.newPage();
    const pixels = await probe.evaluate(async ({ png, origin }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const drawing = canvas.getContext('2d');
      drawing.drawImage(image, 0, 0);
      const at = (x, y, w = 1, h = 1) => drawing.getImageData(x - origin.x, y - origin.y, w, h).data;
      function ink(x, y, w, h) {
        const area = at(x, y, w, h);
        let count = 0;
        for (let i = 0; i < area.length; i += 4) {
          if (area[i] < 140 && area[i + 1] < 140 && area[i + 2] < 155) count++;
        }
        return count;
      }
      return {
        shape: [...at(-30, 150)],
        image: [...at(252, 122)],
        firstLine: ink(-118, -13, 360, 35),
        secondLine: ink(-118, 25, 360, 35),
        frameTitle: ink(-147, -70, 120, 20),
      };
    }, { png: screenshot.toString('base64'), origin });
    expect(pixels.shape).toEqual([0, 124, 120, 255]);
    expect(pixels.image).toEqual([239, 128, 48, 255]);
    expect(pixels.firstLine).toBeGreaterThan(250);
    expect(pixels.secondLine).toBeGreaterThan(250);
    expect(pixels.frameTitle).toBeGreaterThan(75);
  } finally {
    await standalone.close();
  }
});
