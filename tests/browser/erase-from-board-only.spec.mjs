import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseCellCommand, choosePaletteCommand, grantByApi, openFacilitation, registerByApi, showObjectProperties, withoutGuides } from './support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

/** Suppr et Retour arrière n’effacent un objet que depuis la surface du tableau : jamais depuis un bouton, un volet, un menu ou un champ. */
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

const button = (page, name) => page.getByRole('button', { name, exact: true });
const cellField = page => page.getByTestId('table-cell-editor');
const note = (more = {}) => ({ id: randomUUID(), type: 'sticky', text: 'Garder', x: -80, y: -80, w: 160, h: 160, color: '#fff1a5', ...more });
const table = (rows, more = {}) => ({ id: randomUUID(), type: 'table', x: -225, y: -120, w: 450, h: 240, text: `canevif/table\n${JSON.stringify(rows)}`, ...more });
/** Quatre colonnes : texte, choix d’état, personne, case ; avec la vue Colonnes. */
const dynamicTable = () => table([['Tâche', 'État', 'Qui', 'Vu'], ['Affiche', 'À faire', '', ''], ['Salle', 'En cours', '', '']],
  { x: -480, w: 960, h: 168, stroke: '#c9ccd8', strokeWidth: 1, points: [[9500, 5], [9511, 17], [9512, 4], [9513, 2]].map(([address, y]) => ({ x: address * 256 + 1, y })) });

async function openBoard(page, objects) {
  const email = await registerByApi(page, 'Anne Garde');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Rien ne part', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const scene = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  return { id, email, scene, stage: await canvasStage(page), rows: async () => JSON.parse((await scene()).find(({ type }) => type === 'table').text.slice('canevif/table\n'.length)) };
}

/** Ces touches ne changent rien au tableau, ni tout de suite ni après la pause qui suit une frappe. */
async function erasesNothing(page, board, keys = ['Delete', 'Backspace']) {
  const before = await board.scene();
  await page.waitForTimeout(750);
  for (const key of keys) await page.keyboard.press(key);
  await page.waitForTimeout(400);
  expect(await board.scene()).toEqual(before);
}

