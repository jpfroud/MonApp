import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, expectedDownloadFilename } from './support.mjs';

const viewName = 'Table des cartes';
const card = (text, fields) => ({ id: randomUUID(), type: 'card', x: 40, y: 60, w: 228, h: 125, text, ...fields });
const cards = view => view.getByRole('table', { name: 'Cartes du tableau', exact: true });
const edit = (view, field, title) => view.getByRole('button', { name: `Modifier ${field} de ${title}`, exact: true });
const save = view => view.getByRole('button', { name: 'Enregistrer la cellule', exact: true });
const description = view => view.getByRole('textbox', { name: 'Description', exact: true });
const estimate = view => view.getByRole('spinbutton', { name: 'Estimation', exact: true });

async function importCards(owner, name, objects) {
  const response = await owner.request.post('/api/boards/import', { data: { name, objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function snapshot(owner, boardId) {
  const response = await owner.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openTable(page, boardId) {
  if (boardId) {
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  }
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await page.getByRole('button', { name: viewName, exact: true }).click();
  const view = page.getByRole('dialog', { name: viewName, exact: true });
  await expect(cards(view)).toBeVisible();
  return view;
}

async function saveCell(view) {
  await save(view).click();
  await expect(view.getByRole('status').filter({ hasText: 'Cellule enregistrée.' })).toHaveCount(1);
}

test('the card table shares edits, summarizes filtered cards and exports a safe CSV', async ({ page, browser, baseURL, browserName }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const editorName = 'Amel Responsable';
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Lina Propriétaire'), registerByApi(editor, editorName), registerByApi(reader, 'Noé Lecteur'),
    ]);
    const kickoff = card('Équipe régionale', { cardStatus: 'doing', cardEstimate: 0, cardDescription: '=1+1' });
    const review = card('Relire le compte rendu', { x: 320, cardStatus: 'done', cardEstimate: 8, cardDescription: 'Faire relire le document' });
    const boardId = await importCards(page, 'Suivi des livrables', [kickoff, review]);
    await grantByApi(page, boardId, editorEmail, 'editor');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const [writeView, readView] = await Promise.all([openTable(editor, boardId), openTable(reader, boardId)]);
    const readCards = cards(readView);
    await expect(edit(readView, 'la description', review.text)).toHaveCount(0);
    await expect(readCards.getByRole('cell', { name: '0', exact: true })).toBeVisible();

    await readView.getByRole('combobox', { name: 'Grouper', exact: true }).selectOption('status');
    await expect(readCards.locator('tbody').filter({ hasText: 'En cours · 1' }).getByRole('rowheader', { name: kickoff.text, exact: true })).toBeVisible();
    await expect(readCards.locator('tbody').filter({ hasText: 'Terminé · 1' }).getByRole('rowheader', { name: review.text, exact: true })).toBeVisible();
    const result = readView.getByLabel('Résultat du calcul', { exact: true });
    await readView.getByRole('combobox', { name: 'Calcul des estimations', exact: true }).selectOption('mean');
    await expect(result).toHaveText('4 points');
    await readView.getByRole('combobox', { name: 'État', exact: true }).selectOption('done');
    await expect(readCards.getByRole('rowheader', { name: kickoff.text, exact: true })).toHaveCount(0);
    await expect(result).toHaveText('8 points');
    await readView.getByRole('combobox', { name: 'État', exact: true }).selectOption('');

    await edit(writeView, 'l’estimation', review.text).click();
    await expect(estimate(writeView)).toHaveValue('8');
    await estimate(writeView).fill('10');
    await saveCell(writeView);
    await expect(result).toHaveText('5 points');

    const changedDescription = 'Échéance corrigée';
    await edit(writeView, 'la description', review.text).click();
    await description(writeView).fill(changedDescription);
    await saveCell(writeView);
    await expect(readCards.getByRole('cell', { name: changedDescription, exact: true })).toBeVisible();

    const changedTitle = 'Compte rendu final';
    await edit(writeView, 'le titre', review.text).click();
    await writeView.getByRole('textbox', { name: 'Titre', exact: true }).fill(changedTitle);
    await saveCell(writeView);
    await expect(readCards.getByRole('rowheader', { name: changedTitle, exact: true })).toBeVisible();

    const query = readView.getByRole('searchbox', { name: 'Rechercher des cartes', exact: true });
    await query.fill('equipe');
    await expect(readCards.getByRole('rowheader', { name: kickoff.text, exact: true })).toBeVisible();
    await expect(readCards.getByRole('rowheader', { name: changedTitle, exact: true })).toHaveCount(0);
    await query.fill('echeance');
    await expect(readCards.getByRole('rowheader', { name: changedTitle, exact: true })).toBeVisible();
    await expect(readCards.getByRole('rowheader', { name: kickoff.text, exact: true })).toHaveCount(0);
    await expect(result).toHaveText('10 points');

    await writeView.getByRole('button', { name: `Afficher ${changedTitle} sur le canevas`, exact: true }).click();
    await expect(writeView).toHaveCount(0);
    const properties = editor.getByRole('complementary', { name: 'Propriétés', exact: true });
    await expect(properties.getByText(changedDescription, { exact: true })).toBeVisible();
    await expect(properties.getByText('Estimation · 10 points', { exact: true })).toBeVisible();
    const { members } = await snapshot(page, boardId);
    const assigneeId = members.find(member => member.name === editorName).userId;
    await properties.getByRole('combobox', { name: 'Responsable', exact: true }).selectOption(assigneeId);
    await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.id === review.id)).toMatchObject({
      text: changedTitle, cardDescription: changedDescription, cardEstimate: 10, cardAssigneeId: assigneeId,
    });

    const exportView = await openTable(editor);
    const [download] = await Promise.all([
      editor.waitForEvent('download'), exportView.getByRole('button', { name: 'Exporter les cartes en CSV', exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename('Suivi des livrables-cartes.csv', browserName));
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.replace(/^\uFEFF/u, '').split('\r\n')[0]).toBe('"Titre","Description","État","Priorité","Début","Échéance","Estimation"');
    expect(csv).toContain(`"${kickoff.text}","'=1+1"`);
    expect(csv).toContain(`"${changedTitle}","${changedDescription}"`);
    for (const privateValue of [boardId, kickoff.id, review.id, assigneeId, editorName, editorEmail]) {
      expect(csv).not.toContain(privateValue);
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('keeping a conflicting card-table draft preserves another editor’s estimate', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [first, second] = await Promise.all(contexts.map(context => context.newPage()));
    const [, firstEmail, secondEmail] = await Promise.all([
      registerByApi(page, 'Lina Propriétaire'), registerByApi(first, 'Alex Éditeur'), registerByApi(second, 'Mika Éditeur'),
    ]);
    const review = card('Relire la proposition', { cardDescription: 'Version initiale', cardEstimate: 8 });
    const boardId = await importCards(page, 'Relecture partagée', [review]);
    await grantByApi(page, boardId, firstEmail, 'editor');
    await grantByApi(page, boardId, secondEmail, 'editor');
    const [mine, theirs] = await Promise.all([openTable(first, boardId), openTable(second, boardId)]);
    await Promise.all([edit(mine, 'la description', review.text).click(), edit(theirs, 'la description', review.text).click()]);
    await expect(description(mine)).toHaveValue(review.cardDescription);
    await description(mine).fill('Mon texte à conserver');
    await description(theirs).fill('Révision de Mika');
    await saveCell(theirs);

    const conflict = mine.getByRole('alert').filter({ hasText: 'Cette cellule a changé pendant votre saisie' });
    await expect(conflict).toBeVisible();
    await expect(description(mine)).toHaveValue('Mon texte à conserver');
    await expect(save(mine)).toBeDisabled();
    await edit(theirs, 'l’estimation', review.text).click();
    await estimate(theirs).fill('13');
    await saveCell(theirs);
    await expect(edit(mine, 'l’estimation', review.text)).toHaveText('13');

    await conflict.getByRole('button', { name: 'Garder ma saisie', exact: true }).click();
    await expect(description(mine)).toHaveValue('Mon texte à conserver');
    await saveCell(mine);
    await expect(edit(theirs, 'la description', review.text)).toHaveText('Mon texte à conserver');
    const { objects } = await snapshot(page, boardId);
    expect(objects).toMatchObject([{ ...review, cardDescription: 'Mon texte à conserver', cardEstimate: 13 }]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
