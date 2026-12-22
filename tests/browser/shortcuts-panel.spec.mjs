import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, expectBoardFocused, grantByApi, openFacilitation, registerByApi } from './support.mjs';
import { announcedKeys, shortcutSearch, shortcutsPanel } from './shortcuts-support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const section = (page, name) => shortcutsPanel(page).getByRole('heading', { level: 3, name, exact: true }).getByRole('button');
const ctrl = '(?:Ctrl|⌘)';
const alt = '(?:Alt|Option)';

async function open(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return page.getByTestId('board-canvas');
}

async function openList(page) {
  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page)).toBeVisible();
}

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });

test('the list stands beside the board, which stays usable, and « ? » opens and closes it', async ({ page }) => {
  await registerByApi(page, 'Camille Touches');
  const board = await createBoardByApi(page, 'Raccourcis à essayer');
  const canvas = await open(page, board);
  await openList(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(shortcutSearch(page)).toBeFocused();
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Général', 'Outils', 'Ajouter', 'Écrire', 'Sélectionner', 'Modifier',
    'Se déplacer et zoomer', 'Présenter', 'Au clavier et avec un lecteur d’écran']);
  await expect(section(page, 'Général')).toHaveAttribute('aria-expanded', 'true');
  await expect(section(page, 'Ajouter')).toHaveAttribute('aria-expanded', 'false');
  await expect(shortcutsPanel(page).getByText('Post-it carré', { exact: true })).toHaveCount(0);
  await section(page, 'Ajouter').click();
  await expect(shortcutsPanel(page).getByText('Post-it carré', { exact: true })).toBeVisible();

  // On lit, puis on essaie, sans fermer la liste.
  await canvas.press('Control+Alt+n');
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await page.keyboard.type('Essayé');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(({ text }) => text)).toEqual(['Essayé']);
  await expect(shortcutsPanel(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').press('?');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await expectBoardFocused(page);
  // Les rubriques ouvertes le restent le temps de la visite.
  await openList(page);
  await expect(section(page, 'Ajouter')).toHaveAttribute('aria-expanded', 'true');
  await button(shortcutsPanel(page), 'Fermer le volet').click();
  await expect(shortcutsPanel(page)).toHaveCount(0);
});

test('a word or a key finds a shortcut, and Escape clears the search before it closes the list', async ({ page }) => {
  await registerByApi(page, 'Camille Recherche');
  await open(page, await createBoardByApi(page, 'Raccourcis à trouver'));
  await openList(page);
  await shortcutSearch(page).fill('style');
  await expect(shortcutsPanel(page).getByRole('term')).toHaveText(['Copier le style', 'Appliquer le style']);
  await expect(shortcutsPanel(page).getByRole('definition').first()).toHaveText(new RegExp(`^${ctrl} \\+ ${alt} \\+ C$`, 'u'));
  await expect(shortcutsPanel(page).getByRole('heading', { level: 3 })).toHaveText(['Modifier']);
  await shortcutSearch(page).fill('d');
  await expect(shortcutsPanel(page).getByRole('term')).toHaveText(['Passer de la flèche au crayon, et retour', 'Dupliquer', 'Dire l’objet sélectionné']);
  await shortcutSearch(page).fill('introuvable');
  await expect(shortcutsPanel(page)).toContainText('Aucun raccourci ne correspond.');
  await page.keyboard.press('Escape');
  await expect(shortcutSearch(page)).toHaveValue('');
  await expect(shortcutsPanel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await expectBoardFocused(page);
});

test('every announced tool key arms its tool', async ({ page }) => {
  await registerByApi(page, 'Camille Outils');
  const canvas = await open(page, await createBoardByApi(page, 'Touches des outils'));
  await openList(page);
  await section(page, 'Outils').click();
  const rows = await shortcutsPanel(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Outils', exact: true }) }).locator('dl > div')
    .evaluateAll(all => all.map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]));
  const keys = Object.fromEntries(rows.filter(([, key]) => /^[A-Z]$/u.test(key)).map(([label, key]) => [key, label]));
  const armed = { V: 'Sélection (V)', H: 'Déplacer la vue (H)', N: 'Post-it (N)', T: 'Texte (T)', C: 'Commentaire (C)', R: 'Formes et connecteurs', O: 'Formes et connecteurs',
    L: 'Formes et connecteurs', F: 'Tableaux et zones', P: 'Crayon', E: 'Gomme', D: 'Crayon' };
  expect(Object.keys(keys).sort()).toEqual(Object.keys(armed).sort());
  for (const [key, tool] of Object.entries(armed)) {
    await canvas.press('v');
    await canvas.press(key.toLowerCase());
    // Post-it et Texte ouvrent leur panneau ; le dessin remplace la barre par la sienne.
    const bar = page.locator('PED'.includes(key) ? '.draw-bar' : '.board-toolbar');
    await expect(bar.locator(':is([aria-pressed="true"], [aria-expanded="true"])'), `${key} · ${keys[key]}`).toHaveAccessibleName(tool);
  }
});

