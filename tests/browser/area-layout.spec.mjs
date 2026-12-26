import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('la barre d’une zone passe d’une disposition libre à une grille, et retour', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -300, y: -200, w: 600, h: 400 };
  const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 100, h: 100, frameParentId: area.id });
  const objects = [area, note('Trois', -200, 60), note('Un', -260, -120), note('Deux', 60, -90)];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Dispositions', objects } })).json();
  const layout = async () => {
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return Object.fromEntries(objects.map(object => [object.text, object.type === 'frame'
      ? [object.id, object.gridArea?.noteIds.length ?? null] : [object.x, object.y]]));
  };
  const free = await layout();
  // Dernière révision reçue par la page.
  let received = 0;
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const message = JSON.parse(String(payload));
    for (const { revision } of message.operations ?? [message]) if (revision > received) received = revision;
  }));
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + 230, box.y + box.height / 2 + 150);

  const disposition = page.getByRole('button', { name: 'Disposition de la zone', exact: true });
  const choice = name => page.getByRole('menuitemradio', { name, exact: true });
  // Un appui avant la réponse du serveur ou avant l’arrivée des positions est refusé : attendre les deux, puis la fin du grisé.
  const history = ['Annuler (Ctrl+Z)', 'Rétablir (Ctrl+Maj+Z)'].map(name => page.getByRole('button', { name, exact: true }));
  const answered = async action => {
    const [answer] = await Promise.all([page.waitForResponse(response => response.url().endsWith('/area-layouts')), action()]);
    const { receipt } = await answer.json();
    expect(receipt.lastRevision).toBeGreaterThan(0);
    await expect.poll(() => received).toBeGreaterThanOrEqual(receipt.lastRevision);
    await expect.poll(async () => (await Promise.all(history.map(command => command.isEnabled()))).includes(true)).toBe(true);
  };
  await disposition.click();
  await expect(choice('Disposition libre')).toHaveAttribute('aria-checked', 'true');
  await answered(() => choice('Disposition en grille').click());
  const grid = { Idées: [area.id, 3], Un: [-280, -180], Deux: [-156, -180], Trois: [-32, -180] };
  await expect.poll(layout).toEqual(grid);
  await page.screenshot({ path: test.info().outputPath('grille.png') });

  await disposition.click();
  await expect(choice('Disposition en grille')).toHaveAttribute('aria-checked', 'true');
  await answered(() => choice('Disposition libre').click());
  await expect.poll(layout).toEqual({ ...grid, Idées: [area.id, null] });
  await answered(() => page.keyboard.press('Control+z'));
  await expect.poll(layout).toEqual(grid);
  await answered(() => page.keyboard.press('Control+z'));
  await expect.poll(layout).toEqual(free);
  await answered(() => page.keyboard.press('Control+y'));
  await expect.poll(layout).toEqual(grid);
});
