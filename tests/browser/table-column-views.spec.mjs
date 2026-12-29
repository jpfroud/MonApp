import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const grid = page => page.getByTestId('table-rows');
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const at = (address, y) => ({ x: address * 256 + 1, y });
const heads = ['Tâche', 'État', 'Prix', 'Sujets'];
const lines = [['Salle', 'Fait', '12,5', 'son'], ['Traiteur', 'À faire', '1200', ''], ['Affiche', 'À faire', '3', '']];
const table = (lines, points) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 960, h: 224, stroke: '#c9ccd8', strokeWidth: 1, text: `canevif/table\n${JSON.stringify([heads, ...lines])}`, points: [at(9500, 1), at(9511, 17), ...points] });

async function openBoard(page, content = lines, points = []) {
  await registerByApi(page, 'Anne Tableau');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: [table(content, points)] } })).json();
  await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 480, y: 200, zoom: 1 } });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return id;
}
async function join(page, browser, id, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await other.goto(`/?board=${id}`);
  await expect(other.locator('#connection-status')).toContainText('En direct');
  return other;
}
const rows = async (page, id) => JSON.parse((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].text.slice('canevif/table\n'.length));
async function setKind(page, head, from, to) {
  await button(page, `Type de ${head} : ${from}`).click();
  await page.getByRole('menuitemradio', { name: to, exact: true }).click();
  await expect(button(page, `Type de ${head} : ${to}`)).toBeVisible();
}
async function addView(page, kind) {
  await button(page, 'Ajouter une vue').click();
  await page.getByRole('menuitem', { name: kind, exact: true }).click();
}

test('nombre, paragraphe, choix multiple et adresse gardent les valeurs, et un type qui ne les lit pas est grisé', async ({ page, browser }) => {
  const id = await openBoard(page);
  await button(page, 'Type de Tâche : Texte').click();
  await expect(page.getByRole('menuitemradio', { name: /^Nombre/u })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menuitemradio', { name: /^Adresse web/u })).toHaveAttribute('aria-disabled', 'true');
  await shot(page, 'types');
  await page.keyboard.press('Escape');
  await setKind(page, 'Prix', 'Texte', 'Nombre');
  await setKind(page, 'Sujets', 'Texte', 'Choix multiple');
  await setKind(page, 'Tâche', 'Texte', 'Paragraphe');
  expect(await rows(page, id)).toEqual([heads, ...lines]);
  const other = await join(page, browser, id);
  await expect(button(other, 'Type de Prix : Nombre')).toBeVisible();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(button(other, 'Type de Tâche : Texte')).toBeVisible();
  await other.context().close();
});

test('les choix d’une colonne se règlent, et un choix utilisé dit où il l’est', async ({ page, browser }) => {
  const id = await openBoard(page), other = await join(page, browser, id);
  await button(page, 'Type de État : Choix').click();
  await page.getByRole('menuitem', { name: 'Régler les choix…' }).click();
  const panel = page.getByRole('dialog', { name: 'Choix de État' });
  await panel.getByRole('textbox', { name: 'Nouveau choix' }).fill('Bloqué');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('textbox', { name: 'Nom du choix Bloqué' })).toBeVisible();
  await panel.getByRole('textbox', { name: 'Nom du choix Fait' }).fill('Terminé');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id))[1][1]).toBe('Terminé');
  await panel.getByRole('combobox', { name: 'Couleur de Terminé' }).selectOption({ label: 'Vert' });
  await panel.getByRole('button', { name: 'Supprimer À faire' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Encore utilisé aux lignes 2, 3. Changez d’abord ces cellules.');
  await panel.getByRole('button', { name: 'Supprimer En cours' }).click();
  await expect(panel.getByRole('textbox', { name: 'Nom du choix En cours' })).toHaveCount(0);
  await shot(page, 'choix');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await button(other, 'Type de État : Choix').click();
  await other.getByRole('menuitem', { name: 'Régler les choix…' }).click();
  await expect(other.getByRole('combobox', { name: 'Couleur de Terminé' })).toHaveValue('#cdebc9');
  await other.context().close();
});

