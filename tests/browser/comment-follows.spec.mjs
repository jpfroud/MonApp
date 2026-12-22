import { expect, test } from '@playwright/test';
import { makeBoard, register, share } from './support.mjs';

const account = page => page.getByRole('button', { name: /^Mon compte(?:$| \()/u });
/** « Activité » se trouve dans le menu du compte, dont le bouton porte le nombre de notifications non lues. */
const openActivity = async page => {
  await account(page).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name: /^Activité(?:$| \()/u }).click();
};

test('a reader follows a discussion, opens its reply from activity and stops following across tabs', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const email = await register(reader, 'Alex Nguyen');
    await register(page, 'Léa Bernard');
    const boardId = await makeBoard(page, 'Réunion de coordination');
    await share(page, email, 'viewer');
    await page.getByRole('button', { name: 'Commentaires' }).click();
    const publish = page.getByRole('button', { name: 'Publier', exact: true });
    await page.getByRole('textbox', { name: 'Commentaire' }).fill('Choix des prochains essais.');
    await publish.click();
    const discussion = page.locator('.comment-thread').filter({ hasText: 'Choix des prochains essais.' });
    await expect(discussion).toBeVisible();

    await reader.goto(`/?board=${boardId}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.getByRole('button', { name: 'Commentaires' }).click();
    await reader.getByRole('button', { name: 'Suivre le fil', exact: true }).click();
    const unfollow = reader.getByRole('button', { name: 'Ne plus suivre le fil', exact: true });
    await expect(unfollow).toHaveAttribute('aria-pressed', 'true');

    async function reply(message) {
      await discussion.getByRole('button', { name: 'Répondre', exact: true }).click();
      await page.getByRole('textbox', { name: 'Commentaire', exact: true }).fill(message);
      await publish.click();
      await expect(discussion.getByText(message)).toBeVisible();
    }

    await reply('Commençons par le scénario du vendredi.');
    await expect(account(reader)).toHaveAccessibleName('Mon compte (1 notification non lue)');
    await reader.reload();
    await openActivity(reader);
    const inbox = reader.getByRole('dialog', { name: 'Activité' });
    await inbox.getByRole('button', { name: /Léa Bernard a répondu à un fil que vous suivez/ }).click();
    const linked = reader.locator('.comment-linked');
    await expect(linked).toContainText('Commençons par le scénario du vendredi.');
    await expect(linked).toBeFocused();
    await expect(unfollow).toHaveAttribute('aria-pressed', 'true');
    await expect(account(reader)).toHaveAccessibleName('Mon compte');

    const secondTab = await readerContext.newPage();
    await secondTab.goto(`/?board=${boardId}`);
    await expect(secondTab.locator('#connection-status')).toContainText('En direct');
    await secondTab.getByRole('button', { name: 'Commentaires' }).click();
    await secondTab.getByRole('button', { name: 'Ne plus suivre le fil', exact: true }).click();
    await expect(reader.getByRole('button', { name: 'Suivre le fil', exact: true })).toHaveAttribute('aria-pressed', 'false');

    await reply('Le scénario du lundi est aussi disponible.');
    await expect(reader.getByText('Le scénario du lundi est aussi disponible.', { exact: true })).toBeVisible();
    const response = await reader.request.get('/api/notifications');
    expect(response.ok()).toBeTruthy();
    const { notifications } = await response.json();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ kind: 'thread-reply', read: true });
  } finally { await readerContext.close(); }
});
