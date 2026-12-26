import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, openExport, showBoardOptionsGroup, showObjectProperties, sharingView } from './support.mjs';

test('a card assignee follows membership and remains private across portable exports', async ({ page, browser, baseURL }) => {
  const readers = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [reviewer, assignee] = await Promise.all(readers.map(context => context.newPage()));
    const reviewerName = 'Amal Roche';
    const assigneeName = 'Gabin Tessier';
    const [reviewerEmail, assigneeEmail] = await Promise.all([
      registerByApi(reviewer, reviewerName), registerByApi(assignee, assigneeName), registerByApi(page, 'Sofia Picard'),
    ]);
    const card = { id: randomUUID(), type: 'card', text: 'Préparer la synthèse', x: 20, y: 40, w: 220, h: 120 };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Suivi de la synthèse', objects: [card] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const boardPath = `/api/boards/${board.id}`;
    const boardUrl = `/?board=${board.id}`;
    const snapshot = async () => (await (await page.request.get(boardPath)).json());
    const cardAssignee = async () => (await snapshot()).objects[0].cardAssigneeId ?? '';
    await page.goto(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await Promise.all([grantByApi(page, board.id, reviewerEmail, 'viewer'), grantByApi(page, board.id, assigneeEmail, 'viewer')]);
    const { members } = await snapshot();
    const assigneeId = members.find(member => member.name === assigneeName).userId;
    const ownerId = members.find(member => member.role === 'owner').userId;

    await reviewer.goto(boardUrl);
    await expect(reviewer.locator('#connection-status')).toContainText('En direct');
    async function openKanban(view) {
      await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      await showBoardOptionsGroup(view, 'Vues et présentation');
      await view.getByRole('button', { name: 'Vue Kanban', exact: true }).click();
      return view.getByRole('dialog', { name: 'Kanban du tableau' });
    }
    const readKanban = await openKanban(reviewer);
    const ownKanban = await openKanban(page);
    const readCard = readKanban.locator('article').filter({ hasText: card.text });
    await expect(readCard.getByRole('button', { name: /Modifier le responsable/ })).toHaveCount(0);
    await expect(readCard.getByText('Sans responsable', { exact: true })).toBeVisible();
    await ownKanban.getByRole('button', { name: `Modifier le responsable de ${card.text}`, exact: true }).click();
    const picker = ownKanban.getByRole('combobox', { name: 'Responsable', exact: true });
    await expect(picker).toBeFocused();
    await picker.selectOption(assigneeId);
    await expect.poll(cardAssignee).toBe(assigneeId);
    await expect(readCard.getByText(assigneeName, { exact: true })).toBeVisible();
    await ownKanban.getByRole('button', { name: card.text, exact: true }).click();

    const property = await showObjectProperties(page);
    const propertyPicker = property.getByRole('combobox', { name: 'Responsable', exact: true });
    await expect(propertyPicker).toHaveValue(assigneeId);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(cardAssignee).toBe('');
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(cardAssignee).toBe(assigneeId);
    await expect(propertyPicker).toHaveValue(assigneeId);

    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await openExport(page, 'Exporter le tableau (JSON)');
    const [exported] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click(),
    ]);
    const portable = JSON.parse(await readFile(await exported.path(), 'utf8'));
    expect(portable.objects[0].id).toBe(card.id);
    expect(portable.objects[0]).not.toHaveProperty('cardAssigneeId');
    expect(JSON.stringify(portable)).not.toContain(assigneeId);

    await page.locator('#share-board').click();
    const shared = page.getByRole('dialog', { name: /^Partager « /u });
    await sharingView(shared, 'people');
    await shared.getByRole('button', { name: `Retirer l’accès de ${assigneeName}`, exact: true }).click();
    await shared.getByRole('button', { name: 'Retirer l’accès', exact: true }).click();
    await expect(shared.getByText(assigneeEmail)).toHaveCount(0);
    await shared.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect.poll(cardAssignee).toBe('');
    await expect(propertyPicker).toHaveValue('');
    await expect(propertyPicker.locator(`option[value="${assigneeId}"]`)).toHaveCount(0);
    await expect(readCard.getByText(assigneeName, { exact: true })).toHaveCount(0);
    await expect(readCard.getByText('Sans responsable', { exact: true })).toBeVisible();
    await propertyPicker.selectOption(ownerId);
    await expect.poll(cardAssignee).toBe(ownerId);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(cardAssignee).toBe('');
    await reviewer.reload();
    await expect(reviewer.locator('#connection-status')).toContainText('En direct');
    await openKanban(reviewer);
    await expect(readCard.getByText('Sans responsable', { exact: true })).toBeVisible();
  } finally { await Promise.all(readers.map(context => context.close())); }
});
