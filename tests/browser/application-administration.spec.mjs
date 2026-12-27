import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { installAdministration } from '../support/contracts.mjs';
import { manageAdministrators } from '../../server/manage-accounts.mjs';
import { createStore } from '../../server/store.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { chooseAccountCommand, manageOrganization, openSpaceMenu } from './home-support.mjs';
import { registerByApi } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
const entry = 'Administration générale';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const navigation = page => page.getByRole('navigation', { name: 'Navigation de l’administration générale', exact: true });
const open = async (page, name) => {
  await navigation(page).getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
};

test.use({ serviceWorkers: 'block' });

async function look(page, name) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
  }
}

/** Une installation avec le contrat, et trois personnes connectées. */
async function installation(browser, serve, execute) {
  const database = await temporaryDatabase();
  const contexts = [];
  let app;
  try {
    createStore(database.path).close();
    installAdministration(database.path, { application: true });
    app = await serve(database.path);
    const visit = async name => {
      const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 844 }, ignoreHTTPSErrors: app.url.startsWith('https') });
      contexts.push(context);
      const page = await context.newPage();
      await registerByApi(page, name);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { page, user };
    };
    const people = [await visit('Camille Martin'), await visit('Malo Lefèvre'), await visit('Lina Petit')];
    await execute({ people, database, context: async () => { const context = await browser.newContext({ baseURL: app.url, ignoreHTTPSErrors: true }); contexts.push(context); return context; } });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await app?.close();
    await database.close();
  }
}

