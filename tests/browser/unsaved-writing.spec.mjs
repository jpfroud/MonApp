import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, planBoard } from './planned-board.mjs';
import { chooseOutlineAction, choosePaletteCommand, grantByApi, openAtStartView, registerByApi, showObjectProperties, slowReceipts, writeAs } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const question = page => dialog(page, 'Fermer sans enregistrer ?');
const returned = page => dialog(page, /^Textes? non ajoutés?$/u);
const returnedText = page => returned(page).getByRole('textbox', { name: 'Votre texte', exact: true });
const beside = page => page.mouse.click(12, 450);

async function start(page, objects = []) {
  await registerByApi(page, 'Anne Saisie');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import', { data: { name: 'Saisies', objects } });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { id, account: { 'X-Canevif-Account': user.id }, path: `/api/boards/${id}`,
    open: (x = 0, y = 0) => page.mouse.dblclick(box.x + box.width / 2 + x, box.y + box.height / 2 + y),
    pick: (x = 0, y = 0) => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 + y),
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}
const codeBlock = { id: 'code', type: 'code', x: -200, y: -120, w: 400, h: 240, text: 'avant();' };

async function writeCode(page) {
  const board = await start(page, [codeBlock]);
  await board.open();
  const field = dialog(page, 'Bloc de code').getByRole('textbox', { name: 'Code', exact: true });
  await expect(field).toBeFocused();
  await field.fill('avant();\napres();');
  return { ...board, field };
}

test('une fenêtre demande avant de jeter une saisie : Échap, clic à côté, croix', async ({ page }) => {
  const { field, objects, open } = await writeCode(page);
  await page.keyboard.press('Escape');
  await expect(question(page)).toBeVisible();
  await expect(button(question(page), 'Continuer la saisie')).toBeFocused();
  // Échap dans la question revient à la saisie.
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(field).toHaveValue('avant();\napres();');
  await beside(page);
  await button(question(page), 'Continuer la saisie').click();
  await expect(field).toHaveValue('avant();\napres();');
  await button(dialog(page, 'Bloc de code'), 'Fermer').click();
  await button(question(page), 'Fermer sans enregistrer').click();
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
  expect((await objects())[0].text).toBe('avant();');
  // Sans changement, la fenêtre se ferme comme avant.
  await open();
  await expect(field).toHaveValue('avant();');
  await page.keyboard.press('Escape');
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
});

test('un choix de texte lâché hors de la fenêtre ne la ferme pas', async ({ page }) => {
  await start(page, [codeBlock]);
  await choosePaletteCommand(page, 'Ajouter des post-it en série');
  const batch = dialog(page, 'Ajouter des post-it en série');
  const box = await batch.getByRole('textbox').boundingBox();
  await page.mouse.move(box.x + box.width - 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(12, 450, { steps: 5 });
  await page.mouse.up();
  await expect(batch).toBeVisible();
  await beside(page);
  await expect(batch).toHaveCount(0);
});

test('recharger la page prévient tant qu’une fenêtre garde une saisie', async ({ page }) => {
  await writeCode(page);
  const asked = new Promise(resolve => page.once('dialog', async alert => { resolve(alert.type()); await alert.dismiss(); }));
  await page.evaluate(() => { setTimeout(() => location.reload()); });
  expect(await asked).toBe('beforeunload');
  await expect(dialog(page, 'Bloc de code')).toBeVisible();
});

test('un nom court : Échap ferme sans question, un clic à côté ne jette rien', async ({ page }) => {
  await start(page);
  await choosePaletteCommand(page, 'Renommer le tableau');
  const rename = dialog(page, 'Renommer le tableau');
  await rename.getByRole('textbox').fill('Un autre nom');
  await beside(page);
  await expect(rename.getByRole('textbox')).toHaveValue('Un autre nom');
  await page.keyboard.press('Escape');
  await expect(rename).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
});

test('bloc supprimé par quelqu’un pendant la saisie : le texte revient à son auteur', async ({ page }) => {
  const { id } = await writeCode(page);
  await writeAs(page, id, { kind: 'delete', objectId: 'code' });
  await expect(returnedText(page)).toHaveValue('avant();\napres();');
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
});

test('bloc verrouillé pendant la saisie : le brouillon reste sous les yeux, puis s’enregistre au déverrouillage', async ({ page }) => {
  const { id, field, objects } = await writeCode(page);
  await writeAs(page, id, { kind: 'update', objectId: 'code', patch: { locked: true } });
  await expect(dialog(page, 'Bloc de code').getByText(/^Ce bloc ne peut plus être modifié pour le moment/u)).toBeVisible();
  await expect(field).toHaveValue('avant();\napres();');
  await writeAs(page, id, { kind: 'update', objectId: 'code', patch: { locked: false } });
  await button(dialog(page, 'Bloc de code'), 'Enregistrer le code').click();
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
  expect((await objects())[0].text).toBe('avant();\napres();');
});

test('accès retiré pendant la saisie : le texte revient sur la page de sortie', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const owner = await context.newPage();
    const { id, path, account } = await start(owner, [codeBlock]);
    const email = await registerByApi(page, 'Noé Membre');
    await grantByApi(owner, id, email, 'editor');
    await openAtStartView(page, id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await dialog(page, 'Bloc de code').getByRole('textbox', { name: 'Code', exact: true }).fill('avant();\nmembre();');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const response = await owner.request.delete(`${path}/share?member=${user.id}`, { headers: account });
    expect(response.ok()).toBe(true);
    await expect(page.getByText('Vous n’avez plus accès à ce tableau.', { exact: true })).toBeVisible();
    await expect(returnedText(page)).toHaveValue(/membre\(\);/u);
  } finally { await context.close(); }
});

