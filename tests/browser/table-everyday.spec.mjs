import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('table-cell-editor');
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(500).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const grid = [['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', ''], ['Paiement', '', '']];

/** Un tableau de cellules posé au centre de la vue ; `dynamic` en fait un tableau dynamique. */
async function start(page, { rows = grid, dynamic = false, w = 450, h = 240, zoom = 1, ...fields } = {}) {
  await registerByApi(page, 'Camille');
  const object = { id: randomUUID(), type: 'table', x: -w / 2, y: -h / 2, w, h, text: text(rows), ...(dynamic && { points: [{ x: 9500 * 256 + 1, y: 1 }] }), ...fields };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableaux', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom });
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(entry => entry.id === object.id);
  return { board: board.id, id: object.id, read,
    rows: async () => JSON.parse((await read()).text.split('\n').slice(1).join('\n')),
    at: async (x, y, target = page) => {
      const box = await target.getByTestId('board-canvas').boundingBox();
      return [box.x + box.width / 2 + x * zoom, box.y + box.height / 2 + y * zoom];
    } };
}

for (const dynamic of [false, true]) {
  test(`après « + », le nom se tape dans la colonne ou la ligne neuve${dynamic ? ' d’un tableau dynamique' : ''}`, async ({ page }) => {
    const table = await start(page, { dynamic });
    await page.mouse.move(...await table.at(0, 0));
    await button(page, 'Ajouter une colonne à droite').click();
    await page.keyboard.type('Note');
    await page.keyboard.press('Escape');
    await expect.poll(table.rows).toEqual(grid.map((row, index) => [...row, index ? '' : 'Note']));
    await page.mouse.move(...await table.at(0, 0));
    await button(page, 'Ajouter une ligne en bas').click();
    await page.keyboard.type('Envoi');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', 'Paiement', 'Envoi']);
    await page.mouse.move(...await table.at(-150, -80));
    await button(page, 'Insérer une ligne entre 1 et 2').click();
    await page.keyboard.type('Test');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Test', 'Accueil', 'Paiement', 'Envoi']);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', 'Paiement', 'Envoi']);
  });
}

