import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const initialNote = { type: 'sticky', text: 'Préparer l’atelier', x: -118, y: -56, w: 192, h: 140, fill: '#f9e1a9' };
const formatting = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });

async function importedBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', {
    data: { name: 'Mise en forme du tableau', objects },
  });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const startView = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(startView.status()).toBe(200);
  return board.id;
}

async function openBoard(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const closePanel = page.getByRole('button', { name: 'Fermer le volet', exact: true });
  if (await closePanel.isVisible()) await closePanel.click();
  return page.getByTestId('board-canvas');
}

async function persistedObject(page, boardId, objectId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).objects.find(object => object.id === objectId);
}

async function screenPoint(canvas, world, zoom = 1) {
  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  return { x: surface.x + surface.width / 2 + world.x * zoom, y: surface.y + surface.height / 2 + world.y * zoom };
}

for (const width of [390, 1280]) {
  test(`a note can be formatted near the selected object and undone at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await registerByApi(page, 'Camille Mise en forme');
    const note = { ...initialNote, id: randomUUID() };
    const boardId = await importedBoard(page, [note]);
    const canvas = await openBoard(page, boardId);
    const origin = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
    await page.mouse.click(origin.x, origin.y);

    const toolbar = formatting(page);
    await expect(toolbar).toBeVisible();
    const box = await toolbar.boundingBox();
    expect(box).toBeTruthy();
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
    expect(box.y + box.height).toBeLessThan(origin.y - note.h / 2);

    const colors = toolbar.getByRole('button', { name: 'Couleur du post-it', exact: true });
    const mint = toolbar.getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true });
    await expect(mint).toHaveCount(0);
    await colors.press('Enter');
    await mint.click();
    await expect(colors).toBeFocused();
    await expect(colors).toHaveAccessibleDescription('Couleur actuelle menthe.');
    await colors.press('Enter');
    await expect(mint).toHaveAttribute('aria-pressed', 'true');
    await expect(mint).toBeFocused();
    await mint.press('Escape');
    await expect(colors).toBeFocused();
    await expect(mint).toHaveCount(0);
    await colors.press('Enter');
    await expect(mint).toBeFocused();
    await mint.press('Shift+Tab');
    await expect(colors).toBeFocused();
    await colors.press('Escape');
    await expect(colors).toHaveAttribute('aria-expanded', 'false');
    await expect(colors).toBeFocused();
    await colors.press('Enter');
    const gray = toolbar.getByRole('button', { name: 'Appliquer la couleur Gris', exact: true });
    await gray.focus();
    await gray.press('Tab');
    await expect(colors).toHaveAttribute('aria-expanded', 'false');
    await expect(toolbar.getByRole('button', { name: 'Bordure du post-it', exact: true })).toBeFocused();
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: '#bde9e1' });
    await toolbar.getByRole('button', { name: 'Mettre la sélection en gras', exact: true }).press('Enter');
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: '#bde9e1', fontWeight: 'bold' });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await persistedObject(page, boardId, note.id)).fontWeight).not.toBe('bold');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: initialNote.fill });

    await toolbar.getByRole('button', { name: 'Mettre la sélection en italique', exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await expect(toolbar).toBeVisible();
    if (width === 1280) {
      await page.getByRole('button', { name: 'Afficher le plan du tableau', exact: true }).click();
      await expect(page.getByRole('complementary', { name: 'Plan du tableau', exact: true })).toBeVisible();
      await colors.press('Enter');
      const swatch = toolbar.getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true });
      await swatch.focus();
      await expect(swatch).toBeFocused();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(toolbar).toHaveCount(0);
      await expect(canvas).toBeFocused();
    }
  });
}

test('formatting follows the painted selection and stays out of inline editing and read-only views', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Camille Déplacements');
  const note = { ...initialNote, id: randomUUID() };
  const locked = { ...initialNote, id: randomUUID(), x: 220, y: 92, locked: true };
  const boardId = await importedBoard(page, [note, locked]);
  let hold = false;
  const responses = [];
  await page.routeWebSocket(url => url.pathname === '/api/boards/' + boardId + '/live', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      if (hold) responses.push(() => socket.send(raw));
      else socket.send(raw);
    });
  });
  const canvas = await openBoard(page, boardId);
  const origin = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
  await page.mouse.click(origin.x, origin.y);
  const toolbar = formatting(page);
  await expect(toolbar).toBeVisible();
  const before = await toolbar.boundingBox();
  expect(before).toBeTruthy();

  const more = toolbar.getByRole('button', { name: 'Plus d’actions pour la note', exact: true });
  const commands = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  async function checkTransforms(available) {
    await more.press('Enter');
    await expect(commands).toBeVisible();
    for (const name of ['Rotation du post-it', 'Convertir en paragraphe', 'Convertir en forme']) {
      const control = commands.getByRole('menuitem', { name, exact: true });
      if (available) await expect(control).toBeEnabled();
      else await expect(control).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(commands).toHaveCount(0);
  }
  await checkTransforms(true);
  hold = true;
  const shift = { x: 174, y: 84 };
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + shift.x, origin.y + shift.y, { steps: 6 });
  await expect(toolbar).toBeHidden();
  await page.mouse.up();
  await expect(toolbar).toBeVisible();
  const after = await toolbar.boundingBox();
  expect(after).toBeTruthy();
  expect(after.x - before.x).toBeCloseTo(shift.x, 0);
  expect(after.y - before.y).toBeCloseTo(shift.y, 0);
  expect(after.width).toBe(before.width);
  await checkTransforms(false);
  await expect.poll(() => responses.length).toBeGreaterThan(0);
  hold = false;
  for (const release of responses) release();
  await checkTransforms(true);
  expect(await toolbar.boundingBox()).toEqual(after);

  await page.mouse.dblclick(origin.x + shift.x, origin.y + shift.y);
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await expect(toolbar).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(toolbar).toBeVisible();

  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  await canvas.hover({ position: { x: surface.width / 4, y: surface.height / 2 } });
  const zoom = page.getByRole('button', { name: /^Niveau de zoom/ });
  await page.mouse.wheel(0, -100);
  await expect(zoom).toHaveText('128%');
  const expectedTop = after.y + (note.y + shift.y) * (Math.exp(.25) - 1);
  await expect.poll(async () => Math.abs(((await toolbar.boundingBox())?.y ?? 0) - expectedTop)).toBeLessThan(1.5);
  await page.mouse.wheel(0, 100);
  await expect(zoom).toHaveText('100%');

  await page.mouse.wheel(1500, 0);
  await expect(toolbar).toBeHidden();
  await page.mouse.wheel(-1500, 0);
  await expect(toolbar).toBeVisible();

  const lockedPoint = await screenPoint(canvas, { x: locked.x + 64, y: locked.y + 52 });
  await page.mouse.click(lockedPoint.x, lockedPoint.y);
  await expect(toolbar).toBeHidden();

  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const address = await registerByApi(reader, 'Lou Lecture');
    await grantByApi(page, boardId, address, 'viewer');
    const readerCanvas = await openBoard(reader, boardId);
    const viewerPoint = await screenPoint(readerCanvas, { x: note.x + shift.x + 64, y: note.y + shift.y + 52 });
    await reader.mouse.click(viewerPoint.x, viewerPoint.y);
    await expect(formatting(reader)).toHaveCount(0);
  } finally { await readerContext.close(); }
});

test('formatting stays between compact canvas controls near both edges', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille Mise en forme');
  const note = { ...initialNote, id: randomUUID(), x: -130, y: 282, w: 42, h: 33 };
  const top = { ...initialNote, id: randomUUID(), x: -169, y: -387, w: 42, h: 24 };
  const boardId = await importedBoard(page, [note, top]);
  const canvas = await openBoard(page, boardId);
  const atNote = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + 9 });
  await page.mouse.click(atNote.x, atNote.y);

  const toolbar = formatting(page);
  await expect(toolbar).toBeVisible();
  const box = await toolbar.boundingBox();
  const controls = await page.locator('.canvas-bottom').boundingBox();
  expect(box && controls).toBeTruthy();
  expect(box.y + box.height).toBeLessThanOrEqual(controls.y - 7);
  await toolbar.getByRole('button', { name: 'Couleur du post-it', exact: true }).click();
  await toolbar.getByRole('button', { name: 'Appliquer la couleur Gris', exact: true }).click();
  await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: '#c9d3e1' });

  const atTop = await screenPoint(canvas, { x: top.x + top.w / 2, y: top.y + 9 });
  await page.mouse.click(atTop.x, atTop.y);
  await expect(toolbar).toBeVisible();
  const topToolbar = await toolbar.boundingBox();
  const actionRow = await page.locator('.canvas-action-row').boundingBox();
  expect(topToolbar && actionRow).toBeTruthy();
  expect(topToolbar.y).toBeGreaterThanOrEqual(actionRow.y + actionRow.height + 7);
  await toolbar.getByRole('button', { name: 'Couleur du post-it', exact: true }).click();
  await toolbar.getByRole('button', { name: 'Appliquer la couleur Rose', exact: true }).click();
  await expect.poll(() => persistedObject(page, boardId, top.id)).toMatchObject({ fill: '#f5c8d3' });
});

test('a change to read-only moves focus from a formatting control back to the canvas', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Camille Propriétaire');
  const note = { ...initialNote, id: randomUUID() };
  const boardId = await importedBoard(page, [note]);
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const address = await registerByApi(editor, 'Lou Édition');
    await grantByApi(page, boardId, address, 'editor');
    const canvas = await openBoard(editor, boardId);
    const center = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
    await editor.mouse.click(center.x, center.y);
    await formatting(editor).getByRole('button', { name: 'Couleur du post-it', exact: true }).click();
    const swatch = formatting(editor).getByRole('button', { name: 'Appliquer la couleur Menthe', exact: true });
    await swatch.focus();
    await expect(swatch).toBeFocused();

    await grantByApi(page, boardId, address, 'viewer');
    await expect(formatting(editor)).toHaveCount(0);
    await expect(editor.getByRole('group', { name: 'Commandes de la sélection', exact: true })
      .getByRole('button', { name: 'Ajuster à la sélection', exact: true })).toBeVisible();
    await expect(canvas).toBeFocused();
    await expect(editor.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await grantByApi(page, boardId, address, 'commenter');
    await expect(editor.getByRole('banner').getByText('Commentaire', { exact: true })).toBeVisible();
    await expect(formatting(editor)).toHaveCount(0);
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: initialNote.fill });
  } finally { await editorContext.close(); }
});