test('Mermaid et post-it en série : la source collée revient quand la fenêtre doit se fermer', async ({ page }) => {
  const { path, account } = await start(page);
  await choosePaletteCommand(page, 'Insérer un diagramme Mermaid');
  await dialog(page, 'Insérer un diagramme Mermaid').getByRole('textbox', { name: 'Source Mermaid' }).fill('flowchart LR\n  A --> B');
  const response = await page.request.post(`${path}/private-workshop`, { headers: account,
    data: { action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false } });
  expect(response.ok()).toBe(true);
  await expect(returnedText(page)).toHaveValue('flowchart LR\n  A --> B');
});

test('Propriétés : un texte changé ailleurs n’efface pas la frappe, et rien ne s’écrase sans choix', async ({ page }) => {
  const { id, pick, objects } = await start(page, [{ id: 'note', type: 'sticky', x: -100, y: -100, w: 200, h: 200, text: 'Départ', color: '#ffeb84' }]);
  await pick();
  const field = (await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true });
  await field.fill('Ma longue phrase');
  await writeAs(page, id, { kind: 'update', objectId: 'note', patch: { text: 'Écrit ailleurs' } });
  await expect(button(page, 'Reprendre le texte enregistré')).toBeVisible();
  await expect(field).toHaveValue('Ma longue phrase');
  await button(page, 'Garder ma saisie').click();
  await expect.poll(async () => (await objects())[0].text).toBe('Ma longue phrase');
  // En quittant le champ, une frappe ordinaire s’enregistre comme avant.
  await field.fill('Fin');
  await field.blur();
  await expect.poll(async () => (await objects())[0].text).toBe('Fin');
  await expect(field).toHaveValue('Fin');
  await field.fill('Fin perdue');
  await writeAs(page, id, { kind: 'delete', objectId: 'note' });
  await expect(returnedText(page)).toHaveValue('Fin perdue');
});

test('texte alternatif et cellules du volet : supprimés par quelqu’un, ils reviennent', async ({ page }) => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const { id, pick } = await start(page, [{ id: 'photo', type: 'image', x: -400, y: -100, w: 200, h: 200, url: pixel },
    { id: 'grille', type: 'table', x: 100, y: -100, w: 300, h: 150, text: `canevif/table\n${JSON.stringify([['A', 'B'], ['1', '2']])}` }]);
  await pick(-300);
  const properties = await showObjectProperties(page);
  await properties.getByRole('combobox', { name: 'Description de l’image' }).selectOption('description');
  await properties.getByRole('textbox', { name: 'Texte alternatif', exact: true }).fill('Une équipe autour d’une table');
  await writeAs(page, id, { kind: 'delete', objectId: 'photo' });
  await expect(returnedText(page)).toHaveValue('Une équipe autour d’une table');
  await button(returned(page), 'Fermer').last().click();
  await pick(250);
  const cell = (await showObjectProperties(page)).locator('table textarea').last();
  await cell.fill('Trois jours');
  await writeAs(page, id, { kind: 'delete', objectId: 'grille' });
  await expect(returnedText(page)).toHaveValue('Trois jours');
});

