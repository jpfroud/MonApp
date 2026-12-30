import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openFacilitation, registerByApi, withoutGuides } from './support.mjs';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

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
  text: `canevif/table\n${JSON.stringify([['Tâche', 'État', 'Qui', 'Vu'], ...lines])}`, points: [at(9500, lanes ? 5 : 1), at(9511, 17), at(9512, 4), at(9513, 2), ...letters('Équipe')] });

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
const rows = async (page, id) => JSON.parse((await objects(page, id)).find(({ type }) => type === 'table').text.slice('canevif/table\n'.length));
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
  // Ces textes ne sont pas des dates : le type est grisé et rien ne change.
  await expect(page.getByRole('menuitemradio', { name: /^Date/u })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('menuitemradio', { name: /^Date/u }).click({ force: true });
  await page.getByRole('menuitemradio', { name: 'Personne' }).click();
  await expect(button(page, 'Type de Tâche : Personne')).toBeVisible();
  await shot(page, 'types');
  await button(page, 'Plus d’actions pour Équipe').click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Exporter en CSV' }).click();
  expect((await download).suggestedFilename()).toBe('Équipe.csv');
});

test('glisser une carte change son état pour tout le monde', async ({ page, browser }) => {
  const id = await openBoard(page, [followUp([['Affiche', 'À faire', 'Léa', '☑'], ['Salle', 'En cours', '', ''], ['', '', '', '']])]);
  await button(page, 'Ajouter une vue').click();
  await page.getByRole('menuitem', { name: 'Colonnes' }).click();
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

test('une carte tenue reste la même quand quelqu’un trie, et se refuse si quelqu’un l’a déjà classée', async ({ page, browser }) => {
  const id = await openBoard(page, [followUp([['Zèbre', 'À faire', '', ''], ['Affiche', 'À faire', '', '']], true)]);
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await other.goto(`/?board=${id}`);
  await expect(button(other, 'Trier par Tâche')).toBeVisible();
  await page.getByRole('tab', { name: 'Tableau' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Colonnes' })).toBeFocused();
  const hold = async name => {
    const card = await page.getByRole('group', { name }).boundingBox(), target = await lane(page, 'Fait').boundingBox();
    await page.mouse.move(card.x + 20, card.y + 12);
    await page.mouse.down();
    await page.mouse.move(target.x + 40, target.y + 30, { steps: 6 });
  };
  await hold(/^Zèbre/u);
  await button(other, 'Trier par Tâche').click();
  await expect(lane(page, 'À faire').getByRole('group').first()).toContainText('Affiche');
  await page.mouse.up();
  await expect.poll(async () => (await rows(page, id)).slice(1).map(row => row.slice(0, 2))).toEqual([['Affiche', 'À faire'], ['Zèbre', 'Fait']]);
  await hold(/^Affiche/u);
  await other.getByRole('tab', { name: 'Colonnes' }).click();
  await expect(lane(other, 'À faire').getByRole('group')).toHaveCount(1);
  await lane(other, 'À faire').getByRole('group').focus();
  await other.keyboard.press('ArrowRight');
  await expect(lane(page, 'En cours')).toContainText('Affiche');
  await page.mouse.up();
  await expect(page.getByText(/vient d’être modifiée par quelqu’un d’autre/u).first()).toBeVisible();
  expect((await rows(page, id))[1][1]).toBe('En cours');
  await context.close();
});

test('Entrée valide la cellule et descend ; Maj + Entrée va à la ligne', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Affiche', '', '', ''], ['', '', '', '']])]);
  await cell(page, 1, 0, { rows: 3, columns: 4 });
  await cell(page, 1, 0, { rows: 3, columns: 4 });
  await page.keyboard.press('End');
  await page.keyboard.type(' A3');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('recto');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Salle');
  await expect.poll(async () => (await rows(page, id))[1][0]).toBe('Affiche A3\nrecto');
  // Dernière ligne : le texte part, la cellule reste choisie.
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'Affiche A3\nrecto', 'Salle']);
});

test('Échap laisse la date d’avant', async ({ page }) => {
  const table = followUp([['Affiche', '', '', '']]);
  const id = await openBoard(page, [{ ...table, points: [at(9500, 1), at(9512, 3), ...letters('Équipe')] }]);
  await cell(page, 1, 2, { rows: 2, columns: 4 });
  await cell(page, 1, 2, { rows: 2, columns: 4 });
  const date = page.getByTestId('table-picker').locator('input');
  await date.fill('2026-12-24');
  await date.press('Escape');
  await expect(page.getByTestId('table-picker')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect((await rows(page, id))[1][2]).toBe('');
});

test('Entrée dans une date vide garde le texte de la cellule, et « 27 » donne 2027', async ({ page }) => {
  const table = followUp([['Affiche', '', 'mi-mars', ''], ['Salle', '', '', '']]);
  const id = await openBoard(page, [{ ...table, points: [at(9500, 1), at(9512, 3), ...letters('Équipe')] }]);
  const size = { rows: 3, columns: 4 };
  const date = page.getByTestId('table-picker').locator('input');
  // Le premier clic choisit le tableau, le second la cellule.
  await cell(page, 1, 2, size);
  await cell(page, 1, 2, size);
  await date.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  expect((await rows(page, id))[1][2]).toBe('mi-mars');
  // Les valeurs proposées couvrent la cellule du dessous.
  await page.keyboard.press('Escape');
  await cell(page, 2, 2, size);
  await date.fill('0027-05-12');
  await date.press('Enter');
  await expect.poll(async () => (await rows(page, id))[2][2]).toBe('2027-05-12');
  // Effacée exprès, la date part.
  await cell(page, 1, 0, size);
  await cell(page, 2, 2, size);
  await expect(date).toHaveValue('2027-05-12');
  await date.fill('');
  await date.press('Enter');
  await expect.poll(async () => (await rows(page, id))[2][2]).toBe('');
});

test('un texte dans une colonne de cases ne se perd ni d’un clic, ni à la première espace', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Affiche', '', '', 'vu par Léa'], ['Salle', '', '', '']])]);
  const size = { rows: 3, columns: 4 };
  await cell(page, 1, 3, size);
  await cell(page, 1, 3, size);
  await page.keyboard.press('Enter');
  await page.keyboard.type(' et Sam');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id))[1][3]).toBe('vu par Léa et Sam');
  await page.keyboard.press('Escape');
  await cell(page, 2, 3, size);
  await expect.poll(async () => (await rows(page, id))[2][3]).toBe('☑');
  await page.keyboard.press('Space');
  await expect.poll(async () => (await rows(page, id))[2][3]).toBe('');
  await page.keyboard.type('à revoir demain');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await rows(page, id))[2][3]).toBe('à revoir demain');
});

