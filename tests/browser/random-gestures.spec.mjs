/**
 * Gestes au hasard sur des objets aux places, tailles et angles quelconques. Graines fixes : chaque passage joue les mêmes.
 * Sur la 1.0.0, la graine 7 fige la page au dixième geste, et les graines 1 et 10 perdent des étapes de l’historique.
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
  expect(problems).toEqual([]);
  expect(done).toBe(40);
});
