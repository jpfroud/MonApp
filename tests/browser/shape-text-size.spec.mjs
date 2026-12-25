import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const long = 'Le dossier est-il complet et signé par toutes les parties concernées ?';

test('une forme montre tout le texte saisi, et annuler une taille choisie lui rend la sienne', async ({ page }) => {
  await registerByApi(page, 'Ambre Atelier');
  const forms = [-120, 120].map((x, index) => ({ id: `forme-${index}`, type: 'rect', shape: 'rounded-rectangle', x: x - 92, y: -52, w: 184, h: 104, text: '', fill: '#ffffff' }));
  const response = await page.request.post('/api/boards/import', { data: { name: 'Texte des formes', objects: forms } });
  expect(response.status()).toBe(201);
  const { id } = (await response.json()).board;
  const path = `/api/boards/${id}`;
  expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  const at = x => [canvas.x + canvas.width / 2 + x, canvas.y + canvas.height / 2];
  const sizes = async () => (await (await page.request.get(path)).json()).objects.map(object => object.fontSize);
  const larger = page.getByRole('button', { name: 'Augmenter la taille du texte', exact: true });

  await page.mouse.dblclick(...at(-120));
  const editor = page.locator('.canevif-canvas__editor');
  await expect(editor).toBeFocused();
  await page.keyboard.type(long);
  // Le champ suit la taille qui montre tout : rien n’y défile.
  await expect.poll(() => editor.evaluate(field => parseFloat(getComputedStyle(field).fontSize))).toBeLessThan(17);
  expect(await editor.evaluate(field => field.scrollHeight - field.clientHeight)).toBeLessThanOrEqual(2);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await page.request.get(path)).json()).objects[0].text).toBe(long);
  expect(await sizes()).toEqual([undefined, undefined]);

  await larger.click();
  await expect.poll(async () => (await sizes())[0]).toBeGreaterThan(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(sizes).toEqual([undefined, undefined]);

  // À plusieurs, l’annulation rend aussi à chacune sa taille.
  await page.mouse.click(...at(120), { modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+a');
  await larger.click();
  await expect.poll(async () => (await sizes()).every(Number.isFinite)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(sizes).toEqual([undefined, undefined]);
});

test('« Auto » rend à une forme, puis à plusieurs, la taille qui suit la place', async ({ page }) => {
  await registerByApi(page, 'Ambre Auto');
  const forms = [-120, 120].map((x, index) => ({ id: `auto-${index}`, type: 'rect', shape: 'rounded-rectangle', x: x - 92, y: -52, w: 184, h: 104, text: 'Court', fontSize: 30 + index * 10, fill: '#ffffff' }));
  const response = await page.request.post('/api/boards/import', { data: { name: 'Taille automatique', objects: forms } });
  expect(response.status()).toBe(201);
  const path = `/api/boards/${(await response.json()).board.id}`;
  expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto('/?board=' + path.split('/').at(-1));
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  const at = x => [canvas.x + canvas.width / 2 + x, canvas.y + canvas.height / 2];
  const sizes = async () => (await (await page.request.get(path)).json()).objects.map(object => object.fontSize);
  const field = page.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  const auto = page.getByRole('menuitemradio', { name: 'Ajuster automatiquement la taille du texte', exact: true });

  await page.mouse.click(...at(-120));
  await expect(field).toHaveValue('30');
  await field.click();
  await auto.click();
  await expect.poll(sizes).toEqual([undefined, 40]);
  await expect(field).toHaveAttribute('placeholder', 'Auto');
  await field.click();
  await expect(auto).toHaveAttribute('aria-checked', 'true');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-auto.png' });
  await page.keyboard.press('Escape');

  await page.mouse.click(...at(120));
  await page.keyboard.press('ControlOrMeta+a');
  await expect(field).toHaveAttribute('placeholder', '–');
  await field.click();
  await auto.click();
  await expect.poll(sizes).toEqual([undefined, undefined]);
  await expect(field).toHaveAttribute('placeholder', 'Auto');
});
