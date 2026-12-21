import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, expectedDownloadFilename, showObjectProperties } from './support.mjs';

test.use({ acceptDownloads: true });

const command = 'Exporter le cadre en JPEG';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('a reader exports only the selected frame branch as a cropped JPEG from properties and the palette', async ({ page: owner, browser, baseURL, browserName }) => {
  const readerContext = await browser.newContext({ baseURL, acceptDownloads: true, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Lou Responsable'), registerByApi(reader, 'Noa Lecture')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Synthèse focale', x: 120, y: 220, w: 300, h: 200 };
    const nested = { id: randomUUID(), type: 'frame', text: 'Cadre intérieur', x: 150, y: 244, w: 140, h: 115, frameParentId: frame.id };
    const block = (x, y, w, h, fill, layer, parent) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y, w, h, fill, layer, strokeWidth: 0,
      ...(parent && { frameParentId: parent.id }) });
    const interior = block(165, 265, 75, 45, '#23ac58', 1, nested);
    const exterior = block(475, 260, 50, 55, '#d62032', 1);
    const connector = { id: randomUUID(), type: 'connector', x: 175, y: 400, w: 80, h: 4,
      fromId: interior.id, toId: exterior.id, lineRoute: 'straight', lineAnchors: 'outline', lineEndArrow: 'none',
      stroke: '#272c44', strokeWidth: 5, layer: 10, frameParentId: frame.id };
    const objects = [frame, nested, interior, exterior, connector,
      block(393, 365, 72, 80, '#245adc', 1, frame), block(frame.x, frame.y, frame.w, frame.h, '#d62032', 50)];
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Atelier en images', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const path = `/api/boards/${board.id}`;

    async function scene() {
      const response = await reader.request.get(path);
      expect(response.ok()).toBe(true);
      const { revision, objects, board: { role } } = await response.json();
      expect(role).toBe('viewer');
      return { revision, objects };
    }

    async function download(action) {
      const [file] = await Promise.all([reader.waitForEvent('download'), action.click()]);
      expect(file.suggestedFilename()).toBe(expectedDownloadFilename(`${frame.text}.jpg`, browserName));
      const bytes = await readFile(await file.path());
      expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
      expect(bytes.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
      return bytes;
    }

    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const original = await scene();
    const outline = reader.getByRole('complementary', { name: 'Plan du tableau', exact: true });
    await button(outline, `${frame.text} Cadre`).click();
    const properties = await showObjectProperties(reader, 'Exporter la zone');
    const bytes = await download(button(properties, command));
    const image = await reader.evaluate(async encoded => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${encoded}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      const { naturalWidth: width, naturalHeight: height } = image;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, width, height);
      let redPixels = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset] > 160 && data[offset] > data[offset + 1] + 70 && data[offset] > data[offset + 2] + 70) redPixels += 1;
      }
      return { width, height, redPixels, pixels: [[120, 120], [580, 330], [485, 60], [460, 135]]
        .map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data)) };
    }, bytes.toString('base64'));
    expect([image.width, image.height]).toEqual([600, 400]);
    expect(image.redPixels).toBe(0);
    for (const [index, color] of [[35, 172, 88], [36, 90, 220], [255, 255, 255], [39, 44, 68]].entries()) {
      for (const [channel, value] of color.entries()) expect(Math.abs(image.pixels[index][channel] - value)).toBeLessThan(18);
    }
    await reader.getByTestId('board-canvas').press('ControlOrMeta+k');
    const palette = reader.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill(command);
    await download(button(palette, command));
    expect(await scene()).toEqual(original);
  } finally {
    await readerContext.close();
  }
});
