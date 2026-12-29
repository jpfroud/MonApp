import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, redoReady, registerByApi, openExport, undoReady } from './support.mjs';

const cropTitle = 'Recadrer l’image';

async function boardExport(page, label) {
  await page.getByRole('button', { name: 'Options du tableau' }).click();
  const group = await openExport(page, label);
  const [file] = await Promise.all([page.waitForEvent('download'), group.getByRole('button', { name: label, exact: true }).click()]);
  return readFile(await file.path());
}

async function imageInks(page, url) {
  return page.evaluate(async dataUrl => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(image, 0, 0);
    const data = drawing.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = { red: 0, blue: 0, green: 0 };
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > 165 && g < 95 && b < 105) colors.red++;
      if (r < 90 && g < 140 && b > 165) colors.blue++;
      if (r < 100 && g > 155 && b < 130) colors.green++;
    }
    return colors;
  }, url);
}

async function openBoard(page, boardId) {
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  const canvas = page.getByTestId('board-canvas');
  const point = async object => {
    const box = await canvas.boundingBox();
    return { x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom };
  };
  return { canvas, point };
}

test('crops a native image with local pixels, exact history, and a visible-only SVG', async ({ page, browser, baseURL }, artifacts) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Recadrage'), registerByApi(reader, 'Lecture recadrage')]);
    const original = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 40;
      const drawing = canvas.getContext('2d');
      for (const [x, y, color] of [[0, 0, '#f82018'], [20, 0, '#18c048'], [0, 20, '#235cee']]) {
        drawing.fillStyle = color;
        drawing.fillRect(x, y, 20, 20);
      }
      return canvas.toDataURL();
    });
    const imported = { id: randomUUID(), type: 'image', url: original, x: -110, y: -75, w: 220, h: 150,
      layer: 7, imageAlt: 'Quadrants témoin', linkUrl: 'https://links.example.test/image' };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Image cadrée', objects: [imported] } });
    expect(response.status()).toBe(201);
    const boardId = (await response.json()).board.id;
    await grantByApi(page, boardId, email, 'viewer');
    expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const liveObject = async (viewer = page) => {
      const result = await viewer.request.get(`/api/boards/${boardId}`);
      expect(result.status()).toBe(200);
      const scene = await result.json();
      return scene.objects.find(object => object.id === imported.id);
    };
    const before = await liveObject();
    const [editorBoard, readerBoard] = await Promise.all([openBoard(page, boardId), openBoard(reader, boardId)]);
    const openEditorMenu = async object => {
      await editorBoard.canvas.click({ position: await editorBoard.point(object), button: 'right' });
      return page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    };
    const cropper = page.getByTestId('image-cropper');
    const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
    const cropFromSelection = viewer => viewer.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
      .getByRole('button', { name: cropTitle, exact: true });
    await editorBoard.canvas.click({ position: await editorBoard.point(before) });
    await cropFromSelection(page).click();
    await expect(cropper.locator('img').first()).toHaveAttribute('src', original);
    await expect(bar.getByText('40 × 40 px')).toBeVisible();
    const box = await cropper.boundingBox();
    await page.mouse.move(box.x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(bar.getByText('20 × 40 px')).toBeVisible();
    await page.screenshot({ path: artifacts.outputPath('recadrage-image.png'), animations: 'disabled' });
    await bar.getByRole('button', { name: 'Valider', exact: true }).click();
    await expect(cropper).toHaveCount(0);
    await expect.poll(() => liveObject(reader)).toMatchObject({ id: before.id, x: 0, y: -75, w: 75, h: 150,
      layer: before.layer, imageAlt: before.imageAlt, linkUrl: before.linkUrl });
    const cropped = await liveObject();
    expect(cropped.url).not.toBe(original);
    const pixels = await page.evaluate(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const drawing = canvas.getContext('2d');
      drawing.drawImage(image, 0, 0);
      return { w: canvas.width, h: canvas.height, top: [...drawing.getImageData(10, 10, 1, 1).data],
        bottom: [...drawing.getImageData(10, 30, 1, 1).data] };
    }, cropped.url);
    expect(pixels).toEqual({ w: 20, h: 40, top: [24, 192, 72, 255], bottom: [0, 0, 0, 0] });

    const menu = await openEditorMenu(cropped);
    const download = page.waitForEvent('download');
    await chooseContextCommand(menu, 'Image SVG');
    const svg = await readFile(await (await download).path(), 'utf8');
    expect(svg).toContain(cropped.url);
    expect(svg).not.toContain(original);
    const png = await boardExport(page, 'Exporter en PNG');
    const pdf = await boardExport(page, 'Exporter en PDF');
    const pdfRaster = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(pdf.toString('latin1'));
    expect(pdfRaster?.[1]).toContain('/DCTDecode');
    const start = pdfRaster.index + pdfRaster[0].length;
    const length = Number(/\/Length\s+(\d+)/u.exec(pdfRaster[1])[1]);
    for (const [type, bytes] of [['png', png], ['jpeg', pdf.subarray(start, start + length)]]) {
      const inks = await imageInks(page, `data:image/${type};base64,${bytes.toString('base64')}`);
      expect(inks).toMatchObject({ red: 0, blue: 0 });
      expect(inks.green).toBeGreaterThan(100);
    }

    await undoReady(page);
    await editorBoard.canvas.press('Control+z');
    await expect.poll(() => liveObject()).toEqual(before);
    await redoReady(page);
    await editorBoard.canvas.press('Control+Shift+z');
    await expect.poll(() => liveObject()).toEqual(cropped);
    await editorBoard.canvas.click({ position: await editorBoard.point(cropped) });
    await expect(cropFromSelection(page)).toBeVisible();
    await cropFromSelection(page).click();
    await expect(bar.getByText('20 × 40 px')).toBeVisible();
    // La partie gardée est la moitié droite de l’original, montré en entier à la même échelle.
    const [whole, kept] = [await cropper.boundingBox(), await page.getByRole('group', { name: 'Partie gardée de l’image' }).boundingBox()];
    expect(kept.x - whole.x).toBeCloseTo(whole.width / 2, 0);
    await expect(cropper.locator('img').first()).toHaveAttribute('src', original);
    await bar.getByRole('button', { name: 'Image entière', exact: true }).click();
    await bar.getByRole('button', { name: 'Valider', exact: true }).click();
    await expect(cropper).toHaveCount(0);
    await expect.poll(async () => (await liveObject(reader)).url).toBe(original);
    await readerBoard.canvas.click({ position: await readerBoard.point(await liveObject(reader)), button: 'right' });
    await expect(reader.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
    await expect(reader.getByRole('menuitem', { name: cropTitle, exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await expect(reader.getByRole('button', { name: cropTitle, exact: true })).toHaveCount(0);

    await grantByApi(page, boardId, email, 'editor');
    await cropFromSelection(reader).click({ timeout: 7_500 });
    const editorCropper = reader.getByTestId('image-cropper');
    await expect(editorCropper.locator('img').first()).toHaveAttribute('src', original);
    await grantByApi(page, boardId, email, 'viewer');
    await expect(editorCropper).toHaveCount(0);
    await expect(reader.locator(`img[src="${original}"]`)).toHaveCount(0);
  } finally { await readerContext.close(); }
});

test('le recadrage se règle sur l’image : proportions, clavier, abandon, clic dehors', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Sam Cadrage');
  const url = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
    const context = canvas.getContext('2d');
    for (let x = 0; x < 8; x += 1) for (let y = 0; y < 4; y += 1) {
      context.fillStyle = `hsl(${x * 45} 65% ${35 + y * 12}%)`;
      context.fillRect(x * 50, y * 50, 50, 50);
    }
    return canvas.toDataURL();
  });
  const image = { id: randomUUID(), type: 'image', url, x: -200, y: -100, w: 400, h: 200, text: 'Nuancier' };
  const note = { id: randomUUID(), type: 'sticky', text: 'À côté', x: 300, y: -80, w: 160, h: 160 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Recadrer sur place', objects: [image, note] } })).json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const { canvas, point } = await openBoard(page, board.id);
  const live = async id => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id);
  const start = page.getByRole('button', { name: cropTitle, exact: true });
  const cropper = page.getByTestId('image-cropper');
  const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 6 });
    await page.mouse.up();
  };

  await canvas.click({ position: await point(image) });
  await start.click();
  await expect(bar.getByText('400 × 200 px')).toBeVisible();
  let box = await cropper.boundingBox();
  // Maj garde les proportions ; la poignée d’angle suit alors la diagonale.
  await page.keyboard.down('Shift');
  await drag([box.x + box.width, box.y + box.height], [box.x + box.width - 200, box.y + box.height - 60]);
  await page.keyboard.up('Shift');
  const [, width, height] = /(\d+) × (\d+) px/.exec(await bar.innerText());
  expect(Number(width) / Number(height)).toBeCloseTo(2, 1);
  expect(Number(width)).toBeLessThan(300);
  await page.screenshot({ path: info.outputPath('recadrage-1440.png') });
  // Échap abandonne : rien n’est écrit.
  await page.keyboard.press('Escape');
  await expect(cropper).toHaveCount(0);
  await expect(canvas).toBeFocused();
  expect(await live(image.id)).toMatchObject({ url, w: 400, h: 200 });

  // Au clavier : une flèche vaut un pixel, dix avec Maj.
  await start.click();
  await expect(page.getByRole('group', { name: 'Partie gardée de l’image' })).toBeFocused();
  await page.getByRole('button', { name: 'Bord gauche' }).focus();
  for (let step = 0; step < 5; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(bar.getByText('351 × 200 px')).toBeVisible();
  // La molette agrandit le tableau, et le cadre avec lui.
  box = await cropper.boundingBox();
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 100);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await cropper.boundingBox()).width).toBeLessThan(box.width - 10);
  await page.keyboard.press('Enter');
  await expect(cropper).toHaveCount(0);
  await expect.poll(async () => (await live(image.id)).w).toBe(351);
  expect(await live(image.id)).toMatchObject({ x: -151, y: -100, h: 200, text: 'Nuancier' });

  // Un clic sur l’objet voisin valide, sans le choisir.
  await page.getByRole('button', { name: 'Tout afficher (0)' }).click();
  await expect(start).toBeEnabled();
  await start.click();
  await bar.getByRole('button', { name: 'Image entière' }).click();
  await expect(bar.getByText('400 × 200 px')).toBeVisible();
  await expect.poll(async () => { const before = (await cropper.boundingBox()).x; await page.waitForTimeout(120); return (await cropper.boundingBox()).x === before; }).toBe(true);
  box = await cropper.boundingBox();
  await page.mouse.click(box.x + box.width * 580 / 400, box.y + box.height / 2);
  await expect(cropper).toHaveCount(0);
  await expect.poll(async () => (await live(image.id)).url).toBe(url);
  expect(await live(image.id)).toMatchObject({ x: -200, y: -100, w: 400, h: 200 });
  await expect(start).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(start).toBeVisible();
  await start.click();
  await expect(bar.getByRole('button', { name: 'Valider' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('recadrage-390.png') });
  await bar.getByRole('button', { name: 'Annuler' }).click();
  await expect(cropper).toHaveCount(0);
});

test('Suppr vaut aussitôt après un recadrage validé au clavier', async ({ page }) => {
  await registerByApi(page, 'Sam Cadrage');
  const url = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 400, height: 200 }).toDataURL());
  const image = { id: randomUUID(), type: 'image', url, x: -200, y: -100, w: 400, h: 200 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Recadrer puis effacer', objects: [image] } })).json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const { canvas, point } = await openBoard(page, board.id);
  const objects = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  await canvas.click({ position: await point(image) });
  await page.getByRole('button', { name: cropTitle, exact: true }).click();
  await page.getByRole('button', { name: 'Bord gauche' }).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('image-cropper')).toHaveCount(0);
  await expect.poll(async () => (await objects())[0].w).toBe(390);
  await expect(canvas).toBeFocused();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await objects()).length).toBe(0);
});
