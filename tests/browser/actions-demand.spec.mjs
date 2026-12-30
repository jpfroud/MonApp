import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, facilitateByApi, grantByApi, openCommandPalette, openFacilitation, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const actions = page => page.getByRole('dialog', { name: 'Actions', exact: true });
const field = page => actions(page).getByRole('searchbox', { name: 'Rechercher une action', exact: true });
const offered = (page, name) => actions(page).getByRole('button', { name, exact: true });
const notice = (page, text) => page.getByText(text, { exact: true }).first();
const note = (x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', x, y, w: 160, h: 160, color: '#fff2b3', text: 'Idée', ...extra });

async function openBoard(page, objects = [], name = 'Demandes') {
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name, objects } })).json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { id: board.id };
}
const objectsOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
const kindsOf = async (page, id) => (await objectsOf(page, id)).map(({ type }) => type);

/** Clavier seul : la première réponse est la bonne. */
async function ask(page, demand, label) {
  await page.keyboard.press('Control+/');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(demand);
  await expect(actions(page).locator('.command-list button').first()).toHaveAccessibleName(label);
  await page.keyboard.press('Enter');
  await expect(actions(page)).toHaveCount(0);
}

test('« ajouter 100 post-it » les pose d’un coup, et une annulation les retire', async ({ page }) => {
  const { id } = await openBoard(page);
  await ask(page, 'ajouter 100 post-it', 'Ajouter 100 post-it');
  await expect(notice(page, '100 post-it ajoutés.')).toBeVisible();
  const notes = await objectsOf(page, id);
  expect(notes).toHaveLength(100);
  expect(new Set(notes.map(({ x, y }) => `${x}:${y}`)).size).toBe(100);
  await page.screenshot({ path: test.info().outputPath('cent-post-it.png') });
  // Les objets sont sélectionnés : la commande suivante les vise.
  await page.keyboard.press('Control+z');
  await expect.poll(() => kindsOf(page, id)).toEqual([]);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await kindsOf(page, id)).length).toBe(100);
});

test('des demandes enchaînées pendant un enregistrement s’appliquent toutes, dans l’ordre', async ({ page }) => {
  const { id } = await openBoard(page);
  await ask(page, 'ajouter 4 notes', 'Ajouter 4 post-it');
  await ask(page, 'ranger en ligne', 'Ranger en rangée');
  await ask(page, 'verrouiller la selection', 'Verrouiller la sélection');
  await expect.poll(async () => (await objectsOf(page, id)).map(({ y, locked }) => [y, Boolean(locked)]).filter(([, locked]) => locked).length).toBe(4);
  expect(new Set((await objectsOf(page, id)).map(({ y }) => y)).size).toBe(1);
  await ask(page, 'tout déverrouiller', 'Tout déverrouiller');
  await expect.poll(async () => (await objectsOf(page, id)).filter(({ locked }) => locked).length).toBe(0);
  await ask(page, 'cinq titres', 'Ajouter 5 titres');
  await ask(page, '3 zones', 'Ajouter 3 zones');
  await ask(page, '2 formes', 'Ajouter 2 formes');
  await ask(page, '2 connecteurs', 'Ajouter 2 connecteurs');
  await expect.poll(async () => (await kindsOf(page, id)).sort()).toEqual(['connector', 'connector', 'frame', 'frame', 'frame', 'rect', 'rect', 'sticky', 'sticky', 'sticky', 'sticky',
    'text', 'text', 'text', 'text', 'text']);
  await page.screenshot({ path: test.info().outputPath('objets.png') });
});

test('hors ligne, les post-it demandés partent à la reconnexion', async ({ page }) => {
  let cut = false;
  let live;
  await page.routeWebSocket(/\/live(?:\?|$)/u, socket => {
    if (cut) { void socket.close(); return; }
    live = socket;
    socket.connectToServer();
  });
  const { id } = await openBoard(page);
  cut = true;
  await live.close();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await ask(page, 'ajouter 12 post-it', 'Ajouter 12 post-it');
  expect(await kindsOf(page, id)).toEqual([]);
  cut = false;
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
  await expect.poll(async () => (await kindsOf(page, id)).length, { timeout: 20_000 }).toBe(12);
  await page.getByTestId('board-canvas').press('Control+z');
  await expect.poll(async () => (await kindsOf(page, id)).length).toBe(0);
});

