import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { viewport, workshop } from './comment-support.mjs';
import { chooseAccountCommand, chooseOrganization, openRoom, searchContents, showHome } from './home-support.mjs';
import { enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';
import { createBoardByApi, grantByApi, presentTogether, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const status = (view, text) => view.getByRole('status').filter({ hasText: text });

/** Le tableau de Camille, ouvert aussi par Alex dans son propre navigateur. */
async function together({ page, browser, baseURL }, run, { extra, ...options } = {}) {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', locale: 'fr-FR', ...options });
  try {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const other = await context.newPage();
    await run({ page, other, context, room: await workshop(page, [{ view: other, name: 'Alex Nguyen', role: 'editor' }], extra) });
  } finally { await context.close(); }
}

async function rename(view, name) {
  const { user } = await (await view.request.get('/api/auth/me')).json();
  const answered = await view.request.patch('/api/auth/profile', { data: { name }, headers: { 'X-Canevif-Account': user.id } });
  expect(answered.status()).toBe(200);
}

test('D11 · la présentation porte le nouveau nom de qui présente', async ({ page, browser, baseURL }) => {
  await together({ page, browser, baseURL }, async ({ other, room }) => {
    await room.open(page, other);
    await presentTogether(other);
    await expect(status(page, 'Alex Nguyen présente ce tableau.')).toBeVisible();
    await rename(other, 'Alex Renommé');
    await expect(status(page, 'Alex Renommé présente ce tableau.')).toBeVisible();
    await page.getByRole('button', { name: 'Rejoindre la présentation', exact: true }).click();
    await expect(page.locator('.presentation__host')).toHaveText('Alex Renommé');
  });
});

const heading = (page, name) => expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();

test('H97 · « Précédent » et « Suivant » passent d’une page de l’accueil à l’autre', async ({ page }) => {
  await registerByApi(page, 'Noé Retour');
  const id = await createBoardByApi(page, 'Feuille de route');
  await page.goto('/');
  await heading(page, 'Accueil');
  for (const name of ['Favoris', 'Tableaux', 'Salons']) await showHome(page, name);
  await page.goBack();
  await heading(page, 'Tableaux');
  await page.goBack();
  await heading(page, 'Favoris');
  await page.goForward();
  await heading(page, 'Tableaux');
  await searchContents(page, 'feuille');
  await heading(page, 'Résultats pour « feuille »');
  await page.locator('.board-card').first().click();
  await expect(page).toHaveURL(new RegExp(`board=${id}`, 'u'));
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.goBack();
  await heading(page, 'Résultats pour « feuille »');
  await expect(page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true })).toHaveValue('feuille');
  await page.goBack();
  await heading(page, 'Tableaux');
  await page.reload();
  await heading(page, 'Tableaux');
  await page.goBack();
  await heading(page, 'Favoris');
  await page.goBack();
  await heading(page, 'Accueil');
});