test('un texte tapé juste après avoir décoché, avant que la case soit partie, s’enregistre sans refus', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Affiche', '', '', '☑'], ['Salle', '', '', '']])]);
  let release;
  const free = new Promise(resolve => { release = resolve; });
  await page.route('**/table-fields/**', async route => { await free; await route.continue().catch(() => {}); });
  await page.keyboard.press('Escape');
  await cell(page, 0, 0, { rows: 3, columns: 4 });
  await cell(page, 0, 3, { rows: 3, columns: 4 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await page.keyboard.type('à revoir demain');
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(200);
  release();
  await expect.poll(async () => (await rows(page, id))[1][3]).toBe('à revoir demain');
  await expect(page.getByText(/modifiée par quelqu’un d’autre/u)).toHaveCount(0);
});

test('à la dernière ligne, taper après Entrée n’efface pas ce qui vient d’être écrit', async ({ page }) => {
  const id = await openBoard(page, [followUp([['', '', '', '']])]);
  await cell(page, 1, 0, { rows: 2, columns: 4 });
  await cell(page, 1, 0, { rows: 2, columns: 4 });
  await page.keyboard.type('Salle');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page, id))[1][0]).toBe('Salle');
  await page.keyboard.type(' verte');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await rows(page, id))[1][0]).toBe('Salle verte');
});

