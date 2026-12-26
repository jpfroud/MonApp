import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const coverName = 'Couverture du tableau';
const boardName = 'Tableau à couverture illustrée';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const preview = scope => scope.getByRole('img', { name: 'Aperçu de la couverture', exact: true });
const save = scope => button(scope, 'Enregistrer la couverture');
const jpeg = /^data:image\/jpeg;base64,/u;

function seedObjects() {
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone de synthèse', x: 720, y: 420, w: 480, h: 270 };
  const block = (y, h, fill, useParent) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x: frame.x, y, w: frame.w, h,
    fill, strokeWidth: 0, layer: useParent ? 1 : 50, ...(useParent && { frameParentId: frame.id }) });
  return { frame, objects: [frame, block(frame.y, 135, '#23ac58', true), block(frame.y + 135, 135, '#245adc', true),
    block(frame.y, 270, '#d62032', false)] };
}

async function openCover(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, coverName).click();
  return page.getByRole('dialog', { name: coverName, exact: true });
}

async function assertPixels(image, positions, colors) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
  const sample = await image.evaluate((node, coordinates) => {
    const canvas = document.createElement('canvas');
    canvas.width = node.naturalWidth;
    canvas.height = node.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(node, 0, 0);
    return { width: canvas.width, height: canvas.height,
      pixels: coordinates.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data)) };
  }, positions);
  expect([sample.width, sample.height]).toEqual([480, 270]);
  expect(sample.pixels).toHaveLength(colors.length);
  for (const [index, color] of colors.entries()) {
    const rgba = sample.pixels[index];
    for (const [channel, expected] of color.entries()) expect(Math.abs(rgba[channel] - expected)).toBeLessThan(18);
    expect(rgba[3]).toBe(255);
  }
}

async function localPng(page) {
  const generated = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 480;
    const context = canvas.getContext('2d');
    context.fillStyle = '#eb3135';
    context.fillRect(0, 0, 480, 480);
    context.fillStyle = '#ed8d20';
    context.fillRect(0, 100, 240, 280);
    context.fillStyle = '#6b33ca';
    context.fillRect(240, 100, 240, 280);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name: 'composition-locale.png', mimeType: 'image/png', buffer: Buffer.from(generated, 'base64') };
}

async function readCover(request, path, expectedImage) {
  const result = await request.get(path);
  expect(result.status()).toBe(200);
  expect(result.headers()['content-type']).toBe('image/jpeg');
  expect(result.headers()['cache-control']).toContain('no-store');
  const bytes = await result.body();
  expect(bytes[0]).toBe(0xff);
  expect(bytes[1]).toBe(0xd8);
  expect(bytes.at(-2)).toBe(0xff);
  expect(bytes.at(-1)).toBe(0xd9);
  expect(bytes.equals(Buffer.from(expectedImage.replace(jpeg, ''), 'base64'))).toBe(true);
  return createHash('sha256').update(bytes).digest('hex');
}

async function observeCoverWrites(page, path, holdFirst = false) {
  await page.addInitScript(({ path, holdFirst }) => {
    const fetchOriginal = window.fetch.bind(window);
    const gate = { writes: [], release: undefined };
    window.coverFixtureGate = gate;
    window.fetch = async (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const method = options?.method ?? (input instanceof Request ? input.method : 'GET');
      if (url.origin !== location.origin || url.pathname !== path || method !== 'PUT') return fetchOriginal(input, options);

      const write = { expectedTag: JSON.parse(options.body).expectedTag, held: false, status: null, result: null };
      gate.writes.push(write);
      if (holdFirst && gate.writes.length === 1) {
        write.held = true;
        await new Promise(resolve => { gate.release = resolve; });
        write.held = false;
      }
      const response = await fetchOriginal(input, options);
      write.result = await response.clone().json();
      write.status = response.status;
      return response;
    };
  }, { path, holdFirst });
  const read = () => page.evaluate(() => window.coverFixtureGate.writes);
  return {
    read,
    release: () => page.evaluate(() => window.coverFixtureGate?.release?.()),
    async receipt(index, status) {
      await expect.poll(async () => (await read())[index]?.status).toBe(status);
      return (await read())[index].result;
    },
  };
}