test('H97 · une fenêtre ouverte reçoit « Précédent » : la page dessous ne change pas, et rien ne se perd sans question', async ({ page }) => {
  await registerByApi(page, 'Noé Fenêtre');
  await space(page, 'Studio Horizon', 'Ateliers');
  await createBoardByApi(page, 'Feuille de route');
  await page.goto('/');
  await showHome(page, 'Salons');
  await openRoom(page, 'Ateliers');
  await showHome(page, 'Tableaux');
  await heading(page, 'Tableaux');
  // Création : le tableau reste dans l’emplacement affiché à l’ouverture.
  await page.getByRole('button', { name: /^(Créer un tableau|Nouveau tableau)$/u }).first().click();
  const creation = page.getByRole('dialog').filter({ has: page.getByLabel('Nom du tableau') });
  await expect(creation).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(creation).toHaveCount(0);
  await heading(page, 'Tableaux');
  // Informations d’une tuile : la saisie se défend.
  await page.getByRole('button', { name: 'Actions de « Feuille de route »', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Informations', exact: true }).click();
  const details = page.getByRole('dialog').filter({ has: page.getByLabel(/^Description/u) });
  await details.getByLabel(/^Description/u).first().fill('Texte pas enregistré');
  await page.evaluate(() => history.back());
  const question = page.getByRole('dialog', { name: 'Fermer sans enregistrer ?', exact: true }).or(page.getByRole('alertdialog', { name: 'Fermer sans enregistrer ?', exact: true }));
  await expect(question).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(question).toHaveCount(0);
  await expect(details.getByLabel(/^Description/u).first()).toHaveValue('Texte pas enregistré');
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: /^(Fermer sans enregistrer|Abandonner|Ne pas enregistrer)/u }).click();
  await expect(details).toHaveCount(0);
  await heading(page, 'Tableaux');
  // Une adresse tapée pendant qu’une fenêtre est ouverte mène à sa page.
  await page.getByRole('button', { name: 'Actions de « Feuille de route »', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Informations', exact: true }).click();
  await expect(details).toBeVisible();
  await page.evaluate(() => { location.hash = '#compte=sessions'; });
  await expect(page.getByRole('button', { name: 'Actualiser', exact: true })).toBeVisible();
  await page.evaluate(() => history.back());
  await heading(page, 'Tableaux');
  // Sans fenêtre, « Précédent » reprend son chemin.
  await page.evaluate(() => history.back());
  await heading(page, 'Ateliers');
});

test('H98 · revenir d’un tableau retrouve la liste à la même hauteur', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 600 });
  await registerByApi(page, 'Noé Hauteur');
  for (let index = 0; index < 24; index++) await createBoardByApi(page, `Tableau ${index}`);
  await page.goto('/');
  await showHome(page, 'Tableaux');
  const card = page.locator('.board-card').nth(20);
  const top = () => page.evaluate(() => window.scrollY);
  for (const back of [() => page.goBack(), () => page.getByRole('button', { name: 'Mes tableaux', exact: true }).click()]) {
    await card.scrollIntoViewIfNeeded();
    const left = await top();
    expect(left).toBeGreaterThan(200);
    await card.click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await back();
    await heading(page, 'Tableaux');
    await expect.poll(async () => Math.abs(await top() - left)).toBeLessThanOrEqual(1);
  }
  await showHome(page, 'Favoris');
  await showHome(page, 'Tableaux');
  expect(await top()).toBe(0);
});

test('H99 · « Réessayer » refait l’étoile refusée', async ({ page }) => {
  await registerByApi(page, 'Noé Étoile');
  await createBoardByApi(page, 'Feuille de route');
  await page.route('**/favorite', route => route.fulfill({ status: 503, json: { error: 'Service indisponible', message: 'Service indisponible' } }));
  await page.goto('/');
  const star = page.getByRole('button', { name: /« Feuille de route »/u }).and(page.locator('[aria-pressed]')).first();
  await star.click();
  const banner = page.locator('.error-banner');
  await expect(banner).toBeVisible();
  await page.unroute('**/favorite');
  await banner.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(banner).toHaveCount(0);
  await expect(star).toHaveAttribute('aria-pressed', 'true');
});

/** Un espace, un salon, et ce qu’il faut pour y créer et y archiver un tableau. */
async function space(page, name, roomName) {
  const json = async (response, status = 201) => { expect(response.status()).toBe(status); return response.json(); };
  const { user } = await json(await page.request.get('/api/auth/me'), 200);
  const headers = { 'X-Canevif-Account': user.id };
  const { organization } = await json(await page.request.post('/api/organizations', { headers, data: { name } }));
  const { space: room } = await json(await page.request.post(`/api/organizations/${organization.id}/spaces`, { headers, data: { name: roomName } }));
  await json(await page.request.put(`/api/spaces/${room.id}/members/${user.id}`, { headers, data: { role: 'editor' } }), 200);
  const board = async boardName => (await json(await page.request.post('/api/boards', { headers, data: { name: boardName, spaceId: room.id } }))).board.id;
  return { organization, room, board };
}

