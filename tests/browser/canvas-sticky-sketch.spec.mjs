import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, expectBoardFocused, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const widget = page => page.getByRole('dialog', { name: 'Croquis du post-it', exact: true });
const surface = dialog => dialog.getByRole('group', { name: 'Surface du croquis', exact: true });
const ready = page => expect(page.locator('#connection-status')).toHaveText('En direct');

async function findNote(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.status()).toBe(200);
  return (await response.json()).objects.find(item => item.type === 'sticky');
}

async function paintAt(canvas, position) {
  return canvas.evaluate((surface, at) => {
    const ratio = surface.width / surface.getBoundingClientRect().width;
    const pixels = surface.getContext('2d').getImageData(
      Math.round((at.x - 3) * ratio), Math.round((at.y - 3) * ratio), Math.ceil(6 * ratio), Math.ceil(6 * ratio),
    ).data;
    for (let index = 0; index < pixels.length; index += 4) {
      if (Math.abs(pixels[index] - 35) <= 8 && Math.abs(pixels[index + 1] - 71) <= 8
        && Math.abs(pixels[index + 2] - 90) <= 8) return true;
    }
    return false;
  }, position);
}

/**
 * Le croquis se fait sur le canevas ; la fenêtre reste le recours d’une note qui dépasse les limites du tableau.
 * Les limites passent au milieu de la note le temps d’ouvrir la fenêtre, puis sont retirées.
 */
async function openSketch(page, board, open = async () => { await page.getByTestId('board-canvas').press('Shift+F10'); }, { replacesText = false } = {}) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const path = `/api/boards/${board}`;
  const note = await findNote(page, board);
  const { draftScope } = await (await page.request.get(path)).json();
  const { canvasBounds } = await (await page.request.get(`${path}/appearance/canvas-bounds`, { headers: { 'X-Canevif-Account': user.id } })).json();
  const limit = async (expectedVersion, bounds) => {
    const response = await page.request.patch(`${path}/appearance/canvas-bounds`, {
      headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion, bounds, draftScope },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).canvasBounds.version;
  };
  const [halfWidth, halfHeight] = [Math.abs(note.x + note.w / 2), Math.abs(note.y + note.h / 2)].map(Math.round);
  expect(Math.max(halfWidth, halfHeight)).toBeGreaterThanOrEqual(160);
  const version = await limit(canvasBounds.version, halfWidth >= 160 ? { width: 2 * halfWidth, height: 4000 } : { width: 4000, height: 2 * halfHeight });
  await open();
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await chooseContextCommand(menu, 'Croquis du post-it');
  // La première fois, on prévient que le croquis remplacera le texte.
  if (replacesText) await button(page.getByRole('dialog', { name: 'Remplacer le texte par un croquis ?' }), 'Passer au croquis').click();
  const dialog = widget(page);
  await expect(dialog).toBeVisible();
  await limit(version, null);
  return dialog;
}