test('un nombre refusé et une sélection absente sont expliqués, sans fermer la fenêtre', async ({ page }) => {
  await openBoard(page, [note(0, 0)]);
  await page.keyboard.press('Control+/');
  await field(page).fill('ajouter 101 post-it');
  await expect(offered(page, 'Ajouter des post-it')).toHaveAccessibleDescription('Choisissez un nombre entier de 1 à 100.');
  await field(page).press('Enter');
  await expect(actions(page).getByRole('status')).toContainText('Choisissez un nombre entier de 1 à 100.');
  await field(page).fill('aligner à gauche');
  await expect(offered(page, 'Aligner à gauche')).toHaveAttribute('aria-disabled', 'true');
  await expect(offered(page, 'Aligner à gauche')).toHaveAccessibleDescription('Sélectionnez au moins deux objets.');
  await page.screenshot({ path: test.info().outputPath('refus.png') });
  await field(page).fill('pizza');
  await expect(actions(page).getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
});

test('le minuteur se lance, se met en pause, reprend et s’arrête depuis la fenêtre', async ({ page }) => {
  await openBoard(page);
  await ask(page, 'minuteur 5 minutes', 'Lancer un minuteur de 5 minutes');
  await expect(notice(page, 'Minuteur lancé.')).toBeVisible();
  const clock = page.getByRole('timer').first();
  await expect(clock).toBeVisible();
  await page.keyboard.press('Control+/');
  await field(page).fill('minuteur 3 minutes');
  await expect(offered(page, 'Lancer un minuteur de 3 minutes')).toHaveAccessibleDescription('Un minuteur est déjà en cours : arrêtez-le d’abord.');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await ask(page, 'pause', 'Mettre le minuteur en pause');
  await expect(notice(page, 'Minuteur en pause.')).toBeVisible();
  await ask(page, 'ajouter 2 minutes au minuteur', 'Ajouter 2 minutes au minuteur');
  await expect(notice(page, 'Temps ajouté au minuteur.')).toBeVisible();
  await expect(clock).toHaveText(/^0?[67]:/u);
  await ask(page, 'reprendre', 'Reprendre le minuteur');
  await expect(notice(page, 'Le minuteur reprend.')).toBeVisible();
  await ask(page, 'stop chrono', 'Arrêter le minuteur');
  await expect(notice(page, 'Minuteur arrêté.')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
});

test('les catégories filtrent la liste et Fréquentes garde les dernières commandes de la personne', async ({ page }) => {
  await openBoard(page);
  await ask(page, 'ajouter 7 post-it', 'Ajouter 7 post-it');
  await expect(notice(page, '7 post-it ajoutés.')).toBeVisible();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.keyboard.press('Control+/');
  await expect(actions(page).locator('.command-list button').first()).toHaveAccessibleName('Ajouter 7 post-it');
  await field(page).press('Enter');
  await expect(actions(page)).toBeVisible();
  await field(page).press('ArrowDown');
  await expect(actions(page).getByRole('status')).toHaveText('Ajouter 7 post-it');
  await page.screenshot({ path: test.info().outputPath('fenetre.png') });
  const filter = name => actions(page).getByRole('group', { name: 'Catégories d’actions', exact: true }).getByRole('button', { name, exact: true });
  await filter('Fréquentes').click();
  await expect(actions(page).getByRole('heading', { level: 3 })).toHaveText(['Fréquentes']);
  await expect(actions(page).locator('.command-list button')).toHaveCount(1);
  await filter('Ranger').click();
  await expect(filter('Fréquentes')).toHaveAttribute('aria-pressed', 'false');
  await expect(actions(page).getByRole('heading', { level: 3 })).toHaveText(['Ranger']);
  await page.screenshot({ path: test.info().outputPath('ranger.png') });
  await filter('Ranger').click();
  await filter('Ouvrir').click();
  await offered(page, 'Panneau Tableaux et zones').click();
  await expect(actions(page)).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Tableaux et zones', exact: true }).or(page.getByRole('region', { name: 'Tableaux et zones', exact: true })).first()).toBeVisible();
});

test('chacun ne voit que ce qu’il peut faire', async ({ page, browser }) => {
  const { id } = await openBoard(page, [note(0, 0)]);
  const others = [];
  for (const [name, role] of [['Lecture', 'viewer'], ['Édition', 'editor']]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const view = await context.newPage();
    await grantByApi(page, id, await registerByApi(view, name), role);
    await view.goto(`/?board=${id}`);
    await expect(view.locator('#connection-status')).toContainText('En direct');
    others.push(view);
  }
  const [reader, editor] = others;
  const titles = async view => {
    await openCommandPalette(view);
    return actions(view).evaluate(dialog => [...dialog.querySelectorAll('h3')].map(title => title.textContent));
  };
  const readerTitles = await titles(reader);
  for (const hidden of ['Créer', 'Ranger', 'Animer']) expect(readerTitles).not.toContain(hidden);
  await field(reader).fill('ajouter 10 post-it');
  await expect(actions(reader).getByText('Aucune action correspondante.', { exact: true })).toBeVisible();

  const editorTitles = await titles(editor);
  expect(editorTitles).toContain('Créer');
  expect(editorTitles).not.toContain('Animer');
  for (const demand of ['minuteur 5 minutes', 'tout verrouiller', 'confettis']) {
    await field(editor).fill(demand);
    await expect(actions(editor).getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
  }
  await field(editor).fill('tout déverrouiller');
  await expect(offered(editor, 'Tout déverrouiller')).toBeVisible();
  await facilitateByApi(page, id, editor);
  await editor.reload();
  await expect(editor.locator('#connection-status')).toContainText('En direct');
  expect(await titles(editor)).toContain('Animer');
  // Un outil que l’animation retire quitte la fenêtre de l’autre personne, pas celle de qui anime.
  await facilitateByApi(page, id, editor, false);
  await editor.reload();
  await expect(editor.locator('#connection-status')).toContainText('En direct');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  expect((await page.request.patch(`/api/boards/${id}/workshop/tools?participantTools=1`, { headers: { 'X-Canevif-Account': user.id },
    data: { draftScope, expectedVersion: 0, active: true, hidden: ['sticky'] } })).status()).toBe(200);
  await openCommandPalette(editor);
  await field(editor).fill('ajouter 10 post-it');
  await expect(actions(editor).getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
  await field(editor).fill('ajouter 10 titres');
  await expect(offered(editor, 'Ajouter 10 titres')).toBeVisible();
  await ask(page, 'ajouter 10 post-it', 'Ajouter 10 post-it');
  for (const view of others) await view.context().close();
});

test('en mode privé, les objets demandés restent à leur auteur', async ({ page }) => {
  await acknowledgePrivateMode(page.context());
  const { id } = await openBoard(page);
  await openFacilitation(page, 'Mode privé');
  await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
  // Le bouton change de nom dès le clic : seule la fermeture de la fenêtre dit que le mode privé est lancé et que le tableau a repris le clavier.
  await expect(page.getByRole('dialog', { name: 'Mode privé', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('board-canvas')).toBeFocused();
  await page.keyboard.press('Control+/');
  await field(page).fill('ajouter 3 zones');
  await expect(actions(page).getByText('Aucune action correspondante.', { exact: true })).toBeVisible();
  await field(page).fill('ajouter 3 post-it');
  await field(page).press('Enter');
  await expect(notice(page, '3 post-it ajoutés.')).toBeVisible();
  await ask(page, 'ajouter 2 titres', 'Ajouter 2 titres');
  await expect(notice(page, '2 titres ajoutés.')).toBeVisible();
  await ask(page, 'ajouter 40 post-it', 'Ajouter 40 post-it');
  await expect(notice(page, '40 post-it ajoutés.')).toBeVisible();
  await page.waitForTimeout(3000);
  expect(await kindsOf(page, id)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('prive.png') });
});

test('à 390 px, tout tient et se touche', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { id } = await openBoard(page);
  await openCommandPalette(page);
  await page.screenshot({ path: test.info().outputPath('telephone.png') });
  expect(await actions(page).evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  await field(page).fill('3 post-it');
  await offered(page, 'Ajouter 3 post-it').click();
  await expect.poll(async () => (await kindsOf(page, id)).length).toBe(3);
});

test('« tableau dynamique » et « planificateur » se posent, « émoji » ouvre leur panneau', async ({ page }) => {
  const { id } = await openBoard(page);
  await ask(page, 'tableau dynamique', 'Tableau dynamique');
  await expect.poll(async () => (await objectsOf(page, id)).filter(({ type, points }) => type === 'table' && points?.length).length).toBe(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await ask(page, 'planificateur', 'Planificateur');
  await expect.poll(async () => (await kindsOf(page, id)).filter(kind => kind === 'frame').length).toBeGreaterThan(3);
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').focus();
  await ask(page, 'émoji', 'Émojis');
  await expect(page.getByRole('searchbox', { name: 'Rechercher une image ou un émoji' })).toBeVisible();
});