test('un double-clic près d’un trait ouvre la cellule voisine, et la frappe s’y écrit', async ({ page }) => {
  const table = await start(page);
  for (const [x, y, row, column] of [[-73, 0, 1, 1], [-77, 0, 1, 0], [0, -38, 1, 1], [0, 117, 2, 1]]) {
    await page.mouse.dblclick(...await table.at(x, y));
    await expect(editor(page)).toHaveAccessibleName(`Cellule ${'ABC'[column]}${row + 1}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  await page.mouse.dblclick(...await table.at(77, 80));
  await page.keyboard.type('Vu');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[2][2]).toBe('Vu');
});

test('la barre laisse voir la poignée et les « + » d’un tableau haut', async ({ page }) => {
  const table = await start(page, { w: 900, h: 640 });
  await page.mouse.click(...await table.at(0, 0));
  for (const x of [-300, 0, 300]) {
    await page.mouse.move(...await table.at(x, -200));
    const grip = page.getByRole('button', { name: /^Colonne [ABC]$/u });
    await expect(grip).toBeVisible();
    await shot(page, `barre-${x}`);
    const handle = await grip.boundingBox(), bar = await page.locator('.canevif-canvas__selection-toolbar').boundingBox();
    expect(bar.y >= handle.y + handle.height || bar.y + bar.height <= handle.y || bar.x >= handle.x + handle.width || bar.x + bar.width <= handle.x).toBe(true);
  }
});

/** Colle comme le ferait un tableur, dans l’élément qui a le clavier. */
const paste = (page, plain, html = '') => page.evaluate(([plain, html]) => {
  const data = new DataTransfer();
  data.setData('text/plain', plain);
  if (html) data.setData('text/html', html);
  document.activeElement.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
}, [plain, html]);

test('des cellules de tableur collées en tableau montrent tout leur texte', async ({ page }) => {
  const table = await start(page, { x: 2000 });
  await page.getByTestId('board-canvas').focus();
  await paste(page, 'Tâche\tQui\nPréparer la grande salle du rez-de-chaussée\tDéveloppement commercial\nAccueillir\tLou');
  await button(page, 'Coller en tableau').click();
  const pasted = async () => (await (await page.request.get(`/api/boards/${table.board}`)).json()).objects.find(({ id }) => id !== table.id);
  await expect.poll(async () => Boolean(await pasted())).toBe(true);
  await shot(page, 'collage');
  // Le texte long demande plus que le tiers des 185 unités d’avant.
  expect((await pasted()).h).toBeGreaterThan(190);
});

test('des cellules collées arrivent aussi en tableau dynamique', async ({ page }) => {
  await start(page, { x: 2000 });
  await page.getByTestId('board-canvas').focus();
  await paste(page, 'Tâche\tQui\nAccueillir\tLou');
  await page.getByRole('switch', { name: 'Tableau dynamique', exact: true }).check();
  await shot(page, 'choix-collage');
  await button(page, 'Coller en tableau').click();
  await expect(button(page, 'Type de Tâche : Texte')).toBeVisible();
  await shot(page, 'collage-dynamique');
});

test('plusieurs cellules choisies se copient, se coupent, reçoivent un texte collé et se remplacent en tapant', async ({ page }) => {
  const table = await start(page);
  const choose = async () => {
    await page.keyboard.press('Escape');
    await page.mouse.click(...await table.at(-150, 0));
    await page.mouse.click(...await table.at(-150, 0));
    await page.keyboard.press('Shift+ArrowDown');
    await expect(editor(page)).toHaveAccessibleName('Cellules A2 à A3');
  };
  const take = type => page.evaluate(type => {
    const data = new DataTransfer();
    document.activeElement.dispatchEvent(Object.defineProperty(new ClipboardEvent(type, { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
    return [data.getData('text/plain'), data.getData('text/html')];
  }, type);
  await choose();
  const [plain, html] = await take('copy');
  expect(plain).toBe('Accueil\nPaiement');
  await page.keyboard.press('Escape');
  await page.mouse.click(...await table.at(150, 0));
  await page.mouse.click(...await table.at(150, 0));
  await expect(editor(page)).toHaveAccessibleName('Cellule C2');
  await paste(page, plain, html);
  await expect.poll(async () => (await table.rows()).map(row => row[2])).toEqual(['Responsable', 'Accueil', 'Paiement']);
  await choose();
  await paste(page, 'Vu');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Vu', 'Vu']);
  await choose();
  await page.keyboard.type('XY');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'XY', 'Vu']);
  await choose();
  expect((await take('cut'))[0]).toBe('XY\nVu');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', '', '']);
});

/** Une seconde personne, sur le même tableau. */
async function join(browser, page, table) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const peer = await context.newPage();
  await withoutGuides(peer);
  await grantByApi(page, table.board, await registerByApi(peer, 'Lou'), 'editor');
  await peer.goto(`/?board=${table.board}`);
  await expect(peer.locator('#connection-status')).toContainText('En direct');
  return { peer, context };
}
/** Retient la lecture des colonnes typées, que chaque changement de tableau attend. */
async function holdFields(page) {
  let release, held = 0;
  const free = new Promise(resolve => { release = resolve; });
  await page.route('**/table-fields/**', async route => { held += 1; await free; await route.continue().catch(() => {}); });
  return { release, held: () => held };
}

test('une ligne ajoutée par quelqu’un d’autre avant la mienne ne prend pas ma frappe', async ({ page, browser }) => {
  const table = await start(page);
  const { peer, context } = await join(browser, page, table);
  const fields = await holdFields(page);
  await page.mouse.move(...await table.at(-150, 0));
  await button(page, 'Insérer une ligne entre 2 et 3').click();
  await page.keyboard.type('Neuf');
  await expect.poll(fields.held).toBeGreaterThan(0);
  await peer.mouse.move(...await table.at(0, 0, peer));
  await button(peer, 'Ajouter une ligne en bas').click();
  await expect.poll(async () => (await table.rows()).length).toBe(4);
  // Le temps que la ligne de Lou s’affiche ici, et que la suite de la frappe arrive.
  await page.waitForTimeout(400);
  await page.keyboard.type(' mot');
  fields.release();
  await expect(editor(page)).toHaveValue('Neuf mot');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', 'Neuf mot', 'Paiement', '']);
  await context.close();
});

test('une ligne refusée rend ce qui était déjà tapé', async ({ page }) => {
  const table = await start(page);
  let refuse = false;
  await page.route('**/table-fields/**', route => refuse ? new Promise(resolve => setTimeout(resolve, 400)).then(() => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })) : route.continue());
  refuse = true;
  await page.mouse.move(...await table.at(0, 0));
  await button(page, 'Ajouter une ligne en bas').click();
  await page.keyboard.type('Envoi');
  await expect(page.getByRole('dialog').getByText('Envoi').or(page.getByRole('dialog').getByRole('textbox')).first()).toBeVisible();
  expect(await table.rows()).toEqual(grid);
});

test('à deux : chacun annule sa cellule sans toucher à celle de l’autre, et aucun message ne parle de recherche', async ({ page, browser }) => {
  const table = await start(page);
  const { peer, context } = await join(browser, page, table);
  const write = async (target, x, y, words) => {
    await target.mouse.dblclick(...await table.at(x, y, target));
    await expect(editor(target)).toBeFocused();
    await target.keyboard.press('Control+a');
    await target.keyboard.type(words);
  };
  const cells = async () => (await table.rows()).slice(1);
  // Validées presque ensemble : les deux restent, sans message.
  await write(page, -150, 0, 'Camille un');
  await write(peer, 150, 80, 'Lou un');
  await Promise.all([page.keyboard.press('Escape'), peer.keyboard.press('Escape')]);
  await expect.poll(cells).toEqual([['Camille un', 'En cours', ''], ['Paiement', '', 'Lou un']]);
  for (const target of [page, peer]) await expect(target.getByText(/recherche avant de réessayer|vient de changer|n’a pas pu être/u)).toHaveCount(0);
  await write(peer, 0, 80, 'Un texte de Lou assez long pour agrandir la ligne et prendre plusieurs lignes dans sa cellule étroite');
  await peer.keyboard.press('Escape');
  await expect.poll(async () => (await cells())[1][1]).toMatch(/^Un texte de Lou/u);
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await cells())[0][0]).toBe('Accueil');
  expect((await cells())[1]).toEqual(['Paiement', expect.stringMatching(/^Un texte de Lou/u), 'Lou un']);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await cells())[0][0]).toBe('Camille un');
  // La même cellule récrite par l’autre reste la sienne.
  await write(peer, -150, 0, 'Lou deux');
  await peer.keyboard.press('Escape');
  await expect.poll(async () => (await cells())[0][0]).toBe('Lou deux');
  await page.keyboard.press('Control+z');
  await expect(page.getByText(/Une autre personne a changé cette cellule depuis/u)).toBeVisible();
  expect((await cells())[0][0]).toBe('Lou deux');
  await context.close();
});
