import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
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

function paintedNoteBounds(canvas, fill) {
  const [red, green, blue] = fill.slice(1).match(/../g).map(component => Number.parseInt(component, 16));
  return canvas.evaluate((surface, color) => {
    const { width, height } = surface;
    const pixels = surface.getContext('2d').getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        if (pixels[index] !== color.red || pixels[index + 1] !== color.green || pixels[index + 2] !== color.blue || pixels[index + 3] !== 255) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) return null;
    const box = surface.getBoundingClientRect();
    return { x: box.x + left * box.width / width, y: box.y + top * box.height / height,
      width: (right + 1 - left) * box.width / width, height: (bottom + 1 - top) * box.height / height };
  }, { red, green, blue });
}

function toolbarLeft(note, toolbar, surface) {
  const center = note.x - surface.x + note.width / 2;
  const left = Math.max(8, Math.min(center - toolbar.width / 2, surface.width - toolbar.width - 8));
  return surface.x + Math.round(left);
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
    const custom = toolbar.getByRole('button', { name: 'Couleur personnalisée', exact: true });
    const hex = toolbar.getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await gray.focus();
    await gray.press('Tab');
    const more = toolbar.getByRole('button', { name: 'Plus de couleurs', exact: true });
    await expect(more).toBeFocused();
    await more.press('Tab');
    await expect(custom).toBeFocused();
    await custom.press('Tab');
    await expect(colors).toHaveAttribute('aria-expanded', 'false');
    await expect(toolbar.getByRole('button', { name: 'Bordure du post-it', exact: true })).toBeFocused();
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: '#bde9e1' });
    await toolbar.getByRole('button', { name: 'Mettre la sélection en gras', exact: true }).press('Enter');
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: '#bde9e1', fontWeight: 'bold' });
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await persistedObject(page, boardId, note.id)).fontWeight).not.toBe('bold');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ fill: initialNote.fill });

    await colors.press('Enter');
    await custom.press('Enter');
    await expect(hex).toBeFocused();
    await hex.fill('#xyz');
    await expect(toolbar.getByRole('button', { name: 'Appliquer', exact: true })).toBeDisabled();
    await hex.fill('#345');
    await expect(toolbar.getByLabel('Sélecteur de couleur', { exact: true })).toHaveValue('#334455');
    await hex.press('Escape');
    await expect(custom).toBeFocused();
    await expect(hex).toHaveCount(0);
    expect((await persistedObject(page, boardId, note.id)).fill).toBe(initialNote.fill);
    await custom.press('Enter');
    await expect(hex).toHaveValue(initialNote.fill);
    await hex.fill('#345');
    await hex.press('Enter');
    await expect(colors).toBeFocused();
    await expect.poll(async () => (await persistedObject(page, boardId, note.id)).fill).toBe('#334455');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await persistedObject(page, boardId, note.id)).fill).toBe(initialNote.fill);

    await toolbar.getByRole('button', { name: 'Mettre la sélection en italique', exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await expect(toolbar).toBeVisible();
    if (width === 1280) {
      await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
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
  const locked = { ...initialNote, id: randomUUID(), x: 220, y: 92, fill: '#d6e5f4', locked: true };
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
  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  const origin = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
  await page.mouse.click(origin.x, origin.y);
  const toolbar = formatting(page);
  await expect(toolbar).toBeVisible();
  const before = await toolbar.boundingBox();
  const paintedBefore = await paintedNoteBounds(canvas, note.fill);
  expect(before && paintedBefore).toBeTruthy();
  expect(before.x).toBe(toolbarLeft(paintedBefore, before, surface));

  const more = toolbar.getByRole('button', { name: 'Plus d’actions pour la note', exact: true });
  const lockLabel = 'Options de verrouillage du post-it';
  const lockOptions = toolbar.getByRole('button', { name: lockLabel, exact: true });
  const lockMenu = page.getByRole('menu', { name: lockLabel, exact: true });
  const lockDialog = page.getByRole('dialog', { name: 'Verrou d’animation', exact: true });
  const place = toolbar.getByRole('button', { name: 'Déplacer la note', exact: true });
  const cancelPlacement = page.getByRole('button', { name: 'Annuler le déplacement', exact: true });
  await expect(lockOptions).toBeEnabled();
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
  await expect(lockOptions).toBeDisabled();
  await expect(place).toBeDisabled();
  await lockOptions.press('Enter');
  await expect(lockOptions).toBeFocused();
  await expect(lockMenu).toHaveCount(0);
  await lockOptions.press('Space');
  await expect(lockMenu).toHaveCount(0);
  await expect(lockDialog).toHaveCount(0);
  const after = await toolbar.boundingBox();
  const paintedAfter = await paintedNoteBounds(canvas, note.fill);
  expect(after && paintedAfter).toBeTruthy();
  expect(paintedAfter).toEqual({ ...paintedBefore, x: paintedBefore.x + shift.x, y: paintedBefore.y + shift.y });
  expect(after.x).toBe(toolbarLeft(paintedAfter, after, surface));
  expect(after.x - before.x).toBeCloseTo(shift.x, 0);
  expect(after.y - before.y).toBeCloseTo(shift.y, 0);
  expect(after.width).toBe(before.width);
  await checkTransforms(false);
  await expect.poll(() => responses.length).toBeGreaterThan(0);
  await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ x: note.x + shift.x, y: note.y + shift.y });
  hold = false;
  for (const release of responses) release();
  await checkTransforms(true);
  await expect(lockOptions).toBeEnabled();
  await expect.poll(() => toolbar.boundingBox()).toEqual(after);
  expect(await paintedNoteBounds(canvas, note.fill)).toEqual(paintedAfter);
  await lockOptions.press('Enter');
  await lockMenu.getByRole('menuitem', { name: 'Verrouiller pour l’animation', exact: true }).press('Enter');
  await expect(lockDialog.getByRole('button', { name: 'Confirmer le verrouillage', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(lockDialog).toHaveCount(0);

  async function placeAt(position, width) {
    await place.click();
    await expect(cancelPlacement).toBeVisible();
    const destination = await screenPoint(canvas, { x: position.x + width / 2, y: position.y + note.h / 2 });
    await page.mouse.click(destination.x, destination.y);
    await expect(cancelPlacement).toHaveCount(0);
    await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject(position);
    await expect(lockOptions).toBeEnabled();
  }

  const moved = { x: note.x + shift.x, y: note.y + shift.y };
  const intermediate = { x: moved.x - 24, y: moved.y + 32 };
  await placeAt(intermediate, note.w);
  const appearance = toolbar.getByRole('button', { name: 'Apparence du post-it', exact: true });
  await appearance.press('Enter');
  const appearanceControls = toolbar.getByRole('group', { name: 'Apparence du post-it', exact: true });
  const square = appearanceControls.getByRole('button', { name: 'Carré', exact: true });
  await square.click();
  await expect(square).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ ...intermediate, w: note.h, h: note.h });
  await square.press('Escape');
  await expect(appearance).toBeFocused();
  await placeAt(moved, note.h);
  const border = toolbar.getByRole('button', { name: 'Bordure du post-it', exact: true });
  await border.click();
  await expect(border).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => persistedObject(page, boardId, note.id)).toMatchObject({ strokeWidth: 2 });

  await page.mouse.dblclick(origin.x + shift.x, origin.y + shift.y);
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await expect(toolbar).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(toolbar).toBeVisible();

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

test('a concurrent edit or same-ID replacement ends two-step placement before the drop', async ({ page, baseURL }) => {
  await registerByApi(page, 'Placement concurrent');
  const note = { ...initialNote, id: randomUUID() };
  const boardId = await importedBoard(page, [note]);
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type === 'op-batch') writes.push(message.type);
    });
  });
  const canvas = await openBoard(page, boardId);
  const source = await screenPoint(canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
  const drop = await screenPoint(canvas, { x: 185, y: 120 });
  const place = formatting(page).getByRole('button', { name: 'Déplacer la note', exact: true });
  const cancel = page.getByRole('button', { name: 'Annuler le déplacement', exact: true });
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  expect(session).toBeTruthy();
  const peer = connectBoard(baseURL, boardId, `${session.name}=${session.value}`);
  try {
    await peer.open;
    const { draftScope } = await peer.next(message => message.type === 'snapshot');
    async function checkRefusedDrop(operations, text) {
      await page.mouse.click(source.x, source.y);
      await place.click();
      await expect(cancel).toBeVisible();
      for (const operation of operations) {
        peer.send({ type: 'op', draftScope, op: operation });
        const reply = await peer.next(message => message.op?.id === operation.id || message.opId === operation.id);
        expect(reply.type, reply.code).toBe('op');
      }
      await expect(cancel).toHaveCount(0);
      await page.mouse.click(drop.x, drop.y);
      expect(writes).toEqual([]);
      expect(await persistedObject(page, boardId, note.id)).toMatchObject({ x: note.x, y: note.y, text });
    }
    const edited = 'Une note modifiée pendant le placement';
    await checkRefusedDrop([{ id: randomUUID(), kind: 'update', objectId: note.id, patch: { text: edited } }], edited);
    const replacement = { ...note, text: edited };
    await checkRefusedDrop([
      { id: randomUUID(), kind: 'delete', objectId: note.id },
      { id: randomUUID(), kind: 'create', object: replacement },
    ], replacement.text);
  } finally { await peer.close(); }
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
    await formatting(editor).getByRole('button', { name: 'Couleur personnalisée', exact: true }).click();
    const hex = formatting(editor).getByRole('textbox', { name: 'Hexadécimal', exact: true });
    await hex.fill('#335577');
    await expect(hex).toBeFocused();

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
