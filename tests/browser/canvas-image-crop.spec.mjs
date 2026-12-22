import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, redoReady, registerByApi, showBoardOptionsGroup, undoReady } from './support.mjs';

const cropTitle = 'Recadrer l’image';

async function boardExport(page, label) {
  await page.getByRole('button', { name: 'Options du tableau' }).click();
  const group = await showBoardOptionsGroup(page, 'Exporter');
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
    const dialog = page.getByRole('dialog', { name: cropTitle, exact: true });
    const cropFromSelection = viewer => viewer.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
      .getByRole('button', { name: cropTitle, exact: true });
    await editorBoard.canvas.click({ position: await editorBoard.point(before) });
    await cropFromSelection(page).click();
    await expect(dialog.getByTestId('image-crop-preview').locator('img')).toHaveAttribute('src', original);
    await dialog.getByRole('spinbutton', { name: 'Largeur', exact: true }).fill('20');
    await dialog.getByRole('spinbutton', { name: 'Gauche', exact: true }).fill('20');
    await page.screenshot({ path: artifacts.outputPath('recadrage-image.png'), animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Appliquer le recadrage', exact: true }).click();
    await expect(dialog).toHaveCount(0);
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
    await expect(dialog.getByRole('spinbutton', { name: 'Gauche', exact: true })).toHaveValue('20');
    await expect(dialog.getByTestId('image-crop-preview').locator('img')).toHaveAttribute('src', original);
    await dialog.getByRole('button', { name: 'Restaurer l’image entière', exact: true }).click();
    await dialog.getByRole('button', { name: 'Appliquer le recadrage', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await liveObject(reader)).url).toBe(original);
    await readerBoard.canvas.click({ position: await readerBoard.point(await liveObject(reader)), button: 'right' });
    await expect(reader.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
    await expect(reader.getByRole('menuitem', { name: cropTitle, exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await expect(reader.getByRole('button', { name: cropTitle, exact: true })).toHaveCount(0);

    await grantByApi(page, boardId, email, 'editor');
    await cropFromSelection(reader).click({ timeout: 7_500 });
    const editorDialog = reader.getByRole('dialog', { name: cropTitle, exact: true });
    await expect(editorDialog.getByTestId('image-crop-preview').locator('img')).toHaveAttribute('src', original);
    await grantByApi(page, boardId, email, 'viewer');
    await expect(editorDialog).toHaveCount(0);
    await expect(reader.locator(`img[src="${original}"]`)).toHaveCount(0);
  } finally { await readerContext.close(); }
});
