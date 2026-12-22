import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, setCanvasWheelMode, showBoardOptionsGroup } from './support.mjs';

async function observeNavigation(page, boardId) {
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)?.zoom).toBeGreaterThan(0);
  return views;
}

test('ordinary wheel zooms around the pointer in the default mouse mode', async ({ page }) => {
  await registerByApi(page, 'Camille Souris');
  const boardId = await createBoardByApi(page, 'Navigation souris');
  const views = await observeNavigation(page, boardId);
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const position = { x: Math.round(bounds.width * .68), y: Math.round(bounds.height * .38) };
  await canvas.hover({ position });

  const initial = views.at(-1);
  const worldAtPointer = view => ({
    x: view.x + (position.x - bounds.width / 2) / view.zoom,
    y: view.y + (position.y - bounds.height / 2) / view.zoom,
  });
  const anchor = worldAtPointer(initial);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => views.at(-1).zoom).toBeGreaterThan(initial.zoom);
  const zoomed = views.at(-1);
  expect(Math.abs(worldAtPointer(zoomed).x - anchor.x)).toBeLessThan(1);
  expect(Math.abs(worldAtPointer(zoomed).y - anchor.y)).toBeLessThan(1);

  await page.mouse.wheel(0, 100);
  await expect.poll(() => views.at(-1).zoom).toBeCloseTo(initial.zoom, 3);

  const beforePan = views.at(-1);
  await page.mouse.wheel(85, 0);
  await expect.poll(() => views.at(-1).x).toBeGreaterThan(beforePan.x + 30);
  expect(views.at(-1).zoom).toBeCloseTo(beforePan.zoom, 5);
  expect(views.at(-1).y).toBeCloseTo(beforePan.y, 3);
});

test('an invited reader can keep a local trackpad preference and zoom with Control', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Alex Navigation');
  const boardId = await createBoardByApi(page, 'Navigation pavé tactile');
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const address = await registerByApi(reader, 'Lou Lecture');
    await grantByApi(page, boardId, address, 'viewer');
    const views = await observeNavigation(reader, boardId);
    await setCanvasWheelMode(reader, 'trackpad');

    await reader.getByTestId('board-canvas').hover();
    const initial = views.at(-1);
    await reader.mouse.wheel(82, 116);
    await expect.poll(() => views.at(-1).x).toBeGreaterThan(initial.x + 30);
    expect(views.at(-1).y).toBeGreaterThan(initial.y + 30);
    expect(views.at(-1).zoom).toBeCloseTo(initial.zoom, 5);

    await reader.getByTestId('board-canvas').hover();
    await reader.keyboard.down('Control');
    try { await reader.mouse.wheel(0, -100); }
    finally { await reader.keyboard.up('Control'); }
    await expect.poll(() => views.at(-1).zoom).toBeGreaterThan(initial.zoom);

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const navigation = await showBoardOptionsGroup(reader, 'Navigation');
    const mode = name => navigation.getByRole('button', { name, exact: true });
    await expect(mode('Pavé tactile · le défilement déplace la vue')).toHaveAttribute('aria-pressed', 'true');
    await expect(mode('Détection automatique')).toHaveAttribute('aria-pressed', 'false');
    await expect(mode('Souris · la molette zoome')).toHaveAttribute('aria-pressed', 'false');
  } finally {
    await readerContext.close();
  }
});