test('une vue a son nom, son regroupement, son filtre, son tri et ses colonnes, sans toucher à « Tableau »', async ({ page, browser }) => {
  const id = await openBoard(page);
  await setKind(page, 'Prix', 'Texte', 'Nombre');
  await addView(page, 'Tableau');
  await expect(page.getByRole('tab', { name: 'Tableau 2' })).toHaveAttribute('aria-selected', 'true');
  await button(page, 'Actions de la vue Tableau 2').click();
  await page.getByRole('menuitem', { name: 'Renommer' }).click();
  await page.getByRole('textbox', { name: 'Nom de la vue' }).fill('Dépenses');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Dépenses' })).toBeVisible();
  await button(page, 'Régler la vue Dépenses').click();
  const panel = page.getByRole('dialog', { name: 'Réglages de la vue Dépenses' });
  await panel.getByRole('combobox', { name: 'Trier par' }).selectOption({ label: 'Prix' });
  await panel.getByRole('combobox', { name: 'Sens du tri' }).selectOption({ label: 'Décroissant' });
  await panel.getByRole('checkbox', { name: 'Sujets' }).click();
  await panel.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await panel.getByRole('combobox', { name: 'Colonne du filtre 1' }).selectOption({ label: 'Prix' });
  await panel.getByRole('combobox', { name: 'Condition du filtre 1' }).selectOption({ label: 'au moins' });
  await panel.getByRole('textbox', { name: 'Valeur du filtre 1' }).fill('10');
  await page.keyboard.press('Enter');
  await expect(grid(page).locator('[data-row]')).toHaveCount(2);
  await shot(page, 'reglages');
  await page.keyboard.press('Escape');
  await expect(grid(page).locator('[data-row]').first()).toContainText('Traiteur');
  await expect(grid(page).getByRole('columnheader', { name: 'Sujets' })).toHaveCount(0);
  const other = await join(page, browser, id);
  await other.getByRole('tab', { name: 'Dépenses' }).click();
  await expect(grid(other).locator('[data-row]')).toHaveCount(2);
  await grid(page).getByRole('button', { name: /^Tâche, ligne 2/u }).press('Enter');
  await grid(page).getByRole('textbox', { name: 'Tâche, ligne 2' }).fill('Buffet');
  await page.keyboard.press('Enter');
  await expect(grid(other)).toContainText('Buffet');
  expect(await rows(page, id)).toEqual([heads, lines[0], ['Buffet', 'À faire', '1200', ''], lines[2]]);
  await button(page, 'Actions de la vue Dépenses').click();
  await page.getByRole('menuitem', { name: 'Dupliquer' }).click();
  await button(page, 'Actions de la vue Dépenses, copie').click();
  await page.getByRole('menuitem', { name: 'Déplacer à gauche' }).click();
  await expect(page.getByRole('tab')).toHaveText(['Tableau', 'Dépenses, copie', 'Dépenses']);
  await button(page, 'Actions de la vue Dépenses, copie').click();
  await page.getByRole('menuitem', { name: 'Supprimer la vue' }).click();
  await expect(other.getByRole('tab')).toHaveText(['Tableau', 'Dépenses']);
  await expect(page.getByRole('tab', { name: 'Tableau' })).toHaveAttribute('aria-selected', 'true');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(other.getByRole('tab')).toHaveText(['Tableau', 'Dépenses, copie', 'Dépenses']);
  await other.context().close();
});

test('deux choix cochés de suite restent dans la cellule', async ({ page }) => {
  const id = await openBoard(page);
  await setKind(page, 'Sujets', 'Texte', 'Choix multiple');
  await button(page, 'Type de Sujets : Choix multiple').click();
  await page.getByRole('menuitem', { name: 'Régler les choix…' }).click();
  await page.getByRole('textbox', { name: 'Nouveau choix' }).fill('image');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Nom du choix image' })).toBeVisible();
  await page.keyboard.press('Escape');
  const box = await page.getByTestId('dynamic-table').boundingBox();
  const cell = (row, column) => page.mouse.click(box.x + box.width * (column + 0.4) / 4, box.y + box.height * (row + 0.5) / 4);
  await cell(2, 3);
  const picker = page.getByTestId('table-picker');
  await picker.getByText('son', { exact: true }).click();
  await picker.getByText('image', { exact: true }).click();
  await expect.poll(async () => (await rows(page, id))[2][3]).toBe('son, image');
  await shot(page, 'multiple');
  await page.keyboard.press('Escape');
});

test('à 390 px, une vue regroupée se lit et se règle dans l’écran', async ({ page, browser }) => {
  const id = await openBoard(page);
  await addView(page, 'Tableau');
  const phone = await join(page, browser, id, { width: 390, height: 844 });
  await phone.getByRole('tab', { name: 'Tableau 2' }).click();
  await button(phone, 'Régler la vue Tableau 2').click();
  const panel = phone.getByRole('dialog', { name: 'Réglages de la vue Tableau 2' });
  await panel.getByRole('combobox', { name: 'Regrouper par' }).selectOption({ label: 'État' });
  await expect(grid(page).getByRole('rowheader', { name: /À faire 2/u })).toBeVisible();
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await shot(phone, 'telephone');
  await phone.context().close();
});

