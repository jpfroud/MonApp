import { expect, test } from '@playwright/test';
import { areaBoard, canvas, gridOf } from './area-board-support.mjs';
import { withoutGuides } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

const editor = page => page.getByTestId('canvas-text-editor');

async function start(page, answer) {
  const { area, objects } = gridOf('Grille', -300, -190, 600, ['Déjà là']);
  const board = await areaBoard(page, { objects, gridAreas: [area] }, { x: 0, y: 0, zoom: 1 });
  await page.route(url => url.pathname.endsWith('/grid-areas'), async route => {
    await new Promise(resolve => { setTimeout(resolve, 1200); });
    await answer(route);
  });
  await page.mouse.dblclick(...await board.point({ x: 150, y: -60 }));
  // « n », « o » et « t » choisissent un outil quand le tableau a le clavier.
  await page.keyboard.type('note tout');
  return async () => (await board.archive()).objects.filter(({ type }) => type === 'sticky').map(({ text }) => text).sort();
}

test('écrire aussitôt après un double-clic dans une grille ne perd aucune lettre', async ({ page }) => {
  const texts = await start(page, route => route.continue());
  await expect(editor(page)).toHaveValue('note tout');
  await page.keyboard.type(' ici');
  await page.keyboard.press('Escape');
  await expect.poll(texts).toEqual(['Déjà là', 'note tout ici']);
  await expect(page.getByRole('button', { name: /^Sélection/u }).first()).toHaveAttribute('aria-pressed', 'true');
});

test('un post-it refusé par la grille rend ce qui était déjà tapé', async ({ page }) => {
  const texts = await start(page, route => route.fulfill({ status: 403, json: { code: 'forbidden', message: 'Refusé pour l’essai.' } }));
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('note tout');
  expect(await texts()).toEqual(['Déjà là']);
});
