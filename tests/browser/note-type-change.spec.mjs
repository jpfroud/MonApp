import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

test('un post-it étiqueté change de type, ses étiquettes reviennent ; ses réactions demandent confirmation', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -60, y: -60, w: 120, h: 120, tags: ['Prioritaire'] };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Types', objects: [note] } })).json();
  const path = `/api/boards/${board.id}`;
  const object = async () => { const { type, tags = [] } = (await (await page.request.get(path)).json()).objects[0]; return { type, tags }; };
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const choose = async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Paragraphe', exact: true }).or(page.getByRole('menuitem', { name: 'Paragraphe', exact: true })).click();
  };

  await choose();
  await expect.poll(object).toEqual({ type: 'text', tags: [] });
  await expect(page.locator('.toast')).toContainText('L’étiquette est retirée. Annuler la rend.');
  await canvas.press('Control+z');
  await expect.poll(object).toEqual({ type: 'sticky', tags: ['Prioritaire'] });

  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { revision } = await (await page.request.get(path)).json();
  const react = await page.request.patch(`${path}/sticky-reactions/${note.id}`, { headers: { 'X-Canevif-Account': user.id }, data: { kind: 'love', observedRevision: revision } });
  expect(react.status(), await react.text()).toBe(200);
  const dialog = page.getByRole('dialog', { name: 'Changer le type de ce post-it ?' });
  await choose();
  await expect(dialog.getByRole('button', { name: 'Annuler', exact: true })).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('reactions-perdues.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await object()).toEqual({ type: 'sticky', tags: ['Prioritaire'] });
  await choose();
  await dialog.getByRole('button', { name: 'Changer le type', exact: true }).click();
  await expect.poll(object).toEqual({ type: 'text', tags: [] });
  await expect(page.locator('.toast')).toContainText('mais pas les réactions');
});

test('annuler un changement de type refusé ne bloque pas les étapes précédentes', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const item = { id: randomUUID(), type: 'text', text: 'Idée', x: -60, y: -20, w: 120, h: 40 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Annuler', objects: [item] } })).json();
  const path = `/api/boards/${board.id}`;
  const scene = async () => (await page.request.get(path)).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await canvas.press('Shift+ArrowDown');
  await expect.poll(async () => (await scene()).objects[0].y).toBe(-10);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Post-it carré', exact: true }).or(page.getByRole('menuitem', { name: 'Post-it carré', exact: true })).click();
  await expect.poll(async () => (await scene()).objects[0].type).toBe('sticky');

  const { user } = await (await page.request.get('/api/auth/me')).json();
  const react = await page.request.patch(`${path}/sticky-reactions/${item.id}`, { headers: { 'X-Canevif-Account': user.id },
    data: { kind: 'love', observedRevision: (await scene()).revision } });
  expect(react.status(), await react.text()).toBe(200);
  await canvas.press('Control+z');
  await expect(page.locator('.toast')).toContainText('Ce post-it contient des réactions.');
  await canvas.press('Control+z');
  await expect.poll(async () => { const { type, y } = (await scene()).objects[0]; return { type, y }; }).toEqual({ type: 'sticky', y: -20 });
});

test('un post-it étiqueté devenu paragraphe, puis complété, retrouve ses étiquettes en annulant deux fois', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -60, y: -60, w: 120, h: 120, tags: ['Prioritaire'] };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Types', objects: [note] } })).json();
  const object = async () => { const { type, text, tags = [] } = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0]; return { type, text, tags }; };
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Paragraphe', exact: true }).or(page.getByRole('menuitem', { name: 'Paragraphe', exact: true })).click();
  await expect.poll(object).toEqual({ type: 'text', text: 'Idée', tags: [] });
  await canvas.press('Enter');
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toBeFocused();
  await field.press('ControlOrMeta+End');
  await page.keyboard.type('s');
  await field.press('ControlOrMeta+Enter');
  await expect.poll(object).toEqual({ type: 'text', text: 'Idées', tags: [] });
  await canvas.press('Control+z');
  await expect.poll(object).toEqual({ type: 'text', text: 'Idée', tags: [] });
  await canvas.press('Control+z');
  await expect.poll(object).toEqual({ type: 'sticky', text: 'Idée', tags: ['Prioritaire'] });
});

test('un post-it devenu paragraphe grandit encore avec son texte', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const note = { id: randomUUID(), type: 'sticky', text: 'Une idée assez longue pour plusieurs lignes', x: -60, y: -60, w: 120, h: 120 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Taille', objects: [note] } })).json();
  const object = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0];
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Paragraphe', exact: true }).or(page.getByRole('menuitem', { name: 'Paragraphe', exact: true })).click();
  await expect.poll(async () => (await object()).type).toBe('text');
  const size = page.getByRole('spinbutton', { name: 'Taille du texte', exact: true });
  await size.fill('48');
  await size.press('Enter');
  await expect.poll(async () => (await object()).h).toBeGreaterThan(200);
});
