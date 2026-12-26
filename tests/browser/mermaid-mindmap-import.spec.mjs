import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { mindMapBranchStyles } from '../../server/mind-map-branch-style.mjs';
import { chooseLibraryImport, createBoardByApi, grantByApi, registerByApi, selectFromSearch, openExport, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const diagram = 'mindmap\n  root((Atelier))\n    Hypothèses & besoins\n      Risques\n    décision[Décision]';
const importPath = '/api/boards/import';
const insertionTitle = 'Insérer un diagramme Mermaid';

async function snapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

function expectTree(objects) {
  expect(objects).toHaveLength(4);
  const [root, first, leaf, second] = objects;
  expect(objects.map(object => object.type)).toEqual(['rect', 'rect', 'rect', 'rect']);
  expect(objects.map(object => object.text)).toEqual(['Atelier', 'Hypothèses & besoins', 'Risques', 'Décision']);
  expect(objects.map(object => object.mindMapParentId)).toEqual([null, root.id, first.id, root.id]);
  expect(root.shape).toBe('ellipse');
  expect(second.shape).toBe('rectangle');
  expect(leaf.x).toBeGreaterThan(first.x);
}

async function preview(dialog) {
  await button(dialog, 'Prévisualiser').click();
  await expect(dialog.getByRole('status')).toHaveText('4 nœuds, 3 branches');
  const image = dialog.getByRole('img', { name: 'Aperçu du diagramme', exact: true });
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
}

test('a Mermaid mindmap file previews locally and creates a private native tree that survives reload', async ({ page, browser, baseURL }) => {
  const outsideContext = await browser.newContext({ baseURL });
  try {
    const outside = await outsideContext.newPage();
    await Promise.all([registerByApi(page, 'Noa Carte'), registerByApi(outside, 'Malo Sans accès')]);
    await page.goto('/');
    await chooseLibraryImport(page, 'Mermaid');
    const dialog = page.getByRole('dialog', { name: 'Importer un diagramme Mermaid', exact: true });
    await dialog.getByLabel('Nom du tableau', { exact: true }).fill('Arbre de décision');
    let writes = 0;
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === importPath) writes++;
    });
    const source = dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true });
    await source.fill('mindmap\nRacine\nAnother');
    await button(dialog, 'Prévisualiser').click();
    await expect(dialog.getByRole('alert')).toHaveText(/Ligne 3 — .*racine/u);
    await expect(button(dialog, 'Créer le tableau')).toBeDisabled();
    await dialog.getByLabel('Fichier Mermaid', { exact: true }).setInputFiles({
      name: 'atelier.mmd', mimeType: 'text/plain', buffer: Buffer.from(diagram),
    });
    await expect(source).toHaveValue(diagram);
    await preview(dialog);
    expect(writes).toBe(0);
    const [created] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === importPath),
      button(dialog, 'Créer le tableau').click(),
    ]);
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await expect(page).toHaveURL(new RegExp(`[?&]board=${board.id}(?:&|$)`, 'u'));
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const saved = await snapshot(page, board.id);
    expect(saved).toMatchObject({ board: { role: 'owner' }, revision: 0 });
    expectTree(saved.objects);
    expect((await outside.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
    expect(writes).toBe(1);
    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter en SVG');
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
    const svg = await readFile(await download.path(), 'utf8');
    // Chaque branche a sa couleur, la même dans l’export que sur le tableau.
    const strokes = [...svg.matchAll(/<path d="[^"]+" fill="none" stroke="(#[0-9a-f]{6})" stroke-width="2\.5"/gu)].map(([, stroke]) => stroke);
    const styles = mindMapBranchStyles(saved.objects);
    expect(strokes.sort()).toEqual(saved.objects.filter(object => object.mindMapParentId).map(({ id }) => styles.get(id).stroke).sort());
    expect(strokes).toHaveLength(3);
  } finally { await outsideContext.close(); }
});

test('mindmap insertion is one undoable change and the remapped nodes keep native editing', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Camille Édition'), registerByApi(reader, 'Val Lecture')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const id = await createBoardByApi(page, 'Plan de travail');
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([open(page, id), open(reader, id)]);
    const initial = await snapshot(reader, id);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Insérer et importer');
    await expect(button(reader, insertionTitle)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Insérer et importer');
    await button(page, insertionTitle).click();
    const dialog = page.getByRole('dialog', { name: insertionTitle, exact: true });
    await dialog.getByRole('textbox', { name: 'Source Mermaid', exact: true }).fill(diagram);
    await preview(dialog);
    expect((await snapshot(reader, id)).revision).toBe(initial.revision);
    await button(dialog, 'Insérer le diagramme').click();
    await expect(dialog).toHaveCount(0);
    const read = async () => {
      const state = await snapshot(reader, id);
      return state.objects.filter(object => Object.hasOwn(object, 'mindMapParentId'));
    };
    await expect.poll(async () => (await read()).length).toBe(4);
    const inserted = await read();
    expectTree(inserted);
    expect((await snapshot(reader, id)).revision).toBe(initial.revision + 4);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot(reader, id)).objects).toEqual(initial.objects);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await read()).length).toBe(4);
    const restored = await read();
    expectTree(restored);
    expect(restored.every(object => inserted.every(original => original.id !== object.id))).toBe(true);
    expect((await snapshot(reader, id)).revision).toBe(initial.revision + 12);

    await selectFromSearch(page, /^Atelier/u, { properties: true });
    const add = button(page, 'Ajouter un enfant');
    await add.focus();
    await page.keyboard.press('Space');
    const field = page.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.fill('Suivi');
    await field.press('Control+Enter');
    await expect.poll(async () => (await read()).find(object => object.text === 'Suivi')?.mindMapParentId).toBe(restored[0].id);
  } finally { await readerContext.close(); }
});
