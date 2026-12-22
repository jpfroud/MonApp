import { expect, test } from '@playwright/test';
import { makeBoard, register, share } from './support.mjs';

test('a deliberate transfer gives owner controls to the recipient and keeps the previous editor online', async ({ page, browser, baseURL }) => {
  const peer = await browser.newContext({ baseURL });
  try {
    const recipient = await peer.newPage();
    const email = await register(recipient, 'Elio Bertin');
    await register(page, 'Sofia Roy');
    const boardId = await makeBoard(page, 'Propriété partagée');
    await share(page, email, 'viewer');
    await recipient.goto(page.url());
    await expect(recipient.locator('#connection-status')).toContainText('En direct');

    const rename = 'Renommer le tableau';
    const note = 'Post-it (N)';
    await expect(recipient.getByRole('button', { name: rename })).toHaveCount(0);
    await expect(recipient.getByRole('button', { name: note, exact: true })).toBeDisabled();
    await page.locator('#share-board').click();
    const dialog = page.getByRole('dialog', { name: 'Partager le tableau' });
    await dialog.getByText('Options avancées', { exact: true }).click();
    await dialog.getByText('Transférer la propriété', { exact: true }).click();
    await dialog.getByLabel('Nouvelle personne propriétaire').selectOption({ label: `Elio Bertin · ${email}` });
    await dialog.getByRole('button', { name: 'Préparer le transfert' }).click();
    const cancel = dialog.getByRole('button', { name: 'Annuler le transfert' });
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    await expect(recipient.getByRole('button', { name: rename })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Préparer le transfert' }).click();
    await dialog.getByRole('button', { name: 'Confirmer le transfert' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: rename })).toHaveCount(0);
    await expect(page.getByRole('button', { name: note, exact: true })).toBeEnabled();
    await expect(recipient.getByRole('button', { name: rename })).toBeVisible();
    await expect(recipient.getByRole('button', { name: note, exact: true })).toBeEnabled();
    const previous = await (await page.request.get(`/api/boards/${boardId}`)).json();
    const next = await (await recipient.request.get(`/api/boards/${boardId}`)).json();
    expect(previous.board.role).toBe('editor');
    expect(next.board.role).toBe('owner');
    expect(previous.board.ownerId).toBe(next.board.ownerId);
  } finally { await peer.close(); }
});
