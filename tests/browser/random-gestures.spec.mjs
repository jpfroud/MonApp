/**
 * Gestes au hasard sur des objets aux places, tailles et angles quelconques. Graines fixes : chaque passage joue les mêmes.
 * Sur la 1.0.0, la graine 7 fige la page au dixième geste, et la graine 1 perd des étapes de l’historique.
 * Pour en jouer d’autres, plus longtemps ou sur de grands tableaux : scripts/agent/hasard.mjs.
 */
import { expect, test } from '@playwright/test';
import { playRandomly, randomScene } from './random-play.mjs';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
test.setTimeout(180_000);

for (const seed of [1, 7, 10]) test(`gestes au hasard, graine ${seed} : la page répond, rien ne se perd, tout s’annule et se rétablit`, async ({ page }) => {
  await registerByApi(page, 'Anne Hasard');
  const imported = await page.request.post('/api/boards/import', { data: { name: `Graine ${seed}`, objects: randomScene(seed, 20) } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  // Une machine d’intégration chargée répond moins vite : la seconde exigée se mesure avec la version longue.
  const { problems, done } = await playRandomly(page, { seed, steps: 40, boardId: board.id, slow: 6000 });
  // Ctrl et la molette hors du canevas changent le zoom du navigateur : Firefox le garde pour tout le site, et l’essai suivant viserait à côté.
  await page.goto('/offline.html');
  await page.evaluate(() => addEventListener('mousemove', event => { window.reached = event.clientX; }));
  /** Où arrive un pointeur envoyé à 300 : plus loin sur une page réduite, moins loin sur une page agrandie. */
  const reached = async () => {
    await page.mouse.move(200, 200);
    await page.mouse.move(300, 200);
    await expect.poll(() => page.evaluate(() => window.reached)).toBeGreaterThan(0);
    return Math.round(await page.evaluate(() => window.reached));
  };
  for (let turn = 0; turn < 20 && await reached() !== 300; turn += 1) {
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, await reached() > 300 ? -100 : 100);
    await page.keyboard.up('Control');
    await page.waitForTimeout(200);
  }
  expect(await reached(), 'zoom du navigateur').toBe(300);
  expect(problems).toEqual([]);
  expect(done).toBe(40);
});
