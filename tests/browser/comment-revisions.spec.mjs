import { expect, test } from '@playwright/test';
import { commentOption, makeBoard, register, share } from './support.mjs';

const account = page => page.getByRole('button', { name: /^Mon compte(?:$| \()/u });
/** « Activité » se trouve dans le menu du compte, dont le bouton porte le nombre de notifications non lues. */
const openActivity = async page => {
  await account(page).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name: /^Activité(?:$| \()/u }).click();
};

test('editing preserves a draft on conflict, and deleting hides only the original message', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Anaïs Devaux');
    const { user } = await (await reader.request.get('/api/auth/me')).json();
    await register(page, 'Nora Richard');
    const boardId = await makeBoard(page, 'Plan de revue');
    await share(page, email, 'commenter');
    const boardPath = `/api/boards/${boardId}`;
    const posted = await page.request.post(`${boardPath}/comments`, { data: { text: 'Première remarque', mentions: [user.id] } });
    expect(posted.status()).toBe(201);
    const { comment } = await posted.json();
    await reader.goto(`/?board=${boardId}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    for (const view of [page, reader]) await view.getByRole('button', { name: 'Commentaires' }).click();

    const thread = reader.locator('.comment-thread').filter({ hasText: 'Première remarque' });
    await thread.getByRole('button', { name: 'Répondre', exact: true }).click();
    await thread.getByRole('textbox', { name: 'Votre réponse', exact: true }).fill('Message de suivi');
    await thread.getByRole('button', { name: 'Envoyer', exact: true }).click();
    const root = page.locator('.comment-thread > .comment-message');
    await (await commentOption(root, 'Modifier')).click();
    const draft = root.getByRole('textbox', { name: 'Modifier le commentaire' });
    await draft.fill('Conclusion après relecture');

    const version = await page.request.patch(`${boardPath}/comments/${comment.id}`, { data: { text: 'Remarque modifiée dans une autre session', expectedVersion: comment.version } });
    expect(version.ok()).toBeTruthy();
    await expect(root.getByText('Remarque modifiée dans une autre session', { exact: true })).toBeVisible();
    await expect(draft).toHaveValue('Conclusion après relecture');
    const save = root.getByRole('button', { name: 'Enregistrer le commentaire' });
    await expect(save).toBeDisabled();
    await root.getByRole('button', { name: 'Reprendre après relecture' }).click();
    await save.click();
    await expect(reader.getByText('Conclusion après relecture', { exact: true })).toBeVisible();
    await expect(reader.getByText('Modifié', { exact: true })).toBeVisible();

    await openActivity(reader);
    const inbox = reader.getByRole('dialog', { name: 'Activité' });
    await expect(inbox.getByText('Conclusion après relecture', { exact: true })).toBeVisible();
    await inbox.getByRole('button', { name: 'Fermer', exact: true }).click();
    await (await commentOption(root, 'Supprimer')).click();
    await expect(root.getByRole('button', { name: 'Annuler', exact: true })).toBeFocused();
    await root.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(root.getByRole('button', { name: 'Options du commentaire', exact: true })).toBeFocused();
    await (await commentOption(root, 'Supprimer')).click();
    await root.getByRole('button', { name: 'Supprimer le commentaire' }).click();
    await expect(reader.getByText('Commentaire supprimé', { exact: true })).toBeVisible();
    await expect(reader.getByText('Message de suivi', { exact: true })).toBeVisible();
    await expect(reader.getByText('Conclusion après relecture', { exact: true })).toHaveCount(0);
    await openActivity(reader);
    await expect(inbox.getByText('Vous n’avez aucune notification.', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});
