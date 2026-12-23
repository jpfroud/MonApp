import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const layer = page => page.getByTestId('dynamic-table');
const lane = (page, name) => page.getByTestId('table-lanes').getByRole('region', { name, exact: true });
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(500).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const at = (address, y) => ({ x: address * 256 + 1, y });
const letters = name => { const bytes = Buffer.from(name); return Array.from({ length: Math.ceil(bytes.length / 3) }, (_, index) => at(9600 + index, (bytes[index * 3] << 16) + ((bytes[index * 3 + 1] ?? 0) << 8) + (bytes[index * 3 + 2] ?? 0))); };

/** Quatre colonnes : texte, choix d’état, personne, case. */
const followUp = (lines, lanes = false) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 960, h: (lines.length + 1) * 56, stroke: '#c9ccd8', strokeWidth: 1,
  text: `monapp-table/1\n${JSON.stringify([['Tâche', 'État', 'Qui', 'Vu'], ...lines])}`, points: [at(9500, lanes ? 5 : 1), at(9511, 17), at(9512, 4), at(9513, 2), ...letters('Équipe')] });

async function openBoard(page, objects, view = { x: 480, y: 200, zoom: 1 }) {
  await registerByApi(page, 'Anne Tableau');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: view })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return id;
}
/** Un autre tableau, vide, pour la même personne. */
async function openBoardAgain(page) {
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Vide', objects: [] } })).json();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}
const objects = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
const rows = async (page, id) => JSON.parse((await objects(page, id)).find(({ type }) => type === 'table').text.slice('monapp-table/1\n'.length));
/** Clic au milieu d’une cellule, d’après la place du calque ; toutes les colonnes et toutes les lignes sont égales. */
async function cell(page, row, column, { rows: count, columns }, options) {
  const box = await layer(page).boundingBox();
  await page.mouse.click(box.x + box.width * (column + 0.4) / columns, box.y + box.height * (row + 0.5) / count, options);
}

test('la tuile pose un tableau dynamique, dont le départ guidé donne les colonnes', async ({ page }) => {
  const id = await openBoard(page, []);
  await page.keyboard.press('Escape');
  await button(page, 'Tableaux et zones').click();
  await button(page, 'Tableau dynamique').click();
  const question = page.getByRole('group', { name: 'Commencer le tableau' });
  await expect(question).toBeVisible();
  await shot(page, 'depart');
  await question.getByRole('button', { name: /Suivre des tâches/u }).click();
  await expect(question).toHaveCount(0);
  await expect.poll(() => rows(page, id)).toEqual([['Tâche', 'État', 'Responsable', 'Échéance'], ...Array.from({ length: 5 }, () => ['', '', '', ''])]);
  await expect(button(page, 'Type de État : Choix')).toBeVisible();
  await shot(page, 'taches');
  await button(page, 'Renommer le tableau Suivi des tâches').click();
  await page.getByRole('textbox', { name: 'Nom du tableau' }).fill('Salon de juin');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Renommer le tableau Salon de juin')).toBeVisible();
  await expect.poll(async () => (await objects(page, id))[0].points).toEqual(expect.arrayContaining(letters('Salon de juin')));
  await page.reload();
  await expect(button(page, 'Renommer le tableau Salon de juin')).toBeVisible();
  await expect(question).toHaveCount(0);
});

test('« Passer » donne une colonne et cinq lignes, et l’annulation rend la question', async ({ page }) => {
  const id = await openBoard(page, []);
  await button(page, 'Tableaux et zones').click();
  await button(page, 'Tableau dynamique').click();
  await button(page, 'Passer').click();
  await expect(button(page, 'Type de Nom : Texte')).toBeVisible();
  expect(await rows(page, id)).toEqual([['Nom'], [''], [''], [''], [''], ['']]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(button(page, 'Passer')).toBeVisible();
});

test('une valeur se change dans la cellule selon son type, et la colonne se trie', async ({ page }) => {
  const size = { rows: 4, columns: 4 };
  const id = await openBoard(page, [followUp([['b', '', '', ''], ['c', '', '', ''], ['a', '', '', '']])]);
  await expect(layer(page)).toBeVisible();
  await page.waitForTimeout(500);
  await cell(page, 1, 1, size);
  await cell(page, 1, 1, size);
  const picker = page.getByTestId('table-picker');
  await picker.getByRole('button', { name: 'En cours', exact: true }).click();
  await expect.poll(async () => (await rows(page, id))[1]).toEqual(['b', 'En cours', '', '']);
  await cell(page, 1, 2, size);
  await shot(page, 'personne');
  await picker.getByRole('button', { name: 'Anne Tableau', exact: true }).click();
  await expect.poll(async () => (await rows(page, id))[1][2]).toBe('Anne Tableau');
  await cell(page, 1, 3, size);
  await expect.poll(async () => (await rows(page, id))[1][3]).toBe('☑');
  await page.keyboard.press('Space');
  await expect.poll(async () => (await rows(page, id))[1][3]).toBe('');
  await cell(page, 2, 1, size);
  await expect(picker).toBeVisible();
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id))[2][1]).toBe('En cours');
  await button(page, 'Trier par Tâche').click();
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'a', 'b', 'c']);
  await button(page, 'Trier par Tâche, ordre inverse').click();
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'c', 'b', 'a']);
  await button(page, 'Type de Tâche : Texte').click();
  await page.getByRole('menuitemradio', { name: 'Date' }).click();
  await expect(button(page, 'Type de Tâche : Date')).toBeVisible();
  await shot(page, 'types');
  await button(page, 'Plus d’actions pour Équipe').click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Exporter en CSV' }).click();
  expect((await download).suggestedFilename()).toBe('Équipe.csv');
});

