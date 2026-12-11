import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const label = 'Informations du post-it';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

test('a reader inspects one post-it, sees only its confirmed attribution, and returns to the canvas', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Benoît'), registerByApi(reader, 'Camille Lecture')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Intitulé importé', x: -110, y: -70, w: 220, h: 140 };
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Informations d’une note', objects: [note] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'viewer');
    const requests = [];
    const attribution = '/api/boards/' + board.id + '/note-last-editors';
    reader.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(attribution)) requests.push(url.pathname);
    });
    const url = '/?board=' + board.id + '#object=' + note.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await Promise.all([live(page), live(reader)]);
    const canvas = reader.getByTestId('board-canvas');
    const dialog = reader.getByRole('dialog', { name: label, exact: true });

    async function openInfo() {
      await canvas.press('Shift+F10');
      await reader.getByRole('menuitem', { name: label, exact: true }).press('Enter');
      await expect(dialog).toBeVisible();
    }

    await openInfo();
    await expect(dialog).toContainText('Type Post-it');
    await expect(dialog).toContainText('Libellé Intitulé importé');
    await expect(dialog.getByRole('status')).toContainText('Attribution indisponible');
    expect(requests).toEqual([attribution + '/' + note.id]);
    await reader.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(canvas).toBeFocused();

    await button(page, 'Modifier le texte').click();
    const input = page.getByTestId('canvas-text-editor');
    await input.fill('Intitulé confirmé');
    await button(page, 'Terminer').click();
    await expect(input).toHaveCount(0);
    await expect.poll(async () => {
      const read = await page.request.get('/api/boards/' + board.id);
      expect(read.ok()).toBe(true);
      return (await read.json()).objects.find(({ id }) => id === note.id)?.text;
    }).toBe('Intitulé confirmé');

    await openInfo();
    await expect(dialog).toContainText('Libellé Intitulé confirmé');
    await expect(dialog.getByRole('status')).toContainText('Anne Benoît');
    expect(requests.every(path => path === attribution + '/' + note.id)).toBe(true);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('informations-post-it.png') });

    await page.getByTestId('board-canvas').press('Delete');
    await expect(dialog).toBeHidden();
    await expect(canvas).toBeFocused();
  } finally { await readerContext.close(); }
});
