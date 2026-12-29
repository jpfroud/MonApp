import { expect, test } from '@playwright/test';
import { openBoardMenu, register, registerByApi } from './support.mjs';
import { openRoom, openSpaceMenu, showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialogNamed = (page, name) => page.getByRole('dialog', { name, exact: true });
const tile = (page, name) => page.locator('.board-grid > li').filter({ has: page.getByText(name, { exact: true }) });
async function create(page, path, data) {
  const response = await page.request.post(path, { data });
  expect(response.status(), path).toBe(201);
  return response.json();
}
async function studio(page, rooms) {
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Horizon' });
  const spaces = [];
  for (const name of rooms) spaces.push((await create(page, `/api/organizations/${organization.id}/spaces`, { name })).space);
  return { organization, spaces };
}
const spaceOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}?metadata=1`)).json()).board.spaceId;
async function tileCommand(page, board, command) {
  await button(page, `Actions de « ${board} »`).click();
  await page.getByRole('menu', { name: `Actions de « ${board} »`, exact: true }).getByRole('menuitem', { name: command, exact: true }).click();
}

test('a board copied, archived then restored stays in its room', async ({ page }) => {
  await registerByApi(page, 'Camille Salon');
  const { spaces: [design] } = await studio(page, ['Équipe design', 'Recherche']);
  await create(page, '/api/boards', { name: 'Plan', spaceId: design.id });
  await page.goto('/');
  await openRoom(page, design.name);

  await tileCommand(page, 'Plan', 'Dupliquer');
  const copy = dialogNamed(page, 'Dupliquer le tableau');
  await expect(copy.getByLabel('Nom du tableau')).toHaveValue('Plan (copie)');
  await expect(copy.getByLabel('Emplacement').locator('option:checked')).toHaveText(design.name);
  await copy.getByLabel('Nom du tableau').press('Enter');
  await expect(copy).toHaveCount(0);
  await expect(page.locator('.board-card')).toHaveCount(2);

  await tileCommand(page, 'Plan (copie)', 'Archiver');
  await dialogNamed(page, 'Archiver le tableau').getByRole('button', { name: 'Confirmer l’archivage', exact: true }).click();
  await expect(tile(page, 'Plan (copie)')).toHaveCount(0);
  await button(page, 'Tableaux archivés').click();
  const archives = dialogNamed(page, 'Tableaux archivés');
  await expect(archives.getByRole('listitem')).toContainText(design.name);
  await button(archives, 'Restaurer Plan (copie)').click();
  await expect(archives.getByText('Les membres du salon y auront accès.')).toBeVisible();
  await button(archives, 'Restaurer dans le salon').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(await spaceOf(page, new URL(page.url()).searchParams.get('board'))).toBe(design.id);

  // Depuis le tableau, la même fenêtre.
  await button(await openBoardMenu(page), 'Dupliquer').click();
  await copy.getByLabel('Emplacement').selectOption({ label: 'Sans salon' });
  await copy.getByLabel('Nom du tableau').fill('Plan à part');
  await button(copy, 'Dupliquer').click();
  await expect(page.getByRole('heading', { name: 'Plan à part' })).toBeVisible();
  expect(await spaceOf(page, new URL(page.url()).searchParams.get('board'))).toBeUndefined();
});

test('a personal board enters a room from its menu or by dragging its tile', async ({ page }) => {
  await registerByApi(page, 'Noé Déplace');
  const { spaces: [design, research] } = await studio(page, ['Équipe design', 'Recherche']);
  const { board } = await create(page, '/api/boards', { name: 'Carnet' });
  const { board: dragged } = await create(page, '/api/boards', { name: 'À glisser' });
  await page.goto('/');
  await showHome(page, 'Tableaux');

  await tileCommand(page, 'Carnet', 'Déplacer vers un salon');
  const move = dialogNamed(page, 'Déplacer vers un salon');
  await expect(move.getByText('Aucun', { exact: true })).toBeVisible();
  await move.getByLabel('Salon de destination').selectOption(design.id);
  await button(move, 'Examiner l’impact').click();
  await expect(move.getByText('Vos invités qui sont membres')).toBeVisible();
  await button(move, 'Confirmer le déplacement').click();
  await expect(move).toHaveCount(0);
  await expect(tile(page, 'Carnet').locator('.board-card-place')).toHaveText(design.name);
  expect(await spaceOf(page, board.id)).toBe(design.id);

  const room = page.getByRole('list', { name: 'Accès rapide aux salons', exact: true }).getByRole('button', { name: research.name, exact: true });
  await tile(page, 'À glisser').dragTo(room);
  await expect(move.getByLabel('Salon de destination')).toHaveValue(research.id);
  expect(await spaceOf(page, dragged.id)).toBeUndefined();
  await button(move, 'Examiner l’impact').click();
  await button(move, 'Confirmer le déplacement').click();
  await expect(tile(page, 'À glisser').locator('.board-card-place')).toHaveText(research.name);
});

test('a board is created without a name, in the chosen space, then renamed with one click', async ({ page }) => {
  await registerByApi(page, 'Lou Sans-Titre');
  const { organization, spaces: [design] } = await studio(page, ['Équipe design']);
  await page.goto('/');
  await button(page, 'Espace de travail : Tous les espaces').click();
  await page.getByRole('menuitemradio', { name: organization.name, exact: true }).click();
  await button(page, 'Nouveau tableau').click();
  const dialog = dialogNamed(page, 'Nouveau tableau');
  await expect(dialog.getByLabel('Emplacement')).toHaveValue(design.id);
  await dialog.getByLabel('Nom du tableau').press('Enter');
  await button(page, 'Tableau sans titre').click();
  await page.getByLabel('Nom du tableau').pressSequentially('Atelier');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Atelier', exact: true })).toBeVisible();
});

test('first arrival proposes a workspace once, then a board; the first room needs a single window', async ({ page }) => {
  await page.goto('/');
  async function signUp(name) {
    await button(page, 'Créer un compte').click();
    await page.getByLabel('Nom', { exact: true }).fill(name);
    await page.getByLabel('Adresse e-mail').fill(`qa-${crypto.randomUUID()}@example.test`);
    await page.getByLabel('Mot de passe').fill(`Qa-${crypto.randomUUID()}`);
    await page.keyboard.press('Enter');
  }
  await signUp('Camille');
  const welcome = page.getByRole('region', { name: 'Votre espace de travail', exact: true });
  await expect(welcome.getByLabel('Nom de l’espace de travail')).toHaveValue('Espace de Camille');
  await page.reload();
  await button(welcome, 'Rejoindre avec un lien').click();
  await welcome.getByLabel('Lien d’invitation').fill('https://example.test/#invite=abc');
  await button(welcome, 'Rejoindre').click();
  await expect(welcome.getByRole('alert')).toHaveText('Ce lien n’est pas une invitation de ce site.');
  await button(welcome, 'Plus tard').click();
  await expect(button(page, 'Créer un tableau')).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible();
  await expect(welcome).toHaveCount(0);

  await showHome(page, 'Salons');
  await button(page.getByRole('main'), 'Nouveau salon').click();
  const dialog = dialogNamed(page, 'Nouveau salon');
  await dialog.getByLabel('Nom du salon').fill('Recherche');
  await expect(dialog.getByLabel('Nom de l’espace de travail')).toHaveValue('Espace de Camille');
  await button(dialog, 'Créer le salon').click();
  await expect(page.getByRole('heading', { name: 'Recherche', level: 1 })).toBeVisible();
  const { organizations } = await (await page.request.get('/api/organizations')).json();
  expect(organizations.map(({ name }) => name)).toEqual(['Espace de Camille']);
});

test('search takes words in any order, incomplete, and shows opened boards first', async ({ page }) => {
  await registerByApi(page, 'Mina Cherche');
  const { board } = await create(page, '/api/boards', { name: 'Atelier de lancement' });
  await create(page, '/api/boards', { name: 'Lancement d’atelier, été' });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('.home-mark').click();
  const field = page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true });
  await field.fill('lanc atel');
  const options = page.getByRole('listbox', { name: 'Propositions', exact: true }).getByRole('option');
  await expect(options.first()).toContainText('Atelier de lancement');
  await expect(options).toHaveCount(3);
  await field.press('Enter');
  const found = page.getByRole('region', { name: 'Tableaux trouvés', exact: true });
  await expect(found.locator('.board-card strong')).toHaveText(['Atelier de lancement', 'Lancement d’atelier, été']);
  await found.page().getByLabel('Trier par').selectOption('modified');
  await expect(found.locator('.board-card strong').first()).toHaveText('Lancement d’atelier, été');
  await field.fill('ETE d\'atelier');
  await expect(options).toHaveCount(2);
});

test('first arrival joins a workspace with a real invitation link', async ({ page, browser }) => {
  const other = await browser.newPage();
  await registerByApi(other, 'Nour Invite');
  const { organization } = await studio(other, []);
  const { token } = await create(other, `/api/organizations/${organization.id}/invites`, {});
  await register(page, 'Sacha Arrive');
  const welcome = page.getByRole('region', { name: 'Votre espace de travail', exact: true });
  await button(welcome, 'Rejoindre avec un lien').click();
  await welcome.getByLabel('Lien d’invitation').fill(`${new URL(page.url()).origin}/#organization-invite=${token}`);
  await button(welcome, 'Rejoindre').click();
  await expect(button(page, 'Espace de travail : Studio Horizon')).toBeVisible();
  await expect(welcome).toHaveCount(0);
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await other.close();
});