test('une saisie suit sa ligne quand quelqu’un trie, et le clavier revient à la cellule', async ({ page, browser }) => {
  const id = await openBoard(page);
  await addView(page, 'Tableau');
  const other = await join(page, browser, id);
  const field = grid(page).getByRole('textbox', { name: /^Tâche, ligne/u });
  await grid(page).getByRole('button', { name: /^Tâche, ligne 1 /u }).press('Enter');
  await field.fill('Salle bleue');
  await button(other, 'Trier par Tâche').click();
  await expect(grid(page).locator('[data-row="1"]')).toContainText('Affiche');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id)).map(row => row[0]).sort()).toEqual(['Affiche', 'Salle bleue', 'Traiteur', 'Tâche'].sort());
  await expect(grid(page).getByRole('button', { name: /Salle bleue$/u })).toBeFocused();
  // La même cellule changée par quelqu’un d’autre : rien n’est écrasé, et le texte tapé est rendu.
  await grid(page).getByRole('button', { name: /^Tâche, ligne 1 /u }).press('Enter');
  await field.fill('Mon texte');
  await other.getByRole('tab', { name: 'Tableau 2' }).click();
  await grid(other).getByRole('button', { name: /^Tâche, ligne 1 /u }).press('Enter');
  await grid(other).getByRole('textbox', { name: 'Tâche, ligne 1' }).fill('Son texte');
  await other.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id))[1][0]).toBe('Son texte');
  await expect(grid(page).locator('[data-row="2"]')).toBeVisible();
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Mon texte').first()).toBeVisible();
  expect((await rows(page, id))[1][0]).toBe('Son texte');
  await other.context().close();
});

test('deux vues ajoutées au même instant restent toutes les deux', async ({ page, browser }) => {
  const id = await openBoard(page), other = await join(page, browser, id);
  for (const one of [page, other]) await button(one, 'Ajouter une vue').click();
  await Promise.all([page, other].map(one => one.getByRole('menuitem', { name: 'Tableau', exact: true }).click()));
  for (const one of [page, other]) await expect(one.getByRole('tab')).toHaveCount(3);
  await other.context().close();
});

test('une date incomplète reste dans la cellule qu’on ouvre puis quitte', async ({ page }) => {
  const id = await openBoard(page, [['Fête', '', '2026-05 à confirmer', ''], ['Bal', '', '2026-05-12', '']], [at(9512, 3)]);
  await addView(page, 'Tableau');
  for (const row of [1, 2]) {
    await grid(page).getByRole('button', { name: new RegExp(`^Prix, ligne ${row} `, 'u') }).click();
    await grid(page).getByLabel(`Prix, ligne ${row}`, { exact: true }).press('Tab');
    await grid(page).getByRole('columnheader', { name: 'Tâche' }).click();
  }
  await page.waitForTimeout(500);
  expect((await rows(page, id)).slice(1).map(row => row[2])).toEqual(['2026-05 à confirmer', '2026-05-12']);
});

test('une colonne supprimée pendant la saisie laisse la page debout et rend le texte tapé', async ({ page, browser }) => {
  const id = await openBoard(page);
  await addView(page, 'Tableau');
  const other = await join(page, browser, id);
  await grid(page).getByRole('button', { name: /^Sujets, ligne 1 /u }).press('Enter');
  const field = grid(page).getByRole('textbox', { name: /^Sujets, ligne/u });
  await field.fill('texte précieux');
  const box = await other.getByTestId('dynamic-table').boundingBox();
  await other.mouse.click(box.x + box.width * 0.95, box.y + 40);
  await other.mouse.click(box.x + box.width * 0.8, box.y + 20);
  await other.getByRole('button', { name: 'Supprimer la colonne', exact: true }).click();
  await expect(grid(page).getByRole('columnheader', { name: 'Sujets' })).toHaveCount(0);
  await expect(field).toHaveValue('texte précieux');
  await page.keyboard.press('Enter');
  await expect(page.getByText('texte précieux').first()).toBeVisible();
  expect((await rows(page, id)).flat()).not.toContain('texte précieux');
  await other.context().close();
});

test('un tableau supprimé pendant la saisie rend le texte tapé', async ({ page, browser }) => {
  const id = await openBoard(page);
  await addView(page, 'Tableau');
  const other = await join(page, browser, id);
  await grid(page).getByRole('button', { name: /^Tâche, ligne 1 /u }).press('Enter');
  await grid(page).getByRole('textbox', { name: 'Tâche, ligne 1' }).fill('texte précieux');
  await button(other, 'Plus d’actions pour Tableau').click();
  await other.getByRole('menuitem', { name: /^Supprimer/u }).click();
  await expect(page.getByTestId('dynamic-table')).toHaveCount(0);
  await expect(page.getByText('texte précieux').first()).toBeVisible();
  await other.context().close();
});

