import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, registerByApi, selectFromSearch, sharingView } from './support.mjs';

async function createBoard(page, name, objects) {
  const created = await page.request.post(objects ? '/api/boards/import' : '/api/boards', { data: { name, ...(objects && { objects }) } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return board.id;
}

test('an addressed comment reaches a reader on another board and opens the discussion', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL });
  try {
    const reader = await guest.newPage();
    const email = await register(reader, 'Émilie Leroy');
    const earlierBoard = await createBoard(reader, 'Brouillon personnel');
    await register(page, 'Camille Loiseau');
    const note = { id: randomUUID(), type: 'sticky', text: 'Décision à relire', x: 12000, y: 8600, w: 200, h: 150 };
    const board = await createBoard(page, 'Préparation atelier', [note]);

    await page.locator('#share-board').click();
    const share = page.getByRole('dialog');
    await share.getByLabel('Adresse e-mail').fill(email);
    await share.getByRole('combobox', { name: 'Rôle', exact: true }).selectOption('viewer');
    await share.getByRole('button', { name: 'Inviter', exact: true }).click();
    await sharingView(share, 'people');
    await expect(share.getByText(email)).toBeVisible();
    await share.getByRole('button', { name: 'Fermer', exact: true }).click();
    await selectFromSearch(page, 'Décision à relire Post-it');
    await page.getByRole('button', { name: 'Commentaires', exact: true }).click();

    const editor = page.getByRole('textbox', { name: 'Commentaire', exact: true });
    await editor.fill('Relire avec @emi');
    const suggestions = page.getByRole('listbox', { name: 'Suggestions de mention' });
    await expect(suggestions.getByRole('option', { name: 'Émilie Leroy' })).toHaveAttribute('aria-selected', 'true');
    await editor.press('Enter');
    await expect(editor).toHaveValue('Relire avec @Émilie Leroy ');
    // Moving the caret before a completed mention preserves its binding after an edit.
    await editor.press('Home');
    await editor.press('a');
    await expect(editor).toHaveValue('aRelire avec @Émilie Leroy ');
    await editor.press('Backspace');
    await page.getByRole('button', { name: 'Envoyer', exact: true }).click();

    expect(new URL(reader.url()).searchParams.get('board')).toBe(earlierBoard);
    const account = reader.getByRole('button', { name: /^Mon compte/ });
    const openActivity = async unread => {
      await account.click();
      await reader.getByRole('menu', { name: 'Mon compte', exact: true })
        .getByRole('menuitem', { name: `Activité${unread}`, exact: true }).click();
    };
    await expect(account).toHaveAccessibleName('Mon compte (1 notification non lue)');
    await openActivity(' (1 notification non lue)');
    const inbox = reader.getByRole('dialog', { name: 'Activité' });
    await inbox.getByRole('button', { name: 'Non lues', exact: true }).click();
    await inbox.getByRole('button', { name: /Camille Loiseau vous a mentionné/ }).click();
    await expect(reader.getByRole('heading', { name: 'Préparation atelier' })).toBeVisible();
    const linked = reader.locator('.comment-linked');
    await expect(linked).toContainText('Relire avec @Émilie Leroy');
    await expect(linked).toBeFocused();
    expect(new URL(reader.url()).hash).toMatch(/^#comment=[a-f0-9-]+$/);
    await expect(account).toHaveAccessibleName('Mon compte');

    await openActivity('');
    await inbox.getByRole('button', { name: /Marquer comme non lue/ }).click();
    await expect(account).toHaveAccessibleName('Mon compte (1 notification non lue)');
    await reader.reload();
    await expect(linked).toContainText('Relire avec @Émilie Leroy');
    await expect(account).toHaveAccessibleName('Mon compte (1 notification non lue)');

    await editor.fill('@tabl');
    await expect(suggestions.getByRole('option', { name: /@tableau/ })).toBeVisible();
    await editor.press('Enter');
    await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
    await expect(account).toHaveAccessibleName('Mon compte (2 notifications non lues)');
    await openActivity(' (2 notifications non lues)');
    await expect(inbox.getByRole('button', { name: /Camille Loiseau a mentionné le tableau/ })).toBeVisible();
  } finally { await guest.close(); }
});

test('a comment opened from the inbox comes to the screen with its commands', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    await registerByApi(page, 'Ana Comptoir');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const { board } = await (await page.request.post('/api/boards', { data: { name: 'Fil fourni' } })).json();
    const writer = await context.newPage();
    await registerByApi(writer, 'Bilal Fournier');
    const { token } = await (await page.request.post(`/api/boards/${board.id}/invite`, { data: { role: 'editor' } })).json();
    expect((await writer.request.post('/api/invites/redeem', { data: { token } })).ok()).toBe(true);
    for (let index = 0; index < 16; index += 1) {
      const sent = await writer.request.post(`/api/boards/${board.id}/comments`, { data: { text: `Remarque ${index}`, ...(index === 12 && { mentions: [user.id] }) } });
      expect(sent.status()).toBe(201);
    }
    await page.goto('/');
    await page.getByRole('button', { name: /^Activité/u }).click();
    await page.getByRole('dialog', { name: 'Activité', exact: true }).getByRole('button', { name: /vous a mentionné/u }).click();
    const comments = page.getByRole('complementary', { name: 'Commentaires', exact: true });
    const card = comments.getByRole('article').filter({ hasText: 'Remarque 12' });
    await expect(card.getByRole('button', { name: /^Répondre/u })).toBeInViewport({ ratio: 1 });
  } finally { await context.close(); }
});