test('an invitation link opened again leads where it already led', async ({ page, browser }) => {
  const other = await browser.newPage();
  await registerByApi(other, 'Nour Invite');
  const { organization } = await studio(other, []);
  const { board } = await create(other, '/api/boards', { name: 'Plan partagé' });
  const links = [`/#organization-invite=${(await create(other, `/api/organizations/${organization.id}/invites`, {})).token}`,
    `/#invite=${(await create(other, `/api/boards/${board.id}/invite`, { role: 'editor' })).token}`];
  await registerByApi(page, 'Sacha Arrive');
  const arrived = [() => expect(button(page, 'Espace de travail : Studio Horizon')).toBeVisible(), () => expect(page.locator('#connection-status')).toContainText('En direct')];
  for (const [index, link] of links.entries()) for (const visit of ['première', 'seconde']) {
    await page.goto('about:blank');
    await page.goto(link);
    await arrived[index]();
    await expect(page.locator('.error-banner'), visit).toHaveCount(0);
  }
  // Retirée de l’espace, la même personne n’y revient pas par son ancien lien, et l’apprend.
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { user: owner } = await (await other.request.get('/api/auth/me')).json();
  expect((await other.request.delete(`/api/organizations/${organization.id}/members/${user.id}`, { headers: { 'X-Canevif-Account': owner.id } })).ok()).toBe(true);
  await page.goto('about:blank');
  await page.goto(links[0]);
  await expect(page.getByText('Cet espace n’est pas accessible avec cette session.')).toBeVisible();
  await expect(button(page, 'Espace de travail : Studio Horizon')).toHaveCount(0);
  // Un second compte du même navigateur ne profite pas de ce souvenir.
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await registerByApi(page, 'Lou Seconde');
  await page.goto('about:blank');
  await page.goto(links[1]);
  await expect(page.getByText('Cette invitation a expiré ou a déjà été utilisée.', { exact: false })).toBeVisible();
  // Une autre personne apprend aussi que le lien a servi.
  await other.goto(links[1]);
  await expect(other.getByText('Cette invitation a expiré ou a déjà été utilisée.', { exact: false })).toBeVisible();
  await other.close();
});

