import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApiWithLegacyCanvasLayout as registerByApi, undoReady } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const text = rows => `monapp-table/1\n${JSON.stringify(rows)}`;
const grid = [['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', ''], ['Paiement', '', '']];
const field = page => page.getByTestId('table-cell-editor');

async function start(page, fields = {}, zoom = 1) {
  await registerByApi(page, 'Camille');
  const object = { id: randomUUID(), type: 'table', x: -225, y: -120, w: 450, h: 240, text: text(grid), ...fields };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableaux', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom });
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(entry => entry.id === object.id);
  return {
    board: board.id, id: object.id, read,
    rows: async () => JSON.parse((await read()).text.split('\n').slice(1).join('\n')),
    box: async () => { const { x, y, w, h } = await read(); return { x, y, w, h }; },
    // Un point du monde, tel que l’écran le montre.
    at: async (x, y) => {
      const box = await page.getByTestId('board-canvas').boundingBox();
      return [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom];
    },
  };
}

async function pull(page, target, dx, dy) {
  await target.hover();
  const box = await target.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
}

test('un tableau neuf mesure 450 sur 240', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await createBoardByApi(page, 'Neuf');
  await openAtStartView(page, id);
  await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click();
  await page.getByRole('group', { name: 'Tableaux et zones', exact: true }).getByRole('button', { name: 'Tableau', exact: true }).click();
  await expect(field(page)).toBeFocused();
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(({ type }) => type === 'table');
  await expect.poll(async () => { const { w, h } = await read() ?? {}; return [w, h]; }).toEqual([450, 240]);
});

for (const zoom of [0.25, 1, 4]) {
  test(`à ${zoom * 100} %, tirer un trait change la colonne ou la ligne qui le précède`, async ({ page }) => {
    const table = await start(page, zoom === 4 ? { x: -75, y: -40, w: 150, h: 80, fontSize: 4 } : {}, zoom);
    const before = await table.box();
    await page.mouse.move(...await table.at(0, 0));
    await pull(page, page.getByTestId('table-line-column-0'), 60 * zoom, 0);
    await expect(page.locator('.table-tools__value')).toHaveText(`${before.w / 3 + 60} px`);
    await page.mouse.up();
    await expect.poll(table.box).toEqual({ ...before, w: before.w + 60 });
    await pull(page, page.getByTestId('table-line-row-1'), 0, 40 * zoom);
    await page.mouse.up();
    await expect.poll(table.box).toEqual({ ...before, w: before.w + 60, h: before.h + 40 });
    // Une annulation par geste.
    await undoReady(page);
    await page.getByTestId('board-canvas').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(table.box).toEqual({ ...before, w: before.w + 60 });
  });
}

test('Échap abandonne le geste ; un bord change toutes les colonnes et garde le côté opposé', async ({ page }) => {
  const table = await start(page);
  await page.mouse.move(...await table.at(0, 0));
  await pull(page, page.getByTestId('table-line-column-0'), 80, 0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.table-tools__value')).toHaveCount(0);
  await page.mouse.move(...await table.at(0, 10));
  await pull(page, page.getByTestId('table-edge-column-start'), -90, 0);
  await page.mouse.up();
  await expect.poll(table.box).toEqual({ x: -315, y: -120, w: 540, h: 240 });
  expect((await table.read()).points ?? []).toEqual([]);
});

test('« + » ajoute en bas, à droite et entre deux ; le tableau grandit', async ({ page }) => {
  const table = await start(page);
  await page.mouse.move(...await table.at(0, 0));
  await page.getByRole('button', { name: 'Ajouter une ligne en bas' }).click();
  await expect.poll(table.box).toEqual({ x: -225, y: -120, w: 450, h: 320 });
  await page.mouse.move(...await table.at(0, 0));
  await page.getByRole('button', { name: 'Ajouter une colonne à droite' }).click();
  await expect.poll(table.box).toEqual({ x: -225, y: -120, w: 600, h: 320 });
  await page.mouse.move(...await table.at(-150, -80));
  await page.getByRole('button', { name: 'Insérer une ligne entre 1 et 2' }).click();
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', '', 'Accueil', 'Paiement', '']);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', 'Paiement', '']);
  await expect.poll(table.box).toEqual({ x: -225, y: -120, w: 600, h: 320 });
});

test('la cellule grandit avec le texte, puis revient ; « Taille automatique » l’arrête', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(150, 0));
  await expect(field(page)).toHaveAccessibleName('Cellule C2');
  await page.keyboard.type(Array.from({ length: 7 }, (_, index) => `ligne ${index}`).join('\n'));
  // Le champ grandit déjà pendant la frappe.
  await expect.poll(async () => (await field(page).boundingBox()).height).toBeGreaterThan(130);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.box()).h).toBe(318);
  await page.mouse.dblclick(...await table.at(150, 0));
  await page.keyboard.press('Control+a');
  await page.keyboard.type('court');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.box()).h).toBe(240);
  await page.getByRole('button', { name: 'Taille automatique' }).click();
  await expect(page.getByRole('button', { name: 'Taille automatique' })).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.dblclick(...await table.at(150, 0));
  await expect(field(page)).toHaveAccessibleName('Cellule C2');
  await page.keyboard.type('\n1\n2\n3\n4\n5\n6');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][2]).toContain('6');
  expect((await table.box()).h).toBe(240);
  await page.getByRole('button', { name: 'Taille automatique' }).click();
  await expect.poll(async () => (await table.box()).h).toBeGreaterThan(300);
});
