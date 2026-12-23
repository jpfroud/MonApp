import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('passer sur un post-it propose d’y réagir sans le choisir ; un lecteur n’a pas le bouton', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Camille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -80, y: -80, w: 160, h: 160 };
  const shape = { id: randomUUID(), type: 'rect', text: '', x: 200, y: -80, w: 160, h: 160 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Survol', objects: [note, shape] } })).json();
  const path = `/api/boards/${board.id}`;
  await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  const open = async tab => {
    await tab.goto(`/?board=${board.id}`);
    await expect(tab.locator('#connection-status')).toContainText('En direct');
    const box = await tab.getByTestId('board-canvas').boundingBox();
    return (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  const at = await open(page);
  const react = page.getByRole('button', { name: 'Réagir au post-it', exact: true });
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await page.mouse.move(...at(280, 0));
  await expect(react).toHaveCount(0);
  await page.mouse.move(...at(0, 0));
  await expect(react).toBeVisible();
  await page.mouse.move(...at(-78, -78), { steps: 5 });
  await react.click();
  const picker = page.getByRole('button', { name: /^J’adore/u });
  await expect(picker).toBeVisible();
  await expect(react).toHaveAttribute('aria-expanded', 'true');
  // La palette ne cache pas la note.
  const shown = await picker.boundingBox();
  expect(shown.y + shown.height).toBeLessThan(at(0, -80)[1]);
  await expect(bar).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('reagir-au-survol.png') });
  await picker.click();
  await expect(picker).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);

  // La vue qui bouge referme la palette, qui ne serait plus à sa place.
  await page.mouse.move(...at(0, 10));
  await react.click();
  await expect(picker).toBeVisible();
  await page.mouse.move(...at(280, 200));
  await page.mouse.wheel(0, 120);
  await expect(picker).toHaveCount(0);
  await page.mouse.wheel(0, -120);

  // Choisi, le post-it a la commande dans sa barre.
  await page.mouse.click(...at(0, 0));
  await expect(bar).toBeVisible();
  await expect(react).toHaveCount(0);

  const reader = await browser.newPage({ baseURL });
  try {
    await grantByApi(page, board.id, await registerByApi(reader, 'Lou'), 'viewer');
    const place = await open(reader);
    await reader.mouse.move(...place(0, 0));
    await reader.mouse.move(...place(0, 5));
    await expect(reader.getByRole('button', { name: 'Réagir au post-it', exact: true })).toHaveCount(0);
  } finally { await reader.close(); }
});