test('leaving a space just joined by its link says so, and does not call it out of reach', async ({ page, browser }) => {
  const other = await browser.newPage();
  await registerByApi(other, 'Nour Hote');
  const { organization } = await studio(other, []);
  const { token } = await create(other, `/api/organizations/${organization.id}/invites`, {});
  await registerByApi(page, 'Sacha Passage');
  await page.goto(`/#organization-invite=${token}`);
  await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Quitter Studio Horizon', exact: true }).click();
  await button(page, 'Quitter l’espace de travail').click();
  await expect(page.getByRole('status').filter({ hasText: 'Vous avez quitté « Studio Horizon ».' })).toBeVisible();
  // La liste des espaces relue ensuite ne remplace pas ce message.
  await page.waitForTimeout(2500);
  await expect(page.getByText('Cet espace n’est pas accessible avec cette session.')).toHaveCount(0);
  await other.close();
});

test('a room its administrator has not joined says so, and its members are counted', async ({ page, browser }) => {
  await registerByApi(page, 'Ana Gestion');
  const { organization, spaces: [room] } = await studio(page, ['Recherche']);
  const member = await browser.newPage();
  await registerByApi(member, 'Bilal Membre');
  const { token } = await create(page, `/api/organizations/${organization.id}/invites`, {});
  expect((await member.request.post('/api/organization-invites/redeem', { data: { token } })).ok()).toBe(true);
  const { user } = await (await member.request.get('/api/auth/me')).json();
  const { user: owner } = await (await page.request.get('/api/auth/me')).json();
  expect((await page.request.put(`/api/spaces/${room.id}/members/${user.id}`, { data: { role: 'editor' }, headers: { 'X-Canevif-Account': owner.id } })).ok()).toBe(true);
  expect((await page.request.delete(`/api/spaces/${room.id}/members/${owner.id}`, { headers: { 'X-Canevif-Account': owner.id } })).ok()).toBe(true);
  await create(member, '/api/boards', { name: 'Notes de Bilal', spaceId: room.id });
  await page.goto('/');
  await openRoom(page, 'Recherche');
  await expect(page.getByText('Vous gérez ce salon sans en être membre', { exact: false })).toBeVisible();
  await expect(page.getByText('Ce salon est vide')).toHaveCount(0);
  await expect(page.getByText('Aucun tableau', { exact: false })).toHaveText('Aucun tableau accessible');
  await button(page, 'Accès et réglages').click();
  await page.getByText('Membres du salon « Recherche »').click();
  await expect(page.getByText('1 membre', { exact: true })).toBeVisible();
  await member.close();
});
