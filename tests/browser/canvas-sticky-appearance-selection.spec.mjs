import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const note = (x, text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: -110, w: 188, h: 160, ...fields });
const style = object => ({ w: object.w, h: object.h, shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1 });
const appearanceLabel = 'Apparence des post-it';
const borderLabel = 'Bordure des post-it';

async function fixture(page, objects) {
  await registerByApi(page, 'Anne Apparence collective');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Apparence collective', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  const snapshot = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json());
  return { board, snapshot };
}

async function open(page, board) {
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return page.getByTestId('board-canvas');
}

async function select(page, canvas, ...objects) {
  await canvas.press('Escape');
  const bounds = await canvas.boundingBox();
  for (const [index, object] of objects.entries()) {
    if (index) await page.keyboard.down('Shift');
    try { await page.mouse.click(bounds.x + bounds.width / 2 + object.x + object.w / 2, bounds.y + bounds.height / 2 + object.y + object.h / 2); }
    finally { if (index) await page.keyboard.up('Shift'); }
  }
}

test('a sticky selection exposes mixed appearances, grouped undo and redo, and keeps the individual creation size', async ({ page, browser, baseURL }) => {
  const first = note(-260, 'Idée rectangulaire', { strokeWidth: 0 });
  const second = note(45, 'Idée ronde', { w: 120, h: 120, shape: 'ellipse', strokeWidth: 2 });
  const { board, snapshot } = await fixture(page, [first, second]);
  const initial = [style(first), style(second)];
  const styles = async () => {
    const { objects } = await snapshot();
    return [first, second].map(({ id }) => style(objects.find(object => object.id === id)));
  };
  const canvas = await open(page, board);
  await select(page, canvas, first, second);
  const border = button(page, borderLabel);
  const appearance = button(page, appearanceLabel);
  const panel = page.getByRole('group', { name: appearanceLabel, exact: true });
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await expect(border).toHaveAttribute('aria-pressed', 'mixed');
  await border.press('Enter');
  const bordered = initial.map(value => ({ ...value, strokeWidth: 2 }));
  await expect.poll(styles).toEqual(bordered);
  await expect(border).toHaveAttribute('aria-pressed', 'true');
  await undo.click();
  await expect.poll(styles).toEqual(initial);
  await redo.click();
  await expect.poll(styles).toEqual(bordered);
  await appearance.press('Enter');
  await expect(panel).toBeVisible();
  await expect(button(panel, 'Rectangle')).toHaveAttribute('aria-pressed', 'mixed');
  await expect(button(panel, 'Rond')).toHaveAttribute('aria-pressed', 'mixed');
  await button(panel, 'Rond').press('Enter');
  const rounded = [{ w: 160, h: 160, shape: 'ellipse', strokeWidth: 2 }, bordered[1]];
  await expect.poll(styles).toEqual(rounded);
  await expect(button(panel, 'Rond')).toHaveAttribute('aria-pressed', 'true');
  await button(panel, 'Grand').click();
  const large = rounded.map(value => ({ ...value, w: 240, h: 240 }));
  await expect.poll(styles).toEqual(large);
  await expect(button(panel, 'Grand')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(appearance).toBeFocused();
  await undo.click();
  await expect.poll(styles).toEqual(rounded);
  await undo.click();
  await expect.poll(styles).toEqual(bordered);
  await redo.click();
  await expect.poll(styles).toEqual(rounded);
  await redo.click();
  await expect.poll(styles).toEqual(large);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await context.newPage();
    const email = await registerByApi(peer, 'Léo Apparence collective');
    await grantByApi(page, board.id, email, 'editor');
    const peerCanvas = await open(peer, board);
    await select(peer, peerCanvas, { ...first, ...large[0] }, { ...second, ...large[1] });
    await expect(button(peer, borderLabel)).toHaveAttribute('aria-pressed', 'true');
    await button(peer, appearanceLabel).click();
    await expect(button(peer.getByRole('group', { name: appearanceLabel }), 'Grand')).toHaveAttribute('aria-pressed', 'true');
  } finally { await context.close(); }
  await canvas.press('Escape');
  const bounds = await canvas.boundingBox();
  await canvas.dblclick({ position: { x: bounds.width - 130, y: bounds.height - 155 } });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill('Nouvelle note individuelle');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await snapshot()).objects.find(object => object.text === 'Nouvelle note individuelle'))
    .toMatchObject({ w: 188, h: 160 });
});