test('glisser une carte change son état pour tout le monde', async ({ page, browser }) => {
  const id = await openBoard(page, [followUp([['Affiche', 'À faire', 'Léa', '☑'], ['Salle', 'En cours', '', ''], ['', '', '', '']])]);
  await button(page, 'Ajouter la vue Colonnes').click();
  await expect(lane(page, 'À faire')).toContainText('Affiche');
  await shot(page, 'colonnes');
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await other.goto(`/?board=${id}`);
  await other.getByRole('tab', { name: 'Colonnes' }).click();
  await expect(lane(other, 'À faire')).toContainText('Affiche');
  const card = await page.getByRole('group', { name: /^Affiche/u }).boundingBox(), target = await lane(page, 'Fait').boundingBox();
  await page.mouse.move(card.x + 20, card.y + 12);
  await page.mouse.down();
  await page.mouse.move(target.x + 40, target.y + 30, { steps: 6 });
  await page.mouse.up();
  await expect(lane(other, 'Fait')).toContainText('Affiche');
  expect((await rows(page, id))[1]).toEqual(['Affiche', 'Fait', 'Léa', '☑']);
  await lane(page, 'Fait').getByRole('group').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(lane(other, 'En cours')).toContainText('Affiche');
  await button(page, 'Ajouter une ligne dans « À faire »').click();
  await expect.poll(async () => (await rows(page, id))[3]).toEqual(['Nouvelle ligne', 'À faire', '', '']);
  await context.close();
});

test('agrandir ouvre la grille entière, et le téléphone garde tout à portée', async ({ page }) => {
  await openBoard(page, [followUp([['Affiche', 'À faire', '', '']])]);
  await button(page, 'Agrandir Équipe').click();
  await expect(page.getByRole('dialog', { name: 'Grille du tableau' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoardAgain(page);
  await button(page, 'Plus d’outils').click();
  await button(page, 'Tableaux et zones').click();
  await button(page, 'Tableau dynamique').click();
  const question = page.getByRole('group', { name: 'Commencer le tableau' });
  await expect(question).toBeVisible();
  const box = await question.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await shot(page, 'telephone-depart');
  await question.getByRole('button', { name: /Noter des décisions/u }).click();
  await expect(button(page, 'Renommer le tableau Décisions')).toBeVisible();
  await expect.poll(async () => (await button(page, 'Renommer le tableau Décisions').boundingBox()).x).toBeGreaterThanOrEqual(0);
  await shot(page, 'telephone');
});

test('des post-it lâchés sur le tableau deviennent ses lignes, et une annulation rend tout', async ({ page }) => {
  const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', x, y, w: 120, h: 120, text, color: '#ffe9a8' });
  const table = { ...followUp([['Déjà là', '', '', ''], ['', '', '', '']]), y: 260 };
  const notes = [note('Troisième', 0, 125), note('Deuxième', 125, 0), note('Premier', 0, 0)];
  const id = await openBoard(page, [table, ...notes], { x: 480, y: 250, zoom: 1 });
  await page.waitForTimeout(500);
  const box = await layer(page).boundingBox();
  const place = (x, y) => [box.x + x, box.y + y - 260];
  await page.mouse.move(...place(-30, -30));
  await page.mouse.down();
  await page.mouse.move(...place(250, 248), { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(...place(60, 60));
  await page.mouse.down();
  await page.mouse.move(...place(460, 330), { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'Déjà là', 'Premier', 'Deuxième', 'Troisième']);
  expect(await objects(page, id)).toHaveLength(1);
  await shot(page, 'deposes');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await objects(page, id)).filter(({ type }) => type === 'sticky').map(({ text, x, y }) => [text, x, y]).sort())
    .toEqual(notes.map(({ text, x, y }) => [text, x, y]).sort());
  expect(await rows(page, id)).toEqual([['Tâche', 'État', 'Qui', 'Vu'], ['Déjà là', '', '', ''], ['', '', '', '']]);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await objects(page, id)).length).toBe(1);
});