test('réponse commencée dans un fil supprimé : elle revient au lieu d’un brouillon introuvable', async ({ page }) => {
  const { path } = await start(page, [{ id: 'note', type: 'sticky', x: -100, y: -100, w: 200, h: 200, text: 'Note', color: '#ffeb84' }]);
  const { comment } = await (await page.request.post(`${path}/comments`, { data: { text: 'Ouverture', objectId: 'note' } })).json();
  await page.getByTestId('canvas-comment-pin').click();
  const reply = page.getByRole('textbox', { name: 'Votre réponse', exact: true });
  await reply.fill('Ma réponse');
  expect((await page.request.delete(`${path}/comments/${comment.id}?expectedVersion=${comment.version}`)).ok()).toBe(true);
  await expect(returnedText(page)).toHaveValue('Ma réponse');
  await expect(returned(page).getByText(/Ce fil a été supprimé/u)).toBeVisible();
  await expect(page.getByText('Réponse gardée en brouillon dans ce fil.')).toHaveCount(0);
});

test('informations : la description d’une autre personne n’est pas écrasée sans choix', async ({ page }) => {
  const { path, account } = await start(page);
  await choosePaletteCommand(page, 'Informations du tableau');
  const details = dialog(page, 'Informations du tableau');
  await details.getByRole('textbox', { name: 'Description' }).fill('La mienne');
  expect((await page.request.patch(path, { headers: account, data: { description: 'La sienne' } })).ok()).toBe(true);
  await expect(button(details, 'Garder ma saisie')).toBeVisible();
  await expect(button(details, 'Enregistrer')).toBeDisabled();
  await button(details, 'Garder ma saisie').click();
  await button(details, 'Enregistrer').click();
  await expect(details).toHaveCount(0);
  expect((await (await page.request.get(path)).json()).board.description).toBe('La mienne');
});

test('réglages : une commande d’une autre rubrique demande avant de jeter les changements', async ({ page }) => {
  await start(page);
  await choosePaletteCommand(page, 'Réglages du tableau');
  const settings = dialog(page, 'Réglages du tableau');
  await settings.getByRole('textbox', { name: 'Nom du tableau' }).fill('Nouveau nom');
  await page.keyboard.press('Escape');
  await button(question(page), 'Continuer la saisie').click();
  await expect(settings.getByRole('textbox', { name: 'Nom du tableau' })).toHaveValue('Nouveau nom');
  await button(settings, 'Affichage').click();
  await button(settings, 'Apparence du tableau').click();
  await expect(question(page)).toBeVisible();
  await button(question(page), 'Fermer sans enregistrer').click();
  await expect(settings).toHaveCount(0);
  await expect(dialog(page, 'Apparence du tableau')).toBeVisible();
});

test('archiver pendant un mode privé : le nombre d’objets perdus se lit et se confirme', async ({ page }) => {
  const { path, account } = await start(page);
  const act = async data => expect((await page.request.post(`${path}/private-workshop`, { headers: account, data })).ok()).toBe(true);
  await act({ action: 'start', anonymous: false, allowOthersToClose: false, allowSelfReveal: false });
  const { round } = await (await page.request.get(`${path}/private-workshop`, { headers: account })).json();
  for (const x of [0, 300]) await act({ action: 'save-note', roundId: round.id, noteId: randomUUID(), text: 'Secret', x, y: 0 });
  await page.reload();
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  const intro = button(page, 'J’ai compris');
  if (await intro.isVisible()) await intro.click();
  await choosePaletteCommand(page, 'Archiver le tableau');
  const archive = dialog(page, 'Archiver le tableau');
  await expect(archive.getByRole('alert')).toContainText('2 objets privés pas encore révélés seront effacés');
  await expect(button(archive, 'Confirmer l’archivage')).toBeDisabled();
  await archive.getByRole('checkbox', { name: 'Archiver et perdre ces 2 objets privés' }).check();
  await button(archive, 'Confirmer l’archivage').click();
  await expect(archive).toHaveCount(0);
});

