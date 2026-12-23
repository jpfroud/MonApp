import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { manageOrganization, openSpaceMenu } from './home-support.mjs';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const list = (page, name) => page.getByRole('list', { name, exact: true });
const row = (page, name) => page.getByRole('table', { name: 'Membres de l’espace', exact: true }).getByRole('row').filter({ hasText: name });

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

test('an owner deactivates members, one asks to come back, and gets the space again', async ({ browser }) => {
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
      await registerByApi(page, name);
      return page;
    };
    const [owner, lina, malo] = [await visit('Camille Martin'), await visit('Lina Petit'), await visit('Malo Lefèvre')];
    const headers = { 'X-MonApp-Account': (await (await owner.request.get('/api/auth/me')).json()).user.id };
    const { organization } = await (await owner.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    for (const page of [lina, malo]) {
      const { token } = await (await owner.request.post(`/api/organizations/${organization.id}/invites`, { headers, data: {} })).json();
      expect((await page.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
    }
    await lina.goto('/');
    await owner.goto('/');
    await manageOrganization(owner, { label: 'Studio Horizon' }, 'Membres');
    await expect(owner.getByRole('checkbox', { name: 'Cocher Camille Martin', exact: true })).toHaveCount(0);
    for (const name of ['Lina Petit', 'Malo Lefèvre']) await owner.getByRole('checkbox', { name: `Cocher ${name}`, exact: true }).check();
    // Une ligne cochée que le filtre cache ne part pas avec les autres.
    const search = owner.getByRole('searchbox', { name: 'Rechercher un membre', exact: true });
    await search.fill('Lina');
    await expect(owner.getByRole('group', { name: 'Membres cochés', exact: true })).toContainText('1 membre coché');
    await search.fill('');
    await look(owner, 'coches');
    await button(owner.getByRole('group', { name: 'Membres cochés', exact: true }), 'Désactiver').click();
    const leaving = owner.getByRole('dialog', { name: 'Désactiver 2 personnes ?', exact: true });
    await expect(leaving.getByRole('list', { name: 'Personnes choisies', exact: true }).getByRole('listitem')).toHaveCount(2);
    await expect(leaving).toContainText('Ne reviendront pas : le rôle d’administrateur');
    await look(owner, 'desactiver');
    await button(leaving, 'Désactiver').click();
    await expect(row(owner, 'Lina Petit')).toHaveCount(0);
    await expect(owner.getByRole('status').filter({ hasText: 'L’accès de 2 personnes est désactivé.' })).toBeFocused();

    await lina.reload();
    const menu = await openSpaceMenu(lina);
    await expect(menu.getByRole('menuitemradio', { name: 'Studio Horizon', exact: true })).toHaveCount(0);
    await menu.getByRole('menuitem', { name: 'Studio Horizon (désactivé)', exact: true }).click();
    const space = list(lina, 'Espaces désactivés').getByRole('listitem');
    await button(space, 'Demander la réactivation dans Studio Horizon').click();
    await expect(space).toContainText('Demande envoyée, en attente de réponse.');
    await expect(space.getByRole('button')).toHaveCount(0);
    await look(lina, 'mes-espaces');
    await malo.goto('/');
    await (await openSpaceMenu(malo)).getByRole('menuitem', { name: 'Voir mes espaces', exact: true }).click();
    await button(malo, 'Demander la réactivation dans Studio Horizon').click();
    await expect(list(malo, 'Espaces désactivés')).toContainText('en attente');

    const tabs = owner.getByRole('tablist', { name: 'Membres, invitations et personnes désactivées', exact: true });
    await tabs.getByRole('tab', { name: 'Membres', exact: true }).press('ArrowLeft');
    await expect(tabs.getByRole('tab', { name: 'Désactivés', exact: true })).toBeFocused();
    await expect(owner.getByRole('status').filter({ hasText: '2 personnes désactivées, 2 demandes de réactivation' })).toBeVisible();
    await look(owner, 'desactives');
    await button(owner, 'Refuser la demande de Malo Lefèvre').click();
    await expect(owner.getByRole('status').filter({ hasText: 'Demande de Malo Lefèvre refusée.' })).toBeFocused();
    await button(owner, 'Réactiver Lina Petit').click();
    const back = owner.getByRole('dialog', { name: 'Réactiver Lina Petit ?', exact: true });
    await expect(back).toContainText('Cette personne redevient simple membre');
    await look(owner, 'reactiver');
    // Une adresse longue ne pousse pas la commande hors de la boîte, étroite comprise.
    await owner.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => back.evaluate(box => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
    await button(back, 'Réactiver').click();
    await expect(owner.getByRole('status').filter({ hasText: 'Lina Petit a retrouvé l’accès à l’espace.' })).toBeFocused();
    await expect(list(owner, 'Personnes désactivées').getByRole('listitem')).toHaveCount(1);
    await tabs.getByRole('tab', { name: 'Membres', exact: true }).click();
    await expect(row(owner, 'Lina Petit')).toContainText('Membre');

    await malo.reload();
    await (await openSpaceMenu(malo)).getByRole('menuitem', { name: 'Voir mes espaces', exact: true }).click();
    await expect(list(malo, 'Espaces désactivés')).toContainText('Votre demande a été refusée');
    await expect(list(malo, 'Espaces désactivés').getByRole('button')).toHaveCount(0);
    await lina.reload();
    await (await openSpaceMenu(lina)).getByRole('menuitemradio', { name: 'Studio Horizon', exact: true }).click();
    await expect(button(lina, 'Espace de travail : Studio Horizon')).toBeVisible();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await app?.close();
    await database.close();
  }
});
