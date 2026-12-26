import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, chooseLibraryImport, showObjectProperties } from './support.mjs';

const boardName = 'Préparation de la livraison';
const importPath = '/api/boards/import';
const actorName = 'Équipe cliente';
const updatedActor = 'Équipe cliente et qualité';
const diagram = `sequenceDiagram
actor Client as ${actorName}
actor Service as Service recettes
Client->>Service: Préparer la livraison
Service-->>Client: Confirmer le délai
Service->>Service: Consigner le résultat
Note over Client,Service: Vérifier les deux parcours
Note right of Service: Conserver le reçu`;

const button = (view, name) => view.getByRole('button', { name, exact: true });
const propertiesText = page => page.getByRole('complementary', { name: 'Propriétés', exact: true })
  .getByRole('textbox', { name: 'Texte', exact: true });

async function matchingBoards(page) {
  const response = await page.request.get('/api/boards');
  expect(response.status()).toBe(200);
  const { boards } = await response.json();
  return boards.filter(board => board.name === boardName).map(board => board.id);
}

async function captureLostImportReceipt(page) {
  await page.evaluate(path => {
    const fetchOriginal = window.fetch.bind(window);
    window.sequenceImportReceipts = [];
    window.fetch = async (url, options) => {
      const response = await fetchOriginal(url, options);
      if (new URL(url, location.href).pathname !== path || options?.method !== 'POST') return response;
      const { board } = await response.clone().json();
      window.sequenceImportReceipts.push({ payload: JSON.parse(options.body), status: response.status, board });
      if (window.sequenceImportReceipts.length === 1) throw new TypeError('Réponse d’import perdue dans la recette.');
      return response;
    };
  }, importPath);
}

test('a sequence preview opens one editable private board after retrying a lost import receipt', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Alex Recette'), registerByApi(reader, 'Nour Consulte')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.bringToFront();
    const boardWrites = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && path.startsWith('/api/boards')) boardWrites.push(path);
    });

    await chooseLibraryImport(page, 'Mermaid');
    const dialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
    const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
    const preview = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
    const create = button(dialog, 'Créer le tableau');
    await dialog.getByLabel('Nom du tableau', { exact: true }).fill(boardName);

    await source.fill('sequenceDiagram\n%%{init: {"theme":"dark"}}%%\nactor Client');
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('alert')).toHaveText(/^Ligne 2 — Les directives /u);
    await expect(preview).toHaveCount(0);
    await expect(create).toBeDisabled();

    await source.fill(diagram);
    await button(dialog, 'Prévisualiser').click();
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(dialog.getByRole('status')).toHaveText(/2 participants.*3 messages.*2 notes/u);
    expect(boardWrites).toEqual([]);
    expect(await matchingBoards(page)).toEqual([]);

    const previewUrl = await preview.getAttribute('src');
    await captureLostImportReceipt(page);
    const receipts = () => page.evaluate(() => window.sequenceImportReceipts);
    await create.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(create).toBeEnabled();
    await expect(preview).toHaveAttribute('src', previewUrl);
    const first = (await receipts()).at(0);
    expect(first).toMatchObject({ status: 201, payload: { name: boardName, importId: expect.stringMatching(/^[0-9a-f-]{36}$/iu) },
      board: { name: boardName, role: 'owner' } });
    expect(first.board.organizationId).toBeUndefined();
    const { id } = first.board;
    expect(await matchingBoards(page)).toEqual([id]);

    await create.click();
    await expect(page).toHaveURL(url => url.searchParams.get('board') === id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await receipts()).toEqual([first, first]);
    expect(boardWrites).toEqual([importPath, importPath]);
    expect(await matchingBoards(page)).toEqual([id]);

    const boardPath = `/api/boards/${id}`;
    expect((await reader.request.get(boardPath)).status()).toBe(404);
    const saved = await page.request.get(boardPath);
    expect(saved.status()).toBe(200);
    const original = await saved.json();
    expect(original.revision).toBe(0);
    const byText = text => original.objects.find(object => object.text === text);
    const actor = byText(actorName);
    expect(actor).toMatchObject({ type: 'ellipse' });
    expect(byText('Service recettes')).toMatchObject({ type: 'ellipse' });
    expect(byText('Préparer la livraison')).toMatchObject({ type: 'connector' });
    expect(byText('Confirmer le délai')).toMatchObject({ type: 'connector', linePattern: 'dashed' });
    const self = byText('Consigner le résultat');
    expect(self).toMatchObject({ type: 'connector', fromId: expect.any(String), toId: expect.any(String) });
    expect(self.toId).toBe(self.fromId);
    expect(byText('Vérifier les deux parcours')).toMatchObject({ type: 'rect' });
    expect(byText('Conserver le reçu')).toMatchObject({ type: 'rect' });

    await grantByApi(page, id, readerEmail, 'viewer');
    const actorUrl = `/?board=${id}#object=${actor.id}`;
    await Promise.all([page.goto(actorUrl), reader.goto(actorUrl)]);
    await Promise.all([page, reader].map(tab => expect(tab.locator('#connection-status')).toContainText('En direct')));
    for (const tab of [page, reader]) {
      await tab.bringToFront();
      await expect(tab.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
      await showObjectProperties(tab);
    }
    await page.bringToFront();
    const ownerText = propertiesText(page);
    const readerText = propertiesText(reader);
    await Promise.all([expect(ownerText).toHaveValue(actorName), expect(readerText).toHaveValue(actorName)]);
    await expect(readerText).not.toBeEditable();
    await ownerText.fill(updatedActor);
    await ownerText.blur();
    await expect(readerText).toHaveValue(updatedActor);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader);
    await expect(readerText).toHaveValue(updatedActor);
    const reloaded = await reader.request.get(boardPath);
    expect(reloaded.status()).toBe(200);
    const current = await reloaded.json();
    expect(current.revision).toBe(1);
    expect(current.objects).toEqual(original.objects.map(object => object.id === actor.id ? { ...object, text: updatedActor } : object));
  } finally {
    await context.close();
  }
});
