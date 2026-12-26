import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

const picture = page => page.evaluate(() => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 400 });
  const context = canvas.getContext('2d');
  context.fillStyle = '#2f7d6d';
  context.fillRect(0, 0, 600, 400);
  context.fillStyle = '#f4c542';
  context.fillRect(200, 100, 200, 200);
  return canvas.toDataURL('image/png');
});

async function boardWith(page, objects) {
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Images', objects } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id: board.id, at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y] };
}

test('un double-clic ouvre l’image en grand, pour un lecteur aussi', async ({ page, browser, baseURL }, info) => {
  await registerByApi(page, 'Nour');
  const image = { id: randomUUID(), type: 'image', x: -150, y: -100, w: 300, h: 200, url: await picture(page), text: 'Façade nord', imageAlt: 'Un mur vert' };
  const { id, at } = await boardWith(page, [image]);
  const viewer = page.getByRole('dialog', { name: 'Image en grand' });
  let chooser = false;
  page.on('filechooser', () => { chooser = true; });

  await page.mouse.dblclick(...at(-40, -20));
  await expect(viewer.getByRole('img', { name: 'Un mur vert' })).toBeVisible();
  await expect(viewer.getByText('Façade nord')).toBeVisible();
  await expect.poll(async () => (await viewer.getByRole('img').boundingBox()).width).toBeGreaterThan(600);
  await page.screenshot({ path: info.outputPath('en-grand.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await viewer.getByRole('img').boundingBox()).width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath('en-grand-390.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  // Une touche du tableau n’agit pas derrière la vue.
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  expect(chooser).toBe(false);
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).objects).toHaveLength(1);

  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    await grantByApi(page, id, await registerByApi(reader, 'Lecture'), 'viewer');
    await openAtStartView(reader, id, undefined, page);
    const box = await reader.getByTestId('board-canvas').boundingBox();
    const center = [box.x + box.width / 2, box.y + box.height / 2];
    await reader.mouse.move(center[0], center[1] + 85);
    await expect(reader.getByRole('button', { name: 'Modifier la légende' })).toHaveCount(0);
    await reader.mouse.dblclick(...center);
    await expect(reader.getByRole('dialog', { name: 'Image en grand' })).toBeVisible();
    await reader.mouse.click(5, 400);
    await expect(reader.getByRole('dialog', { name: 'Image en grand' })).toHaveCount(0);
    await reader.mouse.click(...center, { button: 'right' });
    const folder = reader.getByRole('menuitem', { name: 'Ajouter du contenu' });
    if (await folder.count()) await folder.click();
    await reader.getByRole('menuitem', { name: 'Voir en grand' }).click();
    await expect(reader.getByRole('dialog', { name: 'Image en grand' })).toBeVisible();
  } finally { await context.close(); }
});

test('le crayon de la légende paraît au survol et ouvre la modification', async ({ page }, info) => {
  await registerByApi(page, 'Sacha');
  const url = await picture(page);
  const image = { id: randomUUID(), type: 'image', x: -150, y: -100, w: 300, h: 200, url, text: 'Façade nord' };
  const bare = { ...image, id: randomUUID(), x: 260, text: undefined };
  const { id, at } = await boardWith(page, [image, bare]);
  const pencil = page.locator('.caption-pencil');
  await page.mouse.move(...at(-300, 0));
  await expect(pencil).toHaveCount(0);
  await page.mouse.move(...at(0, 0));
  await expect(pencil).toBeVisible();
  const box = await pencil.boundingBox();
  const [left, top] = at(150, 100);
  expect(box.x + box.width).toBeLessThanOrEqual(left);
  expect(box.y + box.height).toBeLessThanOrEqual(top);
  await page.screenshot({ path: info.outputPath('crayon.png') });
  // Une image sans légende n’a pas de crayon.
  await page.mouse.move(...at(400, 0));
  await expect(pencil).toHaveCount(0);
  await page.mouse.move(...at(0, 0));
  await page.mouse.move(box.x + 14, box.y + 14, { steps: 4 });
  await pencil.click();
  await expect(page.getByRole('textbox', { name: 'Légende' })).toBeFocused();
  await expect(pencil).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Façade sud');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === image.id).text).toBe('Façade sud');
});
