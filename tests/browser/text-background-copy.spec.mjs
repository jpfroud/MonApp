// Le fond d’un texte suit sa copie : dupliquée, collée, ou coupée puis collée.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

for (const [name, keys, count, bold] of [['Ctrl+D', ['Control+d'], 2], ['Ctrl+C puis Ctrl+V', ['Control+c', 'Control+v'], 2], ['Ctrl+C puis Ctrl+V, en gras', ['Control+c', 'Control+v'], 2, true], ['Ctrl+X puis Ctrl+V', ['Control+x', 'Control+v'], 1]]) {
  test(`${name} garde le fond du texte, et s’annule en une fois`, async ({ page }) => {
    let backgrounds = new Map(), objects = new Map();
    const apply = op => {
      if (op.kind === 'create') objects.set(op.object.id, op.object);
      if (op.kind === 'delete') { objects.delete(op.objectId); backgrounds.delete(op.objectId); }
    };
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'snapshot') { objects = new Map(message.objects.map(object => [object.id, object])); backgrounds = new Map((message.textBackgrounds ?? []).map(({ objectId, color }) => [objectId, color])); }
      for (const entry of message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : []) {
        apply(entry.op);
        if (entry.textBackground !== undefined) { if (entry.textBackground) backgrounds.set(entry.op.objectId, entry.textBackground); else backgrounds.delete(entry.op.objectId); }
      }
    }));
    await registerByApi(page, 'Anne Fond');
    const text = { id: randomUUID(), type: 'text', x: -300, y: -60, w: 260, h: 60, text: 'Titre coloré' };
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Fonds copiés', objects: [text] } })).json();
    await openAtStartView(page, board.id);
    const box = await page.getByTestId('board-canvas').boundingBox();
    const at = [box.x + box.width / 2 - 250, box.y + box.height / 2 - 40];
    if (bold) {
      await page.mouse.dblclick(...at);
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+b');
      await page.keyboard.press('Escape');
      await undoReady(page);
      await page.keyboard.press('Escape');
    }
    await page.mouse.click(...at);
    await page.getByRole('button', { name: 'Arrière-plan du texte', exact: true }).click();
    await page.getByRole('group', { name: 'Arrière-plan du texte', exact: true }).getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true }).click();
    const seen = () => [...objects.keys()].map(id => backgrounds.get(id) ?? null);
    await expect.poll(seen).toEqual(['#bde9e1']);
    await page.keyboard.press('Escape');
    await page.mouse.click(...at);
    for (const key of keys) {
      await page.keyboard.press(key);
      if (key === 'Control+x') await expect.poll(seen).toEqual([]);
      if (key !== keys.at(-1)) await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2 + 150);
    }
    const all = Array(count).fill('#bde9e1');
    await expect.poll(seen).toEqual(all);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(seen).toEqual(all.slice(1));
    await redoReady(page);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(seen).toEqual(all);
    await page.waitForTimeout(500);
    expect(seen()).toEqual(all);
  });
}
