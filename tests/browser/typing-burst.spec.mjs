import { expect, test } from '@playwright/test';
import { gridAreaByApi, openAtStartView, registerByApi, slowReceipts } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(2);
const note = { id: 'note', type: 'sticky', x: -260, y: -100, w: 200, h: 200, text: 'Première', color: '#ffeb84', fontSize: 26 };
const node = { id: 'note', type: 'rect', shape: 'rounded-rectangle', text: 'Première', x: -250, y: -40, w: 180, h: 80, mindMapParentId: null };

for (const [name, source, grid] of [['une note', note], ['une note d’une zone en grille', note, true], ['un nœud de carte mentale', node]]) {
  test(`${name} puis Tab, sans cesser de taper : chaque lettre arrive dans la suite, dans l’ordre`, async ({ page }) => {
    const network = await slowReceipts(page);
    await registerByApi(page, 'Anne Rafale');
    const response = await page.request.post('/api/boards/import', { data: { name: 'Frappe sans pause', objects: [source] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    if (grid) await gridAreaByApi(page, board.id, [source.id], { x: -280, y: -160, w: 640, text: 'Zone' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openAtStartView(page, board.id);
    const area = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(area.x + area.width / 2 - 160, area.y + area.height / 2);
    await expect(editor(page)).toHaveValue('Première');
    await expect(editor(page)).toBeFocused();
    // La réponse du serveur tombe chaque fois à un autre moment de la frappe.
    for (const delay of [5, 14, 23, 32]) {
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+b');
      network.hold();
      await page.keyboard.press('Tab');
      await expect.poll(network.waiting).toBeGreaterThan(0);
      const typing = page.keyboard.type(letters, { delay: 1 });
      await page.waitForTimeout(delay);
      network.resume();
      await typing;
      await expect(editor(page)).toHaveValue(letters);
    }
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects
      .filter(({ type }) => type === source.type).map(({ text }) => text)).toEqual(['Première', letters, letters, letters, letters]);
  });
}
