import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';
import { announced } from './announcement-support.mjs';

test('a reader hears the kind counts and selected text within the active canvas frame', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Canevas'), registerByApi(reader, 'Raoul Lecteur')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Atelier Azur', x: -420, y: -210, w: 330, h: 270 };
    const label = 'Conserver les détails de cette idée pendant la relecture. '.repeat(3) + 'Dernière phrase à annoncer dans son intégralité.';
    const note = { id: randomUUID(), type: 'sticky', text: label, x: -396, y: -140, w: 145, h: 95, frameParentId: frame.id };
    const paragraph = { id: randomUUID(), type: 'text', text: 'Texte ailleurs', x: 80, y: -87, w: 153, h: 65 };
    const transparent = { ...note, id: randomUUID(), text: 'Hors lecture', opacity: 0 };
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Annonces du canevas', objects: [frame, note, paragraph, transparent] },
    });
    expect(created.status()).toBe(201);
    const { board: { id } } = await created.json();
    await grantByApi(page, id, readerEmail, 'viewer');
    const path = '/api/boards/' + id;
    const revision = async () => (await (await page.request.get(path)).json()).revision;
    const initial = await revision();
    const writes = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== path + '/live') return;
      socket.on('framesent', ({ payload }) => {
        const command = JSON.parse(String(payload));
        if (command.type.startsWith('op')) writes.push(command.type);
      });
    });
    await reader.goto('/?board=' + id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const canvas = reader.getByTestId('board-canvas');
    const announcement = reader.getByTestId('canvas-object-announcement');
    await expect(announcement).toHaveAttribute('aria-live', 'polite');
    await canvas.press('Alt+KeyI');
    await expect(announcement).toHaveText('3 objets accessibles dans cette vue. Post-it (1), Textes (1) et Zones (1).');
    await canvas.press('Alt+KeyC');
    await expect(announcement).toHaveText('Aucun objet accessible sélectionné.');
    await canvas.press('Alt+Home');
    await canvas.press('Alt+KeyH');
    await expect(announcement).toHaveText('Dans la zone « Atelier Azur ».');
    await canvas.press('Alt+KeyI');
    await expect(announcement).toHaveText('1 objet accessible dans cette vue. Post-it (1).');
    await canvas.press('Alt+KeyD');
    await expect(announcement).toHaveText(/^Post-it(?:, couleur [^.]+)?\. Conserver les détails.+… Position -396, -140\.$/u);
    await canvas.press('Alt+KeyC');
    await expect(announcement).toHaveText('Post-it. ' + label);
    await expect(canvas).toBeFocused();
    expect(await revision()).toBe(initial);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});
