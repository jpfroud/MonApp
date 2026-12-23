import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardMenu, registerByApi, openExport, showBoardOptionsGroup } from './support.mjs';

const headingName = 'Discussion du tableau';
const composer = view => view.getByRole('textbox', { name: 'Message', exact: true });
const sendButton = view => view.getByRole('button', { name: 'Envoyer', exact: true });

async function accountHeader(view) {
  const response = await view.request.get('/api/auth/me');
  expect(response.status()).toBe(200);
  const { user } = await response.json();
  return { 'X-MonApp-Account': user.id };
}

async function openBoard(view, id) {
  await view.goto(`/?board=${id}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function openDiscussion(view) {
  const heading = view.getByRole('heading', { name: headingName, exact: true });
  if (!(await heading.isVisible())) await (await openBoardMenu(view)).getByRole('button', { name: new RegExp('^' + headingName, 'u') }).click();
  await expect(heading).toBeVisible();
  const log = view.getByRole('log');
  await expect(log).toBeVisible();
  return log;
}

const isPost = (response, path) => response.request().method() === 'POST' && new URL(response.url()).pathname === path;

test('board discussion is live, paginated and durable for readers without entering copies or exports', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext({ baseURL })));
  try {
    const [commenter, reader, editor] = await Promise.all(contexts.map(context => context.newPage()));
    const [, commenterEmail, readerEmail, editorEmail] = await Promise.all([
      registerByApi(page, 'Nora Facilitatrice'), registerByApi(commenter, 'Alix Commentatrice'),
      registerByApi(reader, 'Camille Lectrice'), registerByApi(editor, 'Émile Éditeur'),
    ]);
    const boardName = 'Préparation du jalon';
    const id = await createBoardByApi(page, boardName);
    const board = `/api/boards/${id}`;
    const room = `${board}/room-chat`;
    for (const [email, role] of [[commenterEmail, 'commenter'], [readerEmail, 'viewer'], [editorEmail, 'editor']]) {
      await grantByApi(page, id, email, role);
    }
    const before = await (await page.request.get(board)).json();
    const historyBefore = await (await page.request.get(`${board}/history`)).json();

    const seedAuthors = await Promise.all([page, commenter, editor].map(async view => ({ view, headers: await accountHeader(view) })));
    const readerHeaders = await accountHeader(reader);
    const seeds = Array.from({ length: 33 }, (_, index) => `Décision de préparation ${index + 1}`);
    for (const [index, text] of seeds.entries()) {
      const { view, headers } = seedAuthors[index % seedAuthors.length];
      const written = await view.request.post(room, { headers, data: { id: randomUUID(), text } });
      expect(written.status()).toBe(201);
    }
    const readerHints = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${board}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(payload.toString());
        if (frame.type === 'room-chat-changed') readerHints.push(frame);
      });
    });
    await Promise.all([openBoard(page, id), openBoard(commenter, id), openBoard(reader, id)]);
    const [hostLog, authorLog, readerLog] = await Promise.all([openDiscussion(page), openDiscussion(commenter), openDiscussion(reader)]);
    await expect(readerLog.getByText(seeds.at(-1), { exact: true })).toBeVisible();
    await expect(readerLog.getByText(seeds[0], { exact: true })).toHaveCount(0);
    await expect(composer(reader)).toHaveCount(0);
    await expect(sendButton(reader)).toHaveCount(0);

    await reader.getByRole('button', { name: 'Messages précédents', exact: true }).click();
    await expect(readerLog.getByText(seeds[0], { exact: true })).toBeVisible();
    await expect(readerLog.getByText(seeds.at(-1), { exact: true })).toHaveCount(1);

    const literal = '<strong data-room-chat-fixture="true">Décision littérale</strong> & suite';
    await composer(commenter).fill(literal);
    await sendButton(commenter).click();
    await expect(composer(commenter)).toHaveValue('');
    for (const log of [hostLog, authorLog, readerLog]) {
      await expect(log.getByText(literal, { exact: true })).toBeVisible();
      await expect(log.locator('[data-room-chat-fixture]')).toHaveCount(0);
    }
    await expect.poll(() => readerHints.length).toBeGreaterThan(0);
    for (const hint of readerHints) expect(hint).toEqual({ type: 'room-chat-changed' });

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const reloaded = await openDiscussion(reader);
    await expect(reloaded.getByText(literal, { exact: true })).toHaveCount(1);
    await expect(composer(reader)).toHaveCount(0);
    const after = await (await page.request.get(board)).json();
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);
    expect(await (await page.request.get(`${board}/history`)).json()).toEqual(historyBefore);

    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await openExport(page, 'Exporter le tableau (JSON)');
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click(),
    ]);
    const archive = await readFile(await download.path(), 'utf8');
    expect(JSON.parse(archive)).toMatchObject({ name: boardName, objects: before.objects });
    expect(archive).not.toContain('Décision littérale');
    expect(archive).not.toContain(seeds[0]);

    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Gérer le tableau');
    await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
    const [duplicateResponse] = await Promise.all([
      page.waitForResponse(response => isPost(response, `${board}/duplicate`)),
      page.getByRole('dialog', { name: 'Dupliquer le tableau', exact: true }).getByRole('button', { name: 'Dupliquer', exact: true }).click(),
    ]);
    expect(duplicateResponse.status()).toBe(201);
    const { board: copied } = await duplicateResponse.json();
    await expect(page).toHaveURL(url => url.searchParams.get('board') === copied.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const duplicateRoom = await openDiscussion(page);
    const duplicateMessages = await page.request.get(`/api/boards/${copied.id}/room-chat`, { headers: seedAuthors[0].headers });
    expect(duplicateMessages.status()).toBe(200);
    expect((await duplicateMessages.json()).messages).toEqual([]);
    await expect(duplicateRoom.getByText(literal, { exact: true })).toHaveCount(0);

    const revoked = await page.request.delete(`${board}/share?email=${encodeURIComponent(readerEmail)}`);
    expect(revoked.status()).toBe(200);
    await expect(reader.getByRole('alert').filter({ hasText: 'Vous n’avez plus accès à ce tableau.' })).toBeVisible();
    await expect(reader.getByRole('log')).toHaveCount(0);
    expect((await reader.request.get(room, { headers: readerHeaders })).status()).toBe(404);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('a lost board discussion response retains the editor draft and retries the same message ID', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Nora Facilitatrice'), registerByApi(editor, 'Sol Éditeur')]);
    const id = await createBoardByApi(page, 'Suivi de recette');
    const board = `/api/boards/${id}`;
    const room = `${board}/room-chat`;
    await grantByApi(page, id, email, 'editor');
    const headers = await accountHeader(editor);
    await Promise.all([openBoard(page, id), openBoard(editor, id)]);
    const [hostLog, editorLog] = await Promise.all([openDiscussion(page), openDiscussion(editor)]);

    const text = 'La piste de validation est prête.';
    const attempts = [];
    let firstStatus;
    await editor.route(`**${room}`, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      attempts.push(route.request().postDataJSON());
      if (attempts.length > 1) return route.continue();
      firstStatus = (await route.fetch()).status();
      await route.abort('failed');
    });
    await composer(editor).fill(text);
    await sendButton(editor).click();
    await expect(hostLog.getByText(text, { exact: true })).toHaveCount(1);
    await expect(sendButton(editor)).toBeEnabled();
    await expect(composer(editor)).toHaveValue(text);
    expect(firstStatus).toBe(201);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toEqual({ id: expect.stringMatching(/^[\da-f-]{36}$/iu), text });

    const [retry] = await Promise.all([
      editor.waitForResponse(response => isPost(response, room)), sendButton(editor).click(),
    ]);
    expect(retry.status()).toBe(200);
    expect(attempts).toEqual([attempts[0], attempts[0]]);
    await expect(composer(editor)).toHaveValue('');
    await expect(editorLog.getByText(text, { exact: true })).toHaveCount(1);
    await expect(hostLog.getByText(text, { exact: true })).toHaveCount(1);
    const saved = await editor.request.get(room, { headers });
    expect(saved.status()).toBe(200);
    expect((await saved.json()).messages).toMatchObject([{ id: attempts[0].id, text }]);
  } finally {
    await context.close();
  }
});