test('après le menu d’une cellule, Suppr vide la cellule choisie et jamais le tableau', async ({ page }) => {
  const board = await openBoard(page, [table([['Nom', 'Statut'], ['Accueil', 'En cours'], ['Paiement', 'Fait']])]);
  await board.stage.click(-100, 0, { button: 'right' });
  await chooseCellCommand(page, 'Copier la cellule');
  await expect(cellField(page)).toBeFocused();
  await page.keyboard.press('Delete');
  await expect.poll(board.rows).toEqual([['Nom', 'Statut'], ['', 'En cours'], ['Paiement', 'Fait']]);
  await board.stage.click(100, 0, { button: 'right' });
  await expect(page.getByRole('menu', { name: 'Actions de la sélection', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cellField(page)).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect.poll(board.rows).toEqual([['Nom', 'Statut'], ['', ''], ['Paiement', 'Fait']]);
  // Même quand le clavier est revenu au canevas, les cellules choisies passent avant le tableau.
  await board.stage.click(100, 80, { button: 'right' });
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Delete');
  await expect.poll(board.rows).toEqual([['Nom', 'Statut'], ['', ''], ['Paiement', '']]);
  // Une flèche avec Maj étend le choix depuis une cellule où l’on écrivait : Suppr vide les deux.
  await board.stage.click(-100, -80);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(cellField(page)).toHaveAttribute('readonly');
  await page.waitForTimeout(750);
  await page.keyboard.press('Delete');
  await expect.poll(board.rows).toEqual([['', ''], ['', ''], ['Paiement', '']]);
});

test('après le nom du tableau ou la durée du minuteur, l’objet choisi reste', async ({ page }) => {
  const board = await openBoard(page, [note()]);
  await board.stage.click(0, 0);
  await page.locator('.board-title button').click();
  await page.getByLabel('Nom du tableau', { exact: true }).fill('Nouveau nom');
  await page.keyboard.press('Enter');
  await expect(page.locator('.board-title button')).toHaveText('Nouveau nom');
  await erasesNothing(page, board, ['Backspace', 'Delete', 'ControlOrMeta+d', 'ControlOrMeta+x']);
  await openFacilitation(page, 'Minuteur');
  await page.getByLabel('Minutes', { exact: true }).fill('12');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('timer').first()).toBeVisible();
  await erasesNothing(page, board);
});

test('le menu du type d’une colonne garde le tableau dynamique', async ({ page }) => {
  const board = await openBoard(page, [dynamicTable()]);
  await button(page, 'Type de Tâche : Texte').click();
  await expect(page.getByRole('menu', { name: 'Type de Tâche', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Type de Tâche : Texte')).toBeFocused();
  await erasesNothing(page, board);
});

test('dans la vue Colonnes, une carte ou « Ajouter » gardent le tableau dynamique', async ({ page }) => {
  const board = await openBoard(page, [dynamicTable()]);
  await page.getByRole('tab', { name: 'Colonnes' }).click();
  await page.getByRole('group', { name: /^Affiche/u }).focus();
  await erasesNothing(page, board);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Ajouter une ligne dans « À faire »', exact: true })).toBeFocused();
  await erasesNothing(page, board, ['Delete', 'Backspace', 'ControlOrMeta+x']);
});

test('dans un volet, un clic sur un texte ou un bouton ne met rien en danger', async ({ page }) => {
  const board = await openBoard(page, [note()]);
  const panel = name => page.getByRole('complementary', { name, exact: true });
  await board.stage.click(0, 0);
  await button(page, 'Commentaires').click();
  await panel('Commentaires').getByRole('heading', { name: 'Commentaires', exact: true }).click();
  await erasesNothing(page, board);
  await showObjectProperties(page, 'Disposition et position');
  await panel('Propriétés').getByRole('heading', { name: 'Propriétés', exact: true }).click();
  await erasesNothing(page, board);
  await showObjectProperties(page, 'Étiquettes, liens et actions');
  await panel('Propriétés').getByRole('button', { name: 'Dupliquer', exact: true }).focus();
  await erasesNothing(page, board, ['Delete', 'Backspace', 'ControlOrMeta+d', 'ControlOrMeta+x']);
  // Le volet refermé, le tableau a repris le clavier.
  await panel('Propriétés').getByRole('button', { name: 'Fermer le volet', exact: true }).click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await board.scene()).length).toBe(0);
});

test('dans le guide de démarrage, un clic sur le texte garde l’objet choisi', async ({ page }) => {
  const board = await openBoard(page, [note()]);
  await choosePaletteCommand(page, 'Guide de démarrage');
  const guide = page.getByRole('region', { name: 'Guide de démarrage', exact: true });
  await expect(guide).toBeVisible();
  await board.stage.click(0, 0);
  await expect(guide).toBeVisible();
  await guide.getByRole('heading').click();
  await erasesNothing(page, board);
});

test('dans les Propriétés, corriger la hauteur ne supprime pas le post-it', async ({ page }) => {
  const board = await openBoard(page, [note()]);
  await board.stage.click(0, 0);
  await showObjectProperties(page, 'Disposition et position');
  const [width, height] = ['Largeur', 'Hauteur'].map(name => page.getByRole('spinbutton', { name, exact: true }));
  await width.fill('200');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await board.scene())[0].w).toBe(200);
  await page.waitForTimeout(750);
  await expect(height).toBeFocused();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  expect(await board.scene()).toHaveLength(1);
});

test('à deux, la ligne où j’écris disparaît : mon texte revient et le tableau reste', async ({ page, browser }) => {
  const item = table([['Nom', 'Statut'], ['Accueil', 'En cours'], ['Paiement', 'Fait']]);
  const board = await openBoard(page, [item]);
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await other.goto(`/?board=${board.id}`);
  await expect(other.locator('#connection-status')).toContainText('En direct');
  await board.stage.click(-100, 80);
  await board.stage.click(-100, 80);
  await expect(cellField(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' par carte');
  const theirs = await canvasStage(other);
  await theirs.click(-100, 80, { button: 'right' });
  await chooseCellCommand(other, 'Supprimer la ligne');
  await expect.poll(async () => (await board.rows()).length).toBe(2);
  await page.waitForTimeout(1000);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(400);
  expect(await board.scene()).toHaveLength(1);
  const given = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
  await expect(given.getByRole('textbox')).toHaveValue('Paiement par carte');
  await context.close();
});

test('un lien écrit pendant que la barre se cache ne met pas l’objet en danger', async ({ page }) => {
  const board = await openBoard(page, [note()]);
  await board.stage.click(0, 0);
  await button(page, 'Lien du texte').click();
  const field = page.getByRole('textbox', { name: 'Adresse du lien', exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.type('https://exemple.test/a');
  // La vue s’éloigne sous la molette : la barre se cache, la frappe continue dans le champ.
  await page.mouse.move(board.stage.at(500, 300).x, board.stage.at(500, 300).y);
  for (let step = 0; step < 40; step++) await page.mouse.wheel(30, 25);
  await expect(page.locator('.canevif-canvas__selection-toolbar')).not.toHaveAttribute('data-positioned');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('b');
  await page.waitForTimeout(300);
  expect(await board.scene()).toHaveLength(1);
  for (let step = 0; step < 40; step++) await page.mouse.wheel(-30, -25);
  await expect(page.locator('.canevif-canvas__selection-toolbar')).toHaveAttribute('data-positioned');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('https://exemple.test/b');
});

test('un panneau de la barre refermé par Échap ou par « Appliquer » laisse Suppr agir tout de suite', async ({ page }) => {
  const board = await openBoard(page, [note({ x: -300 }), note({ x: 100 })]);
  const field = page.getByRole('textbox', { name: 'Adresse du lien', exact: true });
  await board.stage.click(-220, 0);
  await button(page, 'Lien du texte').click();
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await board.scene()).length).toBe(1);
  await board.stage.click(180, 0);
  await button(page, 'Lien du texte').click();
  await page.keyboard.type('https://exemple.test/a');
  await button(page, 'Appliquer').click();
  await expect(field).toHaveCount(0);
  await page.waitForTimeout(750);
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await board.scene()).length).toBe(0);
});

