import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const link = (scope, name) => scope.getByRole('link', { name, exact: true });

test('a person’s page shows the boards in common, one’s own leads to the profile', async ({ browser, page }) => {
  await registerByApi(page, 'Camille Martin');
  const common = await createBoardByApi(page, 'Feuille de route');
  await createBoardByApi(page, 'Notes privées');
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Nour Haddad');
    await grantByApi(page, common, email, 'editor');

    // Depuis la page « Personnes » du tableau.
    await page.goto(`/#personnes=${common}`);
    await link(page.getByRole('table', { name: 'Personnes ayant accès' }), 'Nour Haddad').click();
    await expect(page.getByRole('heading', { level: 2, name: 'Nour Haddad', exact: true })).toBeVisible();
    const boards = page.getByRole('region', { name: 'Tableaux récents en commun', exact: true });
    await expect(boards.getByRole('button', { name: /^Actions de/u })).toHaveCount(1);
    await expect(button(boards, 'Actions de « Feuille de route »')).toBeVisible();
    await expect(page.getByText(email)).toHaveCount(0);
    await expect(button(page, 'Modifier le profil')).toHaveCount(0);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map(({ html }) => html)])).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/personne-${width}.png`, fullPage: true });
    }
    await page.goBack();
    await expect(page.getByRole('table', { name: 'Personnes ayant accès' })).toBeVisible();

    // Depuis l’avatar d’une tuile, chez soi, puis le profil.
    await page.goto('/');
    await button(page, 'Dernière modification par Camille Martin').first().click();
    await link(page, 'Voir vos tableaux').click();
    await expect(page.getByRole('region', { name: 'Vos tableaux récents', exact: true }).getByRole('button', { name: /^Actions de/u })).toHaveCount(2);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/personne-soi.png` });
    await button(page, 'Modifier le profil').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profil', exact: true })).toBeVisible();

    // Depuis le volet Personnes du tableau, dans un nouvel onglet.
    await other.goto(`/?board=${common}`);
    await button(other, 'Personnes').click();
    await other.getByRole('button', { name: /^Camille Martin/u }).click();
    const opening = context.waitForEvent('page');
    await link(other, 'Voir ses tableaux').click();
    const opened = await opening;
    await expect(opened.getByRole('heading', { level: 2, name: 'Camille Martin', exact: true })).toBeVisible();
    await expect(opened.getByRole('region', { name: 'Tableaux récents en commun', exact: true }).getByRole('button', { name: /^Actions de/u })).toHaveCount(1);

    // Une personne sans tableau commun n’a pas de page.
    await other.goto('/#personne=personne-du-tout');
    await expect(other.getByText('Vous n’avez aucun tableau en commun avec cette personne.')).toBeVisible();
  } finally { await context.close(); }
});
