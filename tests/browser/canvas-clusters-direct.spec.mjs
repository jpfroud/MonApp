import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const item = (text, x, fill, tags, type = 'sticky') => ({ id: randomUUID(), text, type, x, y: 0, w: 140, h: 120, fill, tags });

async function importBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Disposition', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('ControlOrMeta+a');
  return canvas;
}

async function snapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function directMenu(page, canvas, context = false) {
  if (context) {
    await canvas.press('Shift+F10');
    const actions = page.getByRole('menu', { name: 'Actions de la s\u00e9lection' });
    await expect(actions).toBeVisible();
    await actions.press('Escape');
    await expect(actions).toHaveCount(0);
  }
  await button(page, 'Ranger la s\u00e9lection').press('Enter');
  return page.getByRole('menu', { name: 'Ranger la s\u00e9lection', exact: true });
}

test('direct color and tag clustering opens the existing guarded preview and performs atomic reversible operations', async ({ page }) => {
  await registerByApi(page, 'Anne');
  const notes = [item('Premier', -200, '#ff0000', ['Alpha', 'Beta']), item('Second', 50, '#fff1a5', ['Beta'])];
  const id = await importBoard(page, notes);
  const canvas = await open(page, id);
  const original = await snapshot(page, id);
  const dialog = page.getByRole('dialog', { name: 'Regrouper des post-it' });
  const mode = dialog.getByRole('combobox', { name: 'R\u00e9partition des post-it' });
  const props = page.getByRole('complementary', { name: 'Propri\u00e9t\u00e9s' });
  if (await props.isVisible()) await button(props, 'Fermer le volet').click();
  for (const [label, modeValue] of [['Regrouper par auteur', 'author'], ['Regrouper par mots-cl\u00e9s', 'keyword']]) {
    const menu = await directMenu(page, canvas);
    await menu.getByRole('menuitem', { name: label }).press('Enter');
    await expect(mode).toHaveValue(modeValue);
    await expect(mode).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(canvas).toBeFocused();
    expect(await snapshot(page, id)).toEqual(original);
  }
  for (const [label, modeValue, suffix, confirm, expectedNotes, context] of [
    ['Regrouper par couleur', 'color', 'note-color-clusters', 'Cr\u00e9er les zones', 2, false],
    ['Regrouper par \u00e9tiquette', 'tag', 'note-tag-clusters', 'Cr\u00e9er les zones et les copies', 3, true],
  ]) {
    await canvas.press('ControlOrMeta+a');
    const menu = await directMenu(page, canvas, context);
    await menu.getByRole('menuitem', { name: label }).press('Enter');
    await expect(mode).toHaveValue(modeValue);
    const before = await snapshot(page, id);
    const previewResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${id}/${suffix}/preview`);
    await button(dialog, 'Pr\u00e9visualiser le regroupement').click();
    expect((await previewResponse).status()).toBe(200);
    expect(await snapshot(page, id)).toEqual(before);
    const applyResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/boards/${id}/${suffix}` && response.request().method() === 'POST');
    await button(dialog, confirm).click();
    const applied = await applyResponse;
    expect(applied.status()).toBe(201);
    const { receipt } = await applied.json();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => snapshot(page, id)).toMatchObject({ revision: receipt.lastRevision });
    const arranged = await snapshot(page, id);
    const frames = arranged.objects.filter(object => object.type === 'frame');
    const clustered = arranged.objects.filter(object => object.type === 'sticky');
    expect(frames).toHaveLength(2);
    expect(clustered).toHaveLength(expectedNotes);
    expect(clustered.every(note => frames.some(frame => frame.id === note.frameParentId))).toBe(true);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await snapshot(page, id)).objects).toEqual(original.objects.map(object => ({ ...object, frameParentId: null })));
    await expect(props).toHaveCount(0);
  }
});

test('mixed selections and readers do not expose clustering actions', async ({ page, browser, baseURL }) => {
  const readContext = await browser.newContext({ baseURL });
  try {
    const reader = await readContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne'), registerByApi(reader, 'Camille')]);
    const id = await importBoard(page, [item('Note', 0, '#fff1a5', []), item('Forme', 200, '#ff0000', undefined, 'rect')]);
    await grantByApi(page, id, readerEmail, 'viewer');
    const canvas = await open(page, id);
    const menu = await directMenu(page, canvas);
    await expect(menu.getByRole('menuitem', { name: /^Regrouper/u })).toHaveCount(0);
    await expect(menu.getByRole('menuitem')).toHaveCount(4);
    await open(reader, id);
    await expect(button(reader, 'Ranger la s\u00e9lection')).toHaveCount(0);
  } finally { await readContext.close(); }
});

test.describe('compact touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the grouping section and its dialog remain within reach on a narrow board', async ({ page }) => {
    await registerByApi(page, 'Anne');
    const id = await importBoard(page, [item('Premier', -100, '#fff1a5', []), item('Second', 80, '#ff0000', [])]);
    await open(page, id);
    const trigger = button(page, 'Ranger la s\u00e9lection');
    await trigger.tap();
    const menu = page.getByRole('menu', { name: 'Ranger la s\u00e9lection', exact: true });
    const bounds = await menu.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    const color = menu.getByRole('menuitem', { name: 'Regrouper par couleur' });
    expect((await color.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await color.tap();
    const dialog = page.getByRole('dialog', { name: 'Regrouper des post-it' });
    await expect(dialog.getByRole('combobox', { name: 'R\u00e9partition des post-it' })).toHaveValue('color');
    await button(dialog, 'Fermer').tap();
    await expect(dialog).toHaveCount(0);
  });
});
