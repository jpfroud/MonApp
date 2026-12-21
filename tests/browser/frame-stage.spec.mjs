import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const preparation = 'Préparer une révélation';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const note = (view, number) => view.getByRole('textbox', { name: `Note ${number}`, exact: true });
const reveal = view => button(view, 'Révéler sur le tableau');
const plan = view => button(view, 'Rechercher');
const outlineText = (view, text) => view.locator('.outline-list').getByText(text, { exact: true });

async function seedFrame(owner) {
  const frame = { id: randomUUID(), type: 'frame', text: 'Décisions à partager', x: 80, y: -70, w: 460, h: 300 };
  const response = await owner.request.post('/api/boards/import', { data: { name: 'Atelier de restitution', objects: [frame] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const boardPath = `/api/boards/${board.id}`;
  return { board, frame, boardPath, stagePath: `${boardPath}/frame-stages/${frame.id}` };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function selectFrame(view, frame) {
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await plan(view).click();
  await outlineText(view, frame.text).click();
  const properties = view.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(frame.text);
  return properties;
}

async function openPreparation(view, frame) {
  await selectFrame(view, frame);
  const properties = await showObjectProperties(view, 'Animation et présentation');
  await button(properties, preparation).click();
  const dialog = view.getByRole('dialog', { name: preparation, exact: true });
  await expect(button(dialog, 'Ajouter une note privée')).toBeEnabled();
  return dialog;
}

async function saveNotes(dialog, texts) {
  for (const [index, text] of texts.entries()) {
    await button(dialog, 'Ajouter une note privée').click();
    await note(dialog, index + 1).fill(text);
  }
  await button(dialog, 'Enregistrer la préparation').click();
  await expect(dialog.getByRole('status')).toHaveText('Préparation enregistrée.');
  await expect(reveal(dialog)).toBeEnabled();
}

const search = async (view, query) => json(await view.request.post('/api/search', { data: { query } }));

test('preparation is private until an owner reveals notes inside the frame', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Hana Propriétaire'), registerByApi(reader, 'Nils Lecteur')]);
    const { board, frame, boardPath, stagePath } = await seedFrame(page);
    await grantByApi(page, board.id, email, 'viewer');
    const url = `/?board=${board.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    const [dialog, readerProperties] = await Promise.all([openPreparation(page, frame), selectFrame(reader, frame)]);
    await expect(button(readerProperties, preparation)).toHaveCount(0);
    await plan(reader).click();
    const before = await json(await page.request.get(boardPath));
    const texts = ['Jacinthes du laboratoire', 'Mésanges du catalogue'];
    const query = 'jacinthes laboratoire';
    await saveNotes(dialog, texts);

    const { user: readerAccount } = await json(await reader.request.get('/api/auth/me'));
    const privateRoute = await reader.request.get(stagePath, { headers: { 'X-MonApp-Account': readerAccount.id } });
    expect(privateRoute.status()).toBe(403);
    for (const view of [page, reader]) {
      const snapshot = await json(await view.request.get(boardPath));
      expect(snapshot).toMatchObject({ revision: before.revision, objects: before.objects });
      for (const text of texts) expect(JSON.stringify(snapshot)).not.toContain(text);
      expect(await search(view, query)).toEqual({ results: [] });
    }
    for (const text of texts) await expect(outlineText(reader, text)).toHaveCount(0);

    await button(dialog, 'Fermer').click();
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Exporter');
    const [download] = await Promise.all([
      page.waitForEvent('download'), button(page, 'Exporter le tableau (JSON)').click(),
    ]);
    const content = await readFile(await download.path(), 'utf8');
    expect(JSON.parse(content)).toMatchObject({ revision: before.revision, objects: before.objects });
    for (const text of texts) expect(content).not.toContain(text);

    await page.reload();
    const restored = await openPreparation(page, frame);
    for (const [index, text] of texts.entries()) await expect(note(restored, index + 1)).toHaveValue(text);
    await reveal(restored).click();
    await expect(restored).toHaveCount(0);
    for (const text of texts) await expect(outlineText(reader, text)).toBeVisible();

    const published = await json(await reader.request.get(boardPath));
    expect(published.revision).toBe(before.revision + texts.length);
    expect(published.objects).toHaveLength(before.objects.length + texts.length);
    for (const text of texts) {
      const object = published.objects.find(candidate => candidate.text === text);
      expect(object).toMatchObject({ type: 'sticky', text, fill: '#fff0bc' });
      expect(object.w).toBeGreaterThan(0);
      expect(object.h).toBeGreaterThan(0);
      expect(object.x).toBeGreaterThanOrEqual(frame.x);
      expect(object.y).toBeGreaterThanOrEqual(frame.y);
      expect(object.x + object.w).toBeLessThanOrEqual(frame.x + frame.w);
      expect(object.y + object.h).toBeLessThanOrEqual(frame.y + frame.h);
    }
    expect(await search(reader, query)).toMatchObject({ results: [{
      kind: 'object', boardId: board.id, sourceId: published.objects.find(object => object.text === texts[0]).id,
    }] });
  } finally {
    await context.close();
  }
});

test('retrying a committed reveal after a lost response reuses its receipt', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    await verifyLostRevealResponse(await context.newPage());
  } finally { await context.close(); }
});

async function verifyLostRevealResponse(page) {
  await registerByApi(page, 'Hana Propriétaire');
  const { board, frame, boardPath, stagePath } = await seedFrame(page);
  await page.goto(`/?board=${board.id}`);
  const dialog = await openPreparation(page, frame);
  const texts = ['Valider le budget', 'Annoncer le calendrier'];
  await saveNotes(dialog, texts);
  const before = await json(await page.request.get(boardPath));
  const headers = { 'X-MonApp-Account': board.ownerId };
  const saved = await json(await page.request.get(stagePath, { headers }));

  const attempts = [];
  let firstReceipt;
  let account;
  await page.route(`**${stagePath}`, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    attempts.push(request.postDataJSON());
    if (attempts.length !== 1) return route.continue();
    account = request.headers()['x-monapp-account'];
    ({ receipt: firstReceipt } = await json(await route.fetch()));
    await route.abort('failed');
  });

  await reveal(dialog).click();
  await expect(dialog.getByRole('alert')).toContainText('Révélation à confirmer.');
  await expect(reveal(dialog)).toBeEnabled();
  for (const [index, text] of texts.entries()) await expect(note(dialog, index + 1)).toHaveValue(text);
  expect(account).toBe(board.ownerId);
  expect(attempts).toEqual([{
    frameRevision: saved.frameRevision, expectedVersion: saved.stage.version, draftScope: before.draftScope,
    operationId: expect.stringMatching(/^[\da-f-]{36}$/iu),
  }]);
  expect(firstReceipt).toEqual({ operationId: attempts[0].operationId, firstRevision: before.revision + 1,
    lastRevision: before.revision + texts.length, publishedCount: texts.length });
  const committed = await json(await page.request.get(boardPath));
  expect(committed.revision).toBe(firstReceipt.lastRevision);
  expect(committed.objects.filter(object => object.type === 'sticky').map(object => object.text).sort()).toEqual([...texts].sort());

  const [retried] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === stagePath && response.request().method() === 'POST'),
    reveal(dialog).click(),
  ]);
  expect(await json(retried)).toEqual({ receipt: firstReceipt });
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  await expect(dialog).toHaveCount(0);
  const after = await json(await page.request.get(boardPath));
  expect(after.revision).toBe(committed.revision);
  expect(after.objects).toEqual(committed.objects);
  expect((await json(await page.request.get(stagePath, { headers }))).stage.notes).toEqual([]);
}
