import { expect, test } from '@playwright/test';
import { commentOption, createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const comments = view => view.getByRole('complementary', { name: 'Commentaires', exact: true });
const thread = (view, text) => comments(view).locator('.comment-thread').filter({ has: view.getByText(text, { exact: true }) });
const followAll = dialog => dialog.getByRole('checkbox', { name: 'Suivre tous les fils du tableau', exact: true });
const accountButton = view => view.getByRole('button', { name: /^Mon compte(?:$| \()/u });

/** Le suivi d’un fil se lit et se change dans son menu ⋮. */
async function expectFollowed(view, text, followed) {
  await expect(await commentOption(thread(view, text), followed ? 'Ne plus suivre le fil' : 'Suivre le fil')).toBeEnabled();
  await view.keyboard.press('Escape');
}

async function openBoard(view, boardId) {
  await view.goto(`/?board=${boardId}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function openComments(view) {
  if (!(await comments(view).isVisible())) await button(view, 'Commentaires').click();
  await expect(comments(view)).toBeVisible();
}

async function openPreferences(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Accès et collaboration');
  await button(view, 'Notifications du tableau').click();
  const dialog = view.getByRole('dialog', { name: 'Notifications du tableau', exact: true });
  await expect(followAll(dialog)).toBeEnabled();
  return dialog;
}

async function read(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('board-wide comment notifications follow the viewer across tabs and respect a thread exception', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const [reader, observer] = await Promise.all([context.newPage(), context.newPage()]);
    const author = 'Léa Bernard';
    const [, email] = await Promise.all([registerByApi(page, author), registerByApi(reader, 'Alex Nguyen')]);
    const boardId = await createBoardByApi(page, 'Revue des essais');
    await grantByApi(page, boardId, email, 'viewer');
    const { user } = await read(await reader.request.get('/api/auth/me'));
    const account = { 'X-Canevif-Account': user.id };
    const boardPath = `/api/boards/${boardId}`;
    const commentsPath = `${boardPath}/comments`;
    const followsPath = `${boardPath}/comment-follows`;
    const inboxState = async () => read(await observer.request.get(`/api/notifications?boardId=${boardId}`));
    await Promise.all([page, reader, observer].map(view => openBoard(view, boardId)));
    await Promise.all([page, reader, observer].map(openComments));

    async function publish(text, parent) {
      const form = parent ? thread(page, parent) : comments(page).locator('.comments-panel > .comment-form');
      if (parent) await button(form, 'Répondre').click();
      await form.getByRole('textbox', { name: parent ? 'Votre réponse' : 'Commentaire', exact: true }).fill(text);
      const [response] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === commentsPath && response.request().method() === 'POST'),
        button(form, 'Envoyer').click(),
      ]);
      return (await read(response, 201)).comment;
    }

    const preceding = await publish('Le point est ouvert avant le suivi global.');
    for (const view of [reader, observer]) {
      await expectFollowed(view, preceding.text, false);
      await expect(comments(view).getByRole('textbox')).toHaveCount(0);
    }
    expect((await inboxState()).notifications).toEqual([]);

    const preferences = await openPreferences(reader);
    await expect(followAll(preferences)).not.toBeChecked();
    const [patched] = await Promise.all([
      reader.waitForResponse(response => new URL(response.url()).pathname === followsPath && response.request().method() === 'PATCH'),
      followAll(preferences).click(),
    ]);
    expect(await patched.request().headerValue('X-Canevif-Account')).toBe(user.id);
    expect(patched.request().postDataJSON()).toEqual({ followAll: true });
    expect(await read(patched)).toEqual({ followAll: true, mutedCommentIds: [] });
    await expect(followAll(preferences)).toBeChecked();
    await expectFollowed(observer, preceding.text, true);
    await button(preferences, 'Fermer').click();
    await expectFollowed(reader, preceding.text, true);

    const first = await publish('Choisir les dates des ateliers.');
    await observer.bringToFront();
    await expect(accountButton(observer)).toHaveAccessibleName('Mon compte (1 notification non lue)');
    await accountButton(observer).click();
    await observer.getByRole('menu', { name: 'Mon compte', exact: true })
      .getByRole('menuitem', { name: 'Activité (1 notification non lue)', exact: true }).click();
    const activity = observer.getByRole('dialog', { name: 'Activité', exact: true });
    await expect(activity.getByText(`${author} a ouvert un fil sur un tableau que vous suivez`, { exact: true })).toBeVisible();
    await expect(activity.getByText(first.text, { exact: true })).toBeVisible();
    await button(activity, 'Fermer').click();

    await (await commentOption(thread(reader, first.text), 'Ne plus suivre le fil')).click();
    for (const view of [reader, observer]) await expectFollowed(view, first.text, false);
    expect(await read(await reader.request.get(followsPath, { headers: account }))).toEqual({
      commentIds: [], followAll: true, mutedCommentIds: [first.id],
    });

    const mutedReply = await publish('Le créneau de vendredi se libère.', first.text);
    await expect(thread(observer, first.text).getByText(mutedReply.text, { exact: true })).toBeVisible();
    expect((await inboxState()).notifications.map(({ kind, commentId }) => ({ kind, commentId }))).toEqual([
      { kind: 'board-comment', commentId: first.id },
    ]);

    const second = await publish('Relire le budget de lancement.');
    await expect(accountButton(observer)).toHaveAccessibleName('Mon compte (2 notifications non lues)');
    await expectFollowed(observer, second.text, true);
    const notified = await inboxState();
    expect(notified.notifications.map(({ kind, commentId }) => ({ kind, commentId }))).toEqual([
      { kind: 'board-comment', commentId: second.id }, { kind: 'board-comment', commentId: first.id },
    ]);

    const mention = (await read(await page.request.post(commentsPath, { data: {
      parentId: first.id, text: 'Alex, peux-tu relire cette proposition ?', mentions: [user.id],
    } }), 201)).comment;
    await expect.poll(async () => (await inboxState()).notifications.map(({ kind, commentId }) => ({ kind, commentId }))).toEqual([
      { kind: 'mention', commentId: mention.id },
      { kind: 'board-comment', commentId: second.id }, { kind: 'board-comment', commentId: first.id },
    ]);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const reloaded = await openPreferences(reader);
    await expect(followAll(reloaded)).toBeChecked();
    await button(reloaded, 'Fermer').click();
    await openComments(reader);
    await expectFollowed(reader, first.text, false);
    await expectFollowed(reader, second.text, true);
    await expect(comments(reader).getByRole('textbox')).toHaveCount(0);
    expect((await read(await reader.request.get(boardPath))).board.role).toBe('viewer');
    expect((await reader.request.post(commentsPath, { data: { text: 'Écriture refusée en lecture seule.' } })).status()).toBe(403);
  } finally {
    await context.close();
  }
});
