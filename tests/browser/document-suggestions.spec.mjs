import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const titleField = scope => scope.getByRole('textbox', { name: 'Titre du document', exact: true });
const paragraphField = scope => scope.getByRole('textbox', { name: 'Texte du bloc 1', exact: true });

async function openDocument(page, url, readOnly = false) {
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await button(properties, readOnly ? 'Lire le document' : 'Modifier le document').click();
  const dialog = page.getByRole('dialog', { name: 'Document', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openSuggestions(dialog) {
  await button(dialog, 'Suggestions').click();
  const panel = dialog.getByRole('region', { name: 'Suggestions', exact: true });
  await expect(panel.getByRole('combobox', { name: 'Partie du document', exact: true })).toBeVisible();
  return panel;
}

test('an editor accepts a live suggestion and retries a lost receipt without publishing twice', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [reviewer, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const author = 'Camille Rédaction';
    const [, reviewerEmail, readerEmail] = await Promise.all([
      registerByApi(page, author), registerByApi(reviewer, 'Sam Révision'), registerByApi(reader, 'Noé Lecture'),
    ]);
    const original = {
      title: 'Compte rendu de l’atelier',
      blocks: [{ id: randomUUID(), kind: 'paragraph', text: 'La décision reste à préciser.' }],
    };
    const object = { id: randomUUID(), type: 'document', x: 30, y: 50, w: 430, h: 278, text: encodeBoardDocument(original) };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Relecture avec propositions', objects: [object] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await Promise.all([
      grantByApi(page, board.id, reviewerEmail, 'editor'), grantByApi(page, board.id, readerEmail, 'viewer'),
    ]);
    const hints = [];
    reviewer.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(String(payload));
        if (event.type === 'document-suggestions-changed') hints.push(event);
      });
    });
    const url = `/?board=${board.id}#object=${object.id}`;
    const [writerDialog, reviewDialog, readerDialog] = await Promise.all([
      openDocument(page, url), openDocument(reviewer, url), openDocument(reader, url, true),
    ]);
    const reading = readerDialog.getByRole('article', { name: original.title, exact: true });
    const newText = 'La décision est publiée pour le groupe.';
    await expect(reading.getByText(original.blocks[0].text, { exact: true })).toBeVisible();
    await expect(button(readerDialog, 'Suggestions')).toHaveCount(0);

    const localTitle = 'Brouillon de titre gardé dans l’éditeur';
    await titleField(reviewDialog).fill(localTitle);
    const reviewPanel = await openSuggestions(reviewDialog);
    await expect(reviewPanel.getByText('Aucune proposition en attente.', { exact: true })).toBeVisible();
    const writerPanel = await openSuggestions(writerDialog);
    await writerPanel.getByRole('combobox', { name: 'Partie du document', exact: true }).selectOption({ label: 'Texte du bloc 1' });
    const suggestion = writerPanel.getByRole('textbox', { name: 'Nouveau texte', exact: true });
    await expect(suggestion).toHaveValue(original.blocks[0].text);
    await suggestion.fill(newText);
    await button(writerDialog, 'Modifier').click();
    await expect(paragraphField(writerDialog)).toHaveValue(original.blocks[0].text);
    await openSuggestions(writerDialog);
    await expect(suggestion).toHaveValue(newText);
    await expect(writerPanel.getByRole('combobox', { name: 'Partie du document', exact: true })).toHaveValue(`block-${original.blocks[0].id}`);
    await button(writerPanel, 'Envoyer la proposition').press('Enter');

    const incoming = reviewPanel.getByRole('article', { name: `Proposition de ${author}`, exact: true });
    await expect(incoming.getByText(newText, { exact: true })).toBeVisible();
    expect(hints).toContainEqual({ type: 'document-suggestions-changed', objectId: object.id });
    const authored = writerPanel.getByRole('article', { name: `Proposition de ${author}`, exact: true });
    await expect(button(authored, 'Retirer')).toBeVisible();
    await expect(button(incoming, 'Retirer')).toHaveCount(0);
    await expect(reading.getByText(original.blocks[0].text, { exact: true })).toBeVisible();
    await expect(reading.getByText(newText, { exact: true })).toHaveCount(0);

    const boardPath = `/api/boards/${board.id}`;
    const suggestionPath = `${boardPath}/document-suggestions/${object.id}`;
    const revision = async () => {
      const response = await reader.request.get(boardPath);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).revision;
    };
    const before = await revision();
    await reviewer.evaluate(path => {
      const fetchOriginal = window.fetch.bind(window);
      window.suggestionReceipts = [];
      window.fetch = async (url, init) => {
        const response = await fetchOriginal(url, init);
        if (new URL(url, location.href).pathname !== path || init?.method !== 'POST') return response;
        const body = JSON.parse(init.body);
        if (body.action !== 'accept') return response;
        const account = new Headers(init.headers).get('X-MonApp-Account');
        window.suggestionReceipts.push({ body, account, status: response.status, data: await response.clone().json() });
        if (window.suggestionReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette.');
        return response;
      };
    }, suggestionPath);
    await button(incoming, 'Accepter').press('Enter');
    const retry = button(reviewPanel, 'Réessayer la demande');
    await expect(retry).toBeEnabled();
    await expect(incoming).toHaveCount(0);
    await expect(authored).toHaveCount(0);
    await expect(reading.getByText(newText, { exact: true })).toBeVisible();
    await expect(reading.getByText(original.blocks[0].text, { exact: true })).toHaveCount(0);
    await expect(reading.getByText(localTitle, { exact: true })).toHaveCount(0);
    const receipts = () => reviewer.evaluate(() => window.suggestionReceipts);
    const [committed, extra] = await receipts();
    expect(extra).toBeUndefined();
    expect(committed).toMatchObject({
      status: 200, data: { receipt: { id: committed.body.id, status: 'accepted', revision: before + 1 }, changed: true },
    });
    expect(await revision()).toBe(before + 1);

    await retry.click();
    await expect(reviewPanel.getByText('Proposition acceptée. Le document a été mis à jour.', { exact: true })).toBeVisible();
    expect(await receipts()).toEqual([committed, { ...committed, data: { receipt: committed.data.receipt, changed: false } }]);
    await expect(retry).toHaveCount(0);
    expect(await revision()).toBe(before + 1);

    await button(reviewDialog, 'Modifier').click();
    await expect(titleField(reviewDialog)).toHaveValue(localTitle);
    await expect(button(reviewDialog, 'Enregistrer le document')).toBeDisabled();
    await button(reviewDialog, 'Charger le document actuel').press('Enter');
    await expect(titleField(reviewDialog)).toHaveValue(original.title);
    await expect(paragraphField(reviewDialog)).toHaveValue(newText);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
