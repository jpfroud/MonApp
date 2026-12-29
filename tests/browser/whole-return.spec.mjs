// Supprimer puis annuler, à l’écran : l’objet revient avec ce qui lui était lié.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { gridAreaByApi, openAtStartView, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';
import { item } from './undo-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

async function open(page, objects) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Retour', objects } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  return { id: board.id, ownerId: board.ownerId, read, at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    async undo() { await undoReady(page); await page.keyboard.press('Control+z'); }, async redo() { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}

test('une image recadrée, supprimée puis remise, garde son original et son recadrage s’annule encore', async ({ page }) => {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [400, 200];
    const context = canvas.getContext('2d');
    for (let x = 0; x < 8; x += 1) { context.fillStyle = `hsl(${x * 45} 65% 50%)`; context.fillRect(x * 50, 0, 50, 200); }
    return canvas.toDataURL();
  });
  const image = item('image', -200, -100, 400, 200, { url });
  const f = await open(page, [image]);
  const width = async () => Math.round((await f.read())[0]?.w ?? 0);
  const start = page.getByRole('button', { name: 'Recadrer l’image', exact: true });
  const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
  await page.mouse.click(...f.at(0, 0));
  await start.click();
  await page.getByRole('button', { name: 'Bord gauche' }).focus();
  for (let step = 0; step < 20; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await expect(bar.getByText('200 × 200 px')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(width).toBe(200);
  // Le clavier est revenu de lui-même au tableau : effacer attend un geste (`keep-focus.ts`).
  await page.mouse.click(...f.at(100, 0));
  await page.keyboard.press('Delete');
  await expect.poll(width).toBe(0);
  await f.undo();
  await expect.poll(width).toBe(200);
  await page.mouse.click(...f.at(100, 0));
  await start.click();
  await bar.getByRole('button', { name: 'Image entière' }).click();
  await expect(bar.getByText('400 × 200 px')).toBeVisible();
  await page.keyboard.press('Escape');
  await f.undo();
  await expect.poll(width).toBe(400);
  expect((await f.read())[0].url).toBe(url);
  await f.redo();
  await expect.poll(width).toBe(200);
});

test('une zone du plan supprimée puis remise retrouve son étape, sans recharger', async ({ page }) => {
  const zones = [0, 1, 2].map(index => item('frame', -600 + index * 400, -200, 350, 300, { text: `Zone ${index}` }));
  const f = await open(page, zones);
  const path = `/api/boards/${f.id}/presentation-outline`;
  const headers = { 'X-Canevif-Account': f.ownerId, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Titles': '1' };
  const plan = async () => (await (await page.request.get(path, { headers })).json()).outline;
  for (const { id: objectId } of zones) {
    const { draftScope, revision } = await (await page.request.get(`/api/boards/${f.id}`)).json();
    expect((await page.request.patch(path, { headers, data: { action: 'add', objectId, kind: 'frame', expectedVersion: (await plan()).version, draftScope, observedRevision: revision } })).status()).toBe(200);
  }
  await page.getByRole('button', { name: 'Plan de présentation', exact: true }).click();
  const steps = page.getByRole('list', { name: 'Étapes du plan de présentation', exact: true }).getByRole('listitem');
  await expect(steps).toContainText(['Zone 0', 'Zone 1', 'Zone 2']);
  await page.mouse.click(...f.at(-25, -200));
  await page.keyboard.press('Delete');
  await expect(steps).toHaveCount(2);
  await f.undo();
  await expect(steps).toContainText(['Zone 0', 'Zone 1', 'Zone 2']);
  expect((await plan()).steps.map(({ id }) => id)).toEqual(zones.map(({ id }) => id));
});

test('une grille coupée puis annulée rend ce que portait son contenu : étape, consigne et fond de texte', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const notes = [0, 1].map(index => item('sticky', 0, 600 + index * 200, 160, 160, { text: `Note ${index}` }));
  const text = item('text', 150, -100, 200, 40, { text: 'Titre' });
  const f = await open(page, [...notes, text]);
  const path = `/api/boards/${f.id}/presentation-outline`;
  const headers = { 'X-Canevif-Account': f.ownerId, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Titles': '1' };
  const plan = async () => (await (await page.request.get(path, { headers })).json()).outline;
  const base = async () => { const { draftScope, revision } = await (await page.request.get(`/api/boards/${f.id}`)).json(); return { draftScope, observedRevision: revision }; };
  for (const { id: objectId } of notes) {
    expect((await page.request.patch(path, { headers, data: { action: 'add', objectId, kind: 'sticky', expectedVersion: (await plan()).version, ...await base() } })).status()).toBe(200);
  }
  const { version, steps } = await plan();
  expect((await page.request.patch(`${path}/instructions`, { headers, data: { objectId: steps[1].id, generation: steps[1].generation, text: 'Consigne à garder', expectedVersion: null, expectedOutlineVersion: version, ...await base() } })).status()).toBe(200);
  await gridAreaByApi(page, f.id, notes.map(({ id }) => id), { x: -500, y: -250, w: 400, text: 'Grille' });
  await page.mouse.click(...f.at(170, -80));
  const paint = page.getByRole('button', { name: 'Arrière-plan du texte', exact: true });
  await paint.click();
  await page.getByRole('group', { name: 'Arrière-plan du texte', exact: true }).getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true }).click();
  await expect(paint).toHaveAccessibleDescription('Couleur actuelle menthe.');
  await page.mouse.move(...f.at(170, -80));
  await page.mouse.down();
  await page.mouse.move(...f.at(-380, -110), { steps: 8 });
  await page.mouse.up();
  const held = async () => { const objects = await f.read(); const grid = objects.find(({ gridArea }) => gridArea); return [objects.length, objects.find(({ id }) => id === text.id)?.frameParentId === grid?.id]; };
  await expect.poll(held).toEqual([4, true]);
  await page.keyboard.press('Escape');
  await page.mouse.click(...f.at(-440, -275));
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await f.read()).length).toBe(0);
  await f.undo();
  await expect.poll(held).toEqual([4, true]);
  const back = (await f.read()).find(({ id }) => id === text.id);
  await page.mouse.click(...f.at(back.x + 20, back.y + 20));
  await expect(paint).toHaveAccessibleDescription('Couleur actuelle menthe.');
  // Dans une grille, un post-it n’est pas montré par le plan : sorti d’elle, il retrouve son étape.
  await page.keyboard.press('Escape');
  await page.mouse.click(...f.at(-440, -275));
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: /seules?$/u }).click();
  await expect.poll(async () => (await plan()).steps.map(({ id }) => id)).toEqual(notes.map(({ id }) => id));
  const { id: objectId, generation } = (await plan()).steps[1];
  expect((await (await page.request.get(`${path}/instructions?${new URLSearchParams({ objectId, generation })}`, { headers })).json()).instruction.text).toBe('Consigne à garder');
});