test('the list follows what each person may do, and changes with a private round', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const reader = await context.newPage();
    await registerByApi(page, 'Camille Rôles');
    const email = await registerByApi(reader, 'Sacha Lecture');
    const board = await createBoardByApi(page, 'Raccourcis par rôle');
    await grantByApi(page, board, email, 'viewer');
    await open(reader, board);
    await openList(reader);
    for (const action of ['Passer de la flèche à la main, et retour', 'Copier la sélection', 'Voir tout le contenu', 'Dire tout son texte']) await expect(await announcedKeys(reader, action), action).toBeVisible();
    for (const action of ['Post-it carré', 'Dupliquer', 'Annuler', 'Pointer au laser']) await expect(await announcedKeys(reader, action), action).toHaveCount(0);

    await open(page, board);
    await openList(page);
    for (const action of ['Titre', 'Copier le style', 'Verrouiller ou déverrouiller', 'Verrou d’animateur']) await expect(await announcedKeys(page, action), action).toBeVisible();
    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    if (!await shortcutsPanel(page).isVisible()) await openList(page);
    for (const action of ['Post-it carré', 'Dupliquer', 'Grouper']) await expect(await announcedKeys(page, action), action).toBeVisible();
    for (const action of ['Titre', 'Copier le style', 'Verrouiller ou déverrouiller', 'Verrou d’animateur', 'Tirer une copie']) {
      await expect(await announcedKeys(page, action), action).toHaveCount(0);
    }
  } finally { await context.close(); }
});

test('a private round keeps the shortcuts it announces and refuses the others', async ({ page }) => {
  await registerByApi(page, 'Camille Manche');
  const note = { id: randomUUID(), type: 'sticky', text: 'Commun', x: -80, y: -80, w: 160, h: 160, color: '#fff1a8' };
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Raccourcis en mode privé', objects: [note] } })).json();
  const canvas = await open(page, id);
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  await canvas.press('Alt+Home');
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].x).toBe(-79);
  // Verrou et vidage attendent la fin de la manche : la liste ne les montre pas, la touche ne fait rien.
  await canvas.press('Control+Shift+l');
  await canvas.press('Control+Backspace');
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0]).toMatchObject({ x: -78, text: 'Commun' });
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].locked ?? false).toBe(false);
});

test('on a phone the list stays in the window and does not open the on-screen keyboard', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Camille Téléphone');
    await open(page, await createBoardByApi(page, 'Raccourcis au téléphone'));
    await page.getByRole('button', { name: /^Plus de commandes/u }).tap();
    await page.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Aide', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Raccourcis clavier', exact: true }).tap();
    await expect(shortcutsPanel(page)).toBeVisible();
    const box = await shortcutsPanel(page).boundingBox();
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, JSON.stringify(box)).toBe(true);
    await expect(shortcutSearch(page)).not.toBeFocused();
    await expect(shortcutsPanel(page).getByRole('heading', { level: 2, name: 'Raccourcis clavier', exact: true })).toBeFocused();
    await expect(await announcedKeys(page, 'Annuler')).toBeInViewport();
  } finally { await context.close(); }
});
