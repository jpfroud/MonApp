import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const invitation = page => page.getByRole('heading', { name: /^(Un tableau à remplir|Le tableau est vide)$/u });
const mine = page => page.getByRole('group', { name: /^Mon post-it privé/u });

test('an empty board stops inviting to fill it as soon as a private note or an outline is shown', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } })));
  try {
    const [author, colleague, reader] = await Promise.all(contexts.map(context => context.newPage()));
    await registerByApi(author, 'Camille Atelier');
    const guests = await Promise.all([[colleague, 'Noa Contribution'], [reader, 'Sacha Lecture']].map(([page, name]) => registerByApi(page, name)));
    const board = await createBoardByApi(author, 'Tableau encore vide');
    await grantByApi(author, board, guests[0], 'editor');
    await grantByApi(author, board, guests[1], 'viewer');
    for (const page of [author, colleague, reader]) {
      await page.goto(`/?board=${board}`);
      await expect(page.locator('#connection-status')).toContainText('En direct');
    }

    await openFacilitation(author, 'Mode privé');
    await button(author, 'Lancer le mode privé').click();
    for (const page of [author, colleague, reader]) {
      await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
      // Personne n’a encore écrit : l’invitation reste utile.
      await expect(invitation(page)).toBeVisible();
    }

    await author.keyboard.press('n');
    await author.mouse.click(720, 430);
    await author.keyboard.type('Une première idée');
    // L’auteur n’attend ni l’enregistrement ni la fin de sa saisie.
    await expect(invitation(author)).toHaveCount(0);
    await author.keyboard.press('Escape');
    for (const page of [colleague, reader]) {
      await expect(page.getByTestId('private-outline')).toHaveCount(1);
      await expect(invitation(page)).toHaveCount(0);
    }

    await expect(mine(author)).toBeFocused();
    await author.keyboard.press('Delete');
    await expect(mine(author)).toHaveCount(0);
    for (const page of [author, colleague, reader]) await expect(invitation(page)).toBeVisible();

    await author.keyboard.press('Control+z');
    await expect(mine(author)).toHaveCount(1);
    await expect(colleague.getByTestId('private-outline')).toHaveCount(1);
    await button(author, 'Tout révéler').click();
    await button(author.getByRole('dialog', { name: 'Révéler tous les post-it ?' }), 'Révéler').click();
    for (const page of [author, colleague, reader]) {
      await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
      await expect(invitation(page)).toHaveCount(0);
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
