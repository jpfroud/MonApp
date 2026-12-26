import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, showBoardOptionsGroup } from './support.mjs';

const names = ['Atelier', 'Parcours', 'Dépendances', 'Idées', 'Équipe', 'Feuille de route'];
const coverName = 'Couverture du tableau';
const boardName = 'Tableau avec illustration Canevif';
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const thumbnailSize = [192, 108];
const coverSize = [480, 270];
const jpegPrefix = 'data:image/jpeg;base64,';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function pixelGrid(locator) {
  await expect.poll(() => locator.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  return locator.evaluate((image, [width, height]) => {
    const raster = document.createElement('canvas');
    raster.width = width;
    raster.height = height;
    const pixels = raster.getContext('2d');
    pixels.drawImage(image, 0, 0, width, height);
    const data = pixels.getImageData(0, 0, width, height).data;
    const colors = [];
    for (let row = 0; row < 9; row++) {
      for (let column = 0; column < 16; column++) {
        const x = Math.floor((column + 0.5) * raster.width / 16);
        const y = Math.floor((row + 0.5) * raster.height / 9);
        const offset = (y * width + x) * 4;
        colors.push(data[offset], data[offset + 1], data[offset + 2]);
      }
    }
    return { size: [image.naturalWidth, image.naturalHeight], colors };
  }, thumbnailSize);
}

function sourcePngSizes(page) {
  return page.evaluate(async () => {
    const sizes = [];
    for (const source of window.coverTestSources) {
      const header = new DataView(await source.slice(0, 24).arrayBuffer());
      sizes.push([header.getUint32(16), header.getUint32(20)]);
    }
    return sizes;
  });
}

function colorDistance(first, second) {
  return first.colors.reduce((sum, channel, index) => sum + Math.abs(channel - second.colors[index]), 0) / first.colors.length;
}

test('six local cover illustrations decode as distinct PNGs and the keyboard selection publishes a real JPEG', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Nora Illustrations');
  const objects = [
    { id: randomUUID(), type: 'rect', x: 12, y: 18, w: 240, h: 130, fill: '#33a46e', text: 'Contenu du tableau' },
    { id: randomUUID(), type: 'sticky', x: 290, y: 74, w: 130, h: 92, text: 'Note existante' },
  ];
  const imported = await page.request.post('/api/boards/import', { data: { name: boardName, objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const boardPath = `/api/boards/${board.id}`;
  const coverPath = `${boardPath}/cover`;
  const snapshot = async () => {
    const response = await page.request.get(boardPath);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const before = await snapshot();
  expect(before.revision).toBe(0);
  const origin = new URL(baseURL).origin;
  const outside = [], boardWrites = [];
  page.context().on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) outside.push(url.origin);
  });
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    const comparable = url.protocol === 'wss:' ? `https://${url.host}` : `http://${url.host}`;
    if (comparable !== origin) outside.push(comparable);
    if (url.pathname !== `${boardPath}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type } = JSON.parse(payload.toString());
      if (type === 'op' || type.startsWith('op-batch')) boardWrites.push(type);
    });
  });
  await page.addInitScript(() => {
    // Read the source PNGs directly. The application's CSP only grants blob URLs to images.
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    const images = new Map();
    const sources = [];
    window.coverTestImages = images;
    window.coverTestSources = sources;
    URL.createObjectURL = value => {
      const url = create(value);
      if (value instanceof Blob && value.type === 'image/png') {
        images.set(url, value);
        sources.push(value);
      }
      return url;
    };
    URL.revokeObjectURL = url => {
      images.delete(url);
      return revoke(url);
    };
  });

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, coverName).click();
  const dialog = page.getByRole('dialog', { name: coverName, exact: true });
  await dialog.getByText('Illustrations Canevif', { exact: true }).click();
  const gallery = dialog.getByRole('group', { name: 'Choisir une illustration', exact: true });
  await expect(gallery.getByRole('button')).toHaveText(names);
  await expect(gallery.getByRole('button', { pressed: false })).toHaveCount(6);
  const thumbnails = gallery.locator('img');
  await expect(thumbnails).toHaveCount(6);
  const images = [];
  for (const name of names) {
    const thumbnail = button(gallery, name).locator('img');
    await expect.poll(() => thumbnail.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    images.push(await thumbnail.evaluate(async image => {
      const url = new URL(image.currentSrc);
      if (url.protocol !== 'blob:' || url.origin !== location.origin) throw new Error('L’illustration doit être un PNG local.');
      const source = window.coverTestImages.get(url.href);
      if (!source) throw new Error('Le PNG de l’illustration est indisponible.');
      const bytes = await source.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return { mime: source.type, size: [image.naturalWidth, image.naturalHeight],
        signature: Array.from(new Uint8Array(bytes, 0, 8)), digest: Array.from(digest).join(',') };
    }));
  }
  expect(new Set(images.map(image => image.digest)).size).toBe(6);
  for (const image of images) expect(image).toMatchObject({ mime: 'image/png', size: thumbnailSize, signature: pngSignature });
  const gallerySizes = names.map(() => thumbnailSize);
  expect(await sourcePngSizes(page)).toEqual(gallerySizes);

  const workshop = button(gallery, 'Atelier');
  const ideas = button(gallery, 'Idées');
  const preview = dialog.getByRole('img', { name: 'Aperçu de la couverture', exact: true });
  const save = button(dialog, 'Enregistrer la couverture');
  const sourceWorkshop = await pixelGrid(workshop.locator('img'));
  const sourceIdeas = await pixelGrid(ideas.locator('img'));
  await workshop.focus();
  await expect(workshop).toBeFocused();
  await workshop.press('Enter');
  await expect(workshop).toHaveAttribute('aria-pressed', 'true');
  await expect(preview).toHaveAttribute('src', /^data:image\/jpeg;base64,/u);
  await expect(save).toBeEnabled();
  const firstUri = await preview.getAttribute('src');
  const firstPreview = await pixelGrid(preview);
  expect(firstPreview.size).toEqual(coverSize);
  expect(colorDistance(firstPreview, sourceWorkshop)).toBeLessThan(10);
  expect(colorDistance(firstPreview, sourceIdeas)).toBeGreaterThan(15);

  await ideas.focus();
  await ideas.press('Enter');
  await expect(ideas).toHaveAttribute('aria-pressed', 'true');
  await expect(workshop).toHaveAttribute('aria-pressed', 'false');
  await expect(gallery.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(preview).not.toHaveAttribute('src', firstUri);
  await expect(save).toBeEnabled();
  const secondUri = await preview.getAttribute('src');
  expect(secondUri).toMatch(/^data:image\/jpeg;base64,/u);
  const secondPreview = await pixelGrid(preview);
  expect(secondPreview.size).toEqual(coverSize);
  expect(colorDistance(secondPreview, sourceIdeas)).toBeLessThan(10);
  expect(colorDistance(secondPreview, firstPreview)).toBeGreaterThan(15);
  expect(await sourcePngSizes(page)).toEqual([...gallerySizes, coverSize, coverSize]);
  expect((await page.request.get(coverPath)).status()).toBe(404);
  expect(await snapshot()).toMatchObject({ revision: before.revision, objects: before.objects });

  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.coverTestImages.size)).toBe(0);
  const response = await page.request.get(coverPath);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  const bytes = await response.body();
  expect([bytes[0], bytes[1], bytes.at(-2), bytes.at(-1)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  expect(bytes.equals(Buffer.from(secondUri.slice(jpegPrefix.length), 'base64'))).toBe(true);
  const tag = createHash('sha256').update(bytes).digest('hex');
  expect(await snapshot()).toMatchObject({ board: { coverTag: tag }, revision: before.revision, objects: before.objects });

  await page.goto('/');
  const card = page.locator('.board-card').filter({ has: page.getByText(boardName, { exact: true }) });
  const cover = card.locator('.board-thumbnail img');
  await expect(cover).toHaveAttribute('src', `${coverPath}?v=${tag}`);
  expect(await pixelGrid(cover)).toEqual(secondPreview);
  await page.reload();
  await expect(cover).toHaveAttribute('src', `${coverPath}?v=${tag}`);
  expect(await pixelGrid(cover)).toEqual(secondPreview);
  expect(boardWrites).toEqual([]);
  expect(outside).toEqual([]);
});
