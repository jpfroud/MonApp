import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('la barre d’une zone passe d’une disposition libre à une grille, et retour', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -300, y: -200, w: 600, h: 400 };
  const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 100, h: 100, frameParentId: area.id });
  const objects = [area, note('Trois', -200, 60), note('Un', -260, -120), note('Deux', 60, -90)];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Dispositions', objects } })).json();
  await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  const layout = async () => {
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return Object.fromEntries(objects.map(object => [object.text, object.type === 'frame'
      ? [object.id, object.gridArea?.noteIds.length ?? null] : [object.x, object.y]]));
  };
  const free = await layout();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(500);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + 230, box.y + box.height / 2 + 150);

  const disposition = page.getByRole('button', { name: 'Disposition de la zone', exact: true });
  const choice = name => page.getByRole('menuitemradio', { name, exact: true });
  // L’historique s’ouvre à la réponse du serveur, pas à l’arrivée des positions.
  const answered = action => Promise.all([page.waitForResponse(response => response.url().endsWith('/area-layouts')), action()]);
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