test('K19 · un salon montre ses tableaux archivés et les rend', async ({ page }) => {
  await registerByApi(page, 'Noé Archives');
  const s = await space(page, 'Studio Horizon', 'Ateliers');
  const [kept, gone, elsewhere] = [await s.board('Resté'), await s.board('Rangé'), await createBoardByApi(page, 'Archivé ailleurs')];
  expect(kept).toBeTruthy();
  for (const id of [gone, elsewhere]) expect((await page.request.post(`/api/boards/${id}/archive`, { data: {} })).ok()).toBe(true);
  await page.goto('/');
  await openRoom(page, 'Ateliers');
  const chips = page.getByRole('group', { name: 'Filtrer les tableaux du salon', exact: true });
  await expect(page.locator('.board-card')).toHaveCount(1);
  await chips.getByRole('button', { name: 'Archivés', exact: true }).click();
  const list = page.getByRole('list', { name: 'Tableaux récupérables', exact: true });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Rangé');
  await expect(page.locator('.board-card')).toHaveCount(0);
  await list.getByRole('button', { name: 'Restaurer Rangé', exact: true }).click();
  await page.getByRole('button', { name: 'Restaurer dans le salon', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`board=${gone}`, 'u'));
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.goBack();
  await heading(page, 'Ateliers');
  await expect(page.locator('.board-card')).toHaveCount(2);
});

test('K20 · les résultats se resserrent sur un espace et sur une personne', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    const [email] = [await registerByApi(page, 'Noé Cherche'), await registerByApi(other, 'Zoé Partage')];
    const s = await space(page, 'Studio Horizon', 'Ateliers');
    await s.board('Budget équipe');
    await createBoardByApi(page, 'Budget personnel');
    const shared = await createBoardByApi(other, 'Budget de Zoé');
    await grantByApi(other, shared, email, 'viewer');
    await page.goto('/');
    const contents = await searchContents(page, 'budget');
    const tiles = page.getByRole('region', { name: 'Tableaux trouvés', exact: true }).locator('.board-card');
    const lines = contents.getByRole('list').getByRole('listitem');
    await expect(tiles).toHaveCount(3);
    await expect(lines).toHaveCount(3);
    const bySpace = page.getByRole('combobox', { name: 'Espace de travail', exact: true });
    const byPerson = page.getByRole('combobox', { name: 'Propriétaire', exact: true });
    for (const [field, choice, name] of [[bySpace, 'Studio Horizon', 'Budget équipe'], [byPerson, 'Zoé Partage', 'Budget de Zoé']]) {
      await bySpace.selectOption({ label: 'Tous les espaces' });
      await field.selectOption({ label: choice });
      for (const found of [tiles, lines]) { await expect(found).toHaveCount(1); await expect(found).toContainText(name); }
    }
    await bySpace.selectOption({ label: 'Hors de tout espace' });
    for (const found of [tiles, lines]) await expect(found).toHaveCount(2);
    // L’espace choisi dans la colonne garde la recherche en cours.
    await chooseOrganization(page, { label: 'Studio Horizon' });
    await heading(page, 'Résultats pour « budget »');
    for (const found of [tiles, lines]) { await expect(found).toHaveCount(1); await expect(found).toContainText('Budget équipe'); }
  } finally { await context.close(); }
});

