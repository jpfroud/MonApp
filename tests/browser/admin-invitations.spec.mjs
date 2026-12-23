import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

for (const width of [1440, 390]) {
  test(`a pending invitation is listed without its link, then revoked, at ${width} px`, async ({ page, browser, baseURL }) => {
    await page.setViewportSize({ width, height: 844 });
    const guest = await (await browser.newContext({ baseURL })).newPage();
    try {
      await Promise.all([registerByApi(page, 'Camille Martin'), registerByApi(guest, 'Lina Moreau')]);
      const { organization } = await (await page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
      const { token } = await (await page.request.post(`/api/organizations/${organization.id}/invites`, { data: {} })).json();
      await page.goto(`/#administration=${organization.id}&rubrique=membres`);

      const tabs = page.getByRole('tablist', { name: 'Membres et invitations', exact: true });
      await tabs.getByRole('tab', { name: 'Membres', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(tabs.getByRole('tab', { name: 'Invitations', exact: true })).toBeFocused();
      const list = page.getByRole('list', { name: 'Invitations en attente', exact: true });
      await expect(list.getByRole('listitem')).toHaveCount(1);
      await expect(list).toContainText('Créée par Camille Martin');
      await expect(page.locator('body')).not.toContainText(token.slice(0, 8));
      const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/invites-${width}.png` });

      // Une invitation créée ici rejoint la liste à la fermeture de la boîte.
      await button(page, 'Inviter').click();
      const creation = page.getByRole('dialog', { name: 'Inviter dans Studio Horizon', exact: true });
      await button(creation, 'Créer un lien d’invitation').click();
      await expect(creation.getByLabel('Lien d’invitation à usage unique')).toHaveValue(/#organization-invite=/u);
      await page.keyboard.press('Escape');
      await expect(list.getByRole('listitem')).toHaveCount(2);

      const revoke = list.getByRole('button', { name: /^Révoquer l’invitation /u }).first();
      const dialog = page.getByRole('dialog', { name: 'Révoquer cette invitation ?', exact: true });
      await revoke.click();
      await expect(button(dialog, 'Annuler')).toBeFocused();
      await button(dialog, 'Annuler').click();
      await expect(revoke).toBeFocused();
      await revoke.click();
      await button(dialog, 'Révoquer').click();
      await expect(list.getByRole('listitem')).toHaveCount(1);
      await expect(page.getByRole('status').filter({ hasText: 'Invitation révoquée.' })).toBeFocused();
      expect((await guest.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(404);

      // Utilisée pendant que la boîte est ouverte : la page le dit et relit la liste.
      await button(page, 'Inviter').click();
      await button(creation, 'Créer un lien d’invitation').click();
      const link = await creation.getByLabel('Lien d’invitation à usage unique').inputValue();
      await page.keyboard.press('Escape');
      await expect(list.getByRole('listitem')).toHaveCount(2);
      await list.getByRole('button', { name: /^Révoquer l’invitation /u }).last().click();
      expect((await guest.request.post('/api/organization-invites/redeem', { data: { token: link.split('=').at(-1) } })).status()).toBe(200);
      await button(dialog, 'Révoquer').click();
      await expect(dialog.getByRole('alert')).toHaveText('Cette invitation a expiré ou a déjà été utilisée.');
      await button(dialog, 'Annuler').click();
      await expect(list.getByRole('listitem')).toHaveCount(1);
    } finally { await guest.context().close(); }
  });
}
