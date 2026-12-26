import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, registerByApi, undoReady } from './support.mjs';

const defaultSize = { w: 160, h: 160 };
const firstPoint = { x: 290, y: 210 };
const secondPoint = { x: 720, y: 455 };

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return page.getByTestId('board-canvas');
}

async function findObject(page, board, name) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).objects.find(object => object.text === name);
}

async function addSticky(page, canvas, board, position, name, size) {
  await canvas.dblclick({ position });
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill(name);
  await editor.press('Control+Enter');
  await expect.poll(() => findObject(page, board, name)).toMatchObject({ type: 'sticky', ...size });
  return findObject(page, board, name);
}

async function beginDrag(page, canvas, start, delta) {
  const bounds = await canvas.boundingBox();
  expect(bounds).toBeTruthy();
  const { x, y } = { x: bounds.x + start.x, y: bounds.y + start.y };
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta.x, y + delta.y, { steps: 4 });
}

test('sticky resize cursors match the grips and only a finished resize sets the double-click size', async ({ page }) => {
  await registerByApi(page, 'Anne Dimensions');
  const board = await createBoardByApi(page, 'Prises du post-it');
  const canvas = await openBoard(page, board);
  const original = await addSticky(page, canvas, board, firstPoint, 'Post-it repère', defaultSize);
  const { w, h } = original;
  // Le double-clic centre le nouveau post-it sous le pointeur.
  const x = firstPoint.x - w / 2, y = firstPoint.y - h / 2;
  const east = { x: x + w + 5, y: y + h / 2 };
  const southEast = { x: x + w + 5, y: y + h + 5 };
  await canvas.click({ position: { x: x + 36, y: y + 32 } });
  for (const [position, cursor] of [
    [{ x: x - 5, y: y - 5 }, 'nwse-resize'],
    [{ x: x + w + 5, y: y - 5 }, 'nesw-resize'],
    [{ x: x - 5, y: y + h + 5 }, 'nesw-resize'],
    [southEast, 'nwse-resize'],
    [{ x: x + w / 2, y: y + h / 2 }, 'default'],
  ]) {
    await canvas.hover({ position });
    await expect(canvas).toHaveCSS('cursor', cursor);
  }
  // Seuls les coins redimensionnent : aucun côté n’étire un post-it.
  for (const position of [{ x: x + w / 2, y: y - 5 }, { x: x + w / 2, y: y + h + 5 }, { x: x - 5, y: y + h / 2 }, east]) {
    await canvas.hover({ position });
    await expect(canvas).not.toHaveCSS('cursor', /-resize/u);
  }
  await canvas.hover({ position: southEast });
  // Maj garde les proportions : la poignée reste une poignée.
  await page.keyboard.down('Shift');
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.keyboard.up('Shift');
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.keyboard.down('Space');
  await expect(canvas).toHaveCSS('cursor', 'grab');
  await page.keyboard.up('Space');
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');

  // Le pointeur s’écarte de la diagonale : le post-it reste carré.
  const remembered = { w: w + 40, h: h + 40 };
  await beginDrag(page, canvas, southEast, { x: 52, y: 28 });
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.up();
  await expect.poll(() => findObject(page, board, 'Post-it repère')).toMatchObject({ x: original.x, y: original.y, ...remembered });

  await beginDrag(page, canvas, { x: southEast.x + 40, y: southEast.y + 40 }, { x: 55, y: 38 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await findObject(page, board, 'Post-it repère')).toMatchObject(remembered);

  const interior = { x: x + 38, y: y + 36 };
  await beginDrag(page, canvas, interior, { x: 14, y: 20 });
  await page.mouse.up();
  await expect.poll(() => findObject(page, board, 'Post-it repère'))
    .toMatchObject({ x: original.x + 14, y: original.y + 20, ...remembered });

  await armTool(page, 'r');
  const rect = { x: 728, y: 210 };
  await canvas.click({ position: rect });
  await expect.poll(async () => {
    const response = await page.request.get(`/api/boards/${board}`);
    return (await response.json()).objects.find(object => object.type === 'rect')?.w;
  }).toBe(180);
  const rectangleGrip = { x: rect.x + 180, y: rect.y + 106 };
  await expect.poll(() => canvas.evaluate((surface, grip) => {
    const ratio = surface.width / surface.getBoundingClientRect().width;
    const pixels = surface.getContext('2d').getImageData(
      Math.round((grip.x + 2) * ratio), Math.round((grip.y + 2) * ratio), Math.ceil(8 * ratio), Math.ceil(8 * ratio),
    ).data;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 1] - pixels[index] > 45 && pixels[index + 2] - pixels[index] > 45) return true;
    }
    return false;
  }, rectangleGrip)).toBe(true);
  await beginDrag(page, canvas, rectangleGrip, { x: 41, y: 35 });
  await page.mouse.up();
  await expect.poll(async () => {
    const response = await page.request.get(`/api/boards/${board}`);
    return (await response.json()).objects.find(object => object.type === 'rect')?.w;
  }).toBe(221);

  await addSticky(page, canvas, board, secondPoint, 'Taille réutilisée', remembered);
  await openBoard(page, board);
  await addSticky(page, canvas, board, { x: 90, y: 465 }, 'Taille après réouverture', remembered);
});

test('a pending resize does not set the size and the confirmed size is local to the account and board', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Alice Dimensions');
  const board = await createBoardByApi(page, 'Préférence du tableau');
  const otherBoard = await createBoardByApi(page, 'Autre tableau');
  let releaseResize;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board}/live`, route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const { type, op } = JSON.parse(String(message));
      if (!releaseResize && type === 'op' && op.kind === 'update' && op.patch.w !== undefined) {
        releaseResize = () => server.send(message);
      } else server.send(message);
    });
  });
  const canvas = await openBoard(page, board);
  const note = await addSticky(page, canvas, board, firstPoint, 'Premier post-it', defaultSize);
  const dx = 40, dy = 26;
  await beginDrag(page, canvas, { x: firstPoint.x + note.w / 2, y: firstPoint.y + note.h / 2 }, { x: dx, y: dy });
  await page.mouse.up();
  await expect.poll(() => typeof releaseResize).toBe('function');
  await addSticky(page, canvas, board, secondPoint, 'Avant confirmation', defaultSize);
  releaseResize();
  const remembered = { w: defaultSize.w + 33, h: defaultSize.h + 33 };
  await expect.poll(() => findObject(page, board, 'Premier post-it')).toMatchObject(remembered);
  // La taille se retient à la confirmation reçue par la page.
  await undoReady(page);
  await addSticky(page, canvas, board, { x: 86, y: 430 }, 'Après confirmation', remembered);

  const otherCanvas = await openBoard(page, otherBoard);
  await addSticky(page, otherCanvas, otherBoard, firstPoint, 'Taille de cet autre tableau', defaultSize);

  const otherContext = await browser.newContext({ baseURL });
  try {
    const otherPage = await otherContext.newPage();
    const email = await registerByApi(otherPage, 'Benoît Dimensions');
    await grantByApi(page, board, email, 'editor');
    const accountCookies = await otherContext.cookies();
    // Keep the first account’s browser storage while switching authenticated accounts.
    await page.context().clearCookies();
    await page.context().addCookies(accountCookies);
    const collaboratorCanvas = await openBoard(page, board);
    // Loin des autres notes, dont la forme servirait de modèle.
    await addSticky(page, collaboratorCanvas, board, { x: 1080, y: 600 }, 'Taille de Benoît', defaultSize);
  } finally {
    await otherContext.close();
  }
});