test('agrandir ouvre la grille entière, et le téléphone garde tout à portée', async ({ page }) => {
  await openBoard(page, [followUp([['Affiche', 'À faire', '', '']])]);
  await button(page, 'Agrandir Équipe').click();
  await expect(page.getByRole('dialog', { name: 'Grille du tableau' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoardAgain(page);
  const id = new URL(page.url()).searchParams.get('board');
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
  await shot(page, 'telephone-decisions');
  await expect.poll(() => rows(page, id)).toContainEqual(['Décision', 'État', 'Décidée par', 'Le']);
  // Quatre colonnes ne tiennent pas dans 390 px : elles se resserrent sans que leur titre passe sous ses commandes.
  expect((await objects(page, id))[0].w).toBe(640);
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

test('un post-it plus ancien glissé sur la vue Colonnes se voit, et prend le choix de la colonne visée', async ({ page }) => {
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: 420, w: 100, h: 100, color: '#ffe066' });
  const id = await openBoard(page, [note('Devis', 100), note('Relance', 300), followUp([['Affiche', 'À faire', '', ''], ['Salle', 'Fait', '', ''], ['', '', '', '']], true)]);
  await page.getByRole('tab', { name: 'Colonnes' }).click();
  await page.keyboard.press('Escape');
  const origin = await layer(page).boundingBox();
  const drag = async (from, name) => {
    const target = await lane(page, name).boundingBox();
    await page.mouse.move(origin.x + from, origin.y + 470);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + 150, { steps: 6 });
    await expect(page.locator('[data-lane][data-aimed]')).toHaveAttribute('aria-label', name);
    await expect(page.locator('.dynamic-table[data-receiving]')).toHaveCount(1);
  };
  await drag(150, 'Fait');
  await shot(page, 'colonnes-pendant');
  await page.mouse.up();
  await expect(lane(page, 'Fait')).toContainText('Devis');
  await expect(page.locator('.dynamic-table[data-receiving], [data-aimed]')).toHaveCount(0);
  expect((await rows(page, id))[3]).toEqual(['Devis', 'Fait', '', '']);
  // Sans ligne vide, la suivante s’ajoute en bas, avec le même soin.
  await drag(350, 'À faire');
  await page.mouse.up();
  await expect(lane(page, 'À faire')).toContainText('Relance');
  expect((await rows(page, id))[4]).toEqual(['Relance', 'À faire', '', '']);
  expect((await objects(page, id)).filter(({ type }) => type === 'sticky')).toEqual([]);
  await shot(page, 'colonnes-apres');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await objects(page, id)).filter(({ type }) => type === 'sticky').map(({ text, x, y, layer: level }) => [text, x, y, level ?? 0])).toEqual([['Relance', 300, 420, 0]]);
  expect(await rows(page, id)).toHaveLength(4);
});

test('un post-it posé depuis la bibliothèque devient une ligne, d’une seule annulation, et y reste rangé', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Déjà là', '', '', ''], ['', '', '', '']])]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const note = (text, x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: 5000, w: 120, h: 120, text, color: '#ffe9a8', ...fields });
  const shelf = { Lot: [note('Deuxième', 140), note('Premier', 0)], 'Étiqueté': [note('Urgent', 0, { tags: ['urgent'] })] };
  for (const [name, notes] of Object.entries(shelf)) {
    const kept = await page.request.put(`/api/content-library/${randomUUID()}`, { headers: { 'X-Canevif-Account': user.id }, data: { name, boardId: id, scene: { objects: notes } } });
    expect(kept.status(), await kept.text()).toBe(201);
  }
  const drop = async (name, row) => {
    await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Bibliothèque de contenu').click();
    const tile = page.locator('.library-tile__choice', { hasText: name });
    await expect(tile.locator('img')).toBeVisible();
    const from = await tile.boundingBox(), box = await layer(page).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 3);
    await page.mouse.down();
    await page.mouse.move(box.x + 700, box.y + 56 * row + 28, { steps: 6 });
    await page.mouse.up();
  };
  await drop('Lot', 2);
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'Déjà là', 'Premier', 'Deuxième']);
  expect(await objects(page, id)).toHaveLength(1);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await rows(page, id)).map(row => row[0])).toEqual(['Tâche', 'Déjà là', '']);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await rows(page, id)).length).toBe(4);
  await drop('Étiqueté', 2);
  await expect.poll(async () => (await objects(page, id)).filter(({ type }) => type === 'sticky').map(({ text }) => text)).toEqual(['Urgent']);
  expect(await rows(page, id)).toHaveLength(4);
});