test('a historical connection and an incomplete selection retain only permitted individual appearance controls', async ({ page }) => {
  const first = note(-260, 'Idée libre');
  const second = note(45, 'Autre idée libre');
  const locked = note(-60, 'Idée verrouillée', { y: 120, locked: true });
  const { board } = await fixture(page, [first, second, locked]);
  let legacy = true;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const socket = route.connectToServer();
    socket.onMessage(message => {
      const data = JSON.parse(String(message));
      if (legacy && data.type === 'snapshot') { delete data.stickyAppearanceBatches; route.send(JSON.stringify(data)); }
      else route.send(message);
    });
    route.onMessage(message => socket.send(message));
  });
  const canvas = await open(page, board);
  await select(page, canvas, first, second);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  await expect(button(page, appearanceLabel)).toHaveCount(0);
  await expect(button(page, borderLabel)).toHaveCount(0);
  const singleCanvas = await open(page, board);
  await select(page, singleCanvas, first);
  await expect(button(page, 'Apparence du post-it')).toBeVisible();
  await expect(button(page, 'Bordure du post-it')).toBeVisible();
  legacy = false;
  const currentCanvas = await open(page, board);
  await select(page, currentCanvas, first, locked);
  await expect(button(page, appearanceLabel)).toHaveCount(0);
  await expect(button(page, borderLabel)).toHaveCount(0);
});

test('a selection containing a grid note keeps its dimensions and disables incompatible format choices', async ({ page }) => {
  const inside = note(-260, 'Note rangée');
  const outside = note(45, 'Note autonome');
  const { board, snapshot } = await fixture(page, [inside, outside]);
  const initial = await snapshot();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const areaId = randomUUID();
  const response = await page.request.post(`/api/boards/${board.id}/grid-areas`, {
    headers: { 'X-MonApp-Account': user.id }, data: { id: randomUUID(), draftScope: initial.draftScope,
      observedRevision: initial.revision, areas: [{ id: areaId, expected: null,
        next: { x: -300, y: -160, w: 240, text: 'Zone', noteIds: [inside.id] } }],
      notes: [{ id: inside.id, expected: { x: inside.x, y: inside.y, w: inside.w, h: inside.h, parentId: null } }],
    },
  });
  expect(response.status()).toBe(200);
  const placed = (await snapshot()).objects.find(object => object.id === inside.id);
  expect(placed.frameParentId).toBe(areaId);
  expect(placed.w).not.toBe(placed.h);
  const canvas = await open(page, board);
  await select(page, canvas, placed, outside);
  const appearance = button(page, appearanceLabel);
  await appearance.click();
  const panel = page.getByRole('group', { name: appearanceLabel });
  await expect(button(panel, 'Rond')).toBeDisabled();
  await expect(button(panel, 'Grand')).toHaveCount(0);
  await expect(panel.getByText('La zone en grille gère les dimensions.')).toBeVisible();
  const initialGrid = (await snapshot()).objects.find(object => object.id === areaId);
  await button(page, borderLabel).click();
  await expect.poll(async () => (await snapshot()).objects.find(object => object.id === inside.id).strokeWidth).toBe(2);
  expect((await snapshot()).objects.find(object => object.id === areaId)).toEqual(initialGrid);
  const current = (await snapshot()).objects.find(object => object.id === inside.id);
  expect(current).toEqual({ ...placed, strokeWidth: 2 });
});

test('a concurrent border change rejects the complete batch and keeps the selected notes available for retry', async ({ page, browser, baseURL }) => {
  const first = note(-260, 'Première idée');
  const second = note(45, 'Seconde idée');
  const { board, snapshot } = await fixture(page, [first, second]);
  let release;
  let hold = true;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const socket = route.connectToServer();
    route.onMessage(message => {
      const data = JSON.parse(String(message));
      if (hold && data.type === 'op-batch' && data.operations[0]?.expectedFrameLayout?.stickyAppearance) {
        release = () => { hold = false; socket.send(message); };
      } else socket.send(message);
    });
  });
  const initial = await snapshot();
  const canvas = await open(page, board);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await context.newPage();
    const email = await registerByApi(peer, 'Léo Conflit apparence');
    await grantByApi(page, board.id, email, 'editor');
    const peerCanvas = await open(peer, board);
    await select(page, canvas, first, second);
    const border = button(page, borderLabel);
    await border.click();
    await expect.poll(() => !!release).toBe(true);
    await expect(border).toHaveAttribute('aria-disabled', 'true');
    await select(peer, peerCanvas, second);
    await button(peer, 'Bordure du post-it').click();
    const edited = [initial.objects[0], { ...initial.objects[1], strokeWidth: 2 }];
    await expect.poll(async () => (await snapshot()).objects).toEqual(edited);
    release();
    await expect(page.getByText('Un objet ou son rattachement a changé. Vérifiez la disposition avant de réessayer.', { exact: true })).toBeVisible();
    await expect(border).toHaveAttribute('aria-pressed', 'mixed');
    expect((await snapshot()).objects).toEqual(edited);
    await border.click();
    await expect.poll(async () => (await snapshot()).objects).toEqual(edited.map(object => ({ ...object, strokeWidth: 2 })));
    await expect(border).toHaveAttribute('aria-pressed', 'true');
  } finally {
    if (hold) release?.();
    await context.close();
  }
});