test('K39 · la tuile d’un salon offre les commandes de sa page', async ({ page }) => {
  await registerByApi(page, 'Noé Salon');
  await space(page, 'Studio Horizon', 'Ateliers');
  await page.goto('/');
  await showHome(page, 'Salons');
  const button = page.getByRole('button', { name: 'Actions du salon « Ateliers »', exact: true });
  await button.click();
  const menu = page.getByRole('menu', { name: 'Actions du salon', exact: true });
  await expect(menu.getByRole('menuitem')).toHaveText(['Ajouter aux favoris', 'Nom et description', 'Quitter le salon', 'Supprimer le salon']);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  await menu.getByRole('menuitem', { name: 'Nom et description', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nom', exact: false }).first().fill('Ateliers du lundi');
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Actions du salon « Ateliers du lundi »', exact: true })).toBeVisible();
});

test('K55 · « Voir mes espaces » est offert même sans espace d’équipe', async ({ page }) => {
  await registerByApi(page, 'Noé Seul');
  await page.goto('/');
  await page.getByRole('button', { name: /^Espace de travail : /u }).click();
  await page.getByRole('menuitem', { name: 'Voir mes espaces', exact: true }).click();
  await heading(page, 'Mes espaces');
});

test('K52 · le nom d’un espace se change dans son administration', async ({ page }) => {
  await registerByApi(page, 'Noé Nom');
  const s = await space(page, 'Studio Horizon', 'Ateliers');
  await page.goto(`/#administration=${s.organization.id}&rubrique=apercu`);
  const block = page.getByRole('region', { name: 'Nom de l’espace', exact: true });
  const field = block.getByRole('textbox', { name: 'Nom de l’espace', exact: true });
  await expect(field).toHaveValue('Studio Horizon');
  await expect(block.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
  await field.fill('  Studio du Nord ');
  await field.press('Enter');
  await expect(block.getByRole('status')).toHaveText('Nom enregistré.');
  await expect(field).toHaveValue('Studio du Nord');
  await expect(page.getByRole('main')).toContainText('Espace Studio du Nord');
  await page.goto('/');
  await chooseOrganization(page, { label: 'Studio du Nord' });
});

test('K51 · plusieurs adresses donnent chacune leur lien, à copier d’un coup', async ({ page, browser, baseURL }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } }); });
  await registerByApi(page, 'Noé Invite');
  const s = await space(page, 'Studio Horizon', 'Ateliers');
  await page.goto(`/#administration=${s.organization.id}&rubrique=membres`);
  await page.getByRole('button', { name: 'Inviter', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
  const field = dialog.getByRole('textbox', { name: 'Adresses e-mail (facultatif)', exact: true });
  await field.fill('ana@example.test, pas-une-adresse');
  await dialog.getByRole('button', { name: 'Préparer 2 liens', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('pas-une-adresse');
  await field.fill('ana@example.test\nbob@example.test, ANA@example.test');
  await dialog.getByRole('textbox', { name: 'Message (facultatif)', exact: true }).fill('À lundi !');
  // Le second lien est refusé : le premier reste, et l’adresse non faite attend dans le champ.
  let asked = 0;
  await page.route('**/invites', route => ++asked === 2 ? route.fulfill({ status: 429, json: { error: { code: 'rate_limited', message: 'Trop vite.' } } }) : route.continue());
  await dialog.getByRole('button', { name: 'Préparer 2 liens', exact: true }).click();
  const links = dialog.getByRole('list', { name: 'Liens préparés', exact: true }).getByRole('listitem');
  await expect(links).toHaveCount(1);
  await expect(field).toHaveValue('bob@example.test');
  await dialog.getByRole('button', { name: 'Préparer 1 lien', exact: true }).click();
  await expect(links).toHaveCount(2);
  await expect(field).toHaveValue('');
  await expect(links.first().getByRole('link', { name: 'Écrire à ana@example.test', exact: true })).toHaveAttribute('href', /^mailto:ana@example\.test\?subject=.*&body=%C3%80%20lundi%20!/u);
  const copy = dialog.getByRole('button', { name: 'Copier les 2 liens', exact: true });
  await expect(copy).toBeFocused();
  // Pas encore copiés, ces liens ne se reverraient plus : fermer demande d’abord.
  await page.keyboard.press('Escape');
  const question = page.getByText('Fermer sans enregistrer ?', { exact: true });
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await copy.click();
  const lines = (await page.evaluate(() => window.copied)).split('\n').map(line => line.split('\t'));
  expect(lines.map(([email]) => email)).toEqual(['ana@example.test', 'bob@example.test']);
  expect(new Set(lines.map(([, link]) => link)).size).toBe(2);
  const context = await browser.newContext({ baseURL });
  try {
    const guest = await context.newPage();
    await registerByApi(guest, 'Ana Invitée');
    await createBoardByApi(guest, 'À Ana');
    await guest.goto(lines[0][1]);
    await heading(guest, 'Salons');
    await expect(guest.getByRole('button', { name: 'Espace de travail : Studio Horizon', exact: true })).toBeVisible();
    // L’espace rejoint s’ouvre une fois : revenir d’un tableau rend la page quittée (H97).
    await chooseOrganization(guest, '');
    await showHome(guest, 'Tableaux');
    await guest.locator('.board-card').first().click();
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await guest.goBack();
    await heading(guest, 'Tableaux');
  } finally { await context.close(); }
});

test('K23 · un visiteur en lecture demande à modifier depuis la barre du haut', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Certificats jetables requis.');
  const board = await visitorBoard(browser);
  try {
    const { address } = await board.link({ role: 'read' });
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    const ask = guest.getByRole('button', { name: 'Demander à modifier', exact: true });
    await ask.click();
    const dialog = guest.getByRole('dialog', { name: 'Demander à modifier', exact: true });
    await expect(dialog.getByRole('link', { name: 'Se connecter', exact: true })).toHaveAttribute('href', `/?board=${board.boardId}`);
    await dialog.getByRole('button', { name: 'Rester en visiteur', exact: true }).click();
    await registerByApi(guest, 'Ana Compte');
    await ask.click();
    await expect(dialog).toContainText('compte « Ana Compte »');
    await dialog.getByRole('combobox', { name: 'Rôle souhaité', exact: true }).selectOption({ label: 'Éditeur' });
    await dialog.getByRole('button', { name: 'Envoyer la demande', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('le propriétaire pourra l’examiner');
    const { requests } = await (await board.owner.request.get(`${board.boardPath}/access-requests`)).json();
    expect(requests.map(({ requester, requestedRole }) => [requester.name, requestedRole])).toEqual([['Ana Compte', 'editor']]);
  } finally { await board.close(); }
});

test('K56 · une personne désactivée lit pourquoi un tableau lui manque, et demande à revenir', async ({ browser }) => {
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  try {
    createStore(database.path).close();
    installAdministration(database.path);
    app = await startServer(database.path);
    const visit = async name => {
      const context = await browser.newContext({ baseURL: app.url, viewport });
      contexts.push(context);
      const page = await context.newPage();
      await registerByApi(page, name);
      return { page, id: (await (await page.request.get('/api/auth/me')).json()).user.id };
    };
    const [owner, lina] = [await visit('Camille Martin'), await visit('Lina Petit')];
    const headers = { 'X-Canevif-Account': owner.id };
    const s = await (await owner.page.request.post('/api/organizations', { headers, data: { name: 'Studio Horizon' } })).json();
    const made = await owner.page.request.post('/api/boards', { headers, data: { name: 'Feuille de route', organizationId: s.organization.id } });
    expect(made.status()).toBe(201);
    const inside = (await made.json()).board.id;
    const { token } = await (await owner.page.request.post(`/api/organizations/${s.organization.id}/invites`, { headers, data: {} })).json();
    expect((await lina.page.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
    const suspended = await owner.page.request.post(`/api/organizations/${s.organization.id}/suspensions`, { headers, data: { userIds: [lina.id] } });
    expect(suspended.ok(), await suspended.text()).toBe(true);
    // La même page pour un tableau de l’espace et pour un tableau qui n’existe pas.
    const notice = lina.page.getByRole('region', { name: 'Compte désactivé', exact: true });
    const said = [];
    for (const id of [randomUUID(), inside]) {
      await lina.page.goto(`/?board=${id}`);
      await expect(notice).toContainText('Studio Horizon');
      said.push(await lina.page.locator('main').innerText());
    }
    expect(said[1]).toBe(said[0]);
    await notice.getByRole('button', { name: 'Demander la réactivation dans Studio Horizon', exact: true }).click();
    await expect(notice).toContainText('Demande envoyée, en attente de réponse.');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await app?.close();
    await database.close();
  }
});

test('H97 · après une déconnexion, l’historique ne garde aucun texte cherché', async ({ page }) => {
  await registerByApi(page, 'Noé Discret');
  await page.goto('/');
  await searchContents(page, 'sujet confidentiel');
  await heading(page, 'Résultats pour « sujet confidentiel »');
  expect(await page.evaluate(() => JSON.stringify(window.history.state))).not.toContain('confidentiel');
  await chooseAccountCommand(page, 'Se déconnecter');
  await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toBeVisible();
  await registerByApi(page, 'Ève Suivante');
  await page.goBack();
  await page.reload();
  await heading(page, 'Accueil');
  await expect(page.locator('body')).not.toContainText('confidentiel');
});

test('K51 · un lien copié à la main ne retient plus la fenêtre', async ({ page }) => {
  await registerByApi(page, 'Noé Invite');
  const s = await space(page, 'Studio Horizon', 'Ateliers');
  await page.goto(`/#administration=${s.organization.id}&rubrique=membres`);
  await page.getByRole('button', { name: 'Inviter', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
  const field = dialog.getByRole('textbox', { name: 'Adresses e-mail (facultatif)', exact: true });
  await field.fill('ana@example.test');
  await dialog.getByRole('button', { name: 'Préparer 1 lien', exact: true }).click();
  const link = dialog.getByRole('list', { name: 'Liens préparés', exact: true }).getByRole('textbox');
  // La page y met le clavier dès que les liens sont prêts : une copie faite avant le perdrait.
  await expect(dialog.getByRole('button', { name: 'Copier le lien', exact: true })).toBeFocused();
  await link.focus();
  await link.selectText();
  await expect.poll(() => link.evaluate(input => input.selectionEnd - input.selectionStart)).toBeGreaterThan(20);
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('K51 · un lien préparé, le clavier arrive sur « Copier le lien », même si l’image suivante devance l’affichage', async ({ page }) => {
  await registerByApi(page, 'Noé Clavier');
  const s = await space(page, 'Studio Horizon', 'Ateliers');
  await page.goto(`/#administration=${s.organization.id}&rubrique=membres`);
  await page.getByRole('button', { name: 'Inviter', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
  await dialog.getByRole('textbox', { name: 'Adresses e-mail (facultatif)', exact: true }).fill('ana@example.test');
  // L’image suivante tombe parfois avant que le bouton existe : ici, toujours.
  await page.evaluate(() => { window.requestAnimationFrame = call => { queueMicrotask(() => call(performance.now())); return 0; }; });
  let answer;
  const held = new Promise(resolve => { answer = resolve; });
  await page.route('**/invites', async route => { await held; await route.continue(); });
  // À la souris : validé au clavier, `keep-focus` le rattrape.
  await dialog.getByRole('button', { name: 'Préparer 1 lien', exact: true }).click();
  // Éteint pendant l’envoi, le bouton laisse le clavier à la page : aussitôt sous Chromium, par moments ailleurs.
  await expect(dialog.getByRole('button', { name: 'Préparation…', exact: true })).toBeDisabled();
  await page.evaluate(() => document.activeElement.blur());
  answer();
  await expect(dialog.getByRole('button', { name: 'Copier le lien', exact: true })).toBeFocused();
});
