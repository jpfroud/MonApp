import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { expectNoAdministration, manageOrganization, openAdminSection, openSpaceMenu } from './home-support.mjs';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const table = page => page.getByRole('table', { name: 'Membres de l’espace', exact: true });
const row = (page, name) => table(page).getByRole('row').filter({ hasText: name });

async function choose(page, name, command) {
  await button(page, `Actions pour ${name}`).click();
  await page.getByRole('menu', { name: `Actions pour ${name}`, exact: true }).getByRole('menuitem', { name: command, exact: true }).click();
}

async function look(page, name) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    // La mise en page suit le redimensionnement avec un léger retard, sensible sous WebKit chargé.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

test('an owner names an administrator, who runs the space, then hands the space over with consent', async ({ browser }) => {
  test.setTimeout(90_000);
  const database = await temporaryDatabase();
  let app;
  const contexts = [];
  try {
    createStore(database.path).close();
    await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
    app = await startServer(database.path);
    const visit = async name => {
      const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1440, height: 844 } });
      contexts.push(context);
      const page = await context.newPage();
      return { page, user: await registerByApi(page, name) };
    };
    const [owner, admin, member] = [await visit('Camille Martin'), await visit('Malo Lefèvre'), await visit('Lina Petit')];
    const { user: { id: ownerId } } = await (await owner.page.request.get('/api/auth/me')).json();
    const headers = { 'X-MonApp-Account': ownerId };
    const { organization } = await (await owner.page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    for (const { page } of [admin, member]) {
      const { token } = await (await owner.page.request.post(`/api/organizations/${organization.id}/invites`, { headers, data: {} })).json();
      expect((await page.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
    }
    await admin.page.goto('/');
    await expectNoAdministration(admin.page);

    await owner.page.goto('/');
    await manageOrganization(owner.page, { label: 'Studio Horizon' }, 'Membres');
    await choose(owner.page, 'Malo Lefèvre', 'Nommer administrateur');
    const naming = owner.page.getByRole('dialog', { name: 'Nommer Malo Lefèvre administrateur ?', exact: true });
    await expect(naming).toContainText('Elle n’ouvre pas pour autant les tableaux des autres');
    await look(owner.page, 'nommer');
    await button(naming, 'Nommer administrateur').click();
    await expect(row(owner.page, 'Malo Lefèvre')).toContainText('Administrateur');
    await expect(owner.page.getByRole('status').filter({ hasText: 'Malo Lefèvre administre maintenant l’espace.' })).toBeVisible();

    // L’administrateur retrouve la page, sans commande qui l’avantagerait ni geste gardé au propriétaire.
    await admin.page.reload();
    await manageOrganization(admin.page, { label: 'Studio Horizon' }, 'Membres');
    await expect(row(admin.page, 'Camille Martin')).toContainText('Propriétaire');
    await expect(button(admin.page, 'Modifier les accès de Malo Lefèvre')).toHaveCount(0);
    await expect(button(admin.page, 'Modifier les accès de Lina Petit')).toBeVisible();
    await expect(button(admin.page, 'Actions pour Camille Martin')).toHaveCount(0);
    await button(admin.page, 'Actions pour Lina Petit').click();
    const menu = admin.page.getByRole('menu', { name: 'Actions pour Lina Petit', exact: true });
    await expect(menu.getByRole('menuitem', { name: 'Nommer administrateur', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Proposer de céder l’espace', exact: true })).toHaveCount(0);
    await admin.page.keyboard.press('Escape');
    await openAdminSection(admin.page, 'Partage et visiteurs');
    await expect(admin.page.getByText('Seul le propriétaire de l’espace modifie les réglages suivants.', { exact: true })).toBeVisible();
    await look(admin.page, 'partage-administrateur');

    await choose(owner.page, 'Lina Petit', 'Proposer de céder l’espace');
    await button(owner.page.getByRole('dialog', { name: 'Proposer l’espace à Lina Petit ?', exact: true }), 'Envoyer la proposition').click();
    await expect(owner.page.getByRole('group', { name: 'Proposition pour Studio Horizon', exact: true })).toContainText('Lina Petit, qui n’a pas encore répondu');
    await look(owner.page, 'proposition');
    await member.page.goto('/');
    await (await openSpaceMenu(member.page)).getByRole('menuitem', { name: 'Voir mes espaces', exact: true }).click();
    const offer = member.page.getByRole('group', { name: 'Proposition pour Studio Horizon', exact: true });
    await expect(offer).toContainText('Camille Martin vous propose de devenir propriétaire');
    await look(member.page, 'accepter');
    await button(offer, 'Accepter').click();
    await expect(offer).toHaveCount(0);
    const spaces = member.page.getByRole('list', { name: 'Mes espaces', exact: true }).getByRole('listitem');
    await expect(spaces).toContainText('Propriétaire · 3 membres');

    // Le droit retiré ferme la page ouverte de l’administrateur dès son retour dessus ; le serveur, lui, refuse aussitôt.
    await button(spaces, 'Gérer Studio Horizon').click();
    await openAdminSection(member.page, 'Membres');
    await choose(member.page, 'Malo Lefèvre', 'Retirer l’administration');
    await button(member.page.getByRole('dialog', { name: 'Retirer l’administration à Malo Lefèvre ?', exact: true }), 'Retirer l’administration').click();
    await expect(row(member.page, 'Malo Lefèvre')).toContainText('Membre');
    await admin.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(admin.page.getByText('L’administration de cet espace est réservée à son propriétaire et à ses administrateurs.', { exact: true })).toBeVisible();
    await expectNoAdministration(admin.page);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await app?.close();
    await database.close();
  }
});
