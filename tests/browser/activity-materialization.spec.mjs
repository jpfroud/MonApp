import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { createBoardByApi, grantByApi, openFacilitation, openWorkshopEntry, registerByApi, setCanvasWheelMode } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const results = panel => panel.getByRole('region', { name: 'Résultats de l’activité', exact: true });
const publication = panel => panel.getByRole('group', { name: 'Publication des résultats', exact: true });

test.use({ serviceWorkers: 'block' });

async function openActivities(view, boardId, open = openFacilitation) {
  await view.goto(`/?board=${boardId}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await open(view, 'Activités');
  return view.getByRole('region', { name: 'Activités', exact: true });
}

async function readBoard(view, path) {
  const response = await view.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

async function rate(panel, value) {
  const rating = panel.getByRole('radio', { name: String(value), exact: true });
  await rating.focus();
  await rating.press('Space');
  await expect(rating).toBeChecked();
  await button(panel, 'Envoyer ma réponse').click();
  await expect(panel.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

async function preparePublication(panel, label) {
  const actions = publication(panel);
  await button(actions, label).click();
  const confirmation = actions.getByRole('group', { name: 'Toutes les personnes qui ont accès au tableau pourront voir ces résultats agrégés.', exact: true });
  await expect(button(confirmation, 'Annuler')).toBeFocused();
  return confirmation;
}

async function publish(panel, path, label, format, snapshot) {
  const confirmation = await preparePublication(panel, label);
  const [response] = await Promise.all([
    panel.page().waitForResponse(value => new URL(value.url()).pathname === path && value.request().method() === 'POST'),
    button(confirmation, 'Confirmer l’ajout').click(),
  ]);
  expect(response.status()).toBe(201);
  const request = response.request();
  expect((await request.allHeaders())['x-canevif-account']).toBe(snapshot.board.ownerId);
  expect(request.postDataJSON()).toEqual({
    format, x: expect.any(Number), y: expect.any(Number), draftScope: snapshot.draftScope,
    requestId: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u),
  });
  const { objectIds, firstRevision, lastRevision } = await response.json();
  expect(firstRevision).toBe(snapshot.revision + 1);
  expect(lastRevision).toBe(snapshot.revision + objectIds.length);
  await expect(publication(panel).getByText('Résultats ajoutés au tableau.', { exact: true })).toBeVisible();
  await expect(button(publication(panel), label)).toBeFocused();
  return { objectIds, revision: lastRevision };
}

test('a facilitator publishes a closed rating as a grid and as notes for board readers', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noé Animateur'), registerByApi(reader, 'Lina Lecture')]);
    const boardId = await createBoardByApi(page, 'Bilan de l’atelier');
    await grantByApi(page, boardId, email, 'viewer');
    const boardPath = `/api/boards/${boardId}`;
    const activityPath = `${boardPath}/activities`;
    const prompt = 'Le prochain jalon est-il assez clair ?';
    const [ownerPanel, readerPanel] = await Promise.all([openActivities(page, boardId), openActivities(reader, boardId, openWorkshopEntry)]);

    await button(ownerPanel, 'Créer une activité').click();
    await ownerPanel.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('scale');
    await ownerPanel.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(prompt);
    const [started] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === activityPath && response.request().method() === 'POST'),
      button(ownerPanel, 'Démarrer l’activité').click(),
    ]);
    expect(started.status()).toBe(200);
    const { activity } = await started.json();
    await expect(readerPanel.getByText(prompt, { exact: true })).toBeVisible();
    await expect(publication(ownerPanel)).toHaveCount(0);
    await expect(publication(readerPanel)).toHaveCount(0);
    await rate(ownerPanel, 3);
    await rate(readerPanel, 5);

    await button(ownerPanel, 'Clore l’activité').click();
    for (const panel of [ownerPanel, readerPanel]) {
      await expect(results(panel).getByText('2 réponses', { exact: true })).toBeVisible();
      await expect(results(panel).getByText('Moyenne · 4 / 5', { exact: true })).toBeVisible();
    }
    await expect(publication(readerPanel)).toHaveCount(0);
    const before = await readBoard(page, boardPath);
    const path = `${activityPath}/${activity.id}`;
    const table = await publish(ownerPanel, path, 'Ajouter les résultats en grilles', 'table', before);
    expect(table.objectIds).toHaveLength(1);
    const tableSnapshot = await readBoard(reader, boardPath);
    expect(tableSnapshot.revision).toBe(table.revision);
    const [grid] = tableSnapshot.objects.filter(object => table.objectIds.includes(object.id));
    expect(grid?.type).toBe('table');
    expect(parseTableText(grid.text)).toEqual([
      ['Question', prompt], ['Réponses', '2'], ['Moyenne', '4 / 5'], ['Minimum', 'Pas du tout'], ['Maximum', 'Tout à fait'],
      ['Note', 'Réponses'], ['1', '0'], ['2', '0'], ['3', '1'], ['4', '0'], ['5', '1'],
    ]);

    const notes = await publish(ownerPanel, path, 'Ajouter les résultats en post-it', 'notes', { ...before, revision: table.revision });
    expect(notes.objectIds).toHaveLength(6);
    const notesSnapshot = await readBoard(reader, boardPath);
    expect(notesSnapshot.revision).toBe(notes.revision);
    const publishedNotes = notes.objectIds.map(id => notesSnapshot.objects.find(object => object.id === id));
    expect(publishedNotes.map(object => object?.type)).toEqual(Array(6).fill('sticky'));
    const summary = `${prompt}\nRéponses · 2\nMoyenne · 4 / 5\nMinimum · Pas du tout\nMaximum · Tout à fait`;
    expect(publishedNotes.map(object => object.text)).toEqual([summary, ...[0, 0, 1, 0, 1].map((count, index) => `${index + 1}\nRéponses · ${count}`)]);
    await expect(publication(readerPanel)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a lost publication receipt stays recoverable after closing and reopening the workshop', async ({ page }) => {
  await registerByApi(page, 'Ariane Animatrice');
  const boardId = await createBoardByApi(page, 'Reprise de l’atelier');
  const boardPath = `/api/boards/${boardId}`;
  const activityPath = `${boardPath}/activities`;
  const before = await readBoard(page, boardPath);
  const headers = { 'X-Canevif-Account': before.board.ownerId };
  const id = randomUUID();
  const prompt = 'Quel est le niveau de préparation ?';
  for (const data of [
    { action: 'start', id, kind: 'scale', prompt, settings: { steps: 5, minLabel: 'Pas du tout', maxLabel: 'Tout à fait' } },
    { action: 'close', id },
  ]) {
    const response = await page.request.post(activityPath, { headers, data });
    expect(response.status()).toBe(200);
  }

  const path = `${activityPath}/${id}`;
  const attempts = [];
  let firstReceipt;
  let commitStatus;
  await page.route(url => url.pathname === path, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    attempts.push(request.postDataJSON());
    if (attempts.length > 1) return route.continue();
    const committed = await route.fetch();
    commitStatus = committed.status();
    firstReceipt = await committed.json();
    await route.abort('failed');
  });

  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${boardPath}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') view = message.view;
    });
  });
  const panel = await openActivities(page, boardId);
  await expect(results(panel).getByText(prompt, { exact: true })).toBeVisible();
  const label = 'Ajouter les résultats en grilles';
  const initial = await preparePublication(panel, label);
  await button(initial, 'Confirmer l’ajout').click();
  await expect(publication(panel).getByRole('alert')).toContainText('L’ajout n’a pas pu être confirmé.');
  expect(commitStatus).toBe(201);
  expect(firstReceipt).toMatchObject({ firstRevision: before.revision + 1, lastRevision: before.revision + 1 });
  const committed = await readBoard(page, boardPath);
  expect(committed.revision).toBe(firstReceipt.lastRevision);
  expect(committed.objects.map(object => object.id)).toEqual(firstReceipt.objectIds);

  await button(page, 'Fermer le volet').click();
  await expect(panel).toHaveCount(0);
  await setCanvasWheelMode(page, 'trackpad');
  await page.getByTestId('board-canvas').dispatchEvent('wheel', { deltaX: 620, deltaY: 90, bubbles: true, cancelable: true });
  await openFacilitation(page, 'Activités');
  await expect(results(panel).getByText(prompt, { exact: true })).toBeVisible();
  await expect.poll(() => Math.abs((view?.x ?? attempts[0].x) - attempts[0].x)).toBeGreaterThan(100);
  const retry = await preparePublication(panel, label);
  expect(attempts).toHaveLength(1);
  const [recovered] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST'),
    button(retry, 'Réessayer l’ajout').click(),
  ]);
  expect(recovered.status()).toBe(200);
  expect(await recovered.json()).toEqual(firstReceipt);
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  await expect(publication(panel).getByText('Résultats ajoutés au tableau.', { exact: true })).toBeVisible();

  const after = await readBoard(page, boardPath);
  expect(after.revision).toBe(committed.revision);
  expect(after.objects).toEqual(committed.objects);
});
