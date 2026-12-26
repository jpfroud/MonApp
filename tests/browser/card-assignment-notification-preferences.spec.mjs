import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const preferencesPath = '/api/notifications/preferences';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const account = page => page.getByRole('button', { name: /^Mon compte(?:$| \()/u });
/** « Activité » se trouve dans le menu du compte, dont le bouton porte le nombre de notifications non lues. */
const openActivity = async page => {
  await account(page).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name: /^Activité(?:$| \()/u }).click();
};
const inbox = page => page.getByRole('dialog', { name: 'Activité', exact: true });
const assignmentPreference = dialog => dialog.getByRole('checkbox', { name: 'Recevoir les attributions de cartes', exact: true });

async function readJson(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openPreferences(page) {
  await openActivity(page);
  const dialog = inbox(page);
  await dialog.getByText('Préférences d’activité', { exact: true }).click();
  await expect(assignmentPreference(dialog)).toBeEnabled();
  return dialog;
}

async function changePreference(page, dialog, accountId, enabled) {
  const preference = assignmentPreference(dialog);
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === preferencesPath && response.request().method() === 'PUT'),
    preference.click(),
  ]);
  expect(await response.request().headerValue('X-Canevif-Account')).toBe(accountId);
  expect(response.request().postDataJSON()).toEqual({ cardAssignments: enabled });
  expect(await readJson(response)).toEqual({ cardAssignments: enabled });
  await expect(dialog.getByRole('status').filter({ hasText: 'Préférences enregistrées.' })).toHaveText('Préférences enregistrées.');
  await expect(preference).toBeChecked({ checked: enabled });
}

test('assignment preferences persist and only suppress the activity notification', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const context = await browser.newContext({ baseURL });
  try {
    const recipient = await context.newPage();
    const authorName = 'Lina Beaumont';
    const recipientName = 'Nadia Pelletier';
    const [, recipientEmail] = await Promise.all([registerByApi(page, authorName), registerByApi(recipient, recipientName)]);
    const { user } = await readJson(await recipient.request.get('/api/auth/me'));
    const [quietCard, notifiedCard] = ['Relire la note de cadrage', 'Préparer le compte rendu'].map((text, index) => ({
      id: randomUUID(), type: 'card', x: 30 + 300 * index, y: 40, w: 220, h: 125, text,
    }));
    const { board } = await readJson(await page.request.post('/api/boards/import', {
      data: { name: 'Préférences pour la revue produit', objects: [quietCard, notifiedCard] },
    }), 201);
    await grantByApi(page, board.id, recipientEmail, 'viewer');

    const boardPath = '/api/boards/' + board.id;
    const boardUrl = '/?board=' + board.id;
    for (const view of [page, recipient]) {
      await view.goto(boardUrl);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }

    let dialog = await openPreferences(recipient);
    await expect(assignmentPreference(dialog)).toBeChecked();
    await changePreference(recipient, dialog, user.id, false);
    await button(dialog, 'Fermer').click();

    await recipient.reload();
    await expect(recipient.locator('#connection-status')).toContainText('En direct');
    dialog = await openPreferences(recipient);
    await expect(assignmentPreference(dialog)).not.toBeChecked();
    await button(dialog, 'Fermer').click();

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Table des cartes').click();
    const table = page.getByRole('dialog', { name: 'Table des cartes', exact: true });

    async function assign(card) {
      await button(table, 'Modifier le responsable de ' + card.text).click();
      const picker = table.getByRole('combobox', { name: 'Responsable', exact: true });
      await picker.selectOption({ label: recipientName + ' · ' + recipientEmail });
      await expect(table.getByRole('status').filter({ hasText: 'Responsable enregistré.' })).toHaveText('Responsable enregistré.');
      const snapshot = await readJson(await recipient.request.get(boardPath));
      expect(snapshot.board.role).toBe('viewer');
      expect(snapshot.objects.find(object => object.id === card.id)).toMatchObject({
        text: card.text, cardAssigneeId: user.id,
      });
    }

    await assign(quietCard);
    expect(await readJson(await recipient.request.get('/api/notifications'))).toMatchObject({
      unreadCount: 0, notifications: [],
    });
    await recipient.bringToFront();
    await expect(account(recipient)).toHaveAccessibleName('Mon compte');
    dialog = await openPreferences(recipient);
    await expect(dialog.getByText('Vous n’avez aucune notification.', { exact: true })).toBeVisible();
    await changePreference(recipient, dialog, user.id, true);
    await button(dialog, 'Fermer').click();

    await assign(notifiedCard);
    await recipient.bringToFront();
    await expect(account(recipient)).toHaveAccessibleName('Mon compte (1 notification non lue)');
    await openActivity(recipient);
    const notice = inbox(recipient).getByRole('button', { name: /Lina Beaumont vous a attribué une carte/u });
    await expect(notice).toContainText(notifiedCard.text);
    expect(await readJson(await recipient.request.get('/api/notifications'))).toMatchObject({
      unreadCount: 1,
      notifications: [{ kind: 'card-assignment', boardId: board.id, objectId: notifiedCard.id, read: false }],
    });
  } finally {
    await context.close();
  }
});
