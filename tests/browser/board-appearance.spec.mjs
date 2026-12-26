import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApi, openExport, showBoardOptionsGroup } from './support.mjs';

const options = view => view.getByRole('button', { name: 'Options du tableau', exact: true });
const stage = view => view.locator('#board-app .canevif-canvas');
const night = view => view.getByRole('button', { name: 'Nuit', exact: true });
const grid = view => view.getByRole('combobox', { name: 'Motif de la grille', exact: true });
const snap = view => view.getByRole('checkbox', { name: 'Aligner les gestes sur la grille', exact: true });
const nightColor = 'rgb(23, 27, 35)';

async function appearance(view) {
  await options(view).click();
  await showBoardOptionsGroup(view, 'Affichage');
  await view.getByRole('button', { name: 'Apparence du tableau', exact: true }).click();
  const dialog = view.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
  await expect(grid(dialog)).toBeVisible();
  return dialog;
}

async function openBoard(view, id) {
  await view.goto(`/?board=${id}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function importBoard(view, data) {
  const response = await view.request.post('/api/boards/import', { data });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function snapshot(view, id) {
  const response = await view.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

test('the shared board surface updates live and round-trips while grid settings remain personal', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Mina Responsable'), registerByApi(editor, 'Eli Éditeur'), registerByApi(reader, 'Sofia Lectrice'),
    ]);
    const name = 'Revue du tableau';
    const note = { id: randomUUID(), type: 'sticky', x: 32, y: 48, w: 184, h: 132, text: 'Comparer les réglages affichés', color: '#fff4b8' };
    const id = await importBoard(page, { name, objects: [note] });
    const before = await snapshot(page, id);
    await grantByApi(page, id, editorEmail, 'editor');
    await grantByApi(page, id, readerEmail, 'viewer');
    await Promise.all([page, editor, reader].map(view => openBoard(view, id)));

    await expect(stage(reader)).toHaveCSS('background-color', 'rgb(242, 245, 249)');
    const readerDialog = await appearance(reader);
    await expect(night(readerDialog)).toBeDisabled();
    await expect(readerDialog.getByRole('button', { name: 'Brume', exact: true })).toBeDisabled();
    await expect(grid(readerDialog)).toHaveValue('dots');
    await grid(readerDialog).selectOption('none');
    // Masquer la grille n’empêche pas de s’y aligner.
    await expect(snap(readerDialog)).not.toBeChecked();
    await snap(readerDialog).check();

    const editorDialog = await appearance(editor);
    await expect(grid(editorDialog)).toHaveValue('dots');
    await night(editorDialog).click();
    await expect(stage(reader)).toHaveCSS('background-color', nightColor);
    await expect(night(readerDialog)).toHaveAttribute('aria-pressed', 'true');
    await expect(night(readerDialog)).toBeDisabled();
    await expect(stage(page)).toHaveCSS('background-color', nightColor);
    await expect(grid(readerDialog)).toHaveValue('none');

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(stage(reader)).toHaveCSS('background-color', nightColor);
    await appearance(reader);
    await expect(grid(readerDialog)).toHaveValue('none');
    await expect(snap(readerDialog)).toBeChecked();
    await expect(grid(editorDialog)).toHaveValue('dots');
    const after = await snapshot(page, id);
    expect(after.board.background).toBe('night');
    expect(after.revision).toBe(before.revision);
    expect(after.objects).toEqual(before.objects);

    await options(page).click();
    await openExport(page, 'Exporter le tableau (JSON)');
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click(),
    ]);
    const archive = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(archive).toMatchObject({ name, background: 'night', revision: before.revision, objects: before.objects });
    expect(archive).not.toHaveProperty('grid');
    const copyId = await importBoard(page, archive);
    const copy = await snapshot(page, copyId);
    expect(copy.board.background).toBe('night');
    expect(copy.objects).toEqual(before.objects);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('line-grid snapping aligns new shapes and whole-object moves at 100 percent zoom', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Robin Dessin');
  const anchor = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -48, y: -48, w: 96, h: 96, fill: '#bde9de' };
  const id = await importBoard(page, { name: 'Plan quadrillé', objects: [anchor] });
  const startingView = await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(startingView.status()).toBe(200);
  await openBoard(page, id);
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const dialog = await appearance(page);
  await expect(grid(dialog)).toHaveValue('dots');
  await expect(snap(dialog)).not.toBeChecked();
  await grid(dialog).selectOption('lines');
  await snap(dialog).check();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();

  const canvas = page.getByTestId('board-canvas');
  async function drag(from, to) {
    const center = await canvas.evaluate(element => {
      const box = element.getBoundingClientRect();
      return { x: box.left + element.clientWidth / 2, y: box.top + element.clientHeight / 2 };
    });
    await page.mouse.move(center.x + from.x, center.y + from.y);
    await page.mouse.down();
    await page.mouse.move(center.x + to.x, center.y + to.y, { steps: 6 });
    await page.mouse.up();
  }

  await armTool(page, 'r');
  await drag({ x: 139, y: -90 }, { x: 211, y: -22 });
  const drawn = async () => (await snapshot(page, id)).objects.find(object => object.id !== anchor.id);
  await expect.poll(drawn).toMatchObject({ type: 'rect', x: 144, y: -96, w: 72, h: 72 });
  const rectangle = await drawn();
  await page.getByRole('button', { name: 'Sélection (V)', exact: true }).click();
  await drag({ x: 178, y: -62 }, { x: 198, y: -57 });
  await expect.poll(drawn).toMatchObject({ id: rectangle.id, x: 168, y: -96, w: 72, h: 72 });
  expect((await snapshot(page, id)).objects.find(object => object.id === anchor.id)).toEqual(anchor);

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await appearance(page);
  await expect(grid(dialog)).toHaveValue('lines');
  await expect(snap(dialog)).toBeChecked();
  expect(await drawn()).toMatchObject({ id: rectangle.id, x: 168, y: -96, w: 72, h: 72 });
});
