import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseCellCommand, openAtStartView, registerByApi, withoutGuides } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const grid = [['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', ''], ['Paiement', '', '']];
const field = page => page.getByTestId('table-cell-editor');
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
/** Entrées directes du menu, sans celles des sous-menus ouverts. */
const entries = page => menu(page).evaluate(element => [...element.querySelectorAll('button')].filter(button => button.closest('[role=menu]') === element).map(button => button.getAttribute('aria-label')));

/** Un presse-papiers de page : chaque moteur a ses propres autorisations. */
async function clipboard(page) {
  await page.addInitScript(() => {
    let kept = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { kept = text; }, readText: async () => { if (kept === null) throw new DOMException('refusé', 'NotAllowedError'); return kept; },
    } });
    window.keepClipboard = text => { kept = text; };
    window.keptClipboard = () => kept;
  });
  return { put: text => page.evaluate(value => window.keepClipboard(value), text), read: () => page.evaluate(() => window.keptClipboard()) };
}

async function start(page, view = { x: 0, y: 0, zoom: 1 }) {
  const kept = await clipboard(page);
  await registerByApi(page, 'Camille Menu');
  const object = { id: randomUUID(), type: 'table', x: -225, y: -120, w: 450, h: 240, text: `monapp-table/1\n${JSON.stringify(grid)}` };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Menu de cellule', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, view);
  const at = async (x, y) => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x * view.zoom, box.y + box.height / 2 + y * view.zoom];
  };
  return {
    kept, at, board: board.id,
    rows: async () => JSON.parse((await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === object.id).text.split('\n').slice(1).join('\n')),
    open: async (x, y) => page.mouse.click(...await at(x, y), { button: 'right' }),
  };
}

test('le clic droit dans une cellule ouvre un menu court, et « Coller » y écrit', async ({ page }) => {
  const table = await start(page);
  await table.open(-150, 0);
  await expect(menu(page)).toBeVisible();
  expect(await entries(page)).toEqual(['Ajouter un post-it dans la cellule', 'Copier la cellule', 'Coller', 'Vider la cellule', 'Ligne', 'Colonne', 'Tableau']);
  await chooseCellCommand(page, 'Copier la cellule');
  await expect.poll(table.kept.read).toBe('Accueil');
  await table.open(150, 0);
  await chooseCellCommand(page, 'Coller');
  await expect.poll(table.rows).toEqual([grid[0], ['Accueil', 'En cours', 'Accueil'], grid[2]]);
  // Une plage de tableur se répartit à partir de la cellule.
  await table.kept.put('Terminé\tLéa\nÀ faire\tNoé');
  await table.open(0, 0);
  await chooseCellCommand(page, 'Coller');
  await expect.poll(table.rows).toEqual([grid[0], ['Accueil', 'Terminé', 'Léa'], ['Paiement', 'À faire', 'Noé']]);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(table.rows).toEqual([grid[0], ['Accueil', 'En cours', 'Accueil'], grid[2]]);
  // Le navigateur refuse la lecture : le tableau ne change pas et un message le dit.
  await table.kept.put(null);
  await table.open(0, 80);
  await chooseCellCommand(page, 'Coller');
  await expect(page.getByText(/Utilisez Ctrl\+V|Autorisez votre navigateur/u)).toBeVisible();
  expect((await table.rows())[2]).toEqual(grid[2]);
});

