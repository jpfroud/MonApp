import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, openWorkshopEntry, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const activityResults = panel => panel.getByRole('region', { name: 'Résultats de l’activité', exact: true });

async function accountHeaders(view) {
  const response = await view.request.get('/api/auth/me');
  expect(response.status()).toBe(200);
  const { user } = await response.json();
  return { 'X-Canevif-Account': user.id };
}

async function readActivity(view, path, headers) {
  const response = await view.request.get(path, { headers });
  expect(response.status()).toBe(200);
  return (await response.json()).activity;
}

async function openActivities(view, boardId, open = openFacilitation) {
  await view.goto(`/?board=${boardId}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await open(view, 'Activités');
  const panel = view.getByRole('region', { name: 'Activités', exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

async function startActivity(panel, kind, prompt, configure = async () => {}) {
  await button(panel, 'Créer une activité').click();
  await panel.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption(kind);
  await panel.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(prompt);
  await configure(panel);
  await button(panel, 'Démarrer l’activité').click();
}

async function submitResponse(panel) {
  const [response] = await Promise.all([
    panel.page().waitForResponse(value => value.request().method() === 'POST' && new URL(value.url()).pathname.endsWith('/activities')),
    button(panel, 'Envoyer ma réponse').click(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(panel.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

async function submitRating(panel, value) {
  const rating = panel.getByRole('radio', { name: String(value), exact: true });
  await rating.focus();
  await rating.press('Space');
  await expect(rating).toBeChecked();
  await submitResponse(panel);
}

async function submitWords(panel, words) {
  for (const [index, word] of words.entries()) {
    await panel.getByRole('textbox', { name: `Mot ${index + 1}`, exact: true }).fill(word);
  }
  await submitResponse(panel);
}

test('a board reader can revise a private ballot and see anonymous ratings and a word cloud after closure', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Zoé Animatrice'), registerByApi(reader, 'Noa Lecture')]);
    const [boardId, ownerHeaders, readerHeaders] = await Promise.all([
      createBoardByApi(page, 'Retour sur le lancement'), accountHeaders(page), accountHeaders(reader),
    ]);
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const path = `/api/boards/${boardId}/activities`;
    const [ownerPanel, readerPanel] = await Promise.all([openActivities(page, boardId), openActivities(reader, boardId, openWorkshopEntry)]);
    await expect(button(readerPanel, 'Créer une activité')).toHaveCount(0);

    const ratingPrompt = 'Le prochain jalon est-il clair ?';
    await startActivity(ownerPanel, 'scale', ratingPrompt);
    await expect(readerPanel.getByText(ratingPrompt, { exact: true })).toBeVisible();
    await expect(button(readerPanel, 'Clore l’activité')).toHaveCount(0);
    await submitRating(readerPanel, 1);

    const activeRating = await readActivity(page, path, ownerHeaders);
    expect(activeRating).toMatchObject({ kind: 'scale', active: true, results: null, myResponse: null });
    expect(await readActivity(reader, path, readerHeaders)).toMatchObject({
      id: activeRating.id, active: true, results: null, myResponse: { version: 1, value: 1 },
    });
    const deniedClose = await reader.request.post(path, { headers: readerHeaders, data: { action: 'close', id: activeRating.id } });
    expect(deniedClose.status()).toBe(403);
    expect(await deniedClose.json()).toMatchObject({ code: 'forbidden' });
    expect((await reader.request.get(path, { headers: ownerHeaders })).status()).toBe(403);

    await submitRating(readerPanel, 5);
    await submitRating(ownerPanel, 3);
    const [ownerOpen, readerOpen] = await Promise.all([
      readActivity(page, path, ownerHeaders), readActivity(reader, path, readerHeaders),
    ]);
    expect(ownerOpen).toMatchObject({ active: true, results: null, myResponse: { version: 1, value: 3 } });
    expect(readerOpen).toMatchObject({ active: true, results: null, myResponse: { version: 2, value: 5 } });
    await expect(activityResults(ownerPanel)).toHaveCount(0);
    await expect(activityResults(readerPanel)).toHaveCount(0);

    await button(ownerPanel, 'Clore l’activité').click();
    const ratingResults = activityResults(readerPanel);
    await expect(ratingResults.getByText('2 réponses', { exact: true })).toBeVisible();
    await expect(ratingResults.getByText(/Moyenne\s*·\s*4\s*\/\s*5/u)).toBeVisible();
    const expectedRating = { responseCount: 2, entries: [0, 0, 1, 0, 1].map((count, index) => ({ label: String(index + 1), count })), average: 4 };
    for (const [view, headers] of [[page, ownerHeaders], [reader, readerHeaders]]) {
      const closed = await readActivity(view, path, headers);
      expect(closed.active).toBe(false);
      expect(closed.results).toEqual(expectedRating);
    }

    const wordsPrompt = 'Quels mots garder pour le prochain atelier ?';
    await startActivity(ownerPanel, 'words', wordsPrompt);
    await expect(readerPanel.getByText(wordsPrompt, { exact: true })).toBeVisible();
    await submitWords(ownerPanel, ['Café', 'Pamplemousse']);
    await submitWords(readerPanel, ['cafe', 'Citron']);
    const [ownerWords, readerWords] = await Promise.all([
      readActivity(page, path, ownerHeaders), readActivity(reader, path, readerHeaders),
    ]);
    expect(ownerWords).toMatchObject({ kind: 'words', active: true, results: null, myResponse: { value: ['Café', 'Pamplemousse'] } });
    expect(readerWords).toMatchObject({ kind: 'words', active: true, results: null, myResponse: { value: ['cafe', 'Citron'] } });
    expect(JSON.stringify(ownerWords)).not.toContain('Citron');
    expect(JSON.stringify(readerWords)).not.toContain('Pamplemousse');

    await button(ownerPanel, 'Clore l’activité').click();
    const cloud = activityResults(readerPanel);
    await expect(cloud.getByText('2 réponses', { exact: true })).toBeVisible();
    for (const label of ['Café', 'Citron', 'Pamplemousse']) await expect(cloud.getByText(label, { exact: true })).toBeVisible();
    const closedWords = (await readActivity(reader, path, readerHeaders)).results;
    expect(closedWords.entries).toHaveLength(3);
    expect(closedWords).toEqual({ responseCount: 2, entries: expect.arrayContaining([
      { label: 'Café', count: 2 }, { label: 'Citron', count: 1 }, { label: 'Pamplemousse', count: 1 },
    ]) });
    expect((await readActivity(page, path, ownerHeaders)).results).toEqual(closedWords);
  } finally {
    await context.close();
  }
});

test('participants answer a matrix with the keyboard and learn the quiz solution only after closure', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Mina Facilitation'), registerByApi(reader, 'Sam Participation')]);
    const [boardId, ownerHeaders, readerHeaders] = await Promise.all([
      createBoardByApi(page, 'Croiser les avis'), accountHeaders(page), accountHeaders(reader),
    ]);
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const path = `/api/boards/${boardId}/activities`;
    const [ownerPanel, readerPanel] = await Promise.all([openActivities(page, boardId), openActivities(reader, boardId, openWorkshopEntry)]);

    const matrixPrompt = 'Où faut-il investir le prochain effort ?';
    await startActivity(ownerPanel, 'matrix', matrixPrompt, async panel => {
      for (const [label, value] of [['Ligne 1', 'Produit'], ['Ligne 2', 'Équipe'], ['Colonne 1', 'Aujourd’hui'], ['Colonne 2', 'Demain']]) {
        await panel.getByRole('textbox', { name: label, exact: true }).fill(value);
      }
    });
    await expect(readerPanel.getByText(matrixPrompt, { exact: true })).toBeVisible();
    const readerCell = readerPanel.getByRole('radio', { name: 'Produit – Demain', exact: true });
    await readerCell.focus();
    await readerCell.press('Space');
    await expect(readerCell).toBeChecked();
    await submitResponse(readerPanel);
    await ownerPanel.getByRole('radio', { name: 'Équipe – Aujourd’hui', exact: true }).check();
    await submitResponse(ownerPanel);
    expect(await readActivity(page, path, ownerHeaders)).toMatchObject({ kind: 'matrix', active: true, results: null,
      myResponse: { value: { row: 1, column: 0 } } });
    expect(await readActivity(reader, path, readerHeaders)).toMatchObject({ myResponse: { value: { row: 0, column: 1 } }, results: null });
    await button(ownerPanel, 'Clore l’activité').click();
    const matrixResults = activityResults(readerPanel).getByRole('table', { name: 'Comptage des réponses' });
    await expect(matrixResults.getByRole('row', { name: /Produit/u }).getByRole('cell')).toHaveText(['0', '1']);
    await expect(matrixResults.getByRole('row', { name: /Équipe/u }).getByRole('cell')).toHaveText(['1', '0']);
    expect((await readActivity(reader, path, readerHeaders)).results).toEqual({ responseCount: 2, entries: [], matrix: [[0, 1], [1, 0]] });

    const quizPrompt = 'Quelle est la capitale de la Belgique ?';
    await startActivity(ownerPanel, 'quiz', quizPrompt, async panel => {
      await panel.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Bruges');
      await panel.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Bruxelles');
      await panel.getByRole('combobox', { name: 'Réponse correcte', exact: true }).selectOption('2');
    });
    await expect(readerPanel.getByText(quizPrompt, { exact: true })).toBeVisible();
    await readerPanel.getByRole('radio', { name: 'Bruxelles', exact: true }).check();
    await submitResponse(readerPanel);
    await ownerPanel.getByRole('radio', { name: 'Bruges', exact: true }).check();
    await submitResponse(ownerPanel);
    await expect(readerPanel.getByText(/^Bonne réponse/u)).toHaveCount(0);
    const open = await readActivity(reader, path, readerHeaders);
    expect(open.settings).toEqual({ options: ['Bruges', 'Bruxelles'] });
    expect(open.results).toBeNull();
    expect((await readActivity(page, path, ownerHeaders)).settings).toEqual(open.settings);

    await button(ownerPanel, 'Clore l’activité').click();
    await expect(activityResults(readerPanel).getByText(/Bonne réponse · Bruxelles \(1\/2\)/u)).toBeVisible();
    expect((await readActivity(reader, path, readerHeaders)).results).toEqual({ responseCount: 2,
      entries: [{ label: 'Bruges', count: 1 }, { label: 'Bruxelles', count: 1 }], correctOption: 2, correctCount: 1 });
    const reopened = await openActivities(reader, boardId, openWorkshopEntry);
    await expect(activityResults(reopened).getByText(/Bonne réponse · Bruxelles \(1\/2\)/u)).toBeVisible();
  } finally {
    await context.close();
  }
});
