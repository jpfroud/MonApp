// Cartes mentales et zones : taille du texte, branche repliée verrouillée, parent disparu, zone seule autour d’un objet verrouillé, zone emboîtée au plan.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, openAtStartView, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 } });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Zone');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Cartes et zones', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const at = async (x, y, view = page) => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { id, all, at, read: async key => (await all()).find(object => object.id === key) };
}
const node = (text, x, y, parent = null, more) => ({ id: randomUUID(), type: 'rect', x, y, w: 176, h: 56, text, mindMapParentId: parent?.id ?? null, fill: '#ffffff', ...more });
const area = (text, x, y, w, h, parent) => ({ id: randomUUID(), type: 'frame', text, x, y, w, h, ...(parent && { frameParentId: parent.id }) });
const note = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 100, h: 100, ...more });

test('un nœud suit la taille de son texte, et l’annulation rend sa taille et la place de ses enfants', async ({ page }) => {
  const root = node('Une idée principale à développer', -300, -28), child = node('Suite', -60, -28, root);
  const { all, read, at } = await openBoard(page, [root, child]);
  const boxes = async () => (await all()).map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  const start = await boxes();
  await page.mouse.click(...await at(-210, 0));
  for (const size of [24, 36]) {
    await button(page, 'Augmenter la taille du texte').click();
    await expect.poll(async () => (await read(root.id)).fontSize).toBe(size);
  }
  await expect.poll(async () => (await read(root.id)).h).toBeGreaterThan(80);
  for (const size of [24, 17]) {
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await read(root.id)).fontSize).toBe(size);
  }
  await expect.poll(boxes).toEqual(start);
});

test('une taille de texte donnée à plusieurs nœuds s’annule en une fois', async ({ page }) => {
  const root = node('Une idée principale à développer', -300, -28), child = node('Une suite assez longue à lire', 40, -28, root);
  const { all, at } = await openBoard(page, [root, child]);
  const start = await all();
  await page.mouse.click(...await at(0, 260));
  await page.keyboard.press('Control+a');
  await button(page, 'Augmenter la taille du texte').click();
  await expect.poll(async () => (await all()).every(({ fontSize }) => fontSize > 17)).toBe(true);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all()).map(({ x, y, w, h, fontSize = 17 }) => ({ x, y, w, h, fontSize })))
    .toEqual(start.map(({ x, y, w, h }) => ({ x, y, w, h, fontSize: 17 })));
});

test('verrouiller une carte verrouille aussi sa branche repliée', async ({ page }) => {
  const root = node('Centre', -400, -28), middle = node('Milieu', -170, -28, root), leaf = node('Feuille', 60, -28, middle);
  const { all, at } = await openBoard(page, [root, middle, leaf]);
  await page.mouse.click(...await at(-90, 0));
  await button(page, 'Replier cette branche').first().click();
  await page.mouse.click(...await at(0, 260));
  await page.keyboard.press('Control+a');
  await button(page, 'Verrouiller la sélection').click();
  await expect.poll(async () => (await all()).filter(({ locked }) => locked).length).toBe(3);
  await undoReady(page);
  await button(page, 'Déverrouiller la sélection').click();
  await expect.poll(async () => (await all()).filter(({ locked }) => locked).length).toBe(0);
});

test('qui anime lève le verrou d’animation d’un nœud replié, et sa branche avec lui', async ({ page }) => {
  const root = node('Centre', -400, -28), middle = node('Milieu', -170, -28, root), leaf = node('Feuille', 60, -28, middle, { locked: true });
  const { id, read, at } = await openBoard(page, [root, middle, leaf]);
  await page.mouse.click(...await at(-90, 0));
  await button(page, 'Replier cette branche').first().click();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const headers = { 'X-Canevif-Account': user.id }, path = `/api/boards/${id}/object-lock/${middle.id}`;
  const state = await page.request.get(path, { headers: { ...headers, 'X-Canevif-Draft-Scope': draftScope } });
  expect(state.status(), await state.text()).toBe(200);
  const { generation } = await state.json();
  const held = await page.request.put(path, { headers, data: { operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: null, mode: 'facilitator' } });
  expect(held.status(), await held.text()).toBe(200);
  await expect.poll(async () => (await read(middle.id)).locked).toBe(true);
  await page.mouse.click(...await at(0, 260));
  await page.mouse.click(...await at(-90, 0));
  await button(page, 'Déverrouiller l’objet').click();
  for (const { id: key } of [middle, leaf]) await expect.poll(async () => Boolean((await read(key)).locked)).toBe(false);
});

test('un nœud rétabli après le départ de son parent commence sa propre carte', async ({ page, context }) => {
  const root = node('Centre', -400, -28), middle = node('Milieu', -170, -28, root), leaf = node('Feuille', 60, -28, middle);
  const { id, all, read, at } = await openBoard(page, [root, middle, leaf]);
  await page.mouse.click(...await at(140, 0));
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await all()).length).toBe(2);
  const other = await context.newPage();
  await withoutGuides(other);
  await openAtStartView(other, id);
  await other.mouse.click(...await at(-90, 0, other));
  await other.keyboard.press('Delete');
  await expect.poll(async () => (await all()).length).toBe(1);
  await page.bringToFront();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(leaf.id))?.mindMapParentId).toBe(null);
  await expect(page.getByText('Une modification n’a pas pu être enregistrée.')).toHaveCount(0);
});

test('« Zone seule » laisse sur place un objet verrouillé, et s’annule', async ({ page }) => {
  const zone = area('Atelier', -300, -200, 500, 360), locked = note('Fixe', -250, -100, { frameParentId: zone.id, locked: true }), free = note('Libre', -100, -100, { frameParentId: zone.id });
  const { read, at } = await openBoard(page, [zone, locked, free]);
  await page.mouse.click(...await at(150, 120));
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: /Zone seule/u }).click();
  await expect.poll(() => read(zone.id)).toBe(undefined);
  for (const former of [locked, free]) {
    const { frameParentId = null, x, y } = await read(former.id);
    expect({ frameParentId, x, y }).toEqual({ frameParentId: null, x: former.x, y: former.y });
  }
  expect((await read(locked.id)).locked).toBe(true);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(locked.id)).frameParentId).toBe(zone.id);
});

test('une zone rangée dans une autre entre au plan, sous celle qui la tient', async ({ page }) => {
  const outer = area('Journée', -400, -250, 700, 480), inner = area('Matinée', -350, -150, 300, 250, outer);
  const { id, at } = await openBoard(page, [outer, inner]);
  await page.mouse.click(...await at(-200, 60), { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, 'Plan de présentation', 'Ajouter à')).click();
  await expect(page.getByText('2 étapes ajoutées au plan.')).toBeVisible();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { outline } = await (await page.request.get(`/api/boards/${id}/presentation-outline`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Nesting': '1' } })).json();
  expect(outline.steps.map(step => [step.id, step.parentId])).toEqual([[outer.id, undefined], [inner.id, outer.id]]);
});