test('les commandes du tableau entier restent sous « Tableau »', async ({ page }) => {
  const table = await start(page);
  await table.open(-150, 0);
  await menu(page).getByRole('menuitem', { name: 'Tableau', exact: true }).press('ArrowRight');
  const whole = page.getByRole('menu', { name: 'Tableau', exact: true });
  for (const name of ['Figer jusqu’à cette cellule', 'Exporter en CSV', 'Organiser', 'Dupliquer', 'Supprimer']) await expect(whole.getByRole('menuitem', { name, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(whole).toHaveCount(0);
  await expect(menu(page)).toBeVisible();
});

test('une poignée ouvre les commandes de sa ligne ou de sa colonne', async ({ page }) => {
  const table = await start(page);
  await page.mouse.move(...await table.at(0, 0));
  const row = page.getByRole('button', { name: 'Ligne 2', exact: true });
  await row.click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  expect((await entries(page)).slice(0, 4)).toEqual(['Insérer une ligne au-dessus', 'Insérer une ligne au-dessous', 'Dupliquer la ligne', 'Supprimer la ligne']);
  await chooseCellCommand(page, 'Dupliquer la ligne');
  await expect.poll(async () => (await table.rows()).map(([name]) => name)).toEqual(['Nom', 'Accueil', 'Accueil', 'Paiement']);
  // Le premier clic choisit, le second ouvre.
  await page.mouse.move(...await table.at(0, -70));
  const column = page.getByRole('button', { name: 'Colonne B', exact: true });
  await column.click();
  await expect(column).toHaveAttribute('aria-pressed', 'true');
  await expect(menu(page)).toHaveCount(0);
  await column.click();
  await chooseCellCommand(page, 'Supprimer la colonne');
  await expect.poll(async () => (await table.rows())[0]).toEqual(['Nom', 'Responsable']);
});

test('au clavier, le menu s’ouvre sur la cellule choisie', async ({ page }) => {
  const table = await start(page);
  await table.open(-150, 0);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await page.mouse.click(...await table.at(-150, 0));
  await page.mouse.click(...await table.at(-150, 0));
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Tab');
  if (!await field(page).getAttribute('data-several')) await page.keyboard.press('Shift+ArrowRight');
  await expect(field(page)).toHaveAttribute('data-several', 'true');
  await page.keyboard.press('Shift+F10');
  await expect(menu(page)).toBeVisible();
  await page.keyboard.type('l');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await table.rows()).map(([name]) => name)).toEqual(['Nom', '', 'Accueil', 'Paiement']);
});

test('à 390 px, le menu tient dans l’écran ; une autre personne qui écrit entre-temps garde sa ligne', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const table = await start(page, { x: 0, y: 0, zoom: .7 });
  const context = await browser.newContext({ storageState: await page.context().storageState(), serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await withoutGuides(other);
    await openAtStartView(other, table.board, { x: 0, y: 0, zoom: .7 });
    await table.kept.put('Collé');
    await table.open(0, 80);
    await expect(menu(page)).toBeVisible();
    const box = await menu(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const area = await other.getByTestId('board-canvas').boundingBox();
    const [x, y] = [area.x + area.width / 2 - 150 * .7, area.y + area.height / 2];
    await other.mouse.click(x, y, { button: 'right' });
    await chooseCellCommand(other, 'Supprimer la ligne');
    await expect.poll(async () => (await table.rows()).length).toBe(2);
    await chooseCellCommand(page, 'Coller');
    // La cellule choisie suit sa ligne, remontée d’un rang : le texte arrive chez « Paiement ».
    await expect.poll(table.rows).toEqual([grid[0], ['Paiement', 'Collé', '']]);
  } finally { await context.close(); }
});

test('le clic droit sur un trait, un bord ou un bouton du tableau ouvre le menu de Canevif, jamais celui du navigateur', async ({ page }) => {
  const table = await start(page);
  await page.evaluate(() => {
    window.browserMenus = 0;
    window.addEventListener('contextmenu', event => { if (!event.defaultPrevented) window.browserMenus++; });
  });
  const before = await table.rows();
  const own = name => page.getByRole('button', { name, exact: true });
  const line = name => page.getByTestId(`table-${name}`).first();
  const cell = ['Ajouter un post-it dans la cellule', 'Copier la cellule', 'Coller', 'Vider la cellule', 'Ligne', 'Colonne', 'Tableau'];
  for (const [name, tool, inside] of [
    ['trait entre deux lignes', line('line-row-0'), true], ['trait entre deux colonnes', line('line-column-0'), true],
    ['bord gauche', line('edge-column-start')], ['bord droit', line('edge-column-end')], ['bord haut', line('edge-row-start')], ['bord bas', line('edge-row-end')],
    ['insérer une ligne', own('Insérer une ligne entre 1 et 2')], ['insérer une colonne', own('Insérer une colonne entre A et B')],
    ['ajouter une ligne', own('Ajouter une ligne en bas')], ['ajouter une colonne', own('Ajouter une colonne à droite')],
    ['poignée de ligne', own('Ligne 2')], ['poignée de colonne', own('Colonne B')],
  ]) {
    await test.step(name, async () => {
      await page.mouse.move(...await table.at(0, 0));
      await expect(tool).toBeVisible();
      const { x, y, width, height } = await tool.boundingBox();
      // Hors du milieu : un trait vertical et un trait horizontal s’y croisent.
      const wide = width > 40, tall = height > 40;
      const point = [x + width * (wide ? 0.42 : 0.5), y + height * (tall ? 0.42 : 0.5)];
      await page.mouse.move(...point);
      await page.mouse.click(...point, { button: 'right' });
      await expect(menu(page)).toBeVisible();
      if (inside) expect(await entries(page)).toEqual(cell);
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
      expect(await page.evaluate(() => window.browserMenus)).toBe(0);
    });
  }
  expect(await table.rows()).toEqual(before);
});
