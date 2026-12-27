import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

// Une colonne de bilan : trois post-it de front, la place d’une rangée dessous, une autre colonne à droite.
const area = { id: randomUUID(), type: 'frame', text: 'Ce qui nous a portés', x: -400, y: -240, w: 600, h: 476 };
const beside = { id: randomUUID(), type: 'frame', text: 'Ce qui nous a freinés', x: 240, y: -240, w: 200, h: 476 };
const row = [0, 1, 2].map(index => ({ id: randomUUID(), type: 'sticky', text: `Idée ${index + 1}`, x: -368 + index * 184, y: -156, w: 168, h: 168,
  fill: '#c8edcd', frameParentId: area.id }));

async function board(page) {
  await registerByApi(page, 'Anne Bilan');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const response = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Bilan de recette',
    scene: { objects: [area, beside, ...row], textFormats: [] } } });
  expect(response.status()).toBe(201);
  const path = `/api/boards/${(await response.json()).board.id}`;
  expect((await page.request.put(`${path}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${path.split('/').at(-1)}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return async () => (await (await page.request.get(path, { headers })).json()).objects;
}

test('dans une zone dont la rangée est pleine, Tab continue dessous au lieu de sauter les colonnes voisines', async ({ page }) => {
  const objects = await board(page);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 + row[1].x + 84, box.y + box.height / 2 + row[1].y + 84);
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toHaveValue('Idée 2');
  await field.press('End');
  for (const text of ['Idée 4', 'Idée 5']) {
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await page.keyboard.insertText(text);
  }
  await page.keyboard.press('Escape');
  const added = async () => (await objects()).filter(({ text }) => ['Idée 4', 'Idée 5'].includes(text))
    .sort((a, b) => a.x - b.x).map(({ text, x, y, frameParentId }) => ({ text, x, y, frameParentId }));
  await expect.poll(added).toEqual([{ text: 'Idée 4', x: -368, y: 36, frameParentId: area.id }, { text: 'Idée 5', x: -176, y: 36, frameParentId: area.id }]);
});

for (const [name, template, first] of [['en grille', 'remue-meninges', 'Même la plus folle'], ['libre', 'bilan-equipe', 'Une aide, une décision, un bon moment']]) {
  test(`dans une zone ${name} d’un modèle, Tab remplit le post-it vide suivant au lieu d’en ajouter un`, async ({ page }) => {
    await registerByApi(page, 'Anne Modèle');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const response = await page.request.post(`/api/templates/canevif.${template}/boards`, { headers, data: { name: 'Modèle à remplir' } });
    expect(response.ok()).toBe(true);
    const { board: { id } } = await response.json();
    const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
    const before = await objects();
    const source = before.find(({ text }) => text === first);
    // La vue part du milieu de la note, à 100 %.
    expect((await page.request.put(`/api/boards/${id}/start-view`, { headers, data: { x: source.x + source.w / 2, y: source.y + source.h / 2, zoom: 1 } })).status()).toBe(200);
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    const field = page.getByTestId('canvas-text-editor');
    await expect(field).toHaveValue(first);
    await field.fill('Première');
    for (const text of ['Deuxième', 'Troisième']) {
      await field.press('Tab');
      await expect(field).toHaveValue('');
      await expect(field).toBeFocused();
      await page.keyboard.insertText(text);
    }
    await page.keyboard.press('Escape');
    const row = before.filter(({ type, frameParentId, y }) => type === 'sticky' && frameParentId === source.frameParentId && y === source.y).sort((a, b) => a.x - b.x);
    const start = row.findIndex(note => note.id === source.id);
    const written = async () => { const now = new Map((await objects()).map(object => [object.id, object.text])); return row.slice(start, start + 3).map(note => now.get(note.id)); };
    await expect.poll(written).toEqual(['Première', 'Deuxième', 'Troisième']);
    expect((await objects()).length).toBe(before.length);
  });
}

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('une note privée évite les post-it d’un modèle, et reste devant eux à la fin', async ({ page }) => {
    await registerByApi(page, 'Anne Privé');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const { board: { id } } = await (await page.request.post('/api/templates/canevif.commencer-arreter-continuer/boards', { headers, data: { name: 'Bilan privé' } })).json();
    const read = async () => (await page.request.get(`/api/boards/${id}`)).json();
    const before = (await read()).objects;
    const start = await page.request.post(`/api/boards/${id}/private-workshop`, { headers, data: { action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false } });
    expect(start.ok(), await start.text()).toBe(true);
    await page.goto(`/?board=${id}`);
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    const intro = page.getByRole('button', { name: 'J’ai compris', exact: true });
    if (await intro.count()) await intro.click();
    await page.getByRole('button', { name: 'Post-it (N)', exact: true }).click();
    await expect(page.locator('.private-note textarea')).toBeFocused();
    await page.keyboard.insertText('Trop de réunions');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Tout révéler', exact: true }).click();
    await page.getByRole('button', { name: 'Révéler', exact: true }).click();
    await expect.poll(async () => (await read()).objects.some(({ text }) => text === 'Trop de réunions')).toBe(true);
    const { objects } = await read();
    const note = objects.find(({ text }) => text === 'Trop de réunions');
    const covered = before.filter(({ type, x, y, w, h }) => type === 'sticky' && x < note.x + note.w && x + w > note.x && y < note.y + note.h && y + h > note.y);
    expect(covered).toEqual([]);
    expect(objects.every(({ layer }) => (layer ?? 0) <= (note.layer ?? 0))).toBe(true);
  });
});
