import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const account = page => page.getByRole('button', { name: /^Mon compte(?:$| \()/u });
/** « Activité » se trouve dans le menu du compte, dont le bouton porte le nombre de notifications non lues. */
const openActivity = async page => {
  await account(page).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name: /^Activité(?:$| \()/u }).click();
};
const inbox = page => page.getByRole('dialog', { name: 'Activité', exact: true });
const cards = view => view.getByRole('table', { name: 'Cartes du tableau', exact: true });

async function openBoard(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function openCards(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(page, 'Table des cartes').click();
  const view = page.getByRole('dialog', { name: 'Table des cartes', exact: true });
  await expect(cards(view)).toBeVisible();
  return view;
}

async function readJson(page, path) {
  const response = await page.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

test('assigning a card from the card table notifies only its assignee and opens the card from activity', async ({ page, browser, baseURL }) => {
  test.setTimeout(110_000);
  const contexts = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
    browser.newContext({ baseURL }),
  ]);
  try {
    const [assignee, observer] = await Promise.all(contexts.map(context => context.newPage()));
    const authorName = 'Lina Dumas';
    const assigneeName = 'Amel Roche';
    const [, assigneeEmail, observerEmail] = await Promise.all([
      registerByApi(page, authorName),
      registerByApi(assignee, assigneeName),
      registerByApi(observer, 'Noé Martin'),
    ]);
    const boardName = 'Revue produit de décembre';
    const target = { id: randomUUID(), type: 'card', x: 12000, y: 8600, w: 224, h: 126,
      text: 'Relire le compte rendu', cardDescription: 'Vérifier la synthèse avant partage.' };
    const other = { id: randomUUID(), type: 'card', x: 40, y: 65, w: 224, h: 126, text: 'Préparer la prochaine équipe' };
    const seeded = await page.request.post('/api/boards/import', { data: { name: boardName, objects: [other, target] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const path = '/api/boards/' + board.id;
    const personalBoard = await createBoardByApi(assignee, 'Brouillon personnel');
    await grantByApi(page, board.id, assigneeEmail, 'viewer');
    await grantByApi(page, board.id, observerEmail, 'viewer');
    const { user } = await readJson(assignee, '/api/auth/me');

    const sharedViews = [];
    await assignee.routeWebSocket(url => url.pathname === path + '/live', route => {
      const peer = route.connectToServer();
      route.onMessage(message => {
        const frame = JSON.parse(message.toString('utf8'));
        if (frame.type === 'view') sharedViews.push(frame.view);
        peer.send(message);
      });
      peer.onMessage(message => route.send(message));
    });
    await Promise.all([openBoard(page, board.id), openBoard(observer, board.id), openBoard(assignee, personalBoard)]);
    await expect(account(assignee)).toHaveAccessibleName('Mon compte');
    await expect(account(observer)).toHaveAccessibleName('Mon compte');
    const [editorTable, observerTable] = await Promise.all([openCards(page), openCards(observer)]);
    const editLabel = 'Modifier le responsable de ' + target.text;
    await expect(cards(editorTable).getByRole('columnheader', { name: 'Responsable', exact: true })).toBeVisible();
    await expect(button(observerTable, editLabel)).toHaveCount(0);
    const observerRow = cards(observerTable).getByRole('row').filter({ hasText: target.text });

    await button(editorTable, editLabel).click();
    const picker = editorTable.getByRole('combobox', { name: 'Responsable', exact: true });
    const optionLabel = assigneeName + ' · ' + assigneeEmail;
    await expect(picker.getByRole('option', { name: optionLabel, exact: true })).toHaveCount(1);
    await picker.selectOption({ label: optionLabel });
    await expect(editorTable.getByRole('status').filter({ hasText: 'Responsable enregistré.' })).toHaveText('Responsable enregistré.');
    await expect.poll(async () => (await readJson(page, path)).objects.find(object => object.id === target.id)?.cardAssigneeId)
      .toBe(user.id);
    await expect(observerRow.getByRole('cell', { name: assigneeName, exact: true })).toBeVisible();

    await expect(account(assignee)).toHaveAccessibleName('Mon compte (1 notification non lue)');
    expect(new URL(assignee.url()).searchParams.get('board')).toBe(personalBoard);
    await openActivity(assignee);
    const recipientInbox = inbox(assignee);
    await button(recipientInbox, 'Non lues').click();
    const entry = recipientInbox.getByRole('button', { name: /Lina Dumas vous a attribué une carte/u });
    await expect(entry).toContainText(target.text);
    await entry.click();
    await expect(recipientInbox).toHaveCount(0);
    await expect.poll(() => {
      const destination = new URL(assignee.url());
      return [destination.searchParams.get('board'), new URLSearchParams(destination.hash.slice(1)).get('object')];
    }).toEqual([board.id, target.id]);
    await expect(assignee.getByRole('heading', { name: boardName, exact: true })).toBeVisible();
    // La carte arrive au centre de l’espace laissé libre par les barres flottantes.
    const shift = await assignee.getByTestId('board-canvas').evaluate(canvas => {
      const area = canvas.getBoundingClientRect();
      const [header, tools, bottom] = ['.board-header', '.board-toolbar', '.board-bottom']
        .map(selector => document.querySelector(selector).getBoundingClientRect());
      return { x: (tools.right - area.left) / 2, y: ((header.bottom - area.top) - (area.bottom - bottom.top)) / 2 };
    });
    const properties = await showObjectProperties(assignee);
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(target.text);
    await expect(properties.getByText(target.cardDescription, { exact: true })).toBeVisible();
    await expect.poll(() => sharedViews.some(({ x, y }) =>
      Math.abs(x - (target.x + target.w / 2 - shift.x)) < 1 && Math.abs(y - (target.y + target.h / 2 - shift.y)) < 1)).toBe(true);

    await expect(account(assignee)).toHaveAccessibleName('Mon compte');
    await expect.poll(() => readJson(assignee, '/api/notifications')).toMatchObject({
      unreadCount: 0, notifications: [{ kind: 'card-assignment', boardId: board.id, objectId: target.id, read: true }],
    });
    expect(await readJson(page, '/api/notifications')).toMatchObject({ unreadCount: 0, notifications: [] });
    await button(observerTable, 'Fermer').click();
    await expect(account(observer)).toHaveAccessibleName('Mon compte');
    await openActivity(observer);
    await expect(inbox(observer).getByText('Vous n’avez aucune notification.', { exact: true })).toBeVisible();
    expect(await readJson(observer, '/api/notifications')).toMatchObject({ unreadCount: 0, notifications: [] });
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