test('sketch, resize and move preserve one native note, and the eraser is undoable', async ({ page }) => {
  await registerByApi(page, 'Anne Croquis');
  const board = await createBoardByApi(page, 'Croquis durable');
  await page.goto(`/?board=${board}`);
  await ready(page);
  const canvas = page.getByTestId('board-canvas');
  const origin = { x: 290, y: 210 };
  const text = 'Conserver cette idée';
  await canvas.dblclick({ position: origin });
  const label = page.getByTestId('canvas-text-editor');
  await expect(label).toBeFocused();
  await label.fill(text);
  await label.press('Control+Enter');
  await expect.poll(() => findNote(page, board)).toMatchObject({ w: 160, h: 160, text });
  const original = await findNote(page, board);

  let dialog = await openSketch(page, board, () => canvas.click({ button: 'right', position: { x: origin.x + 40, y: origin.y + 45 } }), { replacesText: true });
  const bounds = await surface(dialog).boundingBox();
  expect(bounds).toBeTruthy();
  await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.75, bounds.y + bounds.height * 0.2, { steps: 12 });
  await page.mouse.up();
  await expect(surface(dialog).locator('polyline')).toHaveCount(1);
  expect(await findNote(page, board)).not.toHaveProperty('stickySketch');
  await button(dialog, 'Enregistrer le croquis').click();
  await expect(dialog).toHaveCount(0);
  await expectBoardFocused(page);
  const { stickySketch, text: replaced } = await findNote(page, board);
  expect(replaced).toBe('');
  expect(stickySketch).toHaveLength(1);
  expect(stickySketch[0].length).toBeGreaterThan(2);
  const at = { x: origin.x - 80, y: origin.y - 80, w: 160, h: 160 };
  const drawn = () => ({ x: at.x + at.w * 0.5, y: at.y + at.h * 0.2 });
  await expect.poll(() => paintAt(canvas, drawn())).toBe(true);

  const screen = await canvas.boundingBox();
  expect(screen).toBeTruthy();
  await page.mouse.move(screen.x + origin.x + 40, screen.y + origin.y + 40);
  await page.mouse.down();
  await page.mouse.move(screen.x + origin.x + 77, screen.y + origin.y + 65, { steps: 4 });
  await page.mouse.up();
  at.x += 37;
  at.y += 25;
  await expect.poll(() => findNote(page, board)).toMatchObject({ id: original.id, x: original.x + 37, y: original.y + 25, stickySketch });
  await expect.poll(() => paintAt(canvas, drawn())).toBe(true);
  const grip = { x: screen.x + at.x + at.w + 5, y: screen.y + at.y + at.h + 5 };
  await page.mouse.move(grip.x, grip.y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(grip.x + 30, grip.y + 25, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await findNote(page, board))?.w).toBeGreaterThan(at.w);
  const resized = await findNote(page, board);
  expect(resized).toMatchObject({ id: original.id, stickySketch });
  at.w = resized.w;
  at.h = resized.h;
  await expect.poll(() => paintAt(canvas, drawn())).toBe(true);

  dialog = await openSketch(page, board);
  const pad = surface(dialog);
  await pad.focus();
  await pad.press('Space');
  await pad.press('Shift+ArrowRight');
  await pad.press('Shift+ArrowDown');
  await pad.press('Space');
  await expect(pad.locator('polyline')).toHaveCount(2);
  await button(dialog, 'Annuler').click();
  await expect(dialog).toHaveCount(0);
  expect((await findNote(page, board)).stickySketch).toEqual(stickySketch);

  dialog = await openSketch(page, board);
  await surface(dialog).focus();
  await surface(dialog).press('Space');
  await surface(dialog).press('Shift+ArrowLeft');
  await surface(dialog).press('Space');
  await button(dialog, 'Enregistrer le croquis').press('Enter');
  await expect(dialog).toHaveCount(0);
  expect((await findNote(page, board)).stickySketch).toEqual([...stickySketch, [[500, 500], [400, 500]]]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await findNote(page, board)).stickySketch).toEqual(stickySketch);
  await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();

  dialog = await openSketch(page, board);
  await button(dialog, 'Gomme').click();
  const eraserBounds = await surface(dialog).boundingBox();
  expect(eraserBounds).toBeTruthy();
  await surface(dialog).click({ position: { x: eraserBounds.width * 0.5, y: eraserBounds.height * 0.2 } });
  await expect(surface(dialog).locator('polyline')).toHaveCount(0);
  await button(dialog, 'Enregistrer le croquis').click();
  await expect(dialog).toHaveCount(0);
  expect(await findNote(page, board)).not.toHaveProperty('stickySketch');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => findNote(page, board)).toMatchObject({ id: original.id, stickySketch });
  await page.reload();
  await ready(page);
  expect(await findNote(page, board)).toMatchObject({ id: original.id, stickySketch, text: '' });
});

