import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { createStore } from '../../server/store.mjs';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { manageOrganization } from './home-support.mjs';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function look(page, name) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    // Un bouton qui vient de s’activer change de couleur en 120 ms : axe lirait une teinte de passage.
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity).map(({ finished }) => finished)));
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
  }
}

test('an owner invites a guest, who enters as one, then becomes a member', async ({ browser }) => {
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
    const [owner, lina] = [await visit('Camille Martin'), await visit('Lina Petit')];
    const { organization } = await (await owner.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    await owner.goto('/');
    await manageOrganization(owner, { label: 'Studio Horizon' }, 'Membres');
    await button(owner, 'Inviter').click();
    const inviting = owner.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
    await expect(inviting.getByRole('radio', { name: /^Membre/ })).toBeChecked();
    await inviting.getByRole('radio', { name: /^Invité/ }).check();
    await button(inviting, 'Créer un lien d’invitation').click();
    const link = await inviting.getByRole('textbox', { name: 'Lien d’invitation à usage unique', exact: true }).inputValue();
    await look(owner, 'inviter');
    // Changer de choix retire le lien déjà créé : il ne correspondrait plus à ce qui est affiché.
    await inviting.getByRole('radio', { name: /^Membre/ }).check();
    await expect(inviting.getByRole('textbox')).toHaveCount(0);
    await owner.keyboard.press('Escape');
    await owner.getByRole('tab', { name: 'Invitations', exact: true }).click();
    await expect(owner.getByRole('list', { name: 'Invitations en attente', exact: true })).toContainText('Invitation d’invité');

    const token = new URLSearchParams(new URL(link).hash.slice(1)).get('organization-invite');
    const entered = await lina.request.post('/api/organization-invites/redeem', { data: { token } });
    expect((await entered.json()).organization).toEqual({ id: organization.id, name: 'Studio Horizon', role: 'guest' });

    await owner.reload();
    await manageOrganization(owner, { label: 'Studio Horizon' }, 'Membres');
    await owner.getByRole('combobox', { name: 'Rôle', exact: true }).selectOption('Invité');
    const row = owner.getByRole('table', { name: 'Membres de l’espace', exact: true }).getByRole('row').filter({ hasText: 'Lina Petit' });
    await expect(row).toContainText('Invité');
    await look(owner, 'invites');
    await button(row, 'Actions pour Lina Petit').click();
    await expect(owner.getByRole('menuitem', { name: 'Nommer administrateur', exact: true })).toHaveCount(0);
    await expect(owner.getByRole('menuitem', { name: 'Proposer de céder l’espace', exact: true })).toHaveCount(0);
    await owner.getByRole('menuitem', { name: 'Convertir en membre', exact: true }).click();
    await button(owner.getByRole('dialog', { name: /^Convertir Lina Petit en membre/ }), 'Convertir en membre').click();
    await expect(owner.getByText('Lina Petit est maintenant membre.')).toBeVisible();

    await owner.getByRole('combobox', { name: 'Rôle', exact: true }).selectOption('Tous les rôles');
    await button(row, 'Actions pour Lina Petit').click();
    await owner.getByRole('menuitem', { name: 'Convertir en invité', exact: true }).click();
    const converting = owner.getByRole('dialog', { name: /^Convertir Lina Petit en invité/ });
    await look(owner, 'convertir');
    await button(converting, 'Convertir en invité').click();
    await expect(row).toContainText('Invité');
  } finally {
    for (const context of contexts) await context.close();
    await app?.close();
    await database.close();
  }
});
