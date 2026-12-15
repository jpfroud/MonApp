import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const defaultSize = { w: 188, h: 160 };

async function findNote(page, board, text) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.status()).toBe(200);
  return (await response.json()).objects.find(item => item.type === 'sticky' && item.text === text);
}

async function addNote(page, board, canvas, position, text, size) {
  await canvas.dblclick({ position });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill(text);
  await editor.press('Control+Enter');
  await expect.poll(() => findNote(page, board, text)).toMatchObject(size);
}

test('sticky size presets and the border change the existing note and preserve its text', async ({ page }) => {
  await registerByApi(page, 'Anne Apparence');
  const board = await createBoardByApi(page, 'Apparence du post-it');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const text = 'Préserver cette idée';
  await addNote(page, board, canvas, { x: 290, y: 210 }, text, defaultSize);
  const original = await findNote(page, board, text);

  const appearance = button(page, 'Apparence du post-it');
  await appearance.focus();
  await appearance.press('Enter');
  const controls = page.getByRole('group', { name: 'Apparence du post-it', exact: true });
  await expect(controls).toBeVisible();
  await button(controls, 'Grand').click();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, w: 282, h: 240 });
  await button(controls, 'Taille par défaut').click();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, ...defaultSize });
  const border = button(page, 'Bordure du post-it');
  await border.click();
  await expect(border).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2 });
  await border.click();
  await expect(border).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 0 });
  await button(controls, 'Taille par défaut').press('Escape');
  await expect(controls).toHaveCount(0);
  await expect(appearance).toBeFocused();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2 });

  await addNote(page, board, canvas, { x: 690, y: 430 }, 'Prochaine note', defaultSize);
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  expect(await findNote(page, board, text)).toMatchObject({ id: original.id, strokeWidth: 2, ...defaultSize });
});

test('square and round keep the same note, update the silhouette, and round resizing keeps equal sides', async ({ page }) => {
  await registerByApi(page, 'Camille Formats');
  const board = await createBoardByApi(page, 'Formats de post-it');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const position = { x: 290, y: 210 };
  const text = 'Une note toujours éditable';
  await addNote(page, board, canvas, position, text, defaultSize);
  const { id } = await findNote(page, board, text);
  await button(page, 'Apparence du post-it').click();
  const controls = page.getByRole('group', { name: 'Apparence du post-it', exact: true });
  await button(controls, 'Carré').click();
  await expect(button(controls, 'Carré')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, w: 160, h: 160 });
  const probe = () => canvas.evaluate((surface, at) => {
    const ratio = surface.width / surface.getBoundingClientRect().width;
    const pixel = (dx, dy) => Array.from(surface.getContext('2d').getImageData(
      Math.round((at.x + dx) * ratio), Math.round((at.y + dy) * ratio), 1, 1,
    ).data);
    const same = (left, right) => left.every((value, index) => Math.abs(value - right[index]) < 4);
    return { cornerPainted: same(pixel(9, 9), pixel(80, 19)), bodyPainted: !same(pixel(80, 19), pixel(174, 28)) };
  }, position);
  await expect.poll(probe).toEqual({ cornerPainted: true, bodyPainted: true });
  await button(controls, 'Rond').click();
  await expect(button(controls, 'Rond')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 160, h: 160 });
  await expect.poll(probe).toEqual({ cornerPainted: false, bodyPainted: true });
  await button(controls, 'Rond').press('Escape');

  const view = await canvas.boundingBox();
  expect(view).toBeTruthy();
  const east = { x: view.x + position.x + 160, y: view.y + position.y + 80 };
  await page.mouse.move(east.x, east.y);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  await page.mouse.move(east.x + 24, east.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 184, h: 184 });
  await button(page, 'Apparence du post-it').click();
  await button(controls, 'Taille par défaut').click();
  await expect.poll(() => findNote(page, board, text)).toMatchObject({ id, shape: 'ellipse', w: 160, h: 160 });
  await button(controls, 'Taille par défaut').press('Escape');
  await canvas.dblclick({ position: { x: position.x + 85, y: position.y + 82 } });
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue(text);
});

test('a remote border change while the pointer is held does not reverse the requested toggle', async ({ page, browser, baseURL }) => {
  const peer = await browser.newContext({ baseURL });
  try {
    const collaborator = await peer.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Apparence'), registerByApi(collaborator, 'Élie Apparence')]);
    const board = await createBoardByApi(page, 'Bordure concurrente');
    await grantByApi(page, board, email, 'editor');
    await page.goto(`/?board=${board}`);
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const text = 'Bordure à confirmer';
    await addNote(page, board, page.getByTestId('board-canvas'), { x: 290, y: 210 }, text, defaultSize);
    const { id } = await findNote(page, board, text);
    const border = button(page, 'Bordure du post-it');
    await border.focus();
    await expect(border).toHaveAttribute('aria-pressed', 'false');
    const hit = await border.boundingBox();
    expect(hit).toBeTruthy();
    await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
    await page.mouse.down();
    const operationId = randomUUID();
    const url = new URL(`/api/boards/${board}/live`, baseURL);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const cookie = (await peer.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    const socket = new WebSocket(url, { origin: baseURL, headers: { Cookie: cookie }, handshakeTimeout: 7500 });
    const revision = await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.once('close', () => reject(new Error('Connexion de coédition fermée avant confirmation.')));
      socket.on('message', buffer => {
        const message = JSON.parse(buffer.toString());
        if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope,
          op: { id: operationId, kind: 'update', objectId: id, patch: { strokeWidth: 2 } } }));
        if (message.type === 'op' && message.op.id === operationId) {
          resolve(message.revision);
        }
        if (message.type === 'error' && message.opId === operationId) {
          reject(new Error(message.code));
        }
      });
    }).finally(() => socket.close());
    await expect(border).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.up();
    await expect(page.getByText('Le post-it a changé. Vérifiez son apparence et réessayez.', { exact: true })).toBeVisible();
    const saved = await page.request.get(`/api/boards/${board}`);
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject({ revision, objects: [expect.objectContaining({ id, strokeWidth: 2 })] });
  } finally { await peer.close(); }
});

