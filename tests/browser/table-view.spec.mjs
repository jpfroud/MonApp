import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseCellCommand, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const item = (page, name) => page.getByRole('menuitem', { name, exact: true });
const field = page => page.getByTestId('table-cell-editor');
const names = Array.from({ length: 23 }, (_, index) => `Tâche ${index + 1}`);
const grid = [['Travail', 'Qui', 'État', 'Lien', 'Lieu', 'Avis'], ...names.map((name, index) => [name, `P${index + 1}`, 'Prêt', '', 'Lyon', 'Oui'])];
const table = (rows, fields = {}) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: rows[0].length * 200, h: rows.length * 80, text: `monapp-table/1\n${JSON.stringify(rows)}`, ...fields });
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(600).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

async function openBoard(page, objects, view) {
  await registerByApi(page, 'Anne Tableau');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: view })).status()).toBe(200);
  await visit(page, id);
  return id;
}

async function visit(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

const read = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0];
const cells = async (page, id) => JSON.parse((await read(page, id)).text.slice('monapp-table/1\n'.length));

/** Vue réelle, relue dans le calque du tableau : la page a pu bouger. */
async function screen(page, { x, y }, view) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { x: box.x + box.width / 2 + (x - view.x) * view.zoom, y: box.y + box.height / 2 + (y - view.y) * view.zoom };
}

async function click(page, place, view, options) {
  const { x, y } = await screen(page, place, view);
  await page.mouse.click(x, y, options);
}

/** Clic droit dans une cellule, puis commande du menu. */
async function command(page, place, view, name) {
  await click(page, place, view, { button: 'right' });
  await chooseCellCommand(page, name);
  await expect(item(page, name)).toHaveCount(0);
}

async function scroll(page, view, dx, dy) {
  const { x, y } = await screen(page, { x: view.x, y: view.y }, view);
  await page.mouse.move(x, y);
  await page.mouse.wheel(dx, dy);
  await page.waitForTimeout(400);
  return { ...view, x: view.x + dx / view.zoom, y: view.y + dy / view.zoom };
}

test('une ligne et une colonne figées restent au bord de la vue, et on y écrit', async ({ page }) => {
  let view = { x: 500, y: 300, zoom: 1 };
  const id = await openBoard(page, [table(grid)], view);
  await command(page, { x: 100, y: 120 }, view, 'Figer jusqu’à cette cellule');
  await expect.poll(async () => (await read(page, id)).points?.map(({ x, y }) => [x, y])).toEqual([[9201 * 256 + 1, 2], [9202 * 256 + 1, 1]]);
  await command(page, { x: 100, y: 120 }, view, 'Ne plus figer');
  await expect.poll(async () => (await read(page, id)).points?.length ?? 0).toBe(0);
  await command(page, { x: 100, y: 120 }, view, 'Figer la première ligne');
  await expect.poll(async () => (await read(page, id)).points?.length).toBe(1);
  await command(page, { x: 100, y: 120 }, view, 'Figer la première colonne');
  await expect.poll(async () => (await read(page, id)).points?.length).toBe(2);
  await page.keyboard.press('Escape');

  view = await scroll(page, view, 500, 800);
  await shot(page, 'fige-1440');
  // La première cellule visible sous l’en-tête : sa position dit où l’en-tête se tient.
  const canvas = await page.getByTestId('board-canvas').boundingBox();
  const layer = page.getByTestId('table-tools');
  await click(page, { x: 900, y: 1100 }, view);
  await expect(layer).toHaveCount(1);
  const edge = await layer.evaluate(node => ({ x: parseFloat(node.style.getPropertyValue('--edge-x')), y: parseFloat(node.style.getPropertyValue('--edge-y')) }));
  expect(edge.y).toBeGreaterThan(400);
  expect(edge.x).toBeGreaterThan(200);
  // Deux clics sur l’en-tête figé ouvrent la cellule de la première ligne, là où elle est peinte.
  const header = await screen(page, { x: 900, y: edge.y - 40 }, view);
  await page.mouse.dblclick(header.x, header.y);
  await expect(field(page)).toHaveAccessibleName('Cellule E1');
  const box = await field(page).boundingBox();
  expect(header.y).toBeGreaterThan(box.y);
  expect(header.y).toBeLessThan(box.y + box.height);
  await shot(page, 'fige-saisie-1440');
  await page.keyboard.press('End');
  await page.keyboard.type(' final');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await cells(page, id))[0][4]).toBe('Lieu final');
  const side = await screen(page, { x: edge.x - 100, y: 1100 }, view);
  await page.mouse.dblclick(side.x, side.y);
  await expect(field(page)).toHaveAccessibleName('Cellule A14');
  await page.keyboard.press('Escape');

  // Au clavier, une cellule cachée par l’en-tête se dégage.
  const under = Math.ceil(edge.y / 80);
  // La dernière colonne : la barre du tableau couvre les autres sous l’en-tête.
  await click(page, { x: 1100, y: under * 80 + 40 }, view);
  await click(page, { x: 1100, y: under * 80 + 40 }, view);
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowUp');
  await expect(field(page)).toHaveAccessibleName(`Cellule F${under - 2}`);
  await expect.poll(async () => {
    const { y } = await field(page).boundingBox();
    const bottom = await layer.evaluate(node => { const { top } = node.getBoundingClientRect(); return top + parseFloat(node.style.getPropertyValue('--edge-y')); });
    return y >= bottom - 1;
  }).toBe(true);
  expect(canvas.width).toBeGreaterThan(1000);
});