test('dans une vue ajoutée, deux choix cochés aussitôt se gardent malgré un réseau lent', async ({ page }) => {
  const id = await openBoard(page, [['Salle', '', '', 'son'], ['Bal', '', '', 'image']]);
  await setKind(page, 'Sujets', 'Texte', 'Choix multiple');
  await addView(page, 'Tableau');
  await page.route('**/table-fields/**', async route => { await new Promise(done => setTimeout(done, 400)); await route.continue(); });
  await grid(page).getByLabel(/^Sujets, ligne 1 /u).click();
  const boxes = grid(page).getByRole('group', { name: 'Sujets, ligne 1' });
  await boxes.getByRole('checkbox', { name: 'image' }).click();
  await boxes.getByRole('checkbox', { name: 'son' }).click();
  await expect.poll(async () => (await rows(page, id))[1][3]).toBe('image');
  await page.waitForTimeout(800);
  expect((await rows(page, id))[1][3]).toBe('image');
  await expect(page.getByText(/vient d’être modifiée/u)).toHaveCount(0);
});

test('annuler son réglage n’efface pas celui que quelqu’un vient de faire', async ({ page, browser }) => {
  const id = await openBoard(page), other = await join(page, browser, id);
  await addView(page, 'Tableau');
  await expect(other.getByRole('tab')).toHaveCount(2);
  await other.getByRole('tab', { name: 'Tableau 2' }).click();
  await button(other, 'Actions de la vue Tableau 2').click();
  await other.getByRole('menuitem', { name: 'Renommer' }).click();
  await other.getByRole('textbox', { name: 'Nom de la vue' }).fill('Budget');
  // Les deux gestes partent ensemble : l’annulation ne connaît pas encore le nouveau nom.
  await Promise.all([other.keyboard.press('Enter'), button(page, 'Annuler (Ctrl+Z)').click()]);
  await page.waitForTimeout(1500);
  const seen = await Promise.all([page, other].map(one => one.getByRole('tab').allTextContents()));
  expect(seen[0]).toEqual(seen[1]);
  // Selon l’ordre d’arrivée, la vue est renommée ou retirée ; jamais remise à son ancien nom.
  expect([['Tableau'], ['Tableau', 'Budget']]).toContainEqual(seen[0]);
  await other.context().close();
});

test('deux réglages de filtre donnés coup sur coup se gardent malgré un réseau lent', async ({ page }) => {
  await openBoard(page);
  await setKind(page, 'Prix', 'Texte', 'Nombre');
  await addView(page, 'Tableau');
  await button(page, 'Régler la vue Tableau 2').click();
  const panel = page.getByRole('dialog', { name: 'Réglages de la vue Tableau 2' });
  await panel.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await page.route('**/table-fields/**', async route => { await new Promise(done => setTimeout(done, 500)); await route.continue(); });
  await panel.getByRole('combobox', { name: 'Colonne du filtre 1' }).selectOption({ label: 'Prix' });
  await panel.getByRole('combobox', { name: 'Condition du filtre 1' }).selectOption({ label: 'au moins' });
  await panel.getByRole('textbox', { name: 'Valeur du filtre 1' }).fill('10');
  await page.keyboard.press('Enter');
  await expect(grid(page).locator('[data-row]')).toHaveCount(2);
  await page.waitForTimeout(1800);
  await expect(panel.getByRole('combobox', { name: 'Condition du filtre 1' })).toHaveValue('above');
  await expect(grid(page).locator('[data-row]')).toHaveCount(2);
});

test('un choix ajouté ou renommé, puis un clic hors du volet : rien de tapé ne se perd', async ({ page }) => {
  const id = await openBoard(page);
  const open = async () => { await button(page, 'Type de État : Choix').click(); await page.getByRole('menuitem', { name: 'Régler les choix…' }).click(); };
  await open();
  await page.getByRole('textbox', { name: 'Nom du choix Fait', exact: true }).fill('Terminé');
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 60);
  await expect(page.getByRole('textbox', { name: 'Nom du choix Fait', exact: true })).toHaveCount(0);
  await expect.poll(async () => (await rows(page, id))[1][1]).toBe('Terminé');
  await open();
  await page.getByRole('textbox', { name: 'Nom du choix Terminé', exact: true }).fill('Abandonné');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect((await rows(page, id))[1][1]).toBe('Terminé');
});

test('une vue « Tableau » ajoutée dit les dates dans la langue de la personne, et garde la valeur enregistrée', async ({ page }) => {
  const dated = [['Salle', '2027-03-02', '', ''], ['Traiteur', '2027-04-15', '', '']];
  const id = await openBoard(page, dated);
  await button(page, 'Type de État : Choix').click();
  await page.getByRole('menuitemradio', { name: 'Date', exact: true }).click();
  await addView(page, 'Tableau');
  await expect(grid(page).locator('tr[data-row="1"] td[data-column="1"]')).toHaveText('2 mars 2027');
  await expect(grid(page).getByRole('button', { name: /État, ligne 1 : 2 mars 2027/u })).toBeVisible();
  expect((await rows(page, id))[1][1]).toBe('2027-03-02');
});