test.describe('compact touch controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('appearance opens by touch and keeps every command inside the viewport', async ({ page }) => {
    await registerByApi(page, 'Anne Apparence tactile');
    const text = 'Note tactile';
    const response = await page.request.post('/api/boards/import', { data: { name: 'Apparence tactile', objects: [
      { id: randomUUID(), type: 'sticky', text, x: -94, y: -80, ...defaultSize },
    ] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const close = button(page, 'Fermer le volet');
    if (await close.isVisible()) await close.tap();
    const canvas = page.getByTestId('board-canvas');
    const surface = await canvas.boundingBox();
    expect(surface).toBeTruthy();
    await canvas.tap({ position: { x: surface.width / 2, y: surface.height / 2 } });
    const color = button(page, 'Couleur du post-it');
    await expect(color.locator('.sticky-color-chip')).toHaveCSS('background-color', 'rgb(255, 241, 165)');
    await color.tap();
    await button(page, 'Appliquer la couleur Menthe').tap();
    await expect(color).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => findNote(page, board.id, text)).toMatchObject({ fill: '#bde9e1' });
    await button(page, 'Apparence du post-it').tap();
    const controls = page.getByRole('group', { name: 'Apparence du post-it', exact: true });
    await expect(controls).toBeVisible();
    await expect.poll(() => controls.evaluate(panel => Array.from(panel.querySelectorAll('button')).every(control => {
      const { left, right, top, bottom } = control.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
    }))).toBe(true);
    await button(page, 'Bordure du post-it').tap();
    await expect.poll(() => findNote(page, board.id, text)).toMatchObject({ strokeWidth: 2 });
  });
});

test('sticky toolbar switches between appearance, colors and text without stacking panels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Barre compacte');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await addNote(page, board, canvas, { x: 85, y: 310 }, 'Atelier mobile', defaultSize);
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const appearance = button(toolbar, 'Apparence du post-it');
  const color = button(toolbar, 'Couleur du post-it');
  const format = button(toolbar, 'Format du texte');

  await appearance.click();
  const formats = toolbar.getByRole('group', { name: 'Apparence du post-it', exact: true });
  await expect(formats).toBeVisible();
  await color.click();
  const colors = toolbar.getByRole('group', { name: 'Couleur du post-it', exact: true });
  await expect(colors).toBeVisible();
  await expect(formats).toHaveCount(0);
  await expect(appearance).toHaveAttribute('aria-expanded', 'false');

  await format.click();
  await expect(format).toHaveAttribute('aria-expanded', 'true');
  await expect(colors).toHaveCount(0);

  await appearance.press('Enter');
  await expect(format).toHaveAttribute('aria-expanded', 'false');
  await expect(button(formats, 'Rectangle')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(appearance).toBeFocused();
  await expect(formats).toHaveCount(0);

  await appearance.press('Enter');
  await appearance.press('Escape');
  await expect(appearance).toBeFocused();
  await expect(formats).toHaveCount(0);

  await appearance.press('Enter');
  await button(formats, 'Taille par défaut').focus();
  await page.keyboard.press('Tab');
  await expect(format).toBeFocused();
  await expect(formats).toHaveCount(0);
});

test('opening sticky details stays within one toolbar gap on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Largeur de la barre');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await addNote(page, board, canvas, { x: 410, y: 290 }, 'Atelier mobile', defaultSize);
  const toolbar = page.locator('.monapp-canvas__selection-toolbar');
  const initial = await toolbar.boundingBox();
  expect(initial).toBeTruthy();
  const gap = await toolbar.locator('.selection-formatting').evaluate(element => parseFloat(getComputedStyle(element).columnGap));

  for (const label of ['Format du texte', 'Apparence du post-it', 'Couleur du post-it']) {
    const trigger = button(toolbar, label);
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => Math.abs((await toolbar.boundingBox()).width - initial.width)).toBeLessThanOrEqual(gap + 1);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

test('creation controls remain in place before the receipt', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await registerByApi(page, 'Anne Barre');
  const board = await createBoardByApi(page, 'Barre pendant la création');
  let publishSticky;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board}/live`, route => {
    const upstream = route.connectToServer();
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op' && message.op.kind === 'create' && message.op.object.type === 'sticky') {
        publishSticky = () => route.send(wire);
        return;
      }
      route.send(wire);
    });
  });
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.dblclick({ position: { x: 410, y: 290 } });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await expect.poll(() => typeof publishSticky).toBe('function');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  const toolbar = page.locator('.monapp-canvas__selection-toolbar');
  const reaction = toolbar.getByRole('button', { name: 'Réactions du post-it', exact: true });
  const lockOptions = toolbar.getByRole('button', { name: 'Options de verrouillage du post-it', exact: true });
  await expect(reaction).toBeVisible();
  await expect(reaction).toBeDisabled();
  await expect(lockOptions).toBeVisible();
  await expect(lockOptions).toBeDisabled();
  const initial = await toolbar.boundingBox();
  publishSticky();
  await expect(reaction).toBeEnabled();
  await expect(lockOptions).toBeEnabled();
  expect((await toolbar.boundingBox()).width).toBeCloseTo(initial.width, 0);
});
