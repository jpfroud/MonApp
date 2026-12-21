import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { createBoardByApi, grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup, expectedDownloadFilename } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialogFor = view => view.getByRole('dialog', { name: 'Document', exact: true });
const titleField = view => view.getByRole('textbox', { name: 'Titre du document', exact: true });
const blockField = (view, n) => view.getByRole('textbox', { name: `Texte du bloc ${n}`, exact: true });
const save = view => button(view, 'Enregistrer le document');

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openBoard(view, boardId, objectId) {
  await view.goto(`/?board=${boardId}${objectId ? `#object=${objectId}` : ''}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function openDocument(view, label = 'Modifier le document') {
  const properties = view.getByRole('complementary', { name: 'Propriétés', exact: true });
  await button(properties, label).click();
  const dialog = dialogFor(view);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function createDocument(view) {
  const canvas = view.getByTestId('board-canvas');
  await canvas.press('Control+k');
  const palette = view.getByRole('dialog', { name: 'Palette de commandes', exact: true });
  await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Document');
  await button(palette, 'Document').click();
  const area = await canvas.boundingBox();
  expect(area).toBeTruthy();
  await canvas.click({ position: { x: Math.round(area.width * .22), y: Math.round(area.height * .23) } });
  const editor = dialogFor(view);
  await expect(titleField(editor)).toBeFocused();
  return editor;
}

async function addBlock(editor, kind, index, text) {
  await editor.getByRole('combobox', { name: 'Type de bloc', exact: true }).selectOption(kind);
  await button(editor, 'Ajouter un bloc').press('Enter');
  const field = blockField(editor, index);
  await expect(field).toBeFocused();
  await field.fill(text);
}

async function download(view, trigger) {
  const [file] = await Promise.all([view.waitForEvent('download'), trigger.click()]);
  return { content: await readFile(await file.path(), 'utf8'), name: file.suggestedFilename() };
}

test('a keyboard-edited board document reaches a reader and keeps its exact portable content', async ({ browserName, page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Nora Rédactrice'), registerByApi(reader, 'Éli Lecteur')]);
    const boardId = await createBoardByApi(page, 'Documents de l’atelier');
    await grantByApi(page, boardId, email, 'viewer');
    await openBoard(page, boardId);
    const editor = await createDocument(page);
    await expect.poll(async () => (await snapshot(page, boardId)).objects).toMatchObject([{ type: 'document' }]);

    const title = 'Plans et décisions';
    const heading = 'Étapes à venir';
    const paragraph = '  Le texte <balise>& reste littéral.\n\nDeuxième ligne.';
    const task = 'Valider le jalon aubépine';
    const bullet = 'Relire la synthèse';
    await titleField(editor).fill(title);
    await addBlock(editor, 'paragraph', 1, paragraph);
    await addBlock(editor, 'checklist', 2, task);
    await editor.getByRole('checkbox', { name: 'Bloc 2 terminé', exact: true }).check();
    await addBlock(editor, 'heading', 3, heading);
    await addBlock(editor, 'bullet', 4, bullet);
    await addBlock(editor, 'paragraph', 5, 'Bloc temporaire');
    await button(editor, 'Supprimer le bloc 5').press('Enter');
    await expect(blockField(editor, 4)).toBeFocused();
    await expect(blockField(editor, 5)).toHaveCount(0);
    await button(editor, 'Monter le bloc 3').press('Enter');
    await expect(button(editor, 'Monter le bloc 2')).toBeFocused();
    await button(editor, 'Monter le bloc 2').press('Enter');
    await expect(blockField(editor, 1)).toHaveValue(heading);
    await expect(editor.getByRole('checkbox', { name: 'Bloc 3 terminé', exact: true })).toBeChecked();
    await blockField(editor, 1).press('Control+Enter');
    await expect(editor).toHaveCount(0);

    const committed = await snapshot(page, boardId);
    expect(committed.objects).toHaveLength(1);
    const [object] = committed.objects;
    const document = decodeBoardDocument(object.text);
    expect(document).toMatchObject({ title, blocks: [
      { kind: 'heading', text: heading }, { kind: 'paragraph', text: paragraph },
      { kind: 'checklist', text: task, checked: true }, { kind: 'bullet', text: bullet },
    ] });
    expect(new Set(document.blocks.map(block => block.id)).size).toBe(4);

    await openBoard(reader, boardId);
    await reader.keyboard.press('Control+f');
    const query = reader.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    const outline = reader.locator('.outline-list');
    for (const match of ['plans et decisions', 'jalon aubepine']) {
      await query.fill('aucune correspondance de recette');
      await expect(outline.getByRole('button')).toHaveCount(0);
      await query.fill(match);
      await expect(outline.getByText(title, { exact: true })).toBeVisible();
    }
    await query.press('Enter');

    const readonly = await openDocument(reader, 'Lire le document');
    const article = readonly.getByRole('article', { name: title, exact: true });
    await expect(article.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(await article.locator('p').textContent()).toBe(paragraph);
    await expect(article.locator('balise')).toHaveCount(0);
    const check = article.getByRole('checkbox', { name: task, exact: true });
    await expect(check).toBeChecked();
    await expect(check).toBeDisabled();
    await expect(article.getByText(bullet, { exact: true })).toBeVisible();
    await expect(titleField(readonly)).toHaveCount(0);
    await expect(save(readonly)).toHaveCount(0);

    const markdown = await download(reader, button(readonly, 'Exporter en Markdown'));
    expect(markdown.name).toBe(expectedDownloadFilename(`${title}.md`, browserName));
    expect(markdown.content).toContain(`# ${title}\n\n## ${heading}`);
    expect(markdown.content).toContain('\\<balise\\>\\&');
    expect(markdown.content).not.toContain('<balise>');
    expect(markdown.content).toContain(`- [x] ${task}\n- ${bullet}`);

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Exporter');
    const archive = JSON.parse((await download(page, button(page, 'Exporter le tableau (JSON)'))).content);
    expect(archive).toMatchObject({ revision: committed.revision, objects: [{ id: object.id, type: 'document', text: object.text }] });
    expect(decodeBoardDocument(archive.objects[0].text)).toEqual(document);
  } finally {
    await context.close();
  }
});

test('another editor’s document update leaves a draft until the owner explicitly saves it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Nora Rédactrice'), registerByApi(peer, 'Mika Éditeur')]);
    const original = { title: 'Relecture', blocks: [{ id: randomUUID(), kind: 'paragraph', text: 'Version initiale' }] };
    const object = { id: randomUUID(), type: 'document', x: 30, y: 50, w: 430, h: 278, text: encodeBoardDocument(original) };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Relecture à deux', objects: [object] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'editor');
    const before = await snapshot(page, board.id);
    await Promise.all([openBoard(page, board.id, object.id), openBoard(peer, board.id, object.id)]);
    const [mine, theirs] = await Promise.all([openDocument(page), openDocument(peer)]);
    await expect(titleField(mine)).toHaveValue(original.title);
    await expect(blockField(theirs, 1)).toHaveValue(original.blocks[0].text);

    const draftTitle = 'Relecture validée';
    const draftText = 'Texte de mon brouillon';
    const remoteText = 'Version de Mika';
    await titleField(mine).fill(draftTitle);
    await blockField(mine, 1).fill(draftText);
    await blockField(theirs, 1).fill(remoteText);
    await save(theirs).click();
    await expect(theirs).toHaveCount(0);

    await expect(mine.getByText('Le document a changé sur le tableau. Votre brouillon est encore dans l’éditeur.', { exact: true })).toBeVisible();
    await expect(save(mine)).toBeDisabled();
    await expect(titleField(mine)).toHaveValue(draftTitle);
    await expect(blockField(mine, 1)).toHaveValue(draftText);
    await button(mine, 'Conserver mon document').click();
    await expect(titleField(mine)).toBeFocused();
    await expect(save(mine)).toBeEnabled();
    const remote = { ...original, blocks: [{ ...original.blocks[0], text: remoteText }] };
    expect(await snapshot(page, board.id)).toMatchObject({ revision: before.revision + 1, objects: [{ ...object, text: encodeBoardDocument(remote) }] });

    await save(mine).click();
    await expect(mine).toHaveCount(0);
    const resolved = { title: draftTitle, blocks: [{ ...original.blocks[0], text: draftText }] };
    expect(await snapshot(page, board.id)).toMatchObject({ revision: before.revision + 2, objects: [{ ...object, text: encodeBoardDocument(resolved) }] });
    const updated = await openDocument(peer);
    await expect(titleField(updated)).toHaveValue(draftTitle);
    await expect(blockField(updated, 1)).toHaveValue(draftText);
  } finally {
    await context.close();
  }
});