test('the board owner publishes captured and imported covers while stale tabs and readers cannot overwrite them', async ({ page, browser, baseURL, request }) => {
  test.setTimeout(150_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let releaseStaleRequest;
  try {
    const reader = await readerContext.newPage();
    const otherTab = await page.context().newPage();
    const [, email] = await Promise.all([
      registerByApi(page, 'Nora Couverture'), registerByApi(reader, 'Sacha Lecture'), registerByApi({ request }, 'Camille Sans Accès'),
    ]);
    const { frame, objects } = seedObjects();
    const imported = await page.request.post('/api/boards/import', { data: { name: boardName, objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const boardPath = `/api/boards/${board.id}`;
    const path = `${boardPath}/cover`;
    const [ownerWire, staleWire] = await Promise.all([observeCoverWrites(page, path), observeCoverWrites(otherTab, path, true)]);
    releaseStaleRequest = staleWire.release;
    await grantByApi(page, board.id, email, 'viewer');
    const { user: viewer } = await (await reader.request.get('/api/auth/me')).json();
    const relative = `/?board=${board.id}`;
    await Promise.all([page, otherTab, reader].map(async view => {
      await view.goto(relative);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Affichage');
    await expect(button(reader, coverName)).toHaveCount(0);

    const owner = await openCover(page);
    const zone = owner.getByRole('combobox', { name: 'Zone du tableau', exact: true });
    await expect(zone.locator('option')).toHaveText(['Vue actuelle', frame.text]);
    await expect(owner.getByText('Couverture par défaut', { exact: true })).toBeVisible();
    await expect(save(owner)).toBeDisabled();
    await button(owner, 'Capturer l’aperçu').click();
    await expect(preview(owner)).toHaveAttribute('src', jpeg);
    await assertPixels(preview(owner), [[240, 135]], [[214, 32, 50]]);
    const current = await preview(owner).getAttribute('src');
    await zone.selectOption(frame.id);
    await button(owner, 'Capturer l’aperçu').click();
    await expect(preview(owner)).not.toHaveAttribute('src', current);
    await assertPixels(preview(owner), [[60, 55], [420, 215]], [[35, 172, 88], [36, 90, 220]]);
    const capture = await preview(owner).getAttribute('src');

    const stale = await openCover(otherTab);
    const upload = stale.getByLabel('Image depuis cet appareil', { exact: true });
    const png = await localPng(otherTab);
    const cropPixels = [[50, 10], [430, 260]];
    const cropColors = [[237, 141, 32], [107, 51, 202]];
    await upload.setInputFiles(png);
    await expect(preview(stale)).toHaveAttribute('src', jpeg);
    await assertPixels(preview(stale), cropPixels, cropColors);
    const local = await preview(stale).getAttribute('src');

    await save(stale).click();
    await expect.poll(async () => (await staleWire.read())[0]?.held).toBe(true);
    expect((await staleWire.read())[0].expectedTag).toBeNull();
    await save(owner).click();
    const created = await ownerWire.receipt(0, 200);
    const firstTag = await readCover(reader.request, path, capture);
    expect(created.cover).toMatchObject({ tag: firstTag, width: 480, height: 270 });
    await expect(owner).toHaveCount(0);
    await expect(stale.getByText(/La couverture a changé depuis cet aperçu/u)).toBeVisible();
    await releaseStaleRequest();
    const rejected = await staleWire.receipt(0, 409);
    expect(rejected.code).toBe('board_cover_changed');
    await expect(stale.getByRole('alert')).toContainText('La couverture a changé');
    await expect(save(stale)).toBeDisabled();
    await expect(preview(stale)).toHaveAttribute('src', local);
    expect(await readCover(reader.request, path, capture)).toBe(firstTag);

    await upload.setInputFiles(png);
    await expect(save(stale)).toBeEnabled();
    const refreshed = await preview(stale).getAttribute('src');
    await save(stale).click();
    const replaced = await staleWire.receipt(1, 200);
    const secondTag = await readCover(reader.request, path, refreshed);
    expect(secondTag).not.toBe(firstTag);
    expect(replaced.cover.tag).toBe(secondTag);
    expect((await request.get(path)).status()).toBe(404);
    const denied = await reader.request.put(path, { headers: { 'X-Canevif-Account': viewer.id },
      data: { expectedTag: secondTag, image: null, draftScope: 'viewer-fixture' } });
    expect(denied.status()).toBe(403);
    expect(await readCover(reader.request, path, refreshed)).toBe(secondTag);

    await reader.goto('/');
    const thumbnail = reader.locator('.board-card').filter({ has: reader.getByText(boardName, { exact: true }) }).locator('.board-thumbnail');
    const cover = thumbnail.locator('img');
    await expect(cover).toHaveAttribute('src', `${path}?v=${secondTag}`);
    await assertPixels(cover, cropPixels, cropColors);
    await reader.reload();
    await assertPixels(cover, cropPixels, cropColors);

    const removing = await openCover(otherTab);
    await expect(preview(removing)).toHaveAttribute('src', `${path}?v=${secondTag}`);
    await button(removing, 'Retirer la couverture').click();
    const removed = await staleWire.receipt(2, 200);
    expect(removed.cover).toBeNull();
    await expect(removing).toHaveCount(0);
    expect((await reader.request.get(path)).status()).toBe(404);
    await reader.reload();
    // Sans couverture, la tuile montre l’aperçu du contenu, qui est aussi une image.
    await expect(thumbnail).toHaveAttribute('data-preview', 'content');
    await expect(thumbnail.locator(`img[src^="${path}"]`)).toHaveCount(0);
    expect((await (await page.request.get(boardPath)).json()).revision).toBe(0);
  } finally {
    await releaseStaleRequest?.().catch(() => {});
    await readerContext.close();
  }
});