test('une cellule choisie, puis un bouton du tableau dynamique : le tableau reste', async ({ page }) => {
  const board = await openBoard(page, [dynamicTable()]);
  await board.stage.click(-400, 0);
  await board.stage.click(-400, 0);
  await expect(cellField(page)).toBeFocused();
  await button(page, 'Trier par Tâche, ordre inverse').click();
  await expect.poll(async () => (await board.rows())[1][0]).toBe('Salle');
  await expect(cellField(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  await erasesNothing(page, board);
});

test('choisi sur le tableau, un objet s’efface tout de suite, même après la barre de l’objet', async ({ page }) => {
  const board = await openBoard(page, [note({ x: -300 }), note({ x: 0 }), note({ x: 200 })]);
  await board.stage.click(-220, 0);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await board.scene()).length).toBe(2);
  await board.stage.click(80, 0);
  await page.locator('.object-bar button').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await board.scene()).length).toBe(1);
});

test('pour une personne invitée, ni les personnes ni un bouton n’effacent l’objet choisi', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser, { objects: [note()] });
  try {
    const guest = await board.open();
    await enterVisit(guest, (await board.link()).address);
    await expect(guest.locator('[data-tool="sticky"]')).toBeEnabled();
    const kept = { scene: async () => (await board.scene()).objects };
    await (await canvasStage(guest)).click(0, 0);
    await expect(guest.locator('.object-bar')).toBeVisible();
    await button(guest, 'Personnes').click();
    await guest.getByRole('heading', { name: 'Personnes', exact: true }).click();
    await erasesNothing(guest, kept);
    await guest.keyboard.press('Escape');
    await guest.locator('[data-tool="select"]').focus();
    await erasesNothing(guest, kept, ['Delete', 'ControlOrMeta+d', 'ControlOrMeta+x']);
    // Un second clic sur l’objet déjà choisi l’ouvrirait à la saisie.
    await (await canvasStage(guest)).click(300, 300);
    await (await canvasStage(guest)).click(0, 0);
    await guest.keyboard.press('Delete');
    await expect.poll(async () => (await kept.scene()).length).toBe(0);
  } finally { await board.close(); }
});

test('pour une personne invitée, la ligne où elle écrit disparaît : son texte revient et le tableau reste', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const item = table([['Nom', 'Statut'], ['Accueil', 'En cours'], ['Paiement', 'Fait']]);
  const board = await visitorBoard(browser, { objects: [item] });
  try {
    const guest = await board.open();
    await enterVisit(guest, (await board.link()).address);
    await expect(guest.locator('[data-tool="sticky"]')).toBeEnabled();
    const stage = await canvasStage(guest);
    await stage.click(-100, 0, { button: 'right' });
    await guest.keyboard.press('Escape');
    await expect(cellField(guest)).toBeFocused();
    await guest.keyboard.press('Delete');
    await expect.poll(async () => (await board.scene()).objects[0].text).toContain('["","En cours"]');
    await stage.dblclick(-100, 80);
    await expect(cellField(guest)).toBeFocused();
    await guest.keyboard.press('ControlOrMeta+End');
    await guest.keyboard.type(' par carte');
    const now = (await board.scene()).objects[0];
    await (await board.member()).write(item.id, { text: `canevif/table\n${JSON.stringify([['Nom', 'Statut'], ['', 'En cours']])}`, h: 160 }, { expectedText: now.text });
    await expect(cellField(guest)).toHaveCount(0);
    await guest.waitForTimeout(1000);
    await guest.keyboard.press('Backspace');
    await guest.waitForTimeout(400);
    expect((await board.scene()).objects).toHaveLength(1);
    await expect(guest.getByText('Paiement par carte').or(guest.locator('textarea.refused-text'))).toBeVisible();
  } finally { await board.close(); }
});