test('un post-it étiqueté reste posé, et l’annulation d’un dépôt attend la fin du mode privé', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const note = (text, x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: 0, w: 120, h: 120, text, color: '#ffe9a8', ...fields });
  const table = { ...followUp([['', '', '', ''], ['', '', '', '']]), y: 260 };
  const id = await openBoard(page, [table, note('Étiqueté', 0, { tags: ['urgent'] }), note('Simple', 200)], { x: 480, y: 250, zoom: 1 });
  await page.waitForTimeout(500);
  const box = await layer(page).boundingBox();
  const drop = async (x, onto) => {
    await page.mouse.move(box.x + x, box.y - 200);
    await page.mouse.down();
    await page.mouse.move(box.x + onto, box.y + 90, { steps: 8 });
    await page.mouse.up();
  };
  await drop(60, 700);
  await expect(page.getByText(/avec une étiquette, un lien ou des réactions reste posé/u).first()).toBeVisible();
  await drop(260, 260);
  await expect.poll(async () => (await rows(page, id))[1][0]).toBe('Simple');
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours' })).toBeVisible();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(page.getByText(/un texte commun ne change pas/u).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  expect((await objects(page, id)).filter(({ type }) => type === 'sticky').map(({ text }) => text)).toEqual(['Étiqueté']);
});

test('deux personnes qui déposent chacune un post-it au même moment gardent leurs deux lignes', async ({ page, browser }) => {
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', x, y: 0, w: 120, h: 120, text, color: '#ffe9a8' });
  const table = { ...followUp([['', '', '', ''], ['', '', '', '']]), y: 260 };
  const id = await openBoard(page, [table, note('Lou', 0), note('Noa', 300)], { x: 480, y: 250, zoom: 1 });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await grantByApi(page, id, await registerByApi(other, 'Noa Dépôt'), 'editor');
  await other.goto(`/?board=${id}`);
  await expect(other.locator('#connection-status')).toContainText('En direct');
  await expect(layer(other)).toBeVisible();
  await page.waitForTimeout(500);
  const hold = async (view, x) => {
    const box = await layer(view).boundingBox();
    await view.mouse.move(box.x + x, box.y - 200);
    await view.mouse.down();
    await view.mouse.move(box.x + x + 200, box.y + 90, { steps: 8 });
  };
  await Promise.all([hold(page, 60), hold(other, 360)]);
  await Promise.all([page.mouse.up(), other.mouse.up()]);
  for (const view of [page, other]) await expect.poll(async () => (await rows(view, id)).slice(1).map(row => row[0]).filter(Boolean).sort(), { timeout: 15_000 }).toEqual(['Lou', 'Noa']);
  await expect.poll(async () => (await objects(page, id)).length).toBe(1);
  // Le dernier dépôt s’annule sans toucher à l’autre ; le premier attend, car le tableau a changé depuis.
  const [first, last] = (await rows(page, id)).slice(1).map(row => row[0]);
  await button(last === 'Noa' ? other : page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await rows(page, id)).slice(1).map(row => row[0]).filter(Boolean)).toEqual([first]);
  expect((await objects(page, id)).filter(({ type }) => type === 'sticky').map(({ text }) => text)).toEqual([last]);
  await context.close();
});

test('pendant un vote, le tableau reçoit une voix dans ses deux vues et ne se modifie pas', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Affiche', 'À faire', '', ''], ['Salle', 'En cours', '', '']], true)]);
  const before = (await objects(page, id))[0];
  await button(page, 'Animer').click();
  await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
  await page.getByRole('menuitem', { name: 'Lancer un vote', exact: true }).click();
  const setup = page.getByRole('dialog', { name: 'Lancer un vote', exact: true });
  await button(setup, 'Un vote de plus').click();
  await button(setup, 'Lancer le vote').click();
  await button(page, 'Commencer à voter').click();
  const bar = page.getByRole('region', { name: 'Vote en cours', exact: true });
  await expect(bar).toContainText('votes restants');
  const mark = page.locator(`[data-testid="canvas-vote-mark"][data-object-id="${before.id}"]`);
  await cell(page, 2, 1, { rows: 3, columns: 4 });
  await expect(mark).toBeVisible();
  await expect(layer(page).getByRole('button', { name: /^(Trier|Type|Renommer)/u })).toHaveCount(0);
  await expect(page.getByTestId('table-picker')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Colonnes' }).click();
  await expect(lane(page, 'À faire')).toContainText('Affiche');
  await lane(page, 'À faire').getByRole('group').click({ force: true });
  await expect(mark).toContainText('2');
  await shot(page, 'vote-colonnes');
  expect((await objects(page, id))[0].text).toBe(before.text);
});