for (const [name, change] of [['supprimée', { kind: 'delete' }], ['verrouillée', { kind: 'update', patch: { locked: true } }]]) {
  for (const object of [{ id: 'cible', type: 'card', x: -140, y: -80, w: 280, h: 160, text: 'Carte' },
    { id: 'cible', type: 'arrow', x: -200, y: 0, w: 400, h: 0, text: 'Lien', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }] }]) {
    test(`${object.type} ${name} pendant la frappe : le texte revient`, async ({ page }) => {
      const { id, open } = await start(page, [object]);
      await open();
      const field = page.getByTestId('canvas-text-editor');
      await expect(field).toBeFocused();
      await field.fill('Une longue idée');
      await writeAs(page, id, { ...change, objectId: 'cible' });
      await expect(returnedText(page)).toHaveValue('Une longue idée');
    });
  }
}

test('un commentaire s’enchaîne sans attendre la réponse du serveur', async ({ page }) => {
  const { path } = await start(page);
  await page.route('**/comments', async route => {
    if (route.request().method() === 'POST') await new Promise(resolve => setTimeout(resolve, 600));
    await route.continue();
  });
  await choosePaletteCommand(page, 'Commentaires');
  const field = page.getByRole('complementary', { name: 'Commentaires', exact: true }).getByRole('textbox', { name: 'Commentaire', exact: true });
  await field.click();
  await page.keyboard.type('Un');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Deux trois');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await (await page.request.get(path)).json()).comments.map(({ text }) => text).sort()).toEqual(['Deux trois', 'Un']);
  await expect(field).toHaveValue('');
});

test('session finie dans un autre onglet : la description commencée revient sur l’écran de connexion', async ({ page }) => {
  await start(page);
  await choosePaletteCommand(page, 'Informations du tableau');
  await dialog(page, 'Informations du tableau').getByRole('textbox', { name: 'Description' }).fill('Longue description');
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible({ timeout: 40_000 });
  await expect(returnedText(page)).toHaveValue('Longue description');
});

test('déconnexion voulue dans un autre onglet : rien de ce qui était écrit ici ne se montre à la personne suivante', async ({ page }) => {
  await start(page);
  await choosePaletteCommand(page, 'Informations du tableau');
  await dialog(page, 'Informations du tableau').getByRole('textbox', { name: 'Description' }).fill('Longue description');
  const second = await page.context().newPage();
  await second.goto('/');
  await second.getByRole('button', { name: /^Compte|Mon compte|Anne Saisie/u }).first().click();
  await second.getByRole('menuitem', { name: 'Se déconnecter' }).or(button(second, 'Se déconnecter')).first().click();
  await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(500);
  await expect(returned(page)).toHaveCount(0);
  await expect(page.getByText('Longue description')).toHaveCount(0);
  // La personne suivante entre dans le même onglet : rien ne lui est rendu non plus.
  await registerByApi(second, 'Bruno Suivant');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
});

test('déconnexion puis reconnexion dans un autre onglet : la saisie d’ici compte de nouveau', async ({ page }) => {
  const [email, password] = [`${randomUUID()}@example.test`, `Qa-${randomUUID()}`];
  expect((await page.request.post('/api/auth/register', { data: { name: 'Anne Revenue', email, password } })).status()).toBe(201);
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Revenue', objects: [] } })).json();
  // Cet onglet n’apprend le départ que par l’annonce, après le retour de la personne.
  await openAtStartView(page, id);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.evaluate(account => { const channel = new BroadcastChannel('canevif-typing'); channel.postMessage(account); channel.close(); }, user.id);
  await page.waitForTimeout(500);
  await choosePaletteCommand(page, 'Informations du tableau');
  await dialog(page, 'Informations du tableau').getByRole('textbox', { name: 'Description' }).fill('Encore à moi');
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible({ timeout: 40_000 });
  await expect(returnedText(page)).toHaveValue('Encore à moi');
});

