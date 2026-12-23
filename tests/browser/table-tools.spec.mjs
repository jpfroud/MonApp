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

test('un tableau neuf mesure sept post-it sur quatre, comme dans Mural', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await createBoardByApi(page, 'Neuf');
  await openAtStartView(page, id);
  await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click();
  await page.getByRole('group', { name: 'Tableaux et zones', exact: true }).getByRole('button', { name: 'Tableau', exact: true }).click();
  await expect(field(page)).toBeFocused();
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(({ type }) => type === 'table');
  await expect.poll(async () => { const { w, h } = await read() ?? {}; return [w, h]; }).toEqual([1110, 660]);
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

test('la poignée choisit une ligne, Ctrl+D la double, Suppr la retire, un glisser la déplace', async ({ page }) => {
  const table = await start(page);
  const names = async () => (await table.rows()).map(row => row[0]);
  await page.mouse.move(...await table.at(0, 0));
  await page.getByRole('button', { name: 'Ligne 2', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ligne 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+d');
  await expect.poll(names).toEqual(['Nom', 'Accueil', 'Accueil', 'Paiement']);
  await expect.poll(async () => (await table.box()).h).toBe(320);
  // Le serveur peut répondre avant que la page ait la ligne doublée ; Suppr y serait refusé, pour ne pas retirer la mauvaise.
  await undoReady(page);
  await page.keyboard.press('Delete');
  await expect.poll(names).toEqual(['Nom', 'Accueil', 'Paiement']);
  await page.mouse.move(...await table.at(0, 0));
  await pull(page, page.getByRole('button', { name: 'Ligne 2', exact: true }), 0, 80);
  await expect(page.locator('.table-tools__drop')).toBeVisible();
  await page.mouse.up();
  await expect.poll(names).toEqual(['Nom', 'Paiement', 'Accueil']);
  await page.mouse.move(...await table.at(0, 0));
  await pull(page, page.getByRole('button', { name: 'Colonne B', exact: true }), 150, 0);
  await page.mouse.up();
  await expect.poll(async () => (await table.rows())[0]).toEqual(['Nom', 'Responsable', 'Statut']);
});

test('le clic droit dans une cellule insère, double, vide et retire', async ({ page }) => {
  const table = await start(page);
  const command = async (x, y, name) => {
    await page.mouse.click(...await table.at(x, y), { button: 'right' });
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await command(0, 0, 'Dupliquer la colonne');
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Accueil', 'En cours', 'En cours', '']);
  await command(-150, 0, 'Insérer une ligne au-dessus');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', '', 'Accueil', 'Paiement']);
  await command(-150, 80, 'Vider la cellule');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', '', '', 'Paiement']);
  await command(-150, 0, 'Supprimer la ligne');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', '', 'Paiement']);
});

test('une plage de tableur collée dans une cellule se répartit et ajoute ce qui manque', async ({ page }) => {
  const table = await start(page);
  const paste = value => field(page).evaluate((input, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    input.dispatchEvent(event);
  }, value);
  await page.mouse.dblclick(...await table.at(150, 80));
  await expect(field(page)).toHaveAccessibleName('Cellule C3');
  await paste('a\tb\r\nc\td');
  await expect.poll(table.rows).toEqual([['Nom', 'Statut', 'Responsable', ''], ['Accueil', 'En cours', '', ''], ['Paiement', '', 'a', 'b'], ['', '', 'c', 'd']]);
  await expect.poll(table.box).toEqual({ x: -225, y: -120, w: 600, h: 320 });
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(table.rows).toEqual(grid);
  await expect.poll(table.box).toEqual({ x: -225, y: -120, w: 450, h: 240 });
});

test('au doigt, à 390 px, le tableau choisi montre ses « + » et son trait se tire', async ({ browser, baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', 'Le toucher continu se simule par CDP, propre à Chromium.');
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const table = await start(page, {}, 0.6);
    await page.touchscreen.tap(...await table.at(0, 0));
    await expect(page.getByRole('button', { name: 'Ajouter une ligne en bas' })).toBeVisible();
    await expect(field(page)).toHaveCount(0);
    const box = await page.getByTestId('table-line-column-0').boundingBox();
    const client = await context.newCDPSession(page);
    const point = dx => ({ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] });
    for (const dx of [10, 20, 30]) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(dx)] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await table.box()).w).toBe(500);
    await page.screenshot({ path: test.info().outputPath('390.png') });
    await page.getByRole('button', { name: 'Ajouter une ligne en bas' }).tap();
    await expect.poll(async () => (await table.box()).h).toBe(320);
  } finally { await context.close(); }
});

test('un tableau rempli jusqu’à sa limite refuse la lettre de trop sans perdre la page', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const table = await start(page, { text: text([...Array.from({ length: 31 }, () => ['x'.repeat(1024), 'x'.repeat(1024)]), ['x'.repeat(100), '']]), h: 1280, y: -960 });
  await page.mouse.dblclick(...await table.at(110, 300));
  await expect(field(page)).toHaveAccessibleName('Cellule B32');
  await page.keyboard.insertText('y'.repeat(400));
  await expect(field(page)).toHaveValue('y'.repeat(400));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  await expect(field(page)).toHaveValue('y'.repeat(400));
  expect(errors).toEqual([]);
  expect((await table.rows())[31][1]).toBe('');
});

test('un collage refusé garde ce qui vient d’être tapé', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(0, 80));
  await page.keyboard.type('gardé');
  await field(page).evaluate(input => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', Array.from({ length: 30 }, () => 'x').join('\t'));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    input.dispatchEvent(event);
  });
  await expect(page.getByText(/La plage ne tient pas/u)).toBeVisible();
  await expect(field(page)).toHaveValue('gardé');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[2][1]).toBe('gardé');
});

test('un trait tiré pendant qu’une autre personne ajoute une ligne ne déplace pas ses fonds', async ({ page }) => {
  // Le fond rouge de A3 reste avec « Paiement ».
  const table = await start(page, { points: [{ x: 200 * 256 + 255, y: 0xff0000 }] });
  const peer = await page.context().newPage();
  await openAtStartView(peer, table.board);
  await page.mouse.move(...await table.at(0, 0));
  await pull(page, page.getByTestId('table-line-column-0'), 60, 0);
  await peer.mouse.move(...await table.at(-150, -80));
  await peer.getByRole('button', { name: 'Insérer une ligne entre 1 et 2' }).click();
  await expect.poll(async () => (await table.rows()).length).toBe(4);
  await page.mouse.up();
  await expect.poll(async () => (await table.read()).points.find(({ x }) => x % 256 === 255)).toEqual({ x: 300 * 256 + 255, y: 0xff0000 });
  expect((await table.rows()).map(row => row[0])).toEqual(['Nom', '', 'Accueil', 'Paiement']);
});
