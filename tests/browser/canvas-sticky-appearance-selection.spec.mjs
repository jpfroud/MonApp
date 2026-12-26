import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });
const button = (where, name) => where.getByRole('button', { name, exact: true });
const note = (x, text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: -110, w: 188, h: 160, ...fields });
const style = object => ({ w: object.w, h: object.h, shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1 });
const typeLabel = 'Changer de type';
const resizeLabel = 'Redimensionner';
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
  const type = button(page, typeLabel);
  const types = page.getByRole('menu', { name: typeLabel, exact: true });
  const format = name => types.getByRole('menuitemradio', { name, exact: true });
  const resize = button(page, resizeLabel);
  const sizes = page.getByRole('menu', { name: resizeLabel, exact: true });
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
  await type.press('Enter');
  await expect(types.getByRole('menuitemradio')).toHaveCount(3);
  await expect(types.locator('[aria-checked="true"]')).toHaveCount(0);
  await format('Post-it rond').press('Enter');
  await expect(types).toHaveCount(0);
  const rounded = [{ w: 160, h: 160, shape: 'ellipse', strokeWidth: 2 }, bordered[1]];
  await expect.poll(styles).toEqual(rounded);
  await type.press('Enter');
  await expect(format('Post-it rond')).toHaveAttribute('aria-checked', 'true');
  await expect(types.locator('[aria-checked="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(types).toHaveCount(0);
  await expect(type).toBeFocused();
  await resize.press('Enter');
  await sizes.getByRole('menuitem', { name: 'Comme le plus grand', exact: true }).press('Enter');
  const large = rounded.map(value => ({ ...value, w: 160, h: 160 }));
  await expect.poll(styles).toEqual(large);
  await expect(sizes).toHaveCount(0);
  await expect(resize).toBeFocused();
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
    await button(peer, typeLabel).click();
    await expect(peer.getByRole('menu', { name: typeLabel, exact: true }).getByRole('menuitemradio', { name: 'Post-it rond', exact: true })).toHaveAttribute('aria-checked', 'true');
  } finally { await context.close(); }
  await canvas.press('Escape');
  const bounds = await canvas.boundingBox();
  await canvas.dblclick({ position: { x: bounds.width - 130, y: bounds.height - 155 } });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill('Nouvelle note individuelle');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await snapshot()).objects.find(object => object.text === 'Nouvelle note individuelle'))
    .toMatchObject({ w: 160, h: 160 });
});

test('a historical connection and an incomplete selection retain only permitted individual appearance controls', async ({ page }) => {
  const first = note(-260, 'Idée libre');
  const second = note(45, 'Autre idée libre');
  const locked = note(-60, 'Idée verrouillée', { y: 120, locked: true });
  const { board, snapshot } = await fixture(page, [first, second, locked]);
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
  for (const label of [typeLabel, resizeLabel, borderLabel]) await expect(button(page, label)).toHaveCount(0);
  const singleCanvas = await open(page, board);
  await select(page, singleCanvas, first);
  await expect(button(page, typeLabel)).toBeVisible();
  await expect(button(page, resizeLabel)).toBeVisible();
  await expect(button(page, 'Bordure du post-it')).toBeVisible();
  legacy = false;
  const currentCanvas = await open(page, board);
  await select(page, currentCanvas, first, second);
  for (const label of [typeLabel, resizeLabel, borderLabel]) await expect(button(page, label)).toBeVisible();
  await select(page, currentCanvas, first, locked);
  await expect(button(page, 'Filtrer par type')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection' })).toBeVisible();
  for (const label of [typeLabel, resizeLabel, borderLabel]) await expect(button(page, label)).toHaveCount(0);
  // La poignée vaut pour les objets libres : l’objet verrouillé reste, et la page le dit.
  const handle = await button(page, 'Déplacer la sélection').boundingBox();
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + 90, { steps: 6 });
  await page.mouse.up();
  const place = async id => { const { x, y } = (await snapshot()).objects.find(object => object.id === id); return { x, y }; };
  await expect.poll(async () => (await place(first.id)).x).toBeLessThan(first.x - 30);
  expect((await place(first.id)).y).toBeGreaterThan(first.y + 45);
  await expect(page.getByText('Un objet verrouillé est resté en place.')).toBeVisible();
  expect(await place(locked.id)).toEqual({ x: locked.x, y: locked.y });
  expect(await place(second.id)).toEqual({ x: second.x, y: second.y });
});

test('a selection containing a grid note keeps its dimensions and disables incompatible format choices', async ({ page }) => {
  const inside = note(-260, 'Note rangée');
  const outside = note(45, 'Note autonome');
  const { board, snapshot } = await fixture(page, [inside, outside]);
  const initial = await snapshot();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const areaId = randomUUID();
  const response = await page.request.post(`/api/boards/${board.id}/grid-areas`, {
    headers: { 'X-Canevif-Account': user.id }, data: { id: randomUUID(), draftScope: initial.draftScope,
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
  await button(page, typeLabel).click();
  const types = page.getByRole('menu', { name: typeLabel, exact: true });
  await expect(types.getByRole('menuitemradio', { name: 'Post-it rond', exact: true })).toBeDisabled();
  await expect(types.getByRole('menuitemradio', { name: 'Post-it carré', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  const resize = button(page, resizeLabel);
  await expect(resize).toBeDisabled();
  await expect(resize).toHaveAccessibleDescription('La zone en grille gère les dimensions.');
  await resize.press('Enter');
  await expect(resize).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('menu', { name: resizeLabel, exact: true })).toHaveCount(0);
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
  let batches = 0;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const socket = route.connectToServer();
    route.onMessage(message => {
      const data = JSON.parse(String(message));
      const appearance = data.type === 'op-batch' && data.operations[0]?.expectedFrameLayout?.stickyAppearance;
      if (appearance) batches++;
      if (hold && appearance) {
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
    await expect(border).toBeEnabled();
    expect(batches).toBe(1);
    expect((await snapshot()).objects).toEqual(initial.objects);
    await select(peer, peerCanvas, second);
    await button(peer, 'Bordure du post-it').click();
    const edited = [initial.objects[0], { ...initial.objects[1], strokeWidth: 2 }];
    await expect.poll(async () => (await snapshot()).objects).toEqual(edited);
    release();
    await expect(page.getByText('Un objet ou son rattachement a changé. Vérifiez la disposition avant de réessayer.', { exact: true })).toBeVisible();
    await expect(border).toHaveAttribute('aria-pressed', 'mixed');
    expect((await snapshot()).objects).toEqual(edited);
    expect(batches).toBe(1);
    await border.click();
    await expect.poll(async () => (await snapshot()).objects).toEqual(edited.map(object => ({ ...object, strokeWidth: 2 })));
    await expect(border).toHaveAttribute('aria-pressed', 'true');
  } finally {
    if (hold) release?.();
    await context.close();
  }
});