test('session renouvelée pendant la saisie : la grille du volet et le texte alternatif attendent, puis s’enregistrent', async ({ page }) => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await registerByApi(page, 'Anne Renouvelée');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Renouvelée', objects: [
    { id: 'photo', type: 'image', x: -400, y: -100, w: 200, h: 200, url: pixel },
    { id: 'grille', type: 'table', x: 100, y: -100, w: 300, h: 150, text: `canevif/table\n${JSON.stringify([['A', 'B'], ['1', '2']])}` }] } })).json();
  let current;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    current = route;
    const upstream = route.connectToServer();
    route.onMessage(message => upstream.send(message));
    upstream.onMessage(message => route.send(message));
  });
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const pick = x => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2);
  const live = page.locator('#connection-status').filter({ hasText: 'En direct' });
  const renew = async () => {
    await current.close({ code: 1008, reason: 'Session renewed' });
    await expect(live).toHaveCount(0);
    await expect(live).toBeAttached({ timeout: 20_000 });
  };

  await pick(-300);
  const description = (await showObjectProperties(page)).getByRole('textbox', { name: 'Texte alternatif', exact: true });
  await (await showObjectProperties(page)).getByRole('combobox', { name: 'Description de l’image' }).selectOption('description');
  await description.fill('Une équipe autour d’une table');
  await renew();
  await expect(description).toHaveValue('Une équipe autour d’une table');
  await expect(returned(page)).toHaveCount(0);
  await button(await showObjectProperties(page), 'Enregistrer le texte alternatif').click();
  await expect(page.getByText('Texte alternatif enregistré.')).toBeVisible();

  await pick(250);
  const properties = await showObjectProperties(page);
  const cells = properties.locator('table textarea');
  const before = await cells.count();
  await button(properties, 'Ajouter une ligne').click();
  await expect.poll(() => cells.count()).toBe(before + 2);
  await cells.first().fill('');
  await renew();
  await expect(cells).toHaveCount(before + 2);
  await expect(cells.first()).toHaveValue('');
  await expect(returned(page)).toHaveCount(0);
});