test('le rideau du plan cache aussi le nom et les vues du tableau', async ({ page }) => {
  await registerByApi(page, 'Anne Rideau');
  const table = followUp([['Affiche', 'À faire', '', '']], true);
  const area = { id: randomUUID(), type: 'frame', text: 'Suivi', x: -60, y: -120, w: 1080, h: 420 };
  const board = await plannedBoard(page, [area, { ...table, frameParentId: area.id }], [area]);
  const plan = await openPlan(page, board.id);
  await expect(page.getByRole('tab', { name: 'Colonnes' })).toBeVisible();
  await plan.getByRole('button', { name: /^Masquer / }).click();
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Colonnes' })).toHaveCount(0);
  await plan.getByRole('button', { name: /^Révéler / }).click();
  await expect(page.getByRole('tab', { name: 'Colonnes' })).toBeVisible();
});

test('un lecteur change de vue sans rien pouvoir écrire', async ({ page, browser }) => {
  const id = await openBoard(page, [followUp([['Affiche', 'À faire', '', '']], true)]);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const reader = await context.newPage();
  await withoutGuides(reader);
  await grantByApi(page, id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
  await reader.goto(`/?board=${id}`);
  await expect(reader.getByRole('tab', { name: 'Tableau' })).toBeVisible();
  await expect(layer(reader).getByRole('button', { name: /^(Trier|Type|Renommer|Ajouter|Retirer)/u })).toHaveCount(0);
  await reader.getByRole('tab', { name: 'Colonnes' }).click();
  await expect(lane(reader, 'À faire')).toContainText('Affiche');
  await lane(reader, 'À faire').getByRole('group').focus();
  await reader.keyboard.press('ArrowRight');
  await expect(layer(reader).getByRole('button', { name: /^Ajouter/u })).toHaveCount(0);
  expect((await rows(page, id))[1][1]).toBe('À faire');
  await context.close();
});

test('pendant un mode privé, une carte ne change pas de colonne et rien ne s’ouvre par-dessus', async ({ page }) => {
  const id = await openBoard(page, [followUp([['Affiche', 'À faire', '', '']], true)]);
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours' })).toBeVisible();
  await page.getByRole('tab', { name: 'Colonnes' }).click();
  await lane(page, 'À faire').getByRole('group').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText(/Le mode privé est en cours/u).first()).toBeVisible();
  await shot(page, 'mode-prive');
  await expect(page.getByTestId('table-cell-editor')).toHaveCount(0);
  await expect(lane(page, 'À faire')).toContainText('Affiche');
  expect((await rows(page, id))[1][1]).toBe('À faire');
});

test.describe('visiteur', () => {
  test.skip(!visitorCertificates, 'Certificats de test absents');
  test('un visiteur contributeur classe une carte, sans voir la liste des membres', async ({ browser }) => {
    const board = await visitorBoard(browser, { objects: [followUp([['Affiche', 'À faire', '', '']], true)] });
    try {
      const { address } = await board.link();
      const guest = await board.open();
      await enterVisit(guest, address, { name: 'Ana' });
      await canvasStage(guest);
      await expect(layer(guest)).toContainText('Équipe');
      await guest.getByRole('tab', { name: 'Colonnes' }).click();
      await expect(lane(guest, 'À faire')).toContainText('Affiche');
      // Le droit d’écrire arrive après le dessin quand le réseau est lent.
      await expect(lane(guest, 'À faire').getByRole('group', { name: /Flèches gauche et droite/u })).toBeVisible();
      await lane(guest, 'À faire').getByRole('group').focus();
      await guest.keyboard.press('ArrowRight');
      await expect.poll(async () => JSON.parse((await board.scene()).objects[0].text.slice('canevif/table\n'.length))[1][1]).toBe('En cours');
      await guest.getByRole('tab', { name: 'Tableau' }).click();
      await guest.waitForTimeout(500);
      await cell(guest, 1, 2, { rows: 2, columns: 4 });
      await cell(guest, 1, 2, { rows: 2, columns: 4 });
      await expect(guest.getByTestId('table-picker')).toBeVisible();
      await expect(guest.getByTestId('table-picker').getByRole('button')).toHaveCount(0);
      await shot(guest, 'visiteur');
    } finally { await board.close(); }
  });
});