test('clipboard, duplication and cut recovery retain the same native sketch', async ({ page, context }) => {
  await registerByApi(page, 'Anne Transfert du croquis');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const owner = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2' };
  const original = { id: randomUUID(), type: 'sticky', text: 'Croquis a transmettre', x: -90, y: -70, w: 180, h: 140,
    stickySketch: [[[200, 300], [750, 300]], [[520, 400], [500, 530]]] };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Source du croquis', objects: [original] } });
  expect(imported.status()).toBe(201);
  const { board: { id: source } } = await imported.json();
  const destination = await createBoardByApi(page, 'Destination du croquis');
  async function archive(tab, board) {
    const response = await tab.request.get(`/api/boards/${board}/native-archive`, { headers: owner });
    expect(response.status()).toBe(200);
    return response.json();
  }
  async function clipboard(tab, type, text = '') {
    return tab.getByTestId('board-canvas').evaluate((surface, { eventType, content }) => {
      const clipboardData = new DataTransfer();
      if (content) clipboardData.setData('text/plain', content);
      const event = new ClipboardEvent(eventType, { bubbles: true, cancelable: true, clipboardData });
      if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      surface.dispatchEvent(event);
      return clipboardData.getData('application/x-canevif-selection');
    }, { eventType: type, content: text });
  }
  await page.goto(`/?board=${source}#object=${original.id}`);
  await ready(page);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  const canvas = page.getByTestId('board-canvas');
  const before = await archive(page, source);
  const encoded = await clipboard(page, 'copy');
  expect(encoded).toMatch(/^Canevif\/1\n/u);
  expect(JSON.parse(encoded.slice('Canevif/1\n'.length))).toEqual({ version: 2, objects: [original], textFormats: [] });

  await canvas.press('ControlOrMeta+d');
  await expect.poll(async () => (await archive(page, source)).objects.length).toBe(2);
  const duplicate = (await archive(page, source)).objects.find(object => object.id !== original.id);
  expect(duplicate).toMatchObject({ text: original.text, stickySketch: original.stickySketch });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, source)).objects).toEqual(before.objects);

  const receiver = await context.newPage();
  try {
    await receiver.goto(`/?board=${destination}`);
    await ready(receiver);
    await clipboard(receiver, 'paste', encoded);
    await expect.poll(async () => (await archive(receiver, destination)).objects.length).toBe(1);
    const [pasted] = (await archive(receiver, destination)).objects;
    expect(pasted).toMatchObject({ text: original.text, stickySketch: original.stickySketch });
    expect(pasted.id).not.toBe(original.id);
  } finally { await receiver.close(); }

  const release = Promise.withResolvers();
  const writes = [];
  await page.exposeFunction('holdSketchClipboard', async text => { writes.push(text); await release.promise; });
  await page.reload();
  await ready(page);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: text => window.holdSketchClipboard(text) });
  });
  const beforeCut = await archive(page, source);
  try {
    await canvas.press('Shift+F10');
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Couper');
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toBe(encoded);
    expect(await archive(page, source)).toEqual(beforeCut);
  } finally { release.resolve(); }
  await expect.poll(async () => (await archive(page, source)).objects).toEqual([]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, source)).objects).toEqual(beforeCut.objects);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await archive(page, source)).objects).toEqual([]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, source)).objects).toEqual(beforeCut.objects);
  await page.reload();
  await ready(page);
  expect((await archive(page, source)).objects).toEqual(beforeCut.objects);
});

test.describe('touch input', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the sketch dialog accepts a touch mark on a narrow board', async ({ page }) => {
    await registerByApi(page, 'Anne Croquis tactile');
    const text = 'Post-it au doigt';
    const source = await page.request.post('/api/boards/import', { data: { name: 'Croquis tactile', objects: [
      { id: randomUUID(), type: 'sticky', text, x: -94, y: 100, w: 188, h: 160 },
    ] } });
    expect(source.status()).toBe(201);
    const { board } = await source.json();
    await page.goto(`/?board=${board.id}`);
    await ready(page);
    await expect(button(page, 'Fermer le volet')).toHaveCount(0);
    const canvas = page.getByTestId('board-canvas');
    const area = await canvas.boundingBox();
    expect(area).toBeTruthy();
    await canvas.tap({ position: { x: area.width / 2, y: area.height / 2 } });
    const dialog = await openSketch(page, board.id, () => button(page, 'Plus d’actions pour le post-it').tap(), { replacesText: true });
    await surface(dialog).tap({ position: { x: 54, y: 44 } });
    await button(dialog, 'Enregistrer le croquis').tap();
    await expect(dialog).toHaveCount(0);
    const stored = await findNote(page, board.id);
    expect(stored.stickySketch).toHaveLength(1);
    expect(stored.stickySketch[0]).toHaveLength(1);
  });
});