test('zone supprimée : les notes de présentation commencées reviennent', async ({ page }) => {
  const { id } = await start(page, [{ id: 'zone', type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Bilan' }]);
  await page.goto(`/?board=${id}#object=zone`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await (await showObjectProperties(page, 'Animation et présentation')).getByRole('button', { name: 'Notes du présentateur', exact: true }).click();
  const notes = dialog(page, 'Notes du présentateur').getByRole('textbox', { name: 'Notes privées de la zone' });
  await expect(notes).toBeEditable();
  await notes.fill('Penser aux questions');
  await writeAs(page, id, { kind: 'delete', objectId: 'zone' });
  await expect(returnedText(page)).toHaveValue('Penser aux questions');
});

test('appareil tourné : le plan garde le titre commencé, et le rend si sa zone disparaît', async ({ page }) => {
  const { id } = await start(page, [{ id: 'zone', type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Bilan' }]);
  await planBoard(page, id, [{ id: 'zone', type: 'frame' }]);
  const plan = await openPlan(page, id);
  await chooseOutlineAction(plan, 'Bilan', 'Renommer');
  await plan.getByRole('textbox', { name: 'Titre de l’étape' }).fill('Bilan de l’année');
  await page.setViewportSize({ width: 700, height: 1000 });
  await expect(plan.getByRole('textbox', { name: 'Titre de l’étape' })).toHaveValue('Bilan de l’année');
  await expect(returnedText(page)).toHaveCount(0);
  await writeAs(page, id, { kind: 'delete', objectId: 'zone' });
  await expect(returnedText(page)).toHaveValue('Bilan de l’année');
});

test('annuler une fenêtre jette la saisie : elle ne revient pas en « Texte non ajouté »', async ({ page }) => {
  await start(page);
  await choosePaletteCommand(page, 'Informations du tableau');
  const details = dialog(page, 'Informations du tableau');
  await details.getByRole('textbox', { name: 'Description' }).fill('Abandonnée');
  await page.keyboard.press('Escape');
  await button(question(page), 'Fermer sans enregistrer').click();
  await expect(details).toHaveCount(0);
  await choosePaletteCommand(page, 'Publier comme modèle');
  const publish = dialog(page, 'Publier comme modèle');
  await publish.getByRole('textbox', { name: 'Description (facultative)' }).fill('Longue présentation');
  await page.keyboard.press('Escape');
  await button(question(page), 'Fermer sans enregistrer').click();
  await expect(publish).toHaveCount(0);
  await choosePaletteCommand(page, 'Informations du tableau');
  await details.getByRole('textbox', { name: 'Description' }).fill('Abandonnée');
  await button(details, 'Annuler').click();
  await expect(details).toHaveCount(0);
  await expect(returned(page)).toHaveCount(0);
});

test('code enregistré, fenêtre fermée, puis refus : le texte revient une seule fois', async ({ page }) => {
  const network = await slowReceipts(page);
  const { id, field } = await writeCode(page);
  network.hold();
  const other = await page.context().newPage();
  await other.goto('/');
  await writeAs(other, id, { kind: 'update', objectId: 'code', patch: { text: 'ailleurs();' }, expectedText: 'avant();' });
  await button(dialog(page, 'Bloc de code'), 'Enregistrer le code').click();
  await page.keyboard.press('Escape');
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
  network.resume();
  await expect(returnedText(page)).toHaveValue('avant();\napres();');
  await expect(field).toHaveCount(0);
});

test('Propriétés, coupure : le texte d’une autre personne n’est pas écrasé au retour', async ({ page }) => {
  const network = await slowReceipts(page);
  const { id, pick, objects } = await start(page, [{ id: 'note', type: 'card', x: -140, y: -80, w: 280, h: 160, text: 'Départ' },
    { id: 'forme', type: 'sticky', x: 200, y: -80, w: 200, h: 200, text: 'Commun', color: '#ffeb84' }]);
  await pick(300, 20);
  const field = (await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true });
  network.hold();
  const other = await page.context().newPage();
  await other.goto('/');
  await writeAs(other, id, { kind: 'update', objectId: 'forme', patch: { text: 'Tout autre chose' } });
  await field.fill('Ma phrase à moi');
  await field.blur();
  network.resume();
  await expect(returnedText(page)).toHaveValue('Ma phrase à moi');
  expect((await objects()).find(object => object.id === 'forme').text).toBe('Tout autre chose');
});

test('Échap répété : la question reste devant sa fenêtre, et ses deux réponses agissent', async ({ page }) => {
  const { field } = await writeCode(page);
  for (let press = 0; press < 5; press += 1) await page.keyboard.press('Escape');
  await expect(async () => {
    if (!await question(page).isVisible()) await page.keyboard.press('Escape');
    await expect(question(page)).toBeVisible({ timeout: 700 });
  }).toPass();
  await button(question(page), 'Continuer la saisie').click();
  await expect(field).toHaveValue('avant();\napres();');
  await page.keyboard.press('Escape');
  await button(question(page), 'Fermer sans enregistrer').click();
  await expect(dialog(page, 'Bloc de code')).toHaveCount(0);
});

test('étape masquée pendant la frappe d’une carte : le texte revient à son auteur', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const { id } = await start(page, [{ id: 'zone', type: 'frame', x: -300, y: -200, w: 600, h: 400, text: 'Étape' },
      { id: 'carte', type: 'card', x: -140, y: -80, w: 280, h: 160, text: 'Carte', frameParentId: 'zone' }]);
    const plan = await planBoard(page, id, [{ id: 'zone', type: 'frame' }]);
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Noé Membre'), 'editor');
    await openAtStartView(other, id, undefined, page);
    const box = await other.getByTestId('board-canvas').boundingBox();
    await other.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    const field = other.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.fill('Une longue idée');
    await plan.cover('hide', { id: 'zone' });
    await expect(returnedText(other)).toHaveValue('Une longue idée');
    await expect(field).toHaveCount(0);
  } finally { await context.close(); }
});

test('un envoi sans texte refusé ne rend pas le texte de l’envoi d’avant', async ({ page }) => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const network = await slowReceipts(page);
  const { id, pick } = await start(page, [{ id: 'photo', type: 'image', x: -100, y: -100, w: 200, h: 200, url: pixel }]);
  await pick();
  const properties = await showObjectProperties(page);
  const kind = properties.getByRole('combobox', { name: 'Description de l’image' });
  await kind.selectOption('description');
  await properties.getByRole('textbox', { name: 'Texte alternatif', exact: true }).fill('Une équipe');
  await button(properties, 'Enregistrer le texte alternatif').click();
  await expect(properties.getByText('Texte alternatif enregistré.', { exact: true })).toBeVisible();
  network.hold();
  const other = await page.context().newPage();
  await other.goto('/');
  await writeAs(other, id, { kind: 'delete', objectId: 'photo' });
  await kind.selectOption('decorative');
  await button(properties, 'Enregistrer le texte alternatif').click();
  await expect.poll(() => network.waiting('error')).toBeGreaterThan(0);
  network.resume();
  await expect(kind).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(returned(page)).toHaveCount(0);
});

test('participation : la réponse close par l’animation revient, celle qu’on abandonne non', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const { id, path, account } = await start(page);
    const activity = async data => expect((await page.request.post(`${path}/activities`, { headers: account, data })).ok()).toBe(true);
    const open = async () => {
      const activityId = randomUUID();
      await activity({ action: 'start', id: activityId, kind: 'text', prompt: 'Un avis ?', settings: {} });
      return activityId;
    };
    const guest = await context.newPage();
    await grantByApi(page, id, await registerByApi(guest, 'Sam Réponse'), 'viewer');
    const first = await open();
    await guest.goto(`/?atelier=${id}`);
    const answer = guest.getByRole('region', { name: 'Activités', exact: true }).getByRole('textbox');
    await answer.fill('Mon avis commencé');
    await activity({ action: 'close', id: first });
    await expect(returnedText(guest)).toHaveValue('Mon avis commencé', { timeout: 15_000 });
    await button(returned(guest), 'Fermer').last().click();
    await open();
    await answer.fill('Abandonné', { timeout: 15_000 });
    await guest.getByRole('link', { name: 'Mes tableaux', exact: true }).click();
    await button(question(guest), 'Fermer sans enregistrer').click();
    await expect(guest).not.toHaveURL(/atelier/u);
    await guest.locator('[data-board-id], .board-card').first().waitFor();
    await guest.evaluate(board => { history.pushState(null, '', `/?board=${board}`); dispatchEvent(new PopStateEvent('popstate')); }, id);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await expect(returned(guest)).toHaveCount(0);
  } finally { await context.close(); }
});

test('session finie, liaison coupée sans motif : le commentaire commencé attend sur l’écran de connexion', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperties(CloseEvent.prototype, { code: { get: () => 1006 }, reason: { get: () => '' } });
  });
  await start(page);
  await choosePaletteCommand(page, 'Commentaires');
  const field = page.getByRole('complementary', { name: 'Commentaires', exact: true }).getByRole('textbox', { name: 'Commentaire', exact: true });
  await field.fill('Commentaire commencé');
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible({ timeout: 40_000 });
  await expect(returnedText(page)).toHaveValue('Commentaire commencé');
});