test('le clic droit sur un en-tête ou sur la barre ouvre le menu du tableau ; dans le champ du nom, celui du navigateur reste', async ({ page }) => {
  await openBoard(page, [followUp([['Relire', '', '', ''], ['Écrire', '', '', '']])]);
  await page.evaluate(() => {
    window.browserMenus = 0;
    window.addEventListener('contextmenu', event => { if (!event.defaultPrevented) window.browserMenus++; });
  });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  for (const name of ['Trier par Tâche', 'Type de État : Choix', 'Plus d’actions pour Équipe', 'Renommer le tableau Équipe']) {
    await test.step(name, async () => {
      await layer(page).getByRole('button', { name, exact: true }).click({ button: 'right' });
      await expect(menu).toBeVisible();
      // Dans un en-tête, le menu est celui de sa cellule.
      await expect(menu.getByRole('menuitem', { name: 'Vider la cellule', exact: true })).toHaveCount(/^(Trier|Type)/u.test(name) ? 1 : 0);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      expect(await page.evaluate(() => window.browserMenus)).toBe(0);
    });
  }
  await button(page, 'Renommer le tableau Équipe').click();
  await page.getByRole('textbox', { name: 'Nom du tableau', exact: true }).click({ button: 'right' });
  expect(await page.evaluate(() => window.browserMenus)).toBe(1);
});

test('un clic sur le nom d’une colonne ouvre ses commandes, et taper le renomme', async ({ page }) => {
  const id = await openBoard(page, [followUp([['a', 'À faire', 'Zoé', ''], ['b', 'Fait', '', '☑']])]);
  const size = { rows: 3, columns: 4 }, menu = page.getByTestId('table-column-menu');
  await cell(page, 0, 0, size);
  await cell(page, 0, 0, size);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Déplacer à gauche', exact: true })).toBeDisabled();
  await shot(page, 'menu-colonne');
  await menu.getByRole('button', { name: 'Déplacer à droite', exact: true }).click();
  await expect.poll(async () => (await rows(page, id))[0]).toEqual(['État', 'Tâche', 'Qui', 'Vu']);
  await expect(button(page, 'Type de État : Choix')).toBeVisible();
  await cell(page, 0, 1, size);
  await page.keyboard.press('Alt+ArrowDown');
  await expect(menu.getByRole('button', { name: 'Changer le type', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await cell(page, 0, 1, size);
  await page.keyboard.type('Action');
  await expect(menu).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await rows(page, id))[0]).toEqual(['État', 'Action', 'Qui', 'Vu']);
});

test('un double-clic sur un tableau qui pose encore sa question ne change pas d’outil à la frappe', async ({ page }) => {
  const id = await openBoard(page, []);
  await button(page, 'Tableaux et zones').click();
  await button(page, 'Tableau dynamique').click();
  await expect(button(page, 'Passer')).toBeVisible();
  const box = await layer(page).boundingBox();
  await page.mouse.dblclick(box.x + 40, box.y + box.height - 60);
  await expect(page.getByRole('group', { name: 'Commencer le tableau' }).getByRole('button').first()).toBeFocused();
  await page.keyboard.type('Relire');
  await expect(button(page, 'Terminer le dessin')).toHaveCount(0);
  await expect(button(page, 'Passer')).toBeVisible();
  expect((await objects(page, id)).length).toBe(1);
});