test('une ligne masquée quitte le tableau et revient, au menu comme au bouton', async ({ page, browser }) => {
  const view = { x: 500, y: 300, zoom: 1 };
  const id = await openBoard(page, [table(grid.slice(0, 5))], view);
  const other = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 } });
  const second = await other.newPage();
  await withoutGuides(second);
  await visit(second, id);
  await command(page, { x: 100, y: 200 }, view, 'Masquer la ligne');
  await expect.poll(async () => (await read(page, id)).h).toBe(320);
  expect((await cells(page, id)).length).toBe(5);
  // Chez l’autre personne aussi, la ligne suivante a pris la place.
  await expect(async () => {
    await second.keyboard.press('Escape');
    await click(second, { x: 100, y: 200 }, view);
    await click(second, { x: 100, y: 200 }, view);
    await expect(field(second)).toHaveAccessibleName('Cellule A4', { timeout: 1500 });
  }).toPass();
  await other.close();
  await click(page, { x: 100, y: 200 }, view);
  await shot(page, 'masque-1440');
  await button(page, 'Afficher la ligne 3').click();
  await expect.poll(async () => (await read(page, id)).h).toBe(400);

  await command(page, { x: 300, y: 200 }, view, 'Masquer la colonne');
  await expect.poll(async () => (await read(page, id)).w).toBe(1000);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(page, id)).w).toBe(1200);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await read(page, id)).w).toBe(1000);
  // Au clavier : la flèche saute la colonne masquée, et le menu la rend.
  await click(page, { x: 100, y: 200 }, view);
  await expect(field(page)).toHaveCount(0);
  await click(page, { x: 100, y: 200 }, view);
  await expect(field(page)).toHaveAccessibleName('Cellule A3');
  await page.keyboard.press('ArrowRight');
  await expect(field(page)).toHaveAccessibleName('Cellule C3');
  await command(page, { x: 100, y: 200 }, view, 'Afficher la colonne masquée');
  await expect.poll(async () => (await read(page, id)).w).toBe(1200);
  expect(await cells(page, id)).toEqual(grid.slice(0, 5));
});

test('un lien écrit dans une cellule s’ouvre, sans gêner la saisie', async ({ page }) => {
  const view = { x: 300, y: 100, zoom: 1 };
  const rows = [['Quoi', 'Où'], ['Plan', 'https://exemple.test/plan']];
  const id = await openBoard(page, [table(rows, { w: 600, h: 160 })], view);
  await shot(page, 'lien-1440');
  await click(page, { x: 360, y: 98 }, view);
  const link = page.getByRole('link', { name: 'https://exemple.test/plan' });
  await expect(link).toHaveAttribute('href', 'https://exemple.test/plan');
  await expect(link).toHaveAttribute('rel', /noopener/u);
  await shot(page, 'lien-ouvert-1440');
  await page.keyboard.press('Escape');
  await expect(link).toHaveCount(0);
  const point = await screen(page, { x: 360, y: 98 }, view);
  await page.mouse.dblclick(point.x, point.y);
  await expect(field(page)).toHaveValue('https://exemple.test/plan');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Liens des cellules')).toBeVisible();
  expect(await cells(page, id)).toEqual(rows);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('l’en-tête figé tient sur un petit écran, à 50 et à 200 %', async ({ page }) => {
    const frozen = [{ x: 9201 * 256 + 1, y: 1 }, { x: 9202 * 256 + 1, y: 1 }];
    for (const zoom of [.5, 2]) {
      const id = await openBoard(page, [table(grid, { points: frozen })], { x: 600, y: 900, zoom });
      expect((await read(page, id)).points).toEqual(frozen);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await shot(page, `fige-390-${zoom}`);
      await page.context().clearCookies();
    }
  });
});