for (const left of [false, true]) test(`session finie pendant la saisie d’une cellule${left ? ', quittée pendant le renouvellement' : ''} : le texte attend sur l’écran de connexion`, async ({ page }) => {
  await registerByApi(page, 'Anne Cellule');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Cellule', objects: [
    { id: 'grille', type: 'table', x: -300, y: -100, w: 600, h: 200, text: `canevif/table\n${JSON.stringify([['Qui', 'Quoi'], ['Léa', 'relire']])}` }] } })).json();
  let current, away = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    current = route;
    if (away) return;
    const upstream = route.connectToServer();
    route.onMessage(message => upstream.send(message));
    upstream.onMessage(message => route.send(message));
  });
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 + 150, box.y + box.height / 2 + 50);
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' le plan');
  let ended = false;
  await page.route('**/api/auth/me', async route => {
    while (left && !ended) await new Promise(resolve => { setTimeout(resolve, 50); });
    await route.continue();
  });
  away = true;
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await current.close({ code: 1008, reason: 'Session renewed' });
  if (left) await page.keyboard.press('Tab');
  ended = true;
  await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible({ timeout: 40_000 });
  await expect(returnedText(page)).toHaveValue('relire le plan');
});

test('cellule refusée puis corrigée, et session finie : seul le dernier texte revient', async ({ page, context }) => {
  await registerByApi(page, 'Anne Corrige');
  const text = value => `canevif/table\n${JSON.stringify([['Qui', 'Quoi'], ['Léa', value]])}`;
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Cellule', objects: [{ id: 'grille', type: 'table', x: -300, y: -100, w: 600, h: 200, text: text('relire') }] } })).json();
  await openAtStartView(page, id);
  const other = await context.newPage();
  await other.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.bringToFront();
  await page.mouse.dblclick(box.x + box.width / 2 + 150, box.y + box.height / 2 + 50);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('corriger');
  await writeAs(other, id, { kind: 'update', objectId: 'grille', expectedText: text('relire'), patch: { text: text('signer') } });
  await other.close();
  await page.waitForTimeout(300);
  await page.keyboard.press('Tab');
  await expect(page.getByText(/vient d’être modifiée par quelqu’un d’autre/u).first()).toBeVisible();
  const field = page.locator('textarea:focus');
  await expect(field).toHaveValue('corriger');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' vite');
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible({ timeout: 40_000 });
  await expect(returned(page).getByRole('textbox')).toHaveCount(1);
  await expect(returnedText(page)).toHaveValue('corriger vite');
});