test('only a designated person finds the general administration, and it suspends, hands over and records', async ({ browser }) => {
  test.setTimeout(90_000);
  await installation(browser, startServer, async ({ people: [admin, owner, member], database }) => {
    const headers = { 'X-Canevif-Account': owner.user.id };
    const { organization } = await (await owner.page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    const { token } = await (await owner.page.request.post(`/api/organizations/${organization.id}/invites`, { headers, data: {} })).json();
    expect((await member.page.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);

    // Personne n’est désigné : aucune entrée, et l’adresse ramène à l’accueil.
    await admin.page.goto('/#administration-generale=comptes');
    await expect(admin.page.getByText('L’administration générale est réservée aux personnes désignées sur le serveur.')).toBeVisible();
    await expect((await openSpaceMenu(admin.page)).getByRole('menuitem', { name: entry, exact: true })).toHaveCount(0);
    const home = admin.page.getByRole('navigation', { name: 'Navigation de l’accueil', exact: true });
    await admin.page.keyboard.press('Escape');
    await expect(button(home, entry)).toHaveCount(0);
    manageAdministrators(database.path, { email: admin.user.email });

    await admin.page.goto('/');
    // Une entrée toujours visible, distincte de l’administration d’un espace.
    await button(home, entry).click();
    await expect(admin.page.getByText('Toute l’installation · ')).toBeVisible();
    await admin.page.goto('/');
    await expect((await openSpaceMenu(admin.page)).getByRole('menuitem', { name: entry, exact: true })).toBeVisible();
    await admin.page.keyboard.press('Escape');
    await button(admin.page, 'Mon compte').click();
    await admin.page.getByRole('menuitem', { name: entry, exact: true }).focus();
    await admin.page.keyboard.press('Enter');
    await expect(admin.page.getByRole('heading', { name: 'Visiteurs', exact: true, level: 1 })).toBeVisible();
    await expect(admin.page.getByText('Ce rôle ne donne accès à aucun tableau')).toBeVisible();
    await expect(admin.page.getByText('CANEVIF_VISITOR_LINKS=1')).toBeVisible();
    await look(admin.page, 'visiteurs');

    await open(admin.page, 'Espaces');
    const space = admin.page.getByRole('list', { name: 'Espaces', exact: true }).getByRole('listitem').filter({ hasText: 'Studio Horizon' });
    await expect(space).toContainText('2 membres · 0 tableau · Visiteurs : fermés');
    await look(admin.page, 'espaces');
    await button(space, 'Confier Studio Horizon').click();
    await expect(admin.page.getByText('Son compte est actif : cette personne cède elle-même son espace')).toBeVisible();
    await button(admin.page, 'Fermer').click();
    await button(admin.page, 'Créer un espace').click();
    await admin.page.getByLabel('Nom de l’espace', { exact: true }).fill('Atelier Est');
    await admin.page.getByLabel('Adresse du propriétaire', { exact: true }).fill(member.user.email);
    await button(admin.page, 'Créer l’espace').click();
    await expect(admin.page.getByText('« Atelier Est » est créé.')).toBeVisible();

    await open(admin.page, 'Comptes');
    await admin.page.getByRole('searchbox', { name: 'Chercher un nom ou une adresse', exact: true }).fill('Malo');
    const accounts = admin.page.getByRole('list', { name: 'Comptes', exact: true }).getByRole('listitem');
    await expect(accounts).toHaveCount(1);
    await look(admin.page, 'comptes');
    await button(accounts, 'Voir Malo Lefèvre').click();
    await button(admin.page, 'Suspendre…').click();
    await expect(admin.page.getByRole('group', { name: 'Confirmer la suspension', exact: true })).toContainText('à confier à quelqu’un d’autre dans sept jours au plus tôt');
    await look(admin.page, 'suspendre');
    await button(admin.page, 'Suspendre le compte').click();
    await expect(accounts).toContainText('Suspendu');
    expect((await owner.page.request.get('/api/boards')).status()).toBe(401);
    await button(accounts, 'Voir Malo Lefèvre').click();
    await button(admin.page, 'Réactiver').click();
    await expect(accounts).toContainText('Actif');

    await open(admin.page, 'Connexion et annuaire');
    await expect(admin.page.getByText('Aucun compte n’est géré par un annuaire.')).toBeVisible();
    await open(admin.page, 'Journal');
    const gestures = admin.page.getByRole('list', { name: 'Gestes', exact: true }).getByRole('listitem');
    await expect(gestures).toHaveCount(4);
    await expect(gestures.first()).toContainText('Compte réactivé');
    await expect(gestures.last()).toContainText('Exploitation, sur le serveur');
    await look(admin.page, 'journal');
    // Le rôle retiré, la page ne répond plus.
    manageAdministrators(database.path, { email: admin.user.email, remove: true });
    await admin.page.reload();
    await expect(admin.page.getByText('L’administration générale est réservée aux personnes désignées sur le serveur.')).toBeVisible();
  });
});

test('a panel opened from the end of a long list comes to the screen, and a page is read from its start', async ({ browser }) => {
  await installation(browser, startServer, async ({ people: [admin], database }) => {
    manageAdministrators(database.path, { email: admin.user.email });
    const db = new DatabaseSync(database.path);
    try {
      const user = db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)');
      for (let index = 10; index < 80; index += 1) user.run(`compte-${index}`, `Personne ${index}`, `compte-${index}@example.test`, 'x');
    } finally { db.close(); }
    const { page } = admin;
    await page.goto('/#administration-generale=comptes');
    const accounts = page.getByRole('list', { name: 'Comptes', exact: true }).getByRole('listitem');
    await expect(accounts).toHaveCount(50);
    const line = button(accounts, 'Voir Personne 50');
    await line.click();
    const title = page.getByRole('heading', { name: 'Personne 50', exact: true });
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    await button(page, 'Fermer').click();
    await expect(line).toBeFocused();
    await expect(line).toBeInViewport();
    await button(page, 'Suivants').click();
    await expect(accounts).toHaveCount(23);
    await expect(accounts.first()).toBeInViewport();
  });
});

test('from closed everywhere to a visitor on an unclassified board, then closed again', async ({ browser }) => {
  test.skip(!certificates, 'Requires short-lived loopback HTTPS fixture certificates.');
  test.setTimeout(90_000);
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const serve = async path => {
    let app;
    const website = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
    website.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    await new Promise(resolve => website.listen(0, '127.0.0.1', resolve));
    const url = `https://127.0.0.1:${website.address().port}`;
    app = makeVisitorApp(url, path);
    return { url, close: async () => { website.closeAllConnections(); await new Promise(resolve => website.close(resolve)); await app.close(); } };
  };
  await installation(browser, serve, async ({ people: [admin, owner], database, context }) => {
    manageAdministrators(database.path, { email: admin.user.email });
    const headers = { 'X-Canevif-Account': owner.user.id };
    const { organization } = await (await owner.page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    const { space } = await (await owner.page.request.post(`/api/organizations/${organization.id}/spaces`, { headers, data: { name: 'Projets' } })).json();
    const { board } = await (await owner.page.request.post('/api/boards', { data: { name: 'Plan', spaceId: space.id } })).json();
    await admin.page.goto('/');
    await chooseAccountCommand(admin.page, entry);
    const mode = admin.page.getByRole('combobox', { name: 'Liens visiteurs', exact: true });
    const condition = title => admin.page.getByRole('listitem').filter({ hasText: title });
    await expect(condition('1. L’installation')).toHaveAttribute('data-met', 'true');
    await expect(condition('3. L’espace')).toHaveAttribute('data-met', 'false');

    // Le propriétaire ouvre son espace, qui n’emploie aucune classification.
    await owner.page.goto('/');
    await manageOrganization(owner.page, { label: 'Studio Horizon' }, 'Partage et visiteurs');
    const policy = owner.page.getByRole('region', { name: 'Liens visiteurs de l’organisation', exact: true });
    await policy.getByLabel('Accès par lien visiteur').selectOption('contribute');
    await policy.getByRole('checkbox', { name: 'Tableaux sans classification', exact: true }).check();
    if (process.env.SHOTS) await owner.page.screenshot({ path: `${process.env.SHOTS}/espace.png`, fullPage: true });
    await policy.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect.poll(async () => (await (await owner.page.request.get(`/api/organizations/${organization.id}/visitor-link-policy`, { headers })).json()).policy?.unclassified).toBe(true);
    await admin.page.reload();
    await expect(condition('3. L’espace')).toHaveAttribute('data-met', 'true');

    const create = () => owner.page.request.post(`/api/boards/${board.id}/visitor-link`, { headers: { ...headers, Origin: new URL(owner.page.url()).origin }, data: { durationHours: 24, role: 'read' } });
    const created = await create();
    expect(created.status(), await created.text()).toBe(201);
    const { token } = await created.json();
    const guest = await (await context()).newPage();
    await guest.goto(`/visiteur#visiteur=${token}`);
    await button(guest, 'Entrer en visiteur').click();
    await expect(guest.getByRole('heading', { name: 'Plan', exact: true })).toBeVisible();

    // La règle commune se resserre : la visite se ferme, et le lien ne revient pas.
    await mode.selectOption('closed');
    await button(admin.page, 'Enregistrer').click();
    await button(admin.page, 'Enregistrer et retirer ces liens').click();
    await expect(admin.page.getByText('Réglage enregistré. 1 lien visiteur retiré.')).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    expect((await create()).status()).toBe(404);
    await mode.selectOption('contribute');
    await button(admin.page, 'Enregistrer').click();
    await expect(admin.page.getByText('Réglage enregistré.', { exact: true })).toBeVisible();
    const late = await (await context()).newPage();
    await late.goto(`/visiteur#visiteur=${token}`);
    await button(late, 'Entrer en visiteur').click();
    await expect(late.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
  });
});
