import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';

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
