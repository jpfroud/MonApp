import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { decodeBoardDocument } from '../../server/board-document.mjs';
import { wordFixture, wordSample } from './fixtures/word.mjs';
import { grantByApi, openFacilitation, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const label = 'Importer un document Word';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = view => view.getByRole('dialog', { name: label, exact: true });
const docx = (options = {}) => ({ name: 'compte-rendu-synthetique.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: wordFixture(options) });

async function open(view, boardId) {
  await view.goto('/?board=' + boardId);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function snapshot(view, boardId) {
  const response = await view.request.get('/api/boards/' + boardId);
  expect(response.status()).toBe(200);
  return response.json();
}

async function showImport(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Insérer et importer');
  await button(view, label).click();
  await expect(dialog(view).getByLabel('Fichier Word', { exact: true })).toBeVisible();
}

test('Word import previews literal editable text before an undoable insertion in the assigned workshop frame', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await editorContext.newPage();
    const editorName = 'Nora Atelier';
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire de recette'), registerByApi(editor, editorName)]);
    const assigned = { id: randomUUID(), type: 'frame', x: 120, y: 180, w: 520, h: 380, text: 'Zone de livraison' };
    const other = { id: randomUUID(), type: 'frame', x: 1000, y: 120, w: 530, h: 380, text: 'Groupe voisin' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Documents en groupes', objects: [assigned, other] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    await open(editor, board.id);
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Insérer et importer');
    await expect(button(editor, label)).toHaveCount(0);

    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of [assigned, other]) await groups.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de ' + editorName, exact: true }).selectOption(assigned.id);
    await button(groups, 'Démarrer les groupes').click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();

    await showImport(editor);
    const form = dialog(editor);
    const file = form.getByLabel('Fichier Word', { exact: true });
    const insert = button(form, 'Insérer le document');
    const preview = form.getByRole('region', { name: 'Aperçu du document', exact: true });
    await file.setInputFiles(docx());
    await expect(preview.getByRole('heading', { name: wordSample.title, exact: true })).toBeVisible();
    await expect(insert).toBeEnabled();

    for (const [options, error] of [
      [{ hidden: true }, /masqués/u],
      [{ external: true }, /contenus actifs/u],
      [{ dtd: true }, /déclarations XML actives/u],
    ]) {
      await file.setInputFiles(docx(options));
      await expect(form.getByRole('alert')).toHaveText(error);
      await expect(preview).toHaveCount(0);
      await expect(insert).toBeDisabled();
    }
    expect((await snapshot(page, board.id)).revision).toBe(0);

    await file.setInputFiles(docx({ legacy: true }));
    await expect(preview.getByRole('heading', { name: wordSample.title, exact: true })).toBeVisible();
    await expect(preview.getByRole('heading', { name: wordSample.heading, exact: true })).toBeVisible();
    await expect(preview.locator('p')).toContainText('Texte <table> & suivi.');
    await expect(preview.locator('table')).toHaveCount(0);
    expect((await snapshot(page, board.id)).revision).toBe(0);
    await button(form, 'Annuler').click();
    await expect(form).toHaveCount(0);
    await expect(button(editor, 'Options du tableau')).toBeFocused();
    expect((await snapshot(page, board.id)).revision).toBe(0);

    await showImport(editor);
    await file.setInputFiles(docx());
    await expect(insert).toBeEnabled();
    await insert.click();
    await expect(form).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page, board.id)).revision).toBe(1);
    const state = await snapshot(page, board.id);
    const inserted = state.objects.find(object => object.type === 'document');
    expect(inserted).toMatchObject({ frameParentId: assigned.id, w: 405, h: 300 });
    expect(inserted.x).toBeGreaterThanOrEqual(assigned.x);
    expect(inserted.y).toBeGreaterThanOrEqual(assigned.y);
    expect(inserted.x + inserted.w).toBeLessThanOrEqual(assigned.x + assigned.w);
    expect(inserted.y + inserted.h).toBeLessThanOrEqual(assigned.y + assigned.h);
    const content = decodeBoardDocument(inserted.text);
    expect(content.title).toBe(wordSample.title);
    expect(content.blocks.map(({ kind, text }) => ({ kind, text }))).toEqual([
      { kind: 'heading', text: wordSample.heading }, { kind: 'paragraph', text: wordSample.paragraph },
    ]);

    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot(page, board.id)).objects.filter(object => object.type === 'document').length).toBe(0);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await snapshot(page, board.id)).revision).toBe(3);
    const restored = (await snapshot(page, board.id)).objects.find(object => object.type === 'document');
    expect(restored).toMatchObject({ type: 'document', text: inserted.text, frameParentId: assigned.id });
    await button(groups, 'Terminer les groupes').click();
    await grantByApi(page, board.id, email, 'viewer');
    await editor.goto('/?board=' + board.id + '#object=' + restored.id);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(editor);
    const properties = editor.getByRole('complementary', { name: 'Propriétés', exact: true });
    await button(properties, 'Lire le document').click();
    const reader = editor.getByRole('dialog', { name: 'Document', exact: true });
    await expect(reader.getByRole('heading', { name: wordSample.title, exact: true })).toBeVisible();
    await expect(reader.getByRole('heading', { name: wordSample.heading, exact: true })).toBeVisible();
    await expect(button(reader, 'Enregistrer le document')).toHaveCount(0);
  } finally { await editorContext.close(); }
});
