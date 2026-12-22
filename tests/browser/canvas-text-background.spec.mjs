import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { chooseContextCommand, contextCommand, grantByApi, registerByApi } from './support.mjs';

test('a member chooses and removes a text background with undo, redo, and a selected SVG', async ({ page, browser, baseURL }) => {
  const audience = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const reader = await audience.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne'), registerByApi(reader, 'Camille')]);
    const label = { id: randomUUID(), type: 'text', text: 'TitreColoré', x: -180, y: -70, w: 360, h: 140,
      fill: '#f4104e', rotation: 20, rotationActive: true };
    const excluded = { ...label, id: randomUUID(), x: 290, text: 'TexteExclu' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Fond de texte', objects: [label, excluded] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'viewer');
    const url = '/?board=' + board.id + '#object=' + label.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    const backgrounds = view => view.getByRole('button', { name: 'Arrière-plan du texte', exact: true });
    const choose = backgrounds(page);
    const pick = async color => {
      await choose.click();
      await page.getByRole('group', { name: 'Arrière-plan du texte', exact: true }).getByRole('button', { name: color, exact: true }).click();
      await expect(choose).toHaveAttribute('aria-expanded', 'false');
    };
    const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
    const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
    const readCanvas = reader.getByTestId('board-canvas');
    const paint = () => readCanvas.evaluate(element => {
      const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] === 0xbd && pixels[index + 1] === 0xe9 && pixels[index + 2] === 0xe1) return true;
      }
      return false;
    });
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(backgrounds(reader)).toHaveCount(0);

    await pick('Appliquer la couleur Menthe');
    await expect.poll(paint).toBe(true);
    await expect(choose).toHaveAccessibleDescription('Couleur actuelle menthe.');
    await undo.click();
    await expect.poll(paint).toBe(false);
    await expect(choose).toHaveAccessibleDescription('Sans couleur.');
    await redo.click();
    await expect.poll(paint).toBe(true);
    await expect(choose).toHaveAccessibleDescription('Couleur actuelle menthe.');
    await pick('Transparent');
    await expect.poll(paint).toBe(false);
    await undo.click();
    await expect.poll(paint).toBe(true);
    await expect(choose).toHaveAccessibleDescription('Couleur actuelle menthe.');
    const canonical = await (await page.request.get('/api/boards/' + board.id)).json();
    expect(canonical.objects).toEqual(expect.arrayContaining([label, excluded]));

    await readCanvas.press('Shift+F10');
    const actions = reader.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await expect(await contextCommand(actions, 'Image PNG')).toBeVisible();
    const [download] = await Promise.all([reader.waitForEvent('download'), chooseContextCommand(actions, 'Image SVG')]);
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('fill="#bde9e1"');
    expect(svg).toMatch(/rotate\(20 .*<rect[^>]*fill="#bde9e1"/u);
    expect(svg).toContain('TitreColoré');
    expect(svg).not.toContain('TexteExclu');
    expect(svg).not.toContain('#f4104e');
  } finally { await audience.close(); }
});

test('renders a confirmed background after opening and reloading the member canvas', async ({ browser }) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const author = await browser.newContext({ baseURL: app.url });
  const audience = await browser.newContext({ baseURL: app.url });
  try {
    const page = await author.newPage(), reader = await audience.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne'), registerByApi(reader, 'Camille')]);
    const text = { id: randomUUID(), type: 'text', text: 'Titre confirmé', x: -180, y: -70, w: 320, h: 100,
      fill: '#f4104e', rotation: 20, rotationActive: true };
    const historical = { id: randomUUID(), type: 'text', text: 'Ancien fill', x: -180, y: 110, w: 320, h: 100, fill: text.fill };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Fond de texte', objects: [text, historical] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const db = new DatabaseSync(database.path);
    try {
      db.prepare(`INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color)
        SELECT board_id, id, created_revision, 0, '#132133' FROM board_objects WHERE board_id = ? AND id = ?`).run(board.id, text.id);
    } finally { db.close(); }
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await reader.goto('/?board=' + board.id + '#object=' + text.id);
    const canvas = reader.getByTestId('board-canvas');
    const renderedColors = () => canvas.evaluate(element => {
      const { width, height } = element;
      const pixels = element.getContext('2d').getImageData(0, 0, width, height).data;
      let background = 0, historical = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]];
        if (r === 0x13 && g === 0x21 && b === 0x33) background++;
        if (r === 0xf4 && g === 0x10 && b === 0x4e) historical++;
      }
      return { hasBackground: background >= 500, historical };
    });
    await expect.poll(renderedColors).toEqual({ hasBackground: true, historical: 0 });
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(renderedColors).toEqual({ hasBackground: true, historical: 0 });
  } finally {
    try { await Promise.all([author.close(), audience.close()]); }
    finally { try { await app.close(); } finally { await database.close(); } }
  }
});
