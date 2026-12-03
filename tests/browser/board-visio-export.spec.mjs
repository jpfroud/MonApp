import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { visioExportSelection } from './fixtures/visio-export.mjs';
import { grantByApi, registerByApi, showBoardOptionsGroup, chooseLibraryImport } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const exportLabel = 'Exporter la sélection en Visio';

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function select(page, right) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 225, y - 180);
  await page.mouse.down();
  await page.mouse.move(x + right, y + 75, { steps: 6 });
  await page.mouse.up();
}

async function connectionStart(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  const source = await readFile(await download.path(), 'utf8');
  return page.evaluate(xml => {
    const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const line = svg.querySelector('path[stroke][d^="M "]');
    const [, x, y] = /^M ([\d.-]+) ([\d.-]+)/u.exec(line?.getAttribute('d') ?? '') ?? [];
    return x === undefined ? null : { x: Number(x), y: Number(y) };
  }, source);
}

test('Visio selection stays private and reimports as editable shapes and attached links', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Axelle'), registerByApi(reader, 'Claude')]);
    const [from, to, ellipse, edge, excluded] = visioExportSelection(() => randomUUID());
    const objects = [from, to, ellipse, edge, excluded];
    const { board } = await json(await page.request.post('/api/boards/import', {
      data: { name: 'Tableau source confidentiel', objects },
    }), 201);
    const path = '/api/boards/' + board.id;
    await json(await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
    await grantByApi(page, board.id, email, 'viewer');
    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');

    const downloads = [];
    reader.on('download', file => downloads.push(file));
    await select(reader, 15);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Exporter');
    await button(reader, exportLabel).click();
    await expect(reader.getByText('Sélectionnez aussi les deux formes reliées par chaque connecteur.', { exact: true })).toBeVisible();
    expect(downloads).toHaveLength(0);

    await select(reader, 235);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Exporter');
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, exportLabel).click()]);
    expect(download.suggestedFilename()).toBe('selection.vsdx');
    const bytes = await readFile(await download.path());
    await testInfo.attach('selection.vsdx', { body: bytes, contentType: 'application/vnd.ms-visio.drawing' });
    const archive = unzipSync(bytes);
    expect(Object.keys(archive)).toHaveLength(7);
    const parts = Object.values(archive).map(strFromU8).join('\n');
    for (const value of [...objects.map(object => object.id), board.id, board.name, excluded.text, from.linkUrl]) {
      expect(parts).not.toContain(value);
    }
    expect((await json(await reader.request.get(path))).revision).toBe(0);

    await page.goto('/');
    await chooseLibraryImport(page, 'Visio');
    const dialog = page.getByRole('dialog', { name: 'Importer un dessin Visio', exact: true });
    await dialog.getByLabel('Fichier Visio', { exact: true }).setInputFiles({
      name: download.suggestedFilename(), mimeType: 'application/vnd.ms-visio.drawing', buffer: bytes,
    });
    const preview = dialog.getByRole('img', { name: 'Aperçu du dessin', exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(dialog.locator('.office-import-preview').getByRole('listitem')).toHaveText('Sélection');
    const created = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/boards/import');
    await button(dialog, 'Créer le tableau').click();
    const { board: imported } = await json(await created, 201);
    const importedPath = '/api/boards/' + imported.id;
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await reader.request.get(importedPath)).status()).toBe(404);

    const snapshot = await json(await page.request.get(importedPath));
    expect(snapshot.objects).toHaveLength(5);
    const find = object => snapshot.objects.find(candidate => candidate.text === object.text);
    const a = find(from);
    const b = find(to);
    expect(a).toMatchObject({ type: 'rect' });
    expect(a.id).not.toBe(from.id);
    expect(a).not.toHaveProperty('linkUrl');
    expect(b).toMatchObject({ type: 'rect', shape: 'diamond' });
    expect(find(ellipse)).toMatchObject({ type: 'rect', shape: 'ellipse' });
    expect(find(edge)).toMatchObject({ type: 'connector', fromId: a.id, toId: b.id, lineEndArrow: 'arrow' });

    const svgBefore = await connectionStart(page);
    expect(svgBefore).toBeTruthy();
    await page.goto('/?board=' + imported.id + '#object=' + a.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const position = page.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await expect(position).toBeEditable();
    const nextX = Math.round(a.x + 45);
    await position.fill(String(nextX));
    await position.blur();
    await expect.poll(async () => (await json(await page.request.get(importedPath))).objects.find(item => item.id === a.id).x).toBe(nextX);
    const svgAfter = await connectionStart(page);
    expect(svgAfter).toBeTruthy();
    expect(svgAfter.x - svgBefore.x).toBeCloseTo(nextX - a.x, 2);
    expect((await json(await page.request.get(importedPath))).objects.find(item => item.id === find(edge).id)).toEqual(find(edge));
  } finally { await context.close(); }
});


test.describe('Visio module loading', () => {
  // The service worker normally resolves assets before Playwright page routing.
  test.use({ serviceWorkers: 'block' });

  test('starting presentation cancels a Visio export waiting for its module', async ({ page }) => {
    const name = 'Présentation et export Visio';
    const [shape] = visioExportSelection(() => randomUUID());
    const frame = { id: randomUUID(), type: 'frame', x: 375, y: 120, w: 360, h: 220, text: 'Cadre de recette' };
    await registerByApi(page, 'Jules');
    const { board } = await json(await page.request.post('/api/boards/import', {
      data: { name, objects: [shape, frame] },
    }), 201);
    await json(await page.request.put('/api/boards/' + board.id + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.locator('.zoom-percent')).toHaveText('100%');

    const moduleUrl = /\/assets\/board-visio-export-[^/]+\.js$/u;
    const requested = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.route(moduleUrl, async route => {
      requested.resolve();
      await release.promise;
      await route.continue();
    });

    const downloads = [];
    page.on('download', file => downloads.push(file));
    try {
      await select(page, 15);
      await button(page, 'Options du tableau').click();
      await showBoardOptionsGroup(page, 'Exporter');
      await button(page, exportLabel).click();
      await requested.promise;
      await page.locator('#present-board').click();
      await expect(page.getByRole('combobox', { name: 'Cadre présenté', exact: true })).toHaveValue(frame.id);
      const outcome = Promise.race([
        page.waitForEvent('download').then(() => 'downloaded'),
        page.getByText('L’export de la sélection est indisponible dans ce mode.', { exact: true })
          .waitFor().then(() => 'refused'),
      ]);
      release.resolve();
      expect(await outcome).toBe('refused');
      expect(downloads).toHaveLength(0);

      await button(page, 'Quitter la présentation').click();
      await expect(page.getByRole('main')).toHaveAccessibleName('Tableau ' + name);
      await page.evaluate(id => { location.hash = 'object=' + id; }, shape.id);
      await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })
        .getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(shape.text);
      await button(page, 'Options du tableau').click();
      await showBoardOptionsGroup(page, 'Exporter');
      const [download] = await Promise.all([page.waitForEvent('download'), button(page, exportLabel).click()]);
      expect(download.suggestedFilename()).toBe('selection.vsdx');
      expect(downloads).toHaveLength(1);
    } finally { release.resolve(); }
  });
});
