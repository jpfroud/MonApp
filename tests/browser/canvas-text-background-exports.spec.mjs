import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { contextCommand, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const inFrame = '#2070c0';
const outside = '#bd3456';
const historical = '#17a830';

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
  return readFile(await file.path());
}

function firstPdfRaster(bytes) {
  const pdf = bytes.toString('latin1');
  expect(pdf).toMatch(/^%PDF-/u);
  const image = /<<\s*\/Type\s*\/XObject\s*\/Subtype\s*\/Image\b([^>]*?)>>\s*stream\r?\n/u.exec(pdf);
  expect(image?.[1]).toContain('/DCTDecode');
  const start = image.index + image[0].length;
  const length = Number(/\/Length\s+(\d+)/u.exec(image[1])?.[1]);
  return bytes.subarray(start, start + length);
}

async function paintedColors(page, bytes, format) {
  return page.evaluate(async ({ pixels, type, colors }) => {
    const image = new Image();
    image.src = `data:image/${type};base64,${pixels}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const targets = colors.map(hex => [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16)));
    const hits = targets.map(() => 0);
    for (let index = 0; index < data.length; index += 4) {
      for (let target = 0; target < targets.length; target++) {
        const [r, g, b] = targets[target];
        if (Math.abs(data[index] - r) <= 8 && Math.abs(data[index + 1] - g) <= 8 && Math.abs(data[index + 2] - b) <= 8) hits[target]++;
      }
    }
    return hits.map(count => count > 200);
  }, { pixels: bytes.toString('base64'), type: format, colors: [inFrame, outside, historical] });
}

async function holdRaster(page, mime) {
  await page.evaluate(expected => {
    const prototype = HTMLCanvasElement.prototype;
    const encode = prototype.toBlob;
    window.releaseExportRaster = undefined;
    prototype.toBlob = function (callback, type, quality) {
      if (this.isConnected || type !== expected) return encode.call(this, callback, type, quality);
      prototype.toBlob = encode;
      window.releaseExportRaster = () => encode.call(this, callback, type, quality);
    };
  }, mime);
  return {
    wait: () => expect.poll(() => page.evaluate(() => typeof window.releaseExportRaster)).toBe('function'),
    resume: () => page.evaluate(() => window.releaseExportRaster()),
  };
}

test('member board, frame and selection exports include only the confirmed text backgrounds in their scene', async ({ browser }) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const context = await browser.newContext({ baseURL: app.url, acceptDownloads: true });
  let editor;
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Anne Exports');
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone de couleur', x: -250, y: -170, w: 500, h: 340 };
    const title = { id: randomUUID(), type: 'text', text: 'TitreDuCadre', x: -185, y: -95, w: 200, h: 90, frameParentId: frame.id, fill: historical };
    const free = { id: randomUUID(), type: 'text', text: 'HorsDuCadre', x: 470, y: -125, w: 230, h: 120, fill: historical };
    const plain = { ...title, id: randomUUID(), text: 'RemplissageAncien', x: -130, y: 30 };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Fonds confirmés', objects: [frame, title, free, plain] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const db = new DatabaseSync(database.path);
    try {
      const seed = db.prepare(`INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color)
        SELECT board_id, id, created_revision, 0, ? FROM board_objects WHERE board_id = ? AND id = ?`);
      expect(seed.run(inFrame, board.id, title.id).changes).toBe(1);
      expect(seed.run(outside, board.id, free.id).changes).toBe(1);
    } finally { db.close(); }
    await page.addInitScript(objectId => {
      const Socket = window.WebSocket;
      window.WebSocket = class extends Socket {
        constructor(...args) {
          super(...args);
          if (!new URL(this.url).pathname.endsWith('/live')) return;
          this.addEventListener('message', event => {
            if (typeof event.data !== 'string') return;
            const message = JSON.parse(event.data);
            if (message.op?.objectId === objectId && Object.hasOwn(message, 'textBackground')) {
              window.observedExportBackground = message.textBackground;
            }
          });
        }
      };
    }, free.id);
    await page.goto(`/?board=${board.id}#object=${frame.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const properties = await showObjectProperties(page, 'Exporter la zone');
    await expect(button(properties, 'Exporter la zone en JPEG')).toBeVisible();
    const boardAction = async name => {
      await button(page, 'Options du tableau').click();
      return button(await showBoardOptionsGroup(page, 'Exporter'), name);
    };
    const exportBoard = async name => download(page, await boardAction(name));

    const boardSvg = (await exportBoard('Exporter en SVG')).toString('utf8');
    const frameSvg = (await download(page, button(properties, 'Exporter la zone en SVG'))).toString('utf8');
    expect(boardSvg).toContain(`fill="${inFrame}"`);
    expect(boardSvg).toContain(`fill="${outside}"`);
    expect(frameSvg).toContain(`fill="${inFrame}"`);
    expect(frameSvg).not.toContain(outside);
    expect(frameSvg).not.toContain('HorsDuCadre');
    expect(frameSvg).not.toContain(historical);
    expect(boardSvg).not.toContain(historical);

    expect(await paintedColors(page, await exportBoard('Exporter en PNG'), 'png')).toEqual([true, true, false]);
    expect(await paintedColors(page, await download(page, button(properties, 'Exporter la zone en JPEG')), 'jpeg')).toEqual([true, false, false]);
    await page.getByTestId('board-canvas').press('Shift+F10');
    const selection = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    expect(await paintedColors(page, await download(page, await contextCommand(selection, 'Image PNG')), 'png'))
      .toEqual([true, false, false]);

    editor = await context.newPage();
    await editor.addInitScript(() => {
      const native = window.requestAnimationFrame;
      let holding = false;
      const held = [];
      window.requestAnimationFrame = callback => native.call(window, time => {
        if (holding) held.push(() => callback(time));
        else callback(time);
      });
      window.holdExportEditorFrames = () => { holding = true; };
      window.releaseExportEditorFrames = () => {
        holding = false;
        window.requestAnimationFrame = native;
        held.splice(0).forEach(callback => callback());
      };
    });
    await editor.goto(`/?board=${board.id}#object=${free.id}`);
    const palette = editor.getByRole('button', { name: 'Arrière-plan du texte', exact: true });
    await expect(palette).toHaveAccessibleDescription(`Couleur actuelle ${outside}.`);
    // WebKit can delay repaint callbacks on the editor while another tab
    // exports. A confirmed background must reach its control before another write.
    await editor.evaluate(() => window.holdExportEditorFrames());
    const changeOutside = async (value, name) => {
      await palette.click();
      await editor.getByRole('group', { name: 'Arrière-plan du texte', exact: true }).getByRole('button', { name: `Appliquer la couleur ${name}`, exact: true }).click();
      await expect.poll(() => page.evaluate(() => window.observedExportBackground)).toBe(value);
      await expect(palette).toHaveAccessibleDescription(`Couleur actuelle ${name.toLowerCase()}.`);
      await expect(palette).toBeEnabled();
    };
    const pendingPdf = await holdRaster(page, 'image/jpeg');
    const [downloadedPdf] = await Promise.all([
      page.waitForEvent('download'),
      (async () => {
        await (await boardAction('Exporter les zones en PDF')).click();
        await pendingPdf.wait();
        await changeOutside('#d8d2fc', 'Lilas');
        await pendingPdf.resume();
      })(),
    ]);
    const zonesPdf = firstPdfRaster(await readFile(await downloadedPdf.path()));
    const framePdf = firstPdfRaster(await download(page, button(properties, 'Exporter les zones sélectionnées en PDF')));
    for (const pdf of [zonesPdf, framePdf]) {
      expect(await paintedColors(page, pdf, 'jpeg')).toEqual([true, false, false]);
    }

    const unwanted = [];
    page.on('download', file => unwanted.push(file.suggestedFilename()));
    const pendingPng = await holdRaster(page, 'image/png');
    await (await boardAction('Exporter en PNG')).click();
    await pendingPng.wait();
    await changeOutside('#f9e1a9', 'Sable');
    await pendingPng.resume();
    await expect(page.getByText('Le tableau ou ses fonds de texte ont changé pendant cet export.', { exact: false })).toBeVisible();
    expect(unwanted).toEqual([]);
  } finally {
    await editor?.evaluate(() => window.releaseExportEditorFrames?.()).catch(() => undefined);
    try { await context.close(); }
    finally { try { await app.close(); } finally { await database.close(); } }
  }
});
