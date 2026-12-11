import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

for (const navigateWhileWaiting of [false, true]) {
  test(navigateWhileWaiting ? 'history recovery respects a newer canvas navigation' : 'history recovery brings the restored object into view',
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await registerByApi(page, 'Anne Reprise');
      const keep = { id: randomUUID(), type: 'sticky', text: 'Repère restant', x: -110, y: -70, w: 138, h: 96 };
      const target = { ...keep, id: randomUUID(), text: 'Note à récupérer', x: 2120, y: 540 };
      const imported = await page.request.post('/api/boards/import', { data: { name: 'Récupération du cadrage', objects: [keep, target] } });
      expect(imported.status()).toBe(201);
      const { board: { id } } = await imported.json();
      const path = '/api/boards/' + id;
      let view;
      page.on('websocket', socket => {
        if (new URL(socket.url()).pathname !== path + '/live') return;
        socket.on('framesent', ({ payload }) => {
          const message = JSON.parse(String(payload));
          if (message.type === 'view') view = message.view;
        });
      });
      await page.goto('/?board=' + id + '#object=' + target.id);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      const canvas = page.getByTestId('board-canvas');
      const bounds = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
      const distanceFrom = object => view ? Math.hypot(view.x - bounds(object).x, view.y - bounds(object).y) : Infinity;
      await expect.poll(() => distanceFrom(target)).toBeLessThan(12);
      const objectOnBoard = async () => {
        const response = await page.request.get(path);
        expect(response.ok()).toBe(true);
        return (await response.json()).objects.find(object => object.id === target.id);
      };
      await canvas.press('Delete');
      await expect.poll(objectOnBoard).toBeUndefined();
      await canvas.press('Alt+1');
      await expect.poll(() => distanceFrom(keep)).toBeLessThan(36);

      const history = page.getByRole('group', { name: 'Vues du tableau', exact: true })
        .getByRole('button', { name: 'Historique', exact: true });
      await history.click();
      await page.getByRole('combobox', { name: 'Afficher l’activité', exact: true }).selectOption('deleted');
      const recover = page.getByRole('button', { name: /^Récupérer l’objet de la révision /u });
      await expect(recover).toBeEnabled();
      if (!navigateWhileWaiting) {
        await recover.click();
        await expect.poll(objectOnBoard).toMatchObject(target);
        await expect.poll(() => distanceFrom(target)).toBeLessThan(12);
        await expect(page.getByRole('complementary', { name: 'Historique', exact: true })).toBeVisible();
        return;
      }

      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      await page.route(/\/api\/boards\/[^/]+\/history\/\d+$/u, async route => {
        if (route.request().method() === 'POST') {
          started.resolve();
          await release.promise;
        }
        await route.continue();
      });
      await recover.click();
      await started.promise;
      const before = view.zoom;
      try {
        await canvas.hover();
        await page.mouse.wheel(0, 360);
        await expect.poll(() => view.zoom).toBeLessThan(before);
      } finally { release.resolve(); }
      await expect.poll(objectOnBoard).toMatchObject(target);
      await expect(recover).toHaveCount(0);
      expect(distanceFrom(target)).toBeGreaterThan(500);
    });
}
